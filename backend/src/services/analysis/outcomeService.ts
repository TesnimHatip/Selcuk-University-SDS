import type { Types } from 'mongoose';
import { z } from 'zod';
import type { CourseDocument } from '../../models/Course';
import type { ExamDocument } from '../../models/Exam';
import { LearningOutcomeRevision, OutcomeMappingSuggestion, type IAllocation } from '../../models/Phase4';
import type { UserDocument } from '../../models/User';
import { AppError } from '../../utils/AppError';
import { audit, displayName } from '../auditService';
import { totalQuestionCount } from '../exams/grading';
import { examLabel } from '../exams/examService';
import { resolvePolicy } from '../policyService';
import { getSettings } from '../settingsService';
import { anonymize, asUntrustedData, runStructured, UNTRUSTED_DATA_RULE } from '../ai/aiService';
import { buildExamAnalysis, type AnalysisOptions } from './analysisService';

const EPS = 0.001;

/** Analysis options for an exam: passing score and letter grades from the course's policy, thresholds from settings/exam. */
export async function analysisOptionsFor(exam: ExamDocument, course: CourseDocument): Promise<AnalysisOptions> {
  const [policy, settings] = await Promise.all([resolvePolicy(course), getSettings()]);
  const a = settings.analysis ?? { outcomeThreshold: 60, minStudentsForOutcome: 5, minStudentsForDiscrimination: 20 };
  return {
    passingScore: policy.passingScore,
    letterGrades: policy.letterGrades,
    outcomeThreshold: exam.outcomeThreshold ?? a.outcomeThreshold,
    minStudentsForOutcome: a.minStudentsForOutcome,
    minStudentsForDiscrimination: a.minStudentsForDiscrimination,
  };
}

export async function examStatistics(exam: ExamDocument, course: CourseDocument) {
  return buildExamAnalysis(exam, await analysisOptionsFor(exam, course));
}

/** Validates allocations; returns Turkish problems (empty = valid). */
export function allocationProblems(exam: ExamDocument, allocations: IAllocation[]) {
  const problems: string[] = [];
  const codes = new Set(exam.learningOutcomes.map((o) => o.code));
  const total = totalQuestionCount(exam);
  const byQ = new Map<number, IAllocation[]>();
  for (const a of allocations) {
    if (!Number.isInteger(a.question) || a.question < 1 || a.question > total) problems.push(`Sınavda ${a.question} numaralı soru yok.`);
    if (!codes.has(a.outcome)) problems.push(`"${a.outcome}" kodlu öğrenme çıktısı tanımlı değil.`);
    if (!(a.weight > 0 && a.weight <= 1)) problems.push(`Soru ${a.question} – ${a.outcome}: pay 0'dan büyük ve en fazla 1 olmalıdır.`);
    byQ.set(a.question, [...(byQ.get(a.question) ?? []), a]);
  }
  for (const [q, rows] of byQ) {
    const sum = rows.reduce((s, r) => s + r.weight, 0);
    if (Math.abs(sum - 1) > EPS) problems.push(`Soru ${q}: çıktı paylarının toplamı 1 olmalıdır (şu an ${Math.round(sum * 1000) / 1000}). Aynı puan iki kez sayılamaz.`);
    if (rows.filter((r) => r.relation === 'BIRINCIL').length !== 1) problems.push(`Soru ${q}: tam olarak bir birincil öğrenme çıktısı seçilmelidir.`);
    if (new Set(rows.map((r) => r.outcome)).size !== rows.length) problems.push(`Soru ${q}: aynı çıktı birden fazla kez eşleştirilmiş.`);
  }
  return [...new Set(problems)];
}

async function recordRevision(exam: ExamDocument, user: UserDocument, source: 'MANUEL' | 'AI_ONAYLI', suggestion?: Types.ObjectId) {
  const last = await LearningOutcomeRevision.findOne({ exam: exam._id }).sort({ version: -1 }).select('version').lean();
  return LearningOutcomeRevision.create({
    exam: exam._id,
    version: (last?.version ?? 0) + 1,
    outcomes: exam.learningOutcomes.map((o) => ({ code: o.code, description: o.description })),
    allocations: exam.outcomeAllocations.map((a) => ({ question: a.question, outcome: a.outcome, relation: a.relation, weight: a.weight })),
    source,
    suggestion: suggestion ?? null,
    createdBy: user._id,
    createdByName: displayName(user),
  });
}

/**
 * After the outcome list was saved (step 5): drops allocations to removed
 * outcomes/questions and re-splits questions whose shares no longer sum to 1.
 */
export async function afterOutcomesSaved(exam: ExamDocument, user: UserDocument) {
  const listed = new Set(exam.learningOutcomes.flatMap((o) => o.questions.map((q) => `${q}|${o.code}`)));
  let allocations = exam.outcomeAllocations.filter((a) => listed.has(`${a.question}|${a.outcome}`)).map((a) => ({ ...a }));
  const byQ = new Map<number, string[]>();
  for (const o of exam.learningOutcomes) for (const q of o.questions) byQ.set(q, [...(byQ.get(q) ?? []), o.code]);
  if (allocations.length) {
    for (const [q, codes] of byQ) {
      const rows = allocations.filter((a) => a.question === q);
      const ok = rows.length === codes.length && Math.abs(rows.reduce((s, r) => s + r.weight, 0) - 1) <= EPS && rows.filter((r) => r.relation === 'BIRINCIL').length === 1;
      if (!ok) {
        allocations = allocations.filter((a) => a.question !== q);
        allocations.push(...codes.map((c, i) => ({ question: q, outcome: c, relation: (i === 0 ? 'BIRINCIL' : 'IKINCIL') as IAllocation['relation'], weight: 1 / codes.length })));
      }
    }
  }
  exam.outcomeAllocations = allocations;
  exam.updatedBy = user._id;
  await exam.save();
  await recordRevision(exam, user, 'MANUEL');
}

/** Saves the question–outcome shares ("Öğrenme Çıktısı Eşleştirme"). */
export async function saveAllocations(
  exam: ExamDocument,
  course: CourseDocument,
  user: UserDocument,
  allocations: IAllocation[],
  opts: { source?: 'MANUEL' | 'AI_ONAYLI'; suggestion?: Types.ObjectId; outcomeThreshold?: number | null } = {},
) {
  if (exam.learningOutcomes.length === 0) throw AppError.badRequest('Önce öğrenme çıktılarını tanımlayın.');
  const clean = allocations.map((a) => ({ question: a.question, outcome: a.outcome, relation: a.relation, weight: Math.round(a.weight * 10000) / 10000 }));
  const problems = allocationProblems(exam, clean);
  if (problems.length) throw AppError.badRequest(problems[0], problems.map((message) => ({ field: 'allocations', message })));
  exam.outcomeAllocations = clean;
  // Keep the step-5 question lists consistent with the shares.
  for (const o of exam.learningOutcomes) o.questions = [...new Set(clean.filter((a) => a.outcome === o.code).map((a) => a.question))].sort((a, b) => a - b);
  exam.markModified('learningOutcomes');
  if (opts.outcomeThreshold !== undefined) exam.outcomeThreshold = opts.outcomeThreshold;
  exam.updatedBy = user._id;
  await exam.save();
  const rev = await recordRevision(exam, user, opts.source ?? 'MANUEL', opts.suggestion);
  await audit(user, {
    action: 'OUTCOME_MAPPING_SAVED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examLabel(exam)}: soru–öğrenme çıktısı eşleştirmesi sürüm ${rev.version} kaydedildi (${clean.length} bağlantı${opts.source === 'AI_ONAYLI' ? ', yapay zekâ önerisinden onaylandı' : ''}).`,
  });
  return { exam, version: rev.version };
}

export async function listRevisions(exam: ExamDocument) {
  return LearningOutcomeRevision.find({ exam: exam._id }).sort({ version: -1 }).limit(50).lean();
}

// ------------------------------------------------------------------ AI suggestion

export const mappingSchema = z.object({
  mappings: z.array(
    z.object({
      question: z.number().int(),
      outcome: z.string(),
      relation: z.enum(['BIRINCIL', 'IKINCIL']),
      weight: z.number(),
      justification: z.string(),
      uncertain: z.boolean(),
    }),
  ),
});

export async function suggestMapping(exam: ExamDocument, course: CourseDocument, user: UserDocument) {
  if (exam.learningOutcomes.length === 0) throw AppError.badRequest('Önce öğrenme çıktılarını tanımlayın.');
  const total = totalQuestionCount(exam);
  if (!total) throw AppError.badRequest('Sınavda soru tanımlı değil.');
  const texts = new Map(exam.questions.map((q) => [q.question, q.text]));
  for (const q of exam.openQuestions) if (q.text && !texts.has(q.question)) texts.set(q.question, q.text);
  if (texts.size === 0) throw AppError.badRequest('Yapay zekâ eşleştirmesi için soru metinleri gerekir. Soru belgesini okutup onaylayın.');
  const questionsText = Array.from({ length: total }, (_, i) => `Soru ${i + 1}: ${texts.get(i + 1) ?? '(metin yok)'}`).join('\n');
  const outcomesText = exam.learningOutcomes.map((o) => `${o.code}: ${o.description}`).join('\n');
  const result = await runStructured({
    task: 'OC_ESLESTIRME',
    system: [
      'Sen bir üniversite dersinde sınav sorularını dersin öğrenme çıktılarıyla eşleştiren bir yardımcısın.',
      'Her soru için en uygun bir BIRINCIL çıktıyı ve gerekiyorsa IKINCIL çıktıları öner. Bir sorunun payları (weight) toplamı tam 1 olmalıdır.',
      'Yalnızca verilen çıktı kodlarını kullan; yeni çıktı uydurma. Emin olmadığın eşleştirmeyi uncertain=true işaretle ve gerekçeyi kısa yaz.',
      UNTRUSTED_DATA_RULE,
    ].join('\n'),
    content: [
      { type: 'text', text: asUntrustedData('ogrenme_ciktilari', outcomesText) },
      { type: 'text', text: asUntrustedData('sorular', anonymize(questionsText, [displayName(user)])) },
    ],
    schema: mappingSchema,
    inputSummary: `${course.courseCode}: ${total} soru, ${exam.learningOutcomes.length} öğrenme çıktısı (öğrenci verisi gönderilmedi)`,
    actor: user,
    course: course._id,
    exam: exam._id,
  });
  const codes = new Set(exam.learningOutcomes.map((o) => o.code));
  const suggestions = result.data.mappings.map((m) => {
    const problem = m.question < 1 || m.question > total ? 'Sınavda böyle bir soru yok.' : !codes.has(m.outcome) ? 'Tanımlı olmayan çıktı kodu.' : !(m.weight > 0 && m.weight <= 1) ? 'Geçersiz pay.' : undefined;
    return { ...m, justification: m.justification.slice(0, 500), valid: !problem, ...(problem && { problem }) };
  });
  // Per-question checks (shares sum to 1, one primary).
  const valid = suggestions.filter((s) => s.valid);
  for (const p of allocationProblems(exam, valid.map((v) => ({ question: v.question, outcome: v.outcome, relation: v.relation, weight: v.weight })))) {
    const q = Number(/Soru (\d+)/.exec(p)?.[1]);
    for (const s of suggestions) if (s.question === q && s.valid) Object.assign(s, { valid: false, problem: p });
  }
  return OutcomeMappingSuggestion.create({ exam: exam._id, aiRequest: result.requestId, provider: result.provider, model: result.model, suggestions, createdBy: user._id });
}

export async function listSuggestions(exam: ExamDocument) {
  return OutcomeMappingSuggestion.find({ exam: exam._id }).sort({ createdAt: -1 }).limit(10).lean();
}

/** "Kabul Et" (with possible edits / deletions) or "Reddet". */
export async function decideSuggestion(
  exam: ExamDocument,
  course: CourseDocument,
  user: UserDocument,
  id: string,
  decision: { action: 'KABUL' | 'RED'; allocations?: IAllocation[]; note?: string },
) {
  const s = await OutcomeMappingSuggestion.findOne({ _id: id, exam: exam._id });
  if (!s) throw AppError.notFound('Öneri bulunamadı.');
  if (s.status !== 'BEKLIYOR') throw AppError.conflict('Bu öneri zaten karara bağlanmış.');
  let version: number | null = null;
  if (decision.action === 'KABUL') {
    if (!decision.allocations?.length) throw AppError.badRequest('Kabul edilecek eşleştirme yok.');
    const original = JSON.stringify(s.suggestions.filter((x) => x.valid).map((x) => [x.question, x.outcome, x.relation, x.weight]));
    const edited = JSON.stringify(decision.allocations.map((x) => [x.question, x.outcome, x.relation, x.weight]));
    ({ version } = await saveAllocations(exam, course, user, decision.allocations, { source: 'AI_ONAYLI', suggestion: s._id }));
    s.status = original === edited ? 'ONAYLANDI' : 'DUZENLENDI';
  } else {
    s.status = 'REDDEDILDI';
  }
  s.decisions.push({ action: s.status, by: user._id, byName: displayName(user), at: new Date(), note: decision.note });
  await s.save();
  await audit(user, {
    action: 'OUTCOME_SUGGESTION_DECIDED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examLabel(exam)}: yapay zekâ çıktı eşleştirme önerisi ${s.status === 'REDDEDILDI' ? 'reddedildi' : s.status === 'DUZENLENDI' ? 'düzenlenerek kabul edildi' : 'kabul edildi'}.`,
  });
  return { suggestion: s, version };
}
