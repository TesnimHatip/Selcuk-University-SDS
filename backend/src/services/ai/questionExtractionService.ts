import type { Types } from 'mongoose';
import crypto from 'crypto';
import { z } from 'zod';
import type { CourseDocument } from '../../models/Course';
import type { ExamDocument } from '../../models/Exam';
import { QuestionExtraction, type IExtractedQuestion } from '../../models/Phase4';
import type { UserDocument } from '../../models/User';
import { AppError } from '../../utils/AppError';
import { ANSWER_OPTIONS } from '../../utils/constants';
import { round2 } from '../../utils/text';
import { audit, displayName } from '../auditService';
import * as examService from '../exams/examService';
import { parseQuestionDocument } from '../files/questionDocParser';
import { readStoredFile, removeFile, saveFile } from '../storage';
import { anonymize, asUntrustedData, getAiStatus, runStructured, UNTRUSTED_DATA_RULE } from './aiService';

/**
 * "Belgeden Cevap Anahtarı": reads the uploaded question document
 * deterministically first (written answers and answers marked by bold, highlight
 * …); the AI step is optional and only runs when the instructor asks for it. The
 * AI is used to FIND answers the document contains, not to solve the questions;
 * solving is a separate opt-in (allowInference) and stays labelled as such. The result is a PENDING proposal
 * shown on "AI Cevap Anahtarı Kontrolü". Nothing reaches the answer key until
 * the instructor approves; approval goes through the normal saveAnswerKey
 * path, so E3 versioning and the audit trail apply.
 */

export const aiQuestionSchema = z.object({
  questions: z.array(
    z.object({
      question: z.number().int().describe('Belgedeki soru numarası'),
      text: z.string().describe('Soru metni (belgede yazdığı gibi)'),
      format: z.enum(['COKTAN_SECMELI', 'ACIK_UCLU']),
      options: z.array(z.object({ label: z.string(), text: z.string() })),
      answerInDocument: z.array(z.string()).describe('Belgede yazılı veya biçimle (kalın, vurgu, renk, işaret) işaretlenmiş doğru cevap harfleri; yoksa boş dizi'),
      suggestedAnswer: z.array(z.string()).describe('Yalnızca soru çözme izni verildiyse önerilen cevap harfleri; aksi halde boş dizi'),
      points: z.number().nullable().describe('Belgede yazan puan; yoksa null'),
      uncertain: z.boolean().describe('Soru, seçenek veya cevap tam okunamadıysa true'),
      note: z.string().describe('Kısa açıklama; yoksa boş metin'),
    }),
  ),
  warnings: z.array(z.string()),
});

const systemPrompt = (allowInference: boolean) => [
  'Sen bir üniversite sınav belgesinden soruları yapılandırılmış biçimde çıkaran bir yardımcısın.',
  'Görev: belgedeki her soruyu numarası, metni, türü (çoktan seçmeli / açık uçlu), seçenekleri ve belgede yazılıysa puanıyla çıkar.',
  'Doğru cevap belgede yazılıysa (ör. "Cevap: B" veya cevap anahtarı bölümü) ya da seçeneklerden yalnızca biri biçimle işaretlenmişse answerInDocument alanına yaz.',
  'Metindeki biçim işaretleri özgün belgeden gelir: **kalın**, ==fosforlu vurgu==, {{renkli yazı}}, __altı çizili__. Bütün seçenekler aynı biçimdeyse veya işaret yalnızca bir kelimeyi vurguluyorsa bu bir cevap işareti değildir.',
  allowInference
    ? 'Belgede cevap yoksa answerInDocument boş kalmalı; öğretim elemanı izin verdiği için soruyu çözebiliyorsan suggestedAnswer alanına öneri yaz ve bunun öneri olduğunu note alanında belirt.'
    : 'Soruları ÇÖZME ve cevap tahmin etme. Belgede işaretli veya yazılı cevap yoksa answerInDocument ve suggestedAnswer boş kalmalıdır.',
  'Belgede bulunmayan soru, seçenek veya puan UYDURMA. Okuyamadığın veya emin olmadığın her şeyi uncertain=true olarak işaretle.',
  'Matematiksel ifade, kod, tablo veya görsel içeren sorularda biçimin korunamadığını note alanında belirt.',
  'Kişisel veri (ad, numara, e-posta) yazma.',
  UNTRUSTED_DATA_RULE,
].join('\n');

const letters = (xs: string[]) => [...new Set(xs.map((x) => x.trim().toUpperCase()).filter((x) => (ANSWER_OPTIONS as readonly string[]).includes(x)))].sort();

async function readFile(exam: ExamDocument) {
  const { data, meta } = await examService.readQuestionFile(exam);
  return { data, meta };
}

function mergeAi(base: IExtractedQuestion[], ai: z.infer<typeof aiQuestionSchema>, allowInference: boolean): IExtractedQuestion[] {
  const byNo = new Map(base.map((i) => [i.question, i]));
  const out: IExtractedQuestion[] = [];
  for (const q of ai.questions) {
    const det = byNo.get(q.question);
    const docAnswer = letters(q.answerInDocument);
    // Without the instructor's explicit permission a solved answer is discarded, whatever the model returns.
    const suggested = allowInference ? letters(q.suggestedAnswer) : [];
    const item: IExtractedQuestion = det
      ? { ...det, notes: [...det.notes] }
      : {
          question: q.question,
          text: q.text,
          format: q.format,
          options: q.options.map((o) => ({ label: o.label.trim().toUpperCase().slice(0, 1), text: o.text })),
          answer: [],
          answerSource: 'YOK',
          points: null,
          pointsSource: 'YOK',
          status: 'BELIRSIZ',
          notes: ['Bu soru metin katmanından değil, yapay zekâ belge okumasından geldi; belgeyle karşılaştırın.'],
          contentFlags: [],
        };
    if (item.answer.length === 0) {
      if (docAnswer.length) {
        // Reported as present in the document, but not found by the deterministic reader: needs the instructor's check.
        item.answer = docAnswer;
        item.answerSource = 'AI_BELGE';
        item.notes.push('Yapay zekâ bu cevabın belgede yazılı veya işaretli olduğunu bildirdi; metin okuyucu doğrulayamadı. Belgeyle kontrol edin.');
      } else if (suggested.length && item.format === 'COKTAN_SECMELI') {
        item.answer = suggested;
        item.answerSource = 'AI_ONERI';
        item.notes.push('Belgede cevap yok; bu cevap yapay zekânın çözümüdür (öneri) ve mutlaka kontrol edilmelidir.');
      }
    } else if (docAnswer.length && docAnswer.join() !== letters(item.answer).join()) {
      item.status = 'BELIRSIZ';
      item.notes.push(`Yapay zekâ belgede farklı bir cevap gördüğünü bildirdi (${docAnswer.join('/')}); belgeyle karşılaştırın.`);
    }
    if (item.points === null && q.points !== null && q.points > 0) {
      item.points = round2(q.points);
      item.pointsSource = 'AI_ONERI';
    }
    if (q.uncertain && item.status === 'OKUNDU') item.status = 'BELIRSIZ';
    if (q.note.trim()) item.notes.push(`Yapay zekâ notu: ${q.note.trim().slice(0, 300)}`);
    out.push(item);
    byNo.delete(q.question);
  }
  // Questions the text reader found but the model did not return are kept, never dropped silently.
  for (const rest of byNo.values()) {
    out.push({ ...rest, notes: [...rest.notes, 'Yapay zekâ bu soruyu döndürmedi; metin okuyucu sonucu gösteriliyor.'] });
  }
  return out.sort((a, b) => a.question - b.question);
}

export async function extractQuestions(exam: ExamDocument, course: CourseDocument, user: UserDocument, useAi: boolean, allowInference = false) {
  const { data, meta } = await readFile(exam);
  const parsed = await parseQuestionDocument(data, meta.originalName);
  let items = parsed.items;
  const warnings = [...parsed.warnings];
  let method: 'METIN' | 'METIN_VE_AI' | 'AI_BELGE' = 'METIN';
  let ai: { requestId?: Types.ObjectId; provider?: string; model?: string } = {};

  if (useAi) {
    const status = await getAiStatus();
    if (!status.available) throw new AppError(status.reason ?? 'Yapay zekâ kullanılamıyor.', 503, undefined, 'AI_UNAVAILABLE');
    const instructorNames = [displayName(user)];
    const content = parsed.textLayer
      ? [{ type: 'text' as const, text: asUntrustedData('soru_belgesi', anonymize(parsed.markedText, instructorNames).slice(0, 150_000)) }]
      : meta.originalName.toLowerCase().endsWith('.pdf')
        ? [{ type: 'pdf' as const, base64: data.toString('base64') }, { type: 'text' as const, text: 'Yukarıdaki PDF bir sınav soru belgesidir. Soruları çıkar.' }]
        : null;
    if (!content) throw AppError.badRequest('Bu belge yapay zekâ ile okunamaz.');
    const result = await runStructured({
      task: 'CEVAP_ANAHTARI',
      system: systemPrompt(allowInference),
      content,
      schema: aiQuestionSchema,
      inputSummary: `Soru belgesi (${parsed.textLayer ? 'metin' : 'PDF görüntü'}), ${course.courseCode}, ${parsed.items.length} soru metin okuyucuyla bulundu, soru çözme izni: ${allowInference ? 'var' : 'yok'}`,
      actor: user,
      course: course._id,
      exam: exam._id,
    });
    items = mergeAi(parsed.items, result.data, allowInference);
    const unanswered = items.filter((i) => i.format === 'COKTAN_SECMELI' && !i.answer.length).map((i) => i.question);
    if (unanswered.length) warnings.push(`Cevabı belgede bulunamayan sorular: ${unanswered.join(', ')}. Cevap uydurulmadı; siz girin${allowInference ? '' : ' veya isterseniz yapay zekâdan ayrıca öneri isteyin'}.`);
    warnings.push(...result.data.warnings.map((w) => `Yapay zekâ: ${w.slice(0, 300)}`));
    method = parsed.textLayer ? 'METIN_VE_AI' : 'AI_BELGE';
    ai = { requestId: result.requestId, provider: result.provider, model: result.model };
    if (result.testFixture) warnings.unshift('UYARI: Bu sonuç test ortamındaki sahte yapay zekâ sunucusundan geldi; gerçek model çıktısı değildir.');
  }

  if (items.length === 0 && !useAi) {
    warnings.push('Belgede soru bulunamadı. Yapay zekâ ile tekrar analiz edebilir veya cevap anahtarını elle girebilirsiniz.');
  }

  // Older pending proposals of this exam are superseded.
  await QuestionExtraction.updateMany({ exam: exam._id, status: 'BEKLIYOR' }, { $set: { status: 'REDDEDILDI' }, $push: { decisions: { action: 'YENI_ANALIZ', by: user._id, byName: displayName(user), at: new Date(), note: 'Yeni analiz başlatıldı' } } });
  // Extracted images are stored privately; only the authorised exam API serves them.
  const assets = [];
  for (const a of parsed.assets) {
    const storedName = `${exam._id.toString()}-${crypto.randomBytes(8).toString('hex')}${a.previewable ? '.png' : '.bin'}`;
    await saveFile('question-assets', storedName, a.data);
    assets.push({ id: a.id, mime: a.mime, storedName, width: a.width, height: a.height, previewable: a.previewable, source: a.source, page: a.page, originalType: a.originalType });
  }
  return QuestionExtraction.create({
    exam: exam._id,
    course: course._id,
    assets,
    equations: parsed.equations,
    fileName: meta.originalName,
    sha256: meta.sha256,
    textLayer: parsed.textLayer,
    pageCount: parsed.pageCount,
    method,
    aiRequest: ai.requestId ?? null,
    provider: ai.provider,
    model: ai.model,
    items,
    warnings,
    createdBy: user._id,
  });
}

export async function listExtractions(exam: ExamDocument) {
  const list = await QuestionExtraction.find({ exam: exam._id }).sort({ createdAt: -1 }).limit(20).lean();
  // Storage names are internal.
  return list.map(publicExtraction);
}

/** An extraction as sent to the browser: the server-side storage names of the images are never exposed. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function publicExtraction<T extends { assets?: any }>(x: T): T {
  const plain = (typeof (x as { toObject?: () => T }).toObject === 'function' ? (x as unknown as { toObject: () => T }).toObject() : x) as T;
  return { ...plain, assets: ((plain.assets ?? []) as { storedName?: string }[]).map(({ storedName: _hidden, ...pub }) => pub) };
}

/** One extracted image (PNG preview, or the original bytes for formats the browser cannot show). */
export async function readAsset(exam: ExamDocument, extractionId: string, assetId: string) {
  const ex = await QuestionExtraction.findOne({ _id: extractionId, exam: exam._id }).select('assets').lean();
  const asset = ex?.assets?.find((a) => a.id === assetId);
  if (!asset) throw AppError.notFound('Görsel bulunamadı.');
  const data = await readStoredFile('question-assets', asset.storedName);
  if (!data) throw AppError.notFound('Görsel dosyası sunucuda bulunamadı.');
  return { data, mime: asset.previewable ? 'image/png' : 'application/octet-stream', previewable: asset.previewable };
}

/** Removes the stored images of all readings of an exam (called when the exam is deleted). */
export async function deleteExamAssets(examId: Types.ObjectId | string) {
  const list = await QuestionExtraction.find({ exam: examId }).select('assets').lean();
  for (const x of list) for (const a of x.assets ?? []) await removeFile('question-assets', a.storedName);
}

export interface ReviewedItem {
  question: number;
  text: string;
  format: 'COKTAN_SECMELI' | 'ACIK_UCLU';
  options: { label: string; text: string }[];
  answer: string[];
  points: number | null;
  confirmed: boolean;
}

async function pending(exam: ExamDocument, id: string) {
  const ex = await QuestionExtraction.findOne({ _id: id, exam: exam._id });
  if (!ex) throw AppError.notFound('Okuma sonucu bulunamadı.');
  if (ex.status !== 'BEKLIYOR') throw AppError.conflict('Bu okuma sonucu zaten karara bağlanmış.');
  return ex;
}

/** "Onayla" (possibly after "Düzenle"): writes the reviewed questions and the answer key. */
export async function approveExtraction(
  exam: ExamDocument,
  course: CourseDocument,
  user: UserDocument,
  id: string,
  body: { items: ReviewedItem[]; maxScore?: number; reason?: string },
) {
  const ex = await pending(exam, id);
  const original = new Map((ex.items as IExtractedQuestion[]).map((i) => [i.question, i]));
  const items = [...body.items].sort((a, b) => a.question - b.question);
  if (items.length === 0) throw AppError.badRequest('Onaylanacak soru yok.');
  const numbers = items.map((i) => i.question);
  if (new Set(numbers).size !== numbers.length) throw AppError.badRequest('Aynı soru numarası birden fazla kez kullanılmış.');

  // Every uncertain, unreadable or AI-suggested item must be confirmed by the instructor explicitly.
  const unconfirmed = items.filter((i) => {
    const o = original.get(i.question);
    const risky = !o || o.status !== 'OKUNDU' || o.answerSource === 'AI_ONERI' || o.answerSource === 'AI_BELGE' || o.pointsSource === 'AI_ONERI' || (o.format === 'COKTAN_SECMELI' && o.answer.length === 0);
    return risky && !i.confirmed;
  });
  if (unconfirmed.length) {
    throw AppError.badRequest(`Belirsiz veya yapay zekâ önerisi içeren sorular tek tek onaylanmalıdır: ${unconfirmed.map((i) => i.question).join(', ')}.`);
  }

  const mc = items.filter((i) => i.format === 'COKTAN_SECMELI');
  const open = items.filter((i) => i.format === 'ACIK_UCLU');
  const type = exam.evaluationType;
  if (type === 'MULTIPLE_CHOICE' && open.length) throw AppError.badRequest(`Çoktan seçmeli sınavda açık uçlu soru olamaz (soru ${open.map((o) => o.question).join(', ')}). Türü düzeltin veya soruyu çıkarın.`);
  if (type === 'OPEN_ENDED' && mc.length) throw AppError.badRequest('Açık uçlu sınavda çoktan seçmeli soru olamaz. Türü düzeltin veya soruyu çıkarın.');
  if (type === 'MIXED' && mc.some((m, i) => m.question !== i + 1)) throw AppError.badRequest('Karma sınavda çoktan seçmeli sorular 1\'den başlayarak sıralı numaralanmalı ve açık uçlu sorulardan önce gelmelidir.');
  if (type !== 'OPEN_ENDED' && mc.length === 0) throw AppError.badRequest('Çoktan seçmeli soru bulunamadı.');

  const changed = items.filter((i) => {
    const o = original.get(i.question);
    return !o || JSON.stringify(letters(i.answer)) !== JSON.stringify(letters(o.answer)) || i.points !== o.points || i.text !== o.text;
  });

  exam.questions = items.map((i) => ({
    question: i.question,
    text: i.text.slice(0, 20000),
    format: i.format,
    options: i.options.slice(0, ANSWER_OPTIONS.length).map((o) => ({ label: o.label.slice(0, 1).toUpperCase(), text: o.text.slice(0, 2000) })),
  }));

  let keyVersion: number | null = null;
  if (type === 'MULTIPLE_CHOICE' || type === 'MIXED') {
    const allPoints = mc.every((m) => m.points !== null && m.points > 0);
    const maxScore = allPoints ? round2(mc.reduce((s, m) => s + (m.points ?? 0), 0)) : body.maxScore;
    if (!maxScore) throw AppError.badRequest('Belgede tüm soruların puanı yok; çoktan seçmeli bölüm için toplam puanı girin (puanlar eşit dağıtılır).');
    const bookletCount = Math.max(1, exam.bookletCount || 1);
    const keyA = mc.map((m) => ({ question: m.question, accepted: letters(m.answer), points: allPoints ? round2(m.points!) : 0 }));
    const booklets = [
      { code: 'A', answerKey: keyA },
      // The document describes booklet A; keys of other booklets are kept as they are.
      ...exam.booklets.filter((b) => b.code !== 'A').map((b) => ({ code: b.code, answerKey: b.answerKey.map((a) => ({ question: a.question, accepted: [...a.accepted], points: a.points })) })),
    ];
    const usedAi = ex.method !== 'METIN';
    const reason = body.reason ?? (exam.completedStep >= 2 ? undefined : 'Soru belgesinden okunan cevap anahtarı onaylandı');
    const saved = await examService.saveAnswerKey(
      exam,
      {
        maxScore,
        questionCount: mc.length,
        bookletCount,
        distributeEvenly: !allPoints,
        allowMultipleAnswers: exam.allowMultipleAnswers || keyA.some((k) => k.accepted.length > 1),
        booklets,
        cancelledQuestions: exam.cancelledQuestions.filter((q) => q <= mc.length),
        cancelPolicy: exam.cancelPolicy,
        source: `Soru belgesi: ${ex.fileName.slice(0, 60)}`,
        sourceType: usedAi ? 'AI_ONAYLI' : 'BELGE_ONAYLI',
        reason,
      },
      user,
      course,
    );
    exam = saved.exam;
    keyVersion = (await examService.listAnswerKeyVersions(exam))[0]?.version ?? null;
  }
  if (open.length) {
    for (const q of exam.openQuestions) {
      const item = open.find((o) => o.question === q.question);
      if (item) q.text = item.text.slice(0, 20000);
    }
    exam.markModified('openQuestions');
  }
  exam.updatedBy = user._id;
  await exam.save();

  ex.status = 'ONAYLANDI';
  ex.approvedVersion = keyVersion ?? undefined;
  ex.decisions.push({ action: changed.length ? 'DUZENLENIP_ONAYLANDI' : 'ONAYLANDI', by: user._id, byName: displayName(user), at: new Date(), note: changed.length ? `Değiştirilen sorular: ${changed.map((c) => c.question).join(', ')}` : undefined });
  await ex.save();
  await audit(user, {
    action: 'QUESTION_EXTRACTION_DECIDED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examService.examLabel(exam)}: soru belgesi okuması onaylandı (${items.length} soru, yöntem ${ex.method}${keyVersion ? `, cevap anahtarı sürüm ${keyVersion}` : ''}${changed.length ? `, öğretim elemanı ${changed.length} soruyu düzenledi` : ''}).`,
  });
  return { extraction: ex, exam, keyVersion };
}

export async function rejectExtraction(exam: ExamDocument, course: CourseDocument, user: UserDocument, id: string, note?: string) {
  const ex = await pending(exam, id);
  ex.status = 'REDDEDILDI';
  ex.decisions.push({ action: 'REDDEDILDI', by: user._id, byName: displayName(user), at: new Date(), note });
  await ex.save();
  await audit(user, {
    action: 'QUESTION_EXTRACTION_DECIDED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examService.examLabel(exam)}: soru belgesi okuması reddedildi; cevap anahtarı değişmedi.`,
  });
  return ex;
}
