import { Types } from 'mongoose';
import { CourseDefinitionVersion } from '../models/Bologna';
import { Course, type CourseDocument } from '../models/Course';
import { CourseInstructor } from '../models/CourseInstructor';
import { Exam } from '../models/Exam';
import { TermEvaluation } from '../models/Governance';
import { AnswerKeyVersion } from '../models/History';
import { AcademicTerm, termLabel } from '../models/Organization';
import { ImprovementAction, LearningOutcomeRevision, ReportArchive, type ActionStatus } from '../models/Phase4';
import type { UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { EXAM_STATUS, EXAM_TYPE_LABELS } from '../utils/constants';
import { round2 } from '../utils/text';
import { audit, displayName } from './auditService';
import { getAssignment } from './courseAccessService';
import { examLabel } from './exams/examService';
import { resolvePolicy } from './policyService';
import { ReportSubmission, SUBMISSION_STATUS_LABELS } from '../models/ReportSubmission';
import { isHeadOf, visibleDepartmentIds } from './scopeService';
import { getTermEvaluation } from './termEvaluationService';
import { offeringOutcomes } from './reports/reportModel';

/**
 * Arşiv, Dönem Karşılaştırması and Sürekli İyileştirme (MÜDEK).
 * Historical values always come from stored snapshots (finalized term
 * evaluations, answer-key versions, Bologna versions); changing current rules
 * never rewrites them.
 */

async function loadCourse(id: string) {
  if (!Types.ObjectId.isValid(id)) throw AppError.badRequest('Geçersiz ders kimliği.');
  const course = await Course.findById(id);
  if (!course) throw AppError.notFound('Ders bulunamadı.');
  return course;
}

/**
 * Live academic data (results, comparisons, improvement records) belongs to the course team. The
 * department head and Dekanlık work with the reports the instructor sent, never with this data.
 */
export async function assertAcademicAccess(user: UserDocument, course: CourseDocument, manage = false) {
  const a = await getAssignment(user._id, course._id);
  if (a && (!manage || a.assignmentRole === 'SORUMLU')) return 'STAFF' as const;
  throw AppError.forbidden(
    manage ? 'Bu işlem yalnızca dersin sorumlu öğretim elemanı tarafından yapılabilir.' : 'Ders sonuçları yalnızca dersin öğretim elemanlarına açıktır. Bölüm Başkanlığı, gönderilen raporları görür.',
    'COURSE_ACCESS_DENIED',
  );
}

/** Course team, or the head of the course's department (administrative record without results). */
async function archiveAccess(user: UserDocument, course: CourseDocument): Promise<'STAFF' | 'HEAD'> {
  if (await getAssignment(user._id, course._id)) return 'STAFF';
  if (course.department && (await isHeadOf(user._id, course.department))) return 'HEAD';
  throw AppError.forbidden('Bu dersin arşiv kaydına erişim yetkiniz bulunmuyor.', 'COURSE_ACCESS_DENIED');
}

/** All offerings of the same course (same Bologna definition, else same code), oldest first. */
async function siblings(course: CourseDocument) {
  const filter = course.courseDefinition ? { courseDefinition: course.courseDefinition } : { courseCode: course.courseCode };
  const list = await Course.find(filter).populate<{ term: { _id: Types.ObjectId; academicYear: string; season: 'GUZ' | 'BAHAR'; order: number; status: string } | null }>('term', 'academicYear season order status');
  return list.sort((a, b) => (a.term?.order ?? 0) - (b.term?.order ?? 0) || a.academicYear.localeCompare(b.academicYear));
}

// ------------------------------------------------------------------ term comparison

interface ComparisonRow {
  courseId: Types.ObjectId;
  term: string;
  termStatus: string | null;
  definitionVersion: number | null;
  finalized: boolean;
  preliminary: boolean;
  policy: { components: { examType: keyof typeof EXAM_TYPE_LABELS; weight: number }[]; passingScore: number; makeupReplacesFinal: boolean; kurumVersion: number | null };
  students: number;
  mean: number | null;
  passingRate: number | null;
  examMeans: { exam: string; meanPct: number | null }[];
  outcomes: { code: string; description: string; achievementPct: number | null; exams: string[]; students: number; partial?: boolean }[];
  improvements: unknown[];
  notes?: string[];
  outcomeComparability?: { code: string; comparable: boolean; note?: string }[];
}

export async function termComparison(user: UserDocument, courseId: string) {
  const course = await loadCourse(courseId);
  await assertAcademicAccess(user, course);
  const offerings = await siblings(course);
  const base = offerings.find((o) => o._id.equals(course._id))!;
  const rows: ComparisonRow[] = [];
  for (const o of offerings) {
    const c = await Course.findById(o._id);
    if (!c) continue;
    const { finalized, preview } = await getTermEvaluation(c);
    // Another instructor's offering of the same course appears only once its term results are final.
    if (!c._id.equals(course._id) && !finalized && !(await getAssignment(user._id, c._id))) continue;
    const policy = finalized ? (finalized.policy as unknown as Awaited<ReturnType<typeof resolvePolicy>>) : preview.policy;
    const res = (finalized?.results ?? preview.results).filter((r) => r.termScore !== null);
    const outcomes = await offeringOutcomes(c);
    const exams = await Exam.find({ course: c._id, status: EXAM_STATUS.COMPLETED }).select('examType sequence title maxScore studentResults.attended studentResults.finalScore').lean();
    const examMeans = exams.map((e) => {
      const s = e.studentResults.filter((x) => x.attended && x.finalScore !== null).map((x) => x.finalScore as number);
      return { exam: examLabel(e as never), meanPct: s.length && e.maxScore ? round2((s.reduce((a, b) => a + b, 0) / s.length / e.maxScore) * 100) : null };
    });
    const improvements = await ImprovementAction.find({ $or: [{ sourceOffering: c._id }, { targetTerm: o.term?._id ?? null, ...(course.courseDefinition ? { courseDefinition: course.courseDefinition } : { courseCode: course.courseCode }) }] }).lean();
    rows.push({
      courseId: c._id,
      term: o.term ? termLabel(o.term) : c.academicYear,
      termStatus: o.term?.status ?? null,
      definitionVersion: c.definitionVersion,
      finalized: !!finalized,
      preliminary: !finalized && preview.preliminary,
      policy: { components: policy.components, passingScore: policy.passingScore, makeupReplacesFinal: policy.makeupReplacesFinal, kurumVersion: (policy as { kurum?: { version: number } | null }).kurum?.version ?? (policy as { kurumVersion?: number }).kurumVersion ?? null },
      students: res.length,
      mean: res.length ? round2(res.reduce((s, r) => s + (r.termScore as number), 0) / res.length) : null,
      passingRate: res.length ? round2((res.filter((r) => r.passed).length / res.length) * 100) : null,
      examMeans,
      outcomes: outcomes.outcomes,
      improvements: improvements.map((i) => ({ id: i._id, outcomeCode: i.outcomeCode, issue: i.issue, status: i.status, followUp: i.followUp ?? null })),
    });
  }
  const ref = rows.find((r) => r.courseId.equals(base._id))!;
  const policyKey = (p: ComparisonRow['policy']) => JSON.stringify({ c: p.components.map((x) => [x.examType, x.weight]).sort(), p: p.passingScore, m: p.makeupReplacesFinal });
  for (const r of rows) {
    const notes: string[] = [];
    if (r === ref) notes.push('Karşılaştırma için seçilen dönem.');
    if (policyKey(r.policy) !== policyKey(ref.policy)) {
      notes.push(`Değerlendirme kuralı farklı (${r.policy.components.map((x) => `${EXAM_TYPE_LABELS[x.examType]} %${x.weight}`).join(', ')}; geçme ${r.policy.passingScore}). Dönem notları doğrudan karşılaştırılamaz.`);
    }
    if (r.definitionVersion !== ref.definitionVersion) notes.push(`Bologna ders tanımı sürümü farklı (v${r.definitionVersion ?? '—'} / v${ref.definitionVersion ?? '—'}); öğrenme çıktıları değişmiş olabilir.`);
    if (!r.finalized) notes.push(r.preliminary ? 'Ön değerlendirme: planlanan bileşenlerden en az biri (ör. final) henüz yok; değerler kesin değildir.' : 'Dönem sonu notları kesinleşmemiş (önizleme).');
    if (r.outcomes.some((o) => o.partial)) notes.push('Bazı öğrenme çıktısı değerleri kısmi analizdir (kitapçık eşleştirmesi eksik).');
    const outcomeNotes = r.outcomes.map((o) => {
      const refO = ref.outcomes.find((x) => x.code === o.code);
      return { code: o.code, comparable: !!refO && refO.description.trim() === o.description.trim(), note: !refO ? 'Seçilen dönemde bu çıktı ölçülmedi.' : refO.description.trim() !== o.description.trim() ? 'Çıktı tanımı farklı; karşılaştırılamaz.' : undefined };
    });
    Object.assign(r, { notes, outcomeComparability: outcomeNotes });
  }
  return { course: { id: course._id, code: course.courseCode, name: course.courseName }, rows };
}

// ------------------------------------------------------------------ continuous improvement

export interface ImprovementInput {
  courseId: string;
  outcomeCode?: string;
  issue: string;
  evidence: { text: string; metric?: string; value?: number | null };
  plannedAction: string;
  responsible: string;
  targetTermId?: string | null;
}

export async function listImprovements(user: UserDocument, q: { courseId?: string; departmentId?: string; status?: ActionStatus }) {
  const filter: Record<string, unknown> = {};
  if (q.courseId) {
    const course = await loadCourse(q.courseId);
    await assertAcademicAccess(user, course);
    Object.assign(filter, course.courseDefinition ? { courseDefinition: course.courseDefinition } : { courseCode: course.courseCode });
  } else {
    // Records of the courses the person is (actively) assigned to; a department filter only narrows them.
    const assigned = await CourseInstructor.find({ instructor: user._id, status: { $ne: 'KALDIRILDI' } }).select('course').lean();
    const courses = await Course.find({ _id: { $in: assigned.map((a) => a.course) } }).select('courseDefinition courseCode').lean();
    filter.$or = [
      { courseDefinition: { $in: courses.map((c) => c.courseDefinition).filter(Boolean) } },
      { courseCode: { $in: courses.map((c) => c.courseCode) } },
    ];
    if (q.departmentId) filter.department = new Types.ObjectId(q.departmentId);
  }
  if (q.status) filter.status = q.status;
  return ImprovementAction.find(filter)
    .populate('sourceTerm targetTerm', 'academicYear season')
    .sort({ createdAt: -1 })
    .limit(500)
    .lean();
}

export async function createImprovement(user: UserDocument, input: ImprovementInput) {
  const course = await loadCourse(input.courseId);
  await assertAcademicAccess(user, course, true);
  if (input.targetTermId && !(await AcademicTerm.exists({ _id: input.targetTermId }))) throw AppError.badRequest('Hedef dönem bulunamadı.');
  const action = await ImprovementAction.create({
    courseDefinition: course.courseDefinition,
    courseCode: course.courseCode,
    department: course.department,
    sourceOffering: course._id,
    sourceTerm: course.term,
    outcomeCode: input.outcomeCode?.trim() || undefined,
    issue: input.issue.trim(),
    evidence: input.evidence,
    plannedAction: input.plannedAction.trim(),
    responsible: input.responsible.trim(),
    targetTerm: input.targetTermId ?? null,
    status: 'PLANLANDI',
    history: [{ status: 'PLANLANDI', by: user._id, byName: displayName(user), at: new Date(), note: 'Kayıt oluşturuldu' }],
    createdBy: user._id,
  });
  await audit(user, { action: 'IMPROVEMENT_ACTION_SAVED', entityType: 'ImprovementAction', entityId: action._id, course: course._id, department: course.department, summary: `${course.courseCode}: iyileştirme eylemi oluşturuldu${action.outcomeCode ? ` (${action.outcomeCode})` : ''}.` });
  return action;
}

async function loadAction(user: UserDocument, id: string) {
  if (!Types.ObjectId.isValid(id)) throw AppError.badRequest('Geçersiz kayıt.');
  const action = await ImprovementAction.findById(id);
  if (!action) throw AppError.notFound('İyileştirme kaydı bulunamadı.');
  const course = action.sourceOffering ? await Course.findById(action.sourceOffering) : null;
  if (!course) throw AppError.notFound('Kaynak ders bulunamadı.');
  await assertAcademicAccess(user, course, true);
  return { action, course };
}

const ACTION_STATUS_TR: Record<ActionStatus, string> = { PLANLANDI: 'Planlandı', UYGULANIYOR: 'Uygulanıyor', TAMAMLANDI: 'Tamamlandı', IPTAL: 'İptal' };

export async function updateImprovementStatus(user: UserDocument, id: string, status: ActionStatus, note?: string) {
  const { action, course } = await loadAction(user, id);
  if (action.status === status) throw AppError.badRequest('Durum zaten bu değerde.');
  if ((status === 'TAMAMLANDI' || status === 'IPTAL') && (!note || note.trim().length < 5)) throw AppError.badRequest('Tamamlama veya iptal için gerekçe yazın.');
  if (action.status === 'TAMAMLANDI' || action.status === 'IPTAL') {
    if (!note) throw AppError.badRequest('Tamamlanmış veya iptal edilmiş bir kaydı yeniden açmak için açıklama yazın.');
  }
  action.history.push({ status, by: user._id, byName: displayName(user), at: new Date(), note });
  action.status = status;
  action.markModified('history');
  await action.save();
  await audit(user, { action: 'IMPROVEMENT_ACTION_SAVED', entityType: 'ImprovementAction', entityId: action._id, course: course._id, department: course.department, summary: `${course.courseCode}: iyileştirme eylemi durumu "${ACTION_STATUS_TR[status]}" oldu${note ? ` (gerekçe: ${note})` : ''}.` });
  return action;
}

/**
 * Follow-up: compares the outcome achievement of the source offering with the
 * offering of the target term — only when the measurement is comparable
 * (same outcome text; the result is labelled otherwise).
 */
export async function evaluateImprovement(user: UserDocument, id: string, body: { result: string; note?: string }) {
  const { action, course } = await loadAction(user, id);
  let previousValue: number | null = null;
  let currentValue: number | null = null;
  let comparable = false;
  const notes: string[] = [];
  if (action.outcomeCode && action.targetTerm) {
    const target = await Course.findOne({ term: action.targetTerm, ...(course.courseDefinition ? { courseDefinition: course.courseDefinition } : { courseCode: course.courseCode }) });
    const before = (await offeringOutcomes(course)).outcomes.find((o) => o.code === action.outcomeCode);
    previousValue = before?.achievementPct ?? null;
    if (!target) notes.push('Hedef dönemde bu dersin açılışı bulunamadı.');
    else {
      const after = (await offeringOutcomes(target)).outcomes.find((o) => o.code === action.outcomeCode);
      currentValue = after?.achievementPct ?? null;
      if (!after) notes.push('Hedef dönemde bu çıktı ölçülmedi.');
      else if (!before) notes.push('Kaynak dönemde bu çıktı ölçülmemiş.');
      else if (before.description.trim() !== after.description.trim()) notes.push('Çıktı tanımı değiştiği için ölçümler karşılaştırılamaz.');
      else comparable = previousValue !== null && currentValue !== null;
      if (before?.partial || after?.partial) notes.push('Kısmi veri: ölçümlerden en az biri eksik kitapçık eşleştirmesi nedeniyle tüm öğrencileri kapsamıyor.');
    }
  } else {
    notes.push('Çıktı veya hedef dönem belirtilmediği için sayısal karşılaştırma yapılmadı.');
  }
  action.followUp = { result: body.result.trim(), previousValue, currentValue, comparable, note: [body.note, ...notes].filter(Boolean).join(' '), evaluatedAt: new Date(), evaluatedBy: user._id };
  action.markModified('followUp');
  await action.save();
  await audit(user, { action: 'IMPROVEMENT_ACTION_SAVED', entityType: 'ImprovementAction', entityId: action._id, course: course._id, department: course.department, summary: `${course.courseCode}: iyileştirme eylemi izleme sonucu kaydedildi${comparable ? ` (${previousValue} → ${currentValue})` : ''}.` });
  return action;
}

// ------------------------------------------------------------------ archive

export async function archiveTerms(user: UserDocument) {
  const terms = await AcademicTerm.find().sort({ order: -1 }).lean();
  const assigned = await CourseInstructor.find({ instructor: user._id, status: { $ne: 'KALDIRILDI' } }).select('course').lean();
  const departments = await visibleDepartmentIds(user);
  return Promise.all(
    terms.map(async (t) => {
      const courses = await Course.find({ term: t._id, $or: [{ _id: { $in: assigned.map((x) => x.course) } }, { department: { $in: departments } }] }).select('_id').lean();
      const ids = courses.map((c) => c._id);
      return {
        ...t,
        label: termLabel(t),
        offerings: ids.length,
        finalized: await TermEvaluation.countDocuments({ offering: { $in: ids } }),
        reports: await ReportSubmission.countDocuments({ course: { $in: ids }, currentVersion: { $gte: 1 } }),
      };
    }),
  );
}

/** Everything preserved for one offering (read-only; values come from stored snapshots). */
export async function offeringArchive(user: UserDocument, courseId: string) {
  const course = await loadCourse(courseId);
  const level = await archiveAccess(user, course);
  const staff = level === 'STAFF';
  const term = course.term ? await AcademicTerm.findById(course.term).lean() : null;
  const definition = course.courseDefinition && course.definitionVersion ? await CourseDefinitionVersion.findOne({ definition: course.courseDefinition, version: course.definitionVersion }).lean() : null;
  const assignments = await CourseInstructor.find({ course: course._id }).populate('instructor', 'name surname title').populate('assignedBy revokedBy', 'name surname').sort({ createdAt: 1 }).lean();
  const exams = await Exam.find({ course: course._id }).select('examType sequence title status evaluationType maxScore opticalTemplate opticalSource outcomeSource learningOutcomes.code learningOutcomes.description updatedAt').lean();
  const examRows = await Promise.all(
    exams.map(async (e) => ({
      id: e._id,
      label: examLabel(e as never),
      status: e.status,
      evaluationType: e.evaluationType,
      // Reading, key and outcome records are exam content: course team only.
      ...(staff && {
      opticalTemplate: e.opticalTemplate ? { name: e.opticalTemplate.name, version: e.opticalTemplate.version } : null,
      opticalSource: e.opticalSource,
      outcomes: e.learningOutcomes,
      outcomeSource: e.outcomeSource,
      answerKeyVersions: await AnswerKeyVersion.find({ exam: e._id }).select('version source reason createdByName createdAt').sort({ version: 1 }).lean(),
      outcomeRevisions: await LearningOutcomeRevision.countDocuments({ exam: e._id }),
      }),
    })),
  );
  const evaluation = await TermEvaluation.findOne({ offering: course._id }).populate('finalizedBy', 'name surname').lean();
  const reports = staff ? await ReportArchive.find({ 'scope.course': course._id }).select('type title anonymized approvedByName note createdAt').sort({ createdAt: -1 }).lean() : [];
  const submissions = (await ReportSubmission.find({ course: course._id, ...(!staff && { currentVersion: { $gte: 1 } }) }).select('type title examLabel status currentVersion updatedAt').sort({ updatedAt: -1 }).lean()).map((s) => ({ ...s, statusLabel: SUBMISSION_STATUS_LABELS[s.status] }));
  return {
    course: { id: course._id, code: course.courseCode, name: course.courseName, academicYear: course.academicYear, offeringStatus: course.offeringStatus, definitionVersion: course.definitionVersion },
    term: term ? { label: termLabel(term), status: term.status } : null,
    access: level,
    bologna: definition ? { version: definition.version, approvedAt: definition.approvedAt, outcomes: definition.snapshot.outcomes, name: definition.snapshot.name ?? null } : null,
    assignments: assignments.map((a) => ({
      instructor: a.instructor,
      role: a.assignmentRole,
      status: a.status,
      assignedAt: a.assignedAt ?? a.createdAt,
      assignedBy: a.assignedBy,
      revokedAt: a.revokedAt ?? null,
      revokedBy: a.revokedBy ?? null,
    })),
    exams: examRows,
    termEvaluation: evaluation
      ? {
          finalizedAt: evaluation.finalizedAt,
          finalizedBy: evaluation.finalizedBy,
          origin: evaluation.origin,
          policy: evaluation.policy,
          students: evaluation.results.length,
          // Results only for the course team; the head sees that and when the term was finalized.
          results: staff ? evaluation.results : undefined,
        }
      : null,
    reports,
    submissions,
  };
}
