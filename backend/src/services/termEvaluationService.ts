import type { Types } from 'mongoose';
import { Course, type CourseDocument } from '../models/Course';
import { Exam } from '../models/Exam';
import {
  TermEvaluation,
  type IPolicySnapshot,
  type ITermComponentResult,
  type ITermStudentResult,
} from '../models/Governance';
import type { UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { EXAM_TYPE_LABELS, REPEATABLE_EXAM_TYPES, type ExamType } from '../utils/constants';
import { round2 } from '../utils/text';
import { audit } from './auditService';
import { resolvePolicy, type ResolvedPolicy } from './policyService';

/**
 * Term-end (dönem sonu) evaluation of a course offering, computed from the
 * COMPLETED exams and the applicable versioned policy:
 *  - component score = exam score as a percentage of the exam's maximum;
 *    repeatable components (Ödev 1, Ödev 2 …) are averaged, a missing one counts 0;
 *  - with "Bütünleme finalin yerine geçer" a student's Bütünleme result replaces
 *    the Final component;
 *  - the weighted sum gives the term score, the letter comes from the policy;
 *  - a Final/Bütünleme below the minimum gives the lowest letter.
 * Finalized results are stored as a snapshot and are never recalculated silently.
 */

interface ExamLite {
  _id: Types.ObjectId;
  examType: ExamType;
  sequence: number;
  status: string;
  maxScore: number | null;
  updatedAt: Date;
  studentResults: { studentNumber: string; fullName: string; attended: boolean; finalScore: number | null }[];
}

export interface TermEvaluationPreview {
  ready: boolean;
  /** True while a planned component (e.g. the final) has no completed exam. */
  preliminary: boolean;
  statusLabel: string;
  issues: string[];
  policy: ResolvedPolicy;
  results: ITermStudentResult[];
  letterDistribution: { letter: string; count: number }[];
  examVersions: { exam: Types.ObjectId; updatedAt: Date }[];
}

const pct = (score: number | null, max: number | null) =>
  score === null || !max ? null : round2((score / max) * 100);

export function letterFor(score: number, letterGrades: { letter: string; minScore: number; coefficient: number }[]) {
  const sorted = [...letterGrades].sort((a, b) => b.minScore - a.minScore);
  return sorted.find((l) => score >= l.minScore) ?? sorted[sorted.length - 1];
}

export async function computeTermEvaluation(course: CourseDocument): Promise<TermEvaluationPreview> {
  const policy = await resolvePolicy(course);
  const exams = (await Exam.find({ course: course._id })
    .select('examType sequence status maxScore updatedAt studentResults.studentNumber studentResults.fullName studentResults.attended studentResults.finalScore')
    .lean()) as unknown as ExamLite[];
  const completed = exams.filter((e) => e.status === 'COMPLETED');
  const issues: string[] = [];

  for (const e of exams.filter((x) => x.status !== 'COMPLETED')) {
    issues.push(`${EXAM_TYPE_LABELS[e.examType]}${REPEATABLE_EXAM_TYPES.includes(e.examType) ? ` ${e.sequence}` : ''} henüz tamamlanmadı; hesaba katılmadı.`);
  }
  for (const c of policy.components) {
    if (!completed.some((e) => e.examType === c.examType)) {
      issues.push(`Değerlendirme planındaki ${EXAM_TYPE_LABELS[c.examType]} (%${c.weight}) için tamamlanmış sınav yok.`);
    }
  }
  const makeup = completed.find((e) => e.examType === 'MAKEUP');

  // Students: union of every exam's class list, by student number.
  const students = new Map<string, string>();
  for (const e of exams) for (const s of e.studentResults) if (!students.has(s.studentNumber)) students.set(s.studentNumber, s.fullName);

  const finalLowest = [...policy.letterGrades].sort((a, b) => a.minScore - b.minScore)[0];
  const results: ITermStudentResult[] = [];

  for (const [studentNumber, fullName] of [...students.entries()].sort()) {
    const notes: string[] = [];
    const components: ITermComponentResult[] = policy.components.map((c) => {
      const ofType = completed.filter((e) => e.examType === c.examType).sort((a, b) => a.sequence - b.sequence);
      const scores = ofType.map((e) => {
        const r = e.studentResults.find((s) => s.studentNumber === studentNumber);
        return r && r.attended ? pct(r.finalScore, e.maxScore) : null;
      });
      let score: number | null;
      let note: string | undefined;
      if (ofType.length === 0) {
        score = null;
      } else if (REPEATABLE_EXAM_TYPES.includes(c.examType)) {
        score = round2(scores.reduce<number>((s, x) => s + (x ?? 0), 0) / scores.length);
        if (scores.some((x) => x === null)) note = 'Katılmadığı değerlendirme 0 sayıldı';
      } else {
        score = scores[0];
      }
      if (c.examType === 'FINAL' && policy.makeupReplacesFinal && makeup) {
        const m = makeup.studentResults.find((s) => s.studentNumber === studentNumber);
        if (m && m.attended && m.finalScore !== null) {
          score = pct(m.finalScore, makeup.maxScore);
          note = 'Bütünleme notu finalin yerine kullanıldı';
        }
      }
      if (score === null && ofType.length > 0) note = note ?? 'Sınava girmedi';
      return { examType: c.examType, weight: c.weight, score, examIds: ofType.map((e) => e._id), ...(note && { note }) };
    });

    for (const c of components) if (c.note) notes.push(`${EXAM_TYPE_LABELS[c.examType]}: ${c.note}`);
    const termScore = round2(components.reduce((s, c) => s + ((c.score ?? 0) * c.weight) / 100, 0));
    const finalComponent = components.find((c) => c.examType === 'FINAL');
    const failsFinalMinimum =
      policy.minFinalScore !== null && !!finalComponent && (finalComponent.score ?? 0) < policy.minFinalScore;

    const grade = failsFinalMinimum ? finalLowest : letterFor(termScore, policy.letterGrades);
    if (failsFinalMinimum) notes.push(`Final/Bütünleme notu alt sınırın (${policy.minFinalScore}) altında`);
    results.push({
      studentNumber,
      fullName,
      components,
      termScore,
      letter: grade.letter,
      coefficient: grade.coefficient,
      passed: !failsFinalMinimum && termScore >= policy.passingScore,
      notes,
    });
  }

  const letterDistribution = policy.letterGrades.map((l) => ({ letter: l.letter, count: results.filter((r) => r.letter === l.letter).length }));
  const missingComponents = issues.filter((i) => i.includes('için tamamlanmış sınav yok')).length;
  return {
    ready: missingComponents === 0 && results.length > 0,
    // Values computed while a planned component (e.g. the final) has no completed exam are only a
    // preliminary evaluation: the missing component counts 0, so they must not be read as term grades.
    preliminary: missingComponents > 0,
    statusLabel: missingComponents > 0 ? 'Ön değerlendirme — kesinleşmedi (eksik bileşen var)' : 'Önizleme',
    issues,
    policy,
    results,
    letterDistribution,
    examVersions: completed.map((e) => ({ exam: e._id, updatedAt: e.updatedAt })),
  };
}

function snapshotOf(policy: ResolvedPolicy): IPolicySnapshot {
  return {
    kurumPolicy: policy.kurum.id,
    kurumVersion: policy.kurum.version,
    dersPolicy: policy.ders?.id ?? null,
    dersVersion: policy.ders?.version ?? null,
    components: policy.components,
    makeupReplacesFinal: policy.makeupReplacesFinal,
    passingScore: policy.passingScore,
    minFinalScore: policy.minFinalScore,
    letterGrades: policy.letterGrades,
  };
}

/** Finalized snapshot (if any) together with a live preview and whether the exams changed since. */
export async function getTermEvaluation(course: CourseDocument) {
  const [finalized, preview] = await Promise.all([
    TermEvaluation.findOne({ offering: course._id }).populate('finalizedBy', 'name surname').lean(),
    computeTermEvaluation(course),
  ]);
  let stale = false;
  if (finalized) {
    const before = new Map((finalized.examVersions as { exam: Types.ObjectId; updatedAt: Date }[]).map((v) => [v.exam.toString(), new Date(v.updatedAt).getTime()]));
    stale =
      before.size !== preview.examVersions.length ||
      preview.examVersions.some((v) => before.get(v.exam.toString()) !== new Date(v.updatedAt).getTime());
  }
  return { finalized, preview, stale };
}

/**
 * Stores the term-end results. Replacing an existing snapshot is an explicit
 * act that needs a reason and is audited.
 */
export async function finalizeTermEvaluation(actor: UserDocument, course: CourseDocument, reason?: string) {
  const preview = await computeTermEvaluation(course);
  if (!preview.ready) {
    throw AppError.badRequest('Dönem sonu notları kesinleştirilemez: ' + preview.issues.filter((i) => i.includes('tamamlanmış sınav yok')).join(' '));
  }
  const existing = await TermEvaluation.findOne({ offering: course._id });
  if (existing && (!reason || reason.trim().length < 3)) {
    throw AppError.badRequest('Kesinleşmiş sonuçları yeniden hesaplamak için gerekçe yazmalısınız.');
  }
  const data = {
    offering: course._id,
    status: 'KESINLESTI' as const,
    policy: snapshotOf(preview.policy),
    results: preview.results,
    examVersions: preview.examVersions,
    finalizedBy: actor._id,
    finalizedAt: new Date(),
    origin: 'OGRETIM_ELEMANI' as const,
  };
  const saved = existing ? await existing.set(data).save() : await TermEvaluation.create(data);
  await audit(actor, {
    action: 'TERM_EVALUATION_FINALIZED',
    entityType: 'TermEvaluation',
    entityId: saved._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} dönem sonu notları ${existing ? 'yeniden hesaplanıp ' : ''}kesinleştirildi (${preview.results.length} öğrenci).`,
    before: existing ? { finalizedAt: existing.finalizedAt, policy: existing.policy } : undefined,
    after: { policy: data.policy },
    reason,
  });
  return saved;
}

/** Called when a term is archived: offerings without a snapshot get one, so the archive no longer depends on current rules. */
export async function snapshotTermEvaluations(termId: Types.ObjectId, actor: UserDocument) {
  const offerings = await Course.find({ term: termId });
  let finalized = 0;
  for (const course of offerings) {
    if (await TermEvaluation.exists({ offering: course._id })) continue;
    const preview = await computeTermEvaluation(course);
    if (preview.results.length === 0) continue;
    await TermEvaluation.create({
      offering: course._id,
      status: 'KESINLESTI',
      policy: snapshotOf(preview.policy),
      results: preview.results,
      examVersions: preview.examVersions,
      finalizedBy: actor._id,
      finalizedAt: new Date(),
      origin: 'DONEM_ARSIVI',
    });
    finalized++;
  }
  return { offerings: offerings.length, finalized };
}
