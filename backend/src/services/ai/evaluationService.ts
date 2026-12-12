import type { Types } from 'mongoose';
import { z } from 'zod';
import type { CourseDocument } from '../../models/Course';
import type { ExamDocument } from '../../models/Exam';
import { AiEvaluation, EVALUATION_SECTIONS, type EvaluationSection, type IEvaluationItem } from '../../models/Phase4';
import type { UserDocument } from '../../models/User';
import { AppError } from '../../utils/AppError';
import { round2 } from '../../utils/text';
import { audit, displayName } from '../auditService';
import { examLabel } from '../exams/examService';
import { aggregateOnly, type ExamAnalysis } from '../analysis/analysisService';
import { examStatistics } from '../analysis/outcomeService';
import { asUntrustedData, runStructured, UNTRUSTED_DATA_RULE } from './aiService';

/**
 * "AI ile Değerlendir". The model only receives aggregate, verified
 * statistics (no student names or numbers). Every number it uses must be
 * declared as a claim pointing at a metric of the evidence; the backend checks
 * each claim and each number in the text against the statistics before the
 * instructor sees the text. Nothing becomes official without "Kabul Et",
 * "Düzenle" or "Kendi Değerlendirmemi Yaz".
 */

export const SECTION_LABELS: Record<EvaluationSection, string> = {
  genelDegerlendirme: 'Genel Değerlendirme',
  basariDuzeyi: 'Başarı Düzeyi',
  gucluYonler: 'Güçlü Yönler',
  gelistirilmesiGerekenler: 'Geliştirilmesi Gereken Alanlar',
  zorSorular: 'Zorlanılan Sorular',
  ogrenmeCiktisiBulgulari: 'Öğrenme Çıktısı Bulguları',
  iyilestirmeOnerileri: 'İyileştirme Önerileri',
};

/**
 * Most frequently chosen wrong option of a multiple-choice question (share of
 * the students evaluated on it). Only when every booklet accepts the same
 * letters for this canonical question (options not shuffled), otherwise null.
 */
export function mostChosenWrong(q: ExamAnalysis['questions'][number]) {
  if (q.type !== 'COKTAN_SECMELI' || q.cancelled || !q.optionDistribution || !q.n || !q.correctAnswers?.length) return null;
  const sets = q.correctAnswers.filter(Boolean).map((c) => [...c!.accepted].sort().join(''));
  if (!sets.length || new Set(sets).size !== 1) return null;
  const accepted = new Set(sets[0].split(''));
  const wrong = Object.entries(q.optionDistribution).filter(([k]) => k.length === 1 && !accepted.has(k));
  if (!wrong.length) return null;
  const [option, count] = wrong.sort((a, b) => b[1] - a[1])[0];
  if (!count) return null;
  return { option, count, pct: round2((count / q.n) * 100) };
}

/** Metrics the model may cite, and how to read them from the analysis. */
const METRICS: Record<string, { label: string; read: (a: ExamAnalysis, q?: number | null, o?: string | null) => number | null | undefined }> = {
  ortalama: { label: 'Sınıf ortalaması', read: (a) => a.classLevel.mean },
  medyan: { label: 'Medyan', read: (a) => a.classLevel.median },
  standartSapma: { label: 'Standart sapma', read: (a) => a.classLevel.standardDeviation },
  enYuksek: { label: 'En yüksek puan', read: (a) => a.classLevel.max },
  enDusuk: { label: 'En düşük puan', read: (a) => a.classLevel.min },
  gecmeOrani: { label: 'Geçme oranı (%)', read: (a) => a.classLevel.passingRate },
  katilimOrani: { label: 'Katılım oranı (%)', read: (a) => a.classLevel.participationRate },
  sinavaGiren: { label: 'Sınava giren öğrenci', read: (a) => a.classLevel.attended },
  soruDogruYuzdesi: { label: 'Sorunun doğru yüzdesi', read: (a, q) => a.questions.find((x) => x.question === q)?.correctPct },
  soruGuclugu: { label: 'Madde güçlük indeksi', read: (a, q) => a.questions.find((x) => x.question === q)?.difficulty },
  soruAyirtEdicilik: { label: 'Madde ayırt edicilik', read: (a, q) => a.questions.find((x) => x.question === q)?.discrimination },
  soruBosYuzdesi: { label: 'Sorunun boş yüzdesi', read: (a, q) => a.questions.find((x) => x.question === q)?.blankPct },
  soruEnCokSecilenYanlisSikYuzdesi: {
    label: 'Soruda en çok seçilen yanlış şıkkın yüzdesi',
    read: (a, q) => {
      const x = a.questions.find((y) => y.question === q);
      return x ? mostChosenWrong(x)?.pct ?? null : null;
    },
  },
  ciktiBasarisi: { label: 'Öğrenme çıktısı başarı yüzdesi', read: (a, _q, o) => a.outcomes.find((x) => x.code === o)?.achievementPct },
};

export const evaluationSchema = z.object({
  items: z.array(
    z.object({
      section: z.enum(EVALUATION_SECTIONS),
      text: z.string(),
      claims: z.array(
        z.object({
          metric: z.string(),
          question: z.number().int().nullable(),
          outcome: z.string().nullable(),
          value: z.number(),
        }),
      ),
    }),
  ),
});

/** Aggregate evidence sent to the model (and stored with the evaluation). */
export function buildEvidence(a: ExamAnalysis) {
  const agg = aggregateOnly(a);
  return {
    sinif: { ...agg.classLevel },
    sorular: agg.questions.map((q) => ({
      soru: q.question,
      tur: q.type,
      iptal: q.cancelled,
      dogruYuzdesi: q.correctPct,
      bosYuzdesi: q.blankPct,
      guclukIndeksi: q.difficulty,
      ayirtEdicilik: q.discrimination,
      not: q.discriminationNote ?? null,
      ortalamaPuan: q.avgEarned,
      maksimumPuan: q.maxPoints,
      enCokSecilenYanlisSik: (() => {
        const w = mostChosenWrong(q);
        return w ? { sik: w.option, ogrenci: w.count, yuzde: w.pct } : null;
      })(),
    })),
    ogrenmeCiktilari: agg.outcomes.map((o) => ({ kod: o.code, aciklama: o.description, basariYuzdesi: o.achievementPct, durum: o.statusLabel, ogrenciSayisi: o.students, kapsam: o.coverageLabel, kismiAnaliz: o.partial, esik: o.threshold })),
    analizKapsami: { analizEdilen: agg.coverage.analyzed, sinavaGiren: agg.coverage.attended, kismi: agg.coverage.partial },
    esikler: agg.thresholds,
    yontemler: agg.methods,
  };
}

const NUMBER_RE = /%?\s?(\d+(?:[.,]\d+)?)\s?%?/g;

/** Checks each claim and each number written in the text. */
export function verifyItem(a: ExamAnalysis, item: { text: string; claims: { metric: string; question?: number | null; outcome?: string | null; value: number }[] }) {
  const problems: string[] = [];
  const allowed: number[] = [];
  for (const c of item.claims) {
    const m = METRICS[c.metric];
    if (!m) {
      problems.push(`Bilinmeyen ölçüt: "${c.metric}".`);
      continue;
    }
    const actual = m.read(a, c.question ?? null, c.outcome ?? null);
    if (actual === null || actual === undefined) {
      problems.push(`${m.label}${c.question ? ` (soru ${c.question})` : ''}${c.outcome ? ` (${c.outcome})` : ''} için istatistik yok.`);
      continue;
    }
    if (Math.abs(actual - c.value) > 0.051 && Math.abs(actual * 100 - c.value) > 0.51) {
      problems.push(`${m.label}${c.question ? ` (soru ${c.question})` : ''}${c.outcome ? ` (${c.outcome})` : ''}: metinde ${c.value}, hesaplanan ${actual}.`);
    }
    allowed.push(c.value, actual, actual * 100);
    if (c.question) allowed.push(c.question);
  }
  // Numbers that are part of identifiers (question numbers, outcome codes like ÖÇ3) are allowed.
  for (const o of a.outcomes) for (const d of o.code.match(/\d+/g) ?? []) allowed.push(Number(d));
  const stripped = item.text.replace(/(?:soru|madde)\s*(\d+)/gi, (_m, n) => {
    allowed.push(Number(n));
    return '';
  });
  for (const m of stripped.matchAll(NUMBER_RE)) {
    const v = Number(m[1].replace(',', '.'));
    if (!allowed.some((x) => Math.abs(x - v) <= 0.051)) problems.push(`Metindeki ${m[1]} değeri doğrulanmış istatistiklerde yok.`);
  }
  return [...new Set(problems)];
}

export async function generateEvaluation(exam: ExamDocument, course: CourseDocument, user: UserDocument) {
  const analysis = await examStatistics(exam, course);
  if (analysis.classLevel.graded === 0) throw AppError.badRequest('Notlandırılmış öğrenci olmadan değerlendirme yapılamaz.');
  const evidence = buildEvidence(analysis);
  const small = analysis.classLevel.graded < analysis.thresholds.minStudentsForDiscrimination;
  const result = await runStructured({
    task: 'DEGERLENDIRME',
    system: [
      'Sen bir üniversite dersinin sınav sonuçlarını öğretim elemanı için değerlendiren bir yardımcısın. Türkçe, nesnel ve kısa yaz.',
      `Şu bölümlerin her biri için en az bir madde üret: ${EVALUATION_SECTIONS.map((s) => `${s} (${SECTION_LABELS[s]})`).join(', ')}.`,
      'YALNIZCA verilen istatistikleri kullan. Metinde kullandığın her sayıyı claims dizisinde ölçüt (metric) olarak belirt.',
      `Kullanılabilecek ölçütler: ${Object.entries(METRICS).map(([k, v]) => `${k} = ${v.label}`).join('; ')}. Soru ölçütlerinde question, çıktı ölçütlerinde outcome alanını doldur.`,
      'Bir soruda öğrencilerin büyük kısmı aynı yanlış şıkkı seçtiyse (enCokSecilenYanlisSik) sorunun ifadesinin veya o şıkkın incelenmesini önerebilirsin; bu yüzdeyi soruEnCokSecilenYanlisSikYuzdesi ölçütüyle belirt.',
      'Veri dışında neden-sonuç iddiası kurma; yorumları "verilere göre" biçiminde temkinli yaz. Öğrenci adı veya numarası kullanma.',
      small ? 'Öğrenci sayısı az olduğundan madde istatistiklerinin güvenilirliğinin sınırlı olduğunu belirt.' : '',
      UNTRUSTED_DATA_RULE,
    ].filter(Boolean).join('\n'),
    content: [{ type: 'text', text: asUntrustedData('sinav_istatistikleri', JSON.stringify(evidence)) }],
    schema: evaluationSchema,
    inputSummary: `${course.courseCode} ${examLabel(exam)}: toplu istatistikler (${analysis.classLevel.graded} öğrenci; kimlik bilgisi gönderilmedi)`,
    actor: user,
    course: course._id,
    exam: exam._id,
  });
  const items: IEvaluationItem[] = result.data.items.map((i) => {
    const problems = verifyItem(analysis, i);
    return { section: i.section, text: i.text.slice(0, 3000), claims: i.claims, verified: problems.length === 0, problems };
  });
  for (const s of EVALUATION_SECTIONS) {
    if (!items.some((i) => i.section === s)) items.push({ section: s, text: '', claims: [], verified: false, problems: ['Yapay zekâ bu bölüm için metin üretmedi.'] });
  }
  return AiEvaluation.create({
    exam: exam._id,
    course: course._id,
    aiRequest: result.requestId,
    provider: result.provider,
    model: result.model,
    generatedAt: new Date(),
    evidence: { ...evidence, testFixture: result.testFixture },
    items,
    createdBy: user._id,
  });
}

export async function listEvaluations(exam: ExamDocument) {
  return AiEvaluation.find({ exam: exam._id }).sort({ createdAt: -1 }).limit(20).lean();
}

/** The instructor's approved evaluation used in reports (latest decided one). */
export async function approvedEvaluation(examId: Types.ObjectId | string) {
  return AiEvaluation.findOne({ exam: examId, status: { $in: ['ONAYLANDI', 'DUZENLENDI', 'KENDI_DEGERLENDIRMESI'] } }).sort({ updatedAt: -1 }).lean();
}

type Texts = Partial<Record<EvaluationSection, string>>;
const cleanTexts = (t: Texts) => Object.fromEntries(EVALUATION_SECTIONS.filter((s) => t[s]?.trim()).map((s) => [s, t[s]!.trim().slice(0, 5000)])) as Texts;

export async function decideEvaluation(
  exam: ExamDocument,
  course: CourseDocument,
  user: UserDocument,
  id: string,
  d: { action: 'KABUL' | 'DUZENLE' | 'RED'; texts?: Texts; note?: string },
) {
  const ev = await AiEvaluation.findOne({ _id: id, exam: exam._id });
  if (!ev) throw AppError.notFound('Değerlendirme bulunamadı.');
  if (ev.status !== 'BEKLIYOR') throw AppError.conflict('Bu değerlendirme zaten karara bağlanmış.');
  if (d.action === 'KABUL') {
    const bad = ev.items.filter((i) => i.text && !i.verified);
    if (bad.length) throw AppError.badRequest('Doğrulanamayan ifadeler var. Bu maddeleri "Düzenle" ile düzeltin veya kaldırın.');
    ev.finalText = Object.fromEntries(EVALUATION_SECTIONS.map((s) => [s, ev.items.filter((i) => i.section === s && i.text).map((i) => i.text).join('\n')]).filter(([, t]) => t));
    ev.status = 'ONAYLANDI';
  } else if (d.action === 'DUZENLE') {
    const texts = cleanTexts(d.texts ?? {});
    if (!Object.keys(texts).length) throw AppError.badRequest('Düzenlenmiş metin boş olamaz.');
    ev.finalText = texts;
    ev.status = 'DUZENLENDI';
  } else {
    ev.status = 'REDDEDILDI';
  }
  ev.markModified('finalText');
  ev.decisions.push({ action: ev.status, by: user._id, byName: displayName(user), at: new Date(), note: d.note });
  await ev.save();
  await audit(user, {
    action: 'AI_EVALUATION_DECIDED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examLabel(exam)}: yapay zekâ değerlendirmesi ${{ ONAYLANDI: 'kabul edildi', DUZENLENDI: 'düzenlenerek kabul edildi', REDDEDILDI: 'reddedildi' }[ev.status as 'ONAYLANDI']}.`,
  });
  return ev;
}

/** "Kendi Değerlendirmemi Yaz" — works without AI. */
export async function writeOwnEvaluation(exam: ExamDocument, course: CourseDocument, user: UserDocument, texts: Texts) {
  const clean = cleanTexts(texts);
  if (!Object.keys(clean).length) throw AppError.badRequest('En az bir bölüm için değerlendirme yazın.');
  const analysis = await examStatistics(exam, course);
  const ev = await AiEvaluation.create({
    exam: exam._id,
    course: course._id,
    evidence: buildEvidence(analysis),
    items: [],
    status: 'KENDI_DEGERLENDIRMESI',
    finalText: clean,
    decisions: [{ action: 'KENDI_DEGERLENDIRMESI', by: user._id, byName: displayName(user), at: new Date() }],
    createdBy: user._id,
  });
  await audit(user, {
    action: 'AI_EVALUATION_DECIDED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examLabel(exam)}: öğretim elemanı kendi değerlendirmesini kaydetti.`,
  });
  return ev;
}
