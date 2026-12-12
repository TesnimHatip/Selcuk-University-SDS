import crypto from 'crypto';
import { AlignmentType, BorderStyle, Document, ImageRun, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import type { CourseDocument } from '../../models/Course';
import type { ExamDocument, ICanonicalMapping } from '../../models/Exam';
import { QuestionExtraction } from '../../models/Phase4';
import type { UserDocument } from '../../models/User';
import type { ProcessedUpload } from '../../middleware/upload';
import { AppError } from '../../utils/AppError';
import { ANSWER_OPTIONS, bookletCodes } from '../../utils/constants';
import { foldTurkish, nameSimilarity } from '../../utils/text';
import { audit } from '../auditService';
import { parseQuestionDocument } from '../files/questionDocParser';
import { readStoredFile } from '../storage';
import { examLabel, readQuestionFile, saveAnswerKey } from './examService';
import { distributePoints, optionOrderFor, positionsFor, toBookletLetter } from './grading';

/**
 * Booklets B, C, D…: which question and which option of booklet A stands where.
 *  - suggestion: an uploaded booklet document is compared with booklet A and a mapping is proposed;
 *  - generation: alternative booklets are produced from the approved questions of booklet A.
 * Both end in the same instructor-approved mapping; nothing is saved by the suggestion itself.
 */

interface SourceQuestion {
  question: number;
  text: string;
  options: { label: string; text: string }[];
}

/** Multiple-choice questions of booklet A: approved content, else the uploaded question document. */
async function baseQuestions(exam: ExamDocument): Promise<SourceQuestion[]> {
  const approved = (exam.questions ?? []).filter((q) => q.format === 'COKTAN_SECMELI' && q.options.length >= 2);
  if (approved.length) return approved.map((q) => ({ question: q.question, text: q.text, options: q.options.map((o) => ({ label: o.label, text: o.text })) })).sort((a, b) => a.question - b.question);
  const { data, meta } = await readQuestionFile(exam);
  const parsed = await parseQuestionDocument(data, meta.originalName);
  return parsed.items.filter((i) => i.options.length >= 2).map((i) => ({ question: i.question, text: i.text, options: i.options }));
}

/** Comparison form: formatting, points, image/equation ids and punctuation do not distinguish questions. */
const key = (text: string) =>
  foldTurkish(text)
    .replace(/\(\s*\d+(?:[.,]\d+)?\s*(?:puan|p\.?)\s*\)/g, ' ')
    .replace(/⟦gorsel g\d+⟧/g, ' gorsel ')
    .replace(/⟦denklem e\d+:/g, ' ')
    // Superscripts and mathematical signs matter: O(n) and O(n²) are different options.
    .replace(/[^\p{L}\p{N}\p{Sm}+\-*/=<>^%]+/gu, ' ')
    .trim();

const similarity = (a: string, b: string) => {
  const x = key(a);
  const y = key(b);
  if (x === y) return 1;
  // Short texts ("12" / "13") must match exactly; similarity on a few characters is meaningless.
  if (x.length < 8 || y.length < 8) return 0;
  return Math.min(0.99, nameSimilarity(x, y));
};

export interface MappingSuggestionRow {
  question: number;
  position: number | null;
  options: string | null;
  /** KESIN: identical text; BENZER: similar, must be checked; YOK: not found. */
  status: 'KESIN' | 'BENZER' | 'YOK';
  note?: string;
}

export async function suggestMapping(exam: ExamDocument, code: string, upload: ProcessedUpload) {
  const n = exam.questionCount ?? 0;
  if (exam.evaluationType === 'OPEN_ENDED') throw AppError.badRequest('Açık uçlu sınavda kitapçık eşlemesi kullanılmaz.');
  // Only a proposal: the booklet may still be unknown to the exam (it is added when the mapping is saved).
  if (!n || code === 'A') throw AppError.badRequest('Önce A kitapçığının cevap anahtarını kaydedin.');
  const base = await baseQuestions(exam).catch(() => [] as SourceQuestion[]);
  if (base.length < n) {
    throw AppError.badRequest(`Karşılaştırma için A kitapçığının ${n} sorusu gerekli; sistemde ${base.length} soru metni var. A kitapçığını PDF/DOCX olarak yükleyip soruları onaylayın veya eşlemeyi elle girin.`);
  }
  const parsed = await parseQuestionDocument(upload.buffer, upload.originalName);
  const other = parsed.items.filter((i) => i.options.length >= 2);
  if (!other.length) throw AppError.badRequest('Yüklenen kitapçıkta okunabilir çoktan seçmeli soru bulunamadı (taranmış belge olabilir). Eşlemeyi elle girin.');

  // All pairs, best first: question text decides, the set of option texts separates equal stems.
  const pairs: { k: number; p: number; text: number; score: number }[] = [];
  for (const a of base.slice(0, n)) {
    for (const b of other) {
      const text = similarity(a.text, b.text);
      const opts = a.options.filter((x) => b.options.some((y) => key(x.text) === key(y.text))).length / Math.max(a.options.length, b.options.length);
      const score = text * 0.6 + opts * 0.4;
      if (score >= 0.7) pairs.push({ k: a.question, p: b.question, text, score });
    }
  }
  pairs.sort((x, y) => y.score - x.score || x.k - y.k || x.p - y.p);
  const usedK = new Map<number, (typeof pairs)[number]>();
  const usedP = new Set<number>();
  for (const pair of pairs) {
    if (usedK.has(pair.k) || usedP.has(pair.p)) continue;
    usedK.set(pair.k, pair);
    usedP.add(pair.p);
  }
  const rows: MappingSuggestionRow[] = base.slice(0, n).map((a) => {
    const hit = usedK.get(a.question);
    if (!hit) return { question: a.question, position: null, options: null, status: 'YOK', note: 'Bu soru yüklenen kitapçıkta bulunamadı.' };
    const b = other.find((x) => x.question === hit.p)!;
    const rival = pairs.find((x) => x !== hit && (x.k === hit.k || x.p === hit.p) && hit.score - x.score < 0.02);
    const letters = a.options.map((o) => {
      const same = b.options.filter((y) => key(y.text) === key(o.text));
      return same.length === 1 ? same[0].label : null;
    });
    const complete = letters.every(Boolean) && new Set(letters).size === a.options.length && a.options.length === b.options.length;
    const exact = hit.text === 1 && complete && !rival;
    const notes = [
      hit.text < 1 && 'Soru metni tam aynı değil.',
      !complete && 'Şıkların tümü birebir eşleşmedi; şık sırasını elle girin.',
      rival && 'Çok benzer başka bir soru var.',
    ].filter(Boolean);
    return { question: a.question, position: hit.p, options: complete ? letters.join('') : null, status: exact ? 'KESIN' : 'BENZER', ...(notes.length && { note: notes.join(' ') }) };
  });
  const warnings = [...parsed.warnings.filter((w) => /eksik soru|okunamadı/i.test(w))];
  const extra = other.filter((b) => !usedP.has(b.question)).map((b) => b.question);
  if (extra.length) warnings.push(`${code} kitapçığında A ile eşleşmeyen sorular var: ${extra.join(', ')}.`);
  // Answers marked in the booklet itself are shown only to cross-check the derived key.
  const marked = other.filter((i) => i.answer.length && (i.answerSource === 'BELGE' || i.answerSource === 'BELGE_ISARET')).map((i) => ({ position: i.question, accepted: i.answer }));
  return { booklet: code, fileName: upload.originalName, rows, markedAnswers: marked, warnings };
}

// ------------------------------------------------------------------ generation

/** Small deterministic generator (mulberry32) seeded with a hash, so a seed reproduces the booklets. */
function randomFrom(seed: string) {
  let a = crypto.createHash('sha256').update(seed).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled<T>(items: T[], rnd: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** "Hepsi", "Yalnız A ve C", "Yukarıdakilerin hiçbiri": the meaning depends on the option order. */
const ORDER_DEPENDENT_OPTION = /\b(hepsi|tumu|hicbiri|yukaridaki\w*|asagidaki\w*|diger secenek\w*)\b|(?:^|\s|\()[a-e]\s*(?:ve|veya|,|-|\/)\s*[a-e](?:\s|\)|$)/;
/** "Yukarıdaki soruya göre", "5. ve 6. soruları": the meaning depends on the question order. */
const ORDER_DEPENDENT_QUESTION = /\b(onceki|yukaridaki|bir sonraki|asagidaki) soru|\d+\s*(?:\.|-|ve|ile)[^?]{0,20}\bsorular/;

export interface GenerateInput {
  bookletCount: number;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  seed?: string;
}
export interface GeneratedBooklets {
  seed: string;
  bookletCount: number;
  booklets: { code: string; positions: number[]; options: string[]; answers: string[][] }[];
  warnings: string[];
}

export function generateBooklets(exam: ExamDocument, input: GenerateInput): GeneratedBooklets {
  if (exam.evaluationType === 'OPEN_ENDED') throw AppError.badRequest('Kitapçık üretimi çoktan seçmeli bölüm için kullanılır.');
  const n = exam.questionCount ?? 0;
  const questions = (exam.questions ?? []).filter((q) => q.format === 'COKTAN_SECMELI').sort((a, b) => a.question - b.question);
  const keyA = exam.booklets.find((b) => b.code === 'A')?.answerKey ?? [];
  if (!n || questions.length !== n || questions.some((q, i) => q.question !== i + 1 || q.options.length < 2)) {
    throw AppError.badRequest('Kitapçık üretmek için A kitapçığının bütün soruları ve şıkları onaylanmış olmalıdır. Soru kitapçığını yükleyip "Belgeden oku" adımını tamamlayın.');
  }
  if (keyA.some((k) => !k.accepted.length)) throw AppError.badRequest('Önce A kitapçığının cevap anahtarını tamamlayın.');
  const seed = input.seed ?? crypto.randomBytes(6).toString('hex');
  const pinned = questions.filter((q) => ORDER_DEPENDENT_QUESTION.test(foldTurkish(q.text))).map((q) => q.question);
  const fixedOptions = questions.filter((q) => q.options.some((o) => ORDER_DEPENDENT_OPTION.test(foldTurkish(o.text)))).map((q) => q.question);
  const warnings: string[] = [];
  if (input.shuffleQuestions && pinned.length) warnings.push(`${pinned.join(', ')}. sorular başka bir soruya atıf yaptığı için yerinde bırakıldı.`);
  if (input.shuffleOptions && fixedOptions.length) warnings.push(`${fixedOptions.join(', ')}. sorularda "Hepsi/Hiçbiri" gibi sıraya bağlı şık olduğu için şık sırası değiştirilmedi.`);

  const booklets = bookletCodes(input.bookletCount)
    .filter((c) => c !== 'A')
    .map((code) => {
      const rnd = randomFrom(`${seed}:${code}`);
      const movable = questions.map((q) => q.question).filter((q) => input.shuffleQuestions && !pinned.includes(q));
      const slots = shuffled(movable, rnd);
      const positions = questions.map((q) => q.question);
      movable.forEach((q, i) => (positions[q - 1] = slots[i]));
      const options = questions.map((q) => {
        const letters = ANSWER_OPTIONS.slice(0, q.options.length) as unknown as string[];
        return (input.shuffleOptions && !fixedOptions.includes(q.question) ? shuffled(letters, rnd) : letters).join('');
      });
      const answers = Array.from({ length: n }, () => [] as string[]);
      questions.forEach((q, i) => {
        answers[positions[i] - 1] = (keyA.find((k) => k.question === q.question)?.accepted ?? []).map((l) => toBookletLetter(options[i], l) ?? '').sort();
      });
      return { code, positions, options, answers };
    });
  if (booklets.some((b) => b.answers.some((a) => a.some((l) => !l)))) throw AppError.badRequest('A kitapçığının cevap anahtarında, soruda bulunmayan bir şık var. Anahtarı veya soru şıklarını düzeltin.');
  return { seed, bookletCount: input.bookletCount, booklets, warnings };
}

/** Saves generated booklets: keys and mapping become one new answer-key version. */
export async function applyGeneratedBooklets(exam: ExamDocument, course: CourseDocument, user: UserDocument, input: GenerateInput & { seed: string; reason?: string }) {
  if (exam.opticalRecords.length && exam.bookletCount > 1) {
    throw AppError.badRequest('Bu sınavın optik kayıtları yüklenmiş. Kitapçıkları yeniden üretmek uygulanmış sınavın sırasını değiştirir; gerekirse eşlemeyi elle düzeltin.');
  }
  if (exam.cancelledQuestions.length) throw AppError.badRequest('İptal edilmiş soru varken yeni kitapçık üretilemez.');
  const g = generateBooklets(exam, input);
  const n = exam.questionCount!;
  const keyA = exam.booklets.find((b) => b.code === 'A')!.answerKey;
  const maxScore = exam.evaluationType === 'MIXED' ? exam.mcMaxScore! : exam.maxScore!;
  const even = distributePoints(maxScore, n);
  const keys = g.booklets.map((b) => ({
    code: b.code,
    answerKey: Array.from({ length: n }, (_, i) => {
      const k = b.positions.indexOf(i + 1) + 1;
      return { question: i + 1, accepted: b.answers[i], points: exam.distributeEvenly ? even[i] : keyA.find((x) => x.question === k)?.points ?? 0 };
    }),
  }));
  // Set together, so saveAnswerKey keeps the new mapping and checks it against the new keys.
  exam.bookletCount = g.bookletCount;
  exam.canonicalMap = g.booklets.map((b): ICanonicalMapping => ({ booklet: b.code, positions: b.positions, options: b.options }));
  const saved = await saveAnswerKey(
    exam,
    {
      maxScore,
      questionCount: n,
      bookletCount: g.bookletCount,
      distributeEvenly: exam.distributeEvenly,
      allowMultipleAnswers: exam.allowMultipleAnswers,
      booklets: [{ code: 'A', answerKey: keyA.map((a) => ({ question: a.question, accepted: [...a.accepted] as never, points: a.points })) }, ...(keys as never[])],
      cancelledQuestions: [],
      cancelPolicy: exam.cancelPolicy,
      source: `Otomatik kitapçık üretimi (kod ${g.seed})`,
      reason: input.reason ?? 'Kitapçıklar A kitapçığından otomatik üretildi',
    },
    user,
    course,
  );
  await audit(user, {
    action: 'BOOKLETS_GENERATED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examLabel(exam)}: ${g.booklets.map((b) => b.code).join(', ')} kitapçıkları üretildi (soru sırası ${input.shuffleQuestions ? 'karışık' : 'aynı'}, şık sırası ${input.shuffleOptions ? 'karışık' : 'aynı'}, kod ${g.seed}).`,
  });
  return { exam: saved.exam, generated: g };
}

// ------------------------------------------------------------------ printable booklet

/** The booklet as a Word document, with the questions and options in this booklet's order. No answers are printed. */
export async function bookletDocx(exam: ExamDocument, course: CourseDocument, code: string): Promise<{ data: Buffer; fileName: string }> {
  const questions = (exam.questions ?? []).filter((q) => q.format === 'COKTAN_SECMELI').sort((a, b) => a.question - b.question);
  const positions = positionsFor(exam, code);
  if (!bookletCodes(exam.bookletCount).includes(code) || !positions) throw AppError.badRequest(`${code} kitapçığının soru eşlemesi tanımlı değil.`);
  if (!questions.length || questions.length !== (exam.questionCount ?? 0)) throw AppError.badRequest('Kitapçık belgesi için onaylanmış soru metinleri gerekir.');
  const extraction = await QuestionExtraction.findOne({ exam: exam._id, status: 'ONAYLANDI' }).sort({ updatedAt: -1 }).lean();
  const images = new Map<string, { data: Buffer; width: number; height: number }>();
  for (const a of extraction?.assets ?? []) {
    if (!a.previewable) continue;
    const data = await readStoredFile('question-assets', a.storedName);
    if (data) images.set(a.id, { data, width: a.width ?? 300, height: a.height ?? 200 });
  }
  const runs = (text: string) =>
    text
      .split(/(⟦Görsel g\d+⟧|⟦Denklem e\d+:[^⟧]*⟧)/g)
      .filter(Boolean)
      .map((part) => {
        const img = /^⟦Görsel (g\d+)⟧$/.exec(part);
        if (img) {
          const file = images.get(img[1]);
          if (!file) return new TextRun({ text: '[Görsel özgün belgede]', italics: true });
          const scale = Math.min(1, 420 / file.width);
          return new ImageRun({ type: 'png', data: file.data, transformation: { width: Math.round(file.width * scale), height: Math.round(file.height * scale) } });
        }
        const eq = /^⟦Denklem e\d+:\s*([^⟧]*)⟧$/.exec(part);
        return new TextRun({ text: eq ? eq[1] : part, ...(eq && { font: 'Cambria Math' }) });
      });
  const block = (text: string, prefix: string) => {
    let fenced = false;
    const out: Paragraph[] = [];
    for (const line of text.split('\n')) {
      if (line.trim() === '```') {
        fenced = !fenced;
        continue;
      }
      const first = out.length === 0;
      out.push(
        new Paragraph({
          spacing: { before: first ? 200 : 0, after: 40 },
          keepNext: true,
          children: [...(first ? [new TextRun({ text: prefix, bold: true })] : []), ...(fenced || line.startsWith('|') ? [new TextRun({ text: line, font: 'Consolas', size: 20 })] : runs(line))],
        }),
      );
    }
    return out;
  };
  const body: Paragraph[] = [];
  for (let p = 1; p <= questions.length; p++) {
    const k = positions.indexOf(p) + 1;
    const q = questions.find((x) => x.question === k)!;
    const order = optionOrderFor(exam, code, k);
    body.push(...block(q.text, `${p}. `));
    const printed = q.options.map((o) => ({ letter: (order && toBookletLetter(order, o.label)) ?? o.label, text: o.text })).sort((a, b) => a.letter.localeCompare(b.letter));
    printed.forEach((o, i) => body.push(new Paragraph({ indent: { left: 360 }, spacing: { after: 20 }, keepNext: i < printed.length - 1, children: [new TextRun(`${o.letter}) `), ...runs(o.text.replace(/\n/g, ' '))] })));
  }
  const thin = { style: BorderStyle.SINGLE, size: 4, color: '999999' };
  const doc = new Document({
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    sections: [
      {
        children: [
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'Selçuk Üniversitesi', bold: true, size: 24 })] }),
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: `${course.courseCode} ${course.courseName} – ${examLabel(exam)}`, bold: true, size: 26 })] }),
          new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 160 }, children: [new TextRun({ text: `KİTAPÇIK ${code}`, bold: true, size: 32 })] }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: ['Ad Soyad:', 'Öğrenci No:', 'İmza:'].map(
                  (t) => new TableCell({ borders: { top: thin, bottom: thin, left: thin, right: thin }, margins: { top: 100, bottom: 100, left: 100, right: 100 }, children: [new Paragraph(t)] }),
                ),
              }),
            ],
          }),
          ...body,
        ],
      },
    ],
  });
  return { data: await Packer.toBuffer(doc), fileName: `${course.courseCode}-${examLabel(exam)}-Kitapcik-${code}.docx`.replace(/[\\/:*?"<>|]+/g, '-') };
}
