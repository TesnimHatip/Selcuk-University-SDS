import { Types } from 'mongoose';
import { Course, type CourseDocument } from '../../models/Course';
import { Exam, type ExamDocument } from '../../models/Exam';
import { AcademicTerm, termLabel } from '../../models/Organization';
import { ReportSubmission, SUBMISSION_STATUS_LABELS, type ISubmissionOptions, type ISubmissionSummary, type ReportSubmissionDocument, type SubmissionStatus } from '../../models/ReportSubmission';
import type { UserDocument } from '../../models/User';
import { AppError } from '../../utils/AppError';
import { EXAM_STATUS } from '../../utils/constants';
import { round2 } from '../../utils/text';
import { audit, displayName } from '../auditService';
import { assertCourseAccess, getAssignment } from '../courseAccessService';
import { examLabel } from '../exams/examService';
import { headDepartmentIds, isHeadOf } from '../scopeService';
import { buildReport, examSummaryFor, offeringOutcomes, REPORT_TYPES, withPaperImages, type ReportModel, type ReportType } from './reportModel';
import { getTermEvaluation } from '../termEvaluationService';

/** Reports an instructor can send to the department head. */
export const SUBMITTABLE: ReportType[] = ['SINAV_DEGERLENDIRME', 'DONEM_DEGERLENDIRME', 'MUDEK'];

export interface SubmissionInput {
  type: ReportType;
  examId?: string;
  courseId?: string;
  papers?: { high: number; middle: number; low: number };
  includeIdentities?: boolean;
  note?: string;
}

const optionsOf = (input: SubmissionInput): ISubmissionOptions => ({
  papers: input.papers ?? { high: 1, middle: 1, low: 1 },
  includeIdentities: !!input.includeIdentities,
  ...(input.note?.trim() && { note: input.note.trim() }),
});

/** Course (and exam) of the request; only the responsible instructor prepares and sends reports. */
async function target(user: UserDocument, input: SubmissionInput): Promise<{ course: CourseDocument; exam: ExamDocument | null }> {
  if (!SUBMITTABLE.includes(input.type)) throw AppError.badRequest('Bu rapor türü Bölüm Başkanlığına gönderilmez.');
  let exam: ExamDocument | null = null;
  if (input.type === 'SINAV_DEGERLENDIRME') {
    if (!input.examId) throw AppError.badRequest('Sınav seçilmelidir.');
    exam = await Exam.findById(input.examId);
    if (!exam) throw AppError.notFound('Sınav bulunamadı.');
  }
  const courseId = exam?.course.toString() ?? input.courseId;
  if (!courseId) throw AppError.badRequest('Ders seçilmelidir.');
  // Sending does not change grades, so it stays possible after the term is closed.
  const access = await assertCourseAccess(user, courseId, 'read');
  if (access.assignmentRole !== 'SORUMLU') throw AppError.forbidden('Raporu Bölüm Başkanlığına yalnızca dersin sorumlu öğretim elemanı gönderebilir.', 'RESPONSIBLE_ONLY');
  if (!access.course.department) throw AppError.badRequest('Ders henüz bir bölüme bağlı değil; rapor gönderilemez.');
  return { course: access.course, exam };
}

const keyOf = (input: SubmissionInput) => `${input.type}:${input.type === 'SINAV_DEGERLENDIRME' ? input.examId : input.courseId}`;

async function upsertDraft(user: UserDocument, input: SubmissionInput, course: CourseDocument, exam: ExamDocument | null) {
  const key = keyOf(input);
  const existing = await ReportSubmission.findOne({ key });
  const doc =
    existing ??
    new ReportSubmission({
      key,
      type: input.type,
      title: REPORT_TYPES[input.type],
      course: course._id,
      exam: exam?._id ?? null,
      department: course.department,
      term: course.term,
      status: 'TASLAK',
      createdBy: user._id,
      history: [{ status: 'TASLAK', version: 0, by: user._id, byName: displayName(user), at: new Date() }],
    });
  doc.set({ examLabel: exam ? examLabel(exam) : null, department: course.department, term: course.term, draft: optionsOf(input), draftUpdatedAt: new Date(), draftUpdatedByName: displayName(user) });
  doc.markModified('draft');
  return doc;
}

export async function saveDraft(user: UserDocument, input: SubmissionInput) {
  const { course, exam } = await target(user, input);
  const doc = await upsertDraft(user, input, course, exam);
  await doc.save();
  await audit(user, { action: 'REPORT_DRAFT_SAVED', entityType: 'ReportSubmission', entityId: doc._id, course: course._id, department: course.department, summary: `${course.courseCode}: ${doc.title}${doc.examLabel ? ` (${doc.examLabel})` : ''} taslağı kaydedildi.` });
  return publicSubmission(doc, 'STAFF');
}

async function summaryFor(course: CourseDocument, exam: ExamDocument | null): Promise<ISubmissionSummary> {
  if (exam) return examSummaryFor(exam, course);
  const { finalized, preview } = await getTermEvaluation(course);
  const res = (finalized?.results ?? preview.results).filter((r) => r.termScore !== null);
  const o = await offeringOutcomes(course);
  return {
    students: res.length,
    mean: res.length ? round2(res.reduce((s, r) => s + (r.termScore as number), 0) / res.length) : null,
    passingRate: res.length ? round2((res.filter((r) => r.passed).length / res.length) * 100) : null,
    finalized: !!finalized,
    preliminary: !finalized && !!preview.preliminary,
    outcomes: o.outcomes.length,
    outcomesBelow: o.outcomes.filter((x) => x.achievementPct !== null && !x.partial && x.achievementPct < o.threshold).length,
    exams: o.perExam.length,
  };
}

/** Freezes the report and makes this version visible to the department head. */
export async function sendReport(user: UserDocument, input: SubmissionInput) {
  const { course, exam } = await target(user, input);
  if (exam && exam.status !== EXAM_STATUS.COMPLETED) throw AppError.badRequest('Sınav değerlendirmesi tamamlanmadan rapor gönderilemez.');
  if (input.type === 'DONEM_DEGERLENDIRME') {
    const { finalized, preview } = await getTermEvaluation(course);
    if (!finalized && !preview.ready) throw AppError.badRequest(`Dönem raporu gönderilemez: ${preview.issues.find((i) => i.includes('tamamlanmış sınav yok')) ?? preview.issues[0] ?? 'dönem değerlendirmesi hazır değil.'}`);
  }
  const doc = await upsertDraft(user, input, course, exam);
  if (doc.status === 'GONDERILDI' && !doc.draft.note) {
    throw AppError.badRequest('Bu rapor daha önce gönderildi. Güncel sürümü göndermek için kısa bir açıklama yazın.', [{ field: 'note', message: 'Açıklama zorunludur.' }]);
  }
  const options = doc.draft;
  const version = doc.currentVersion + 1;
  const model = await buildReport(user, input.type, {
    ...(exam ? { examId: exam._id.toString() } : { courseId: course._id.toString() }),
    anonymize: !options.includeIdentities,
    papers: options.papers,
  });
  model.notes.unshift(`Bölüm Başkanlığına gönderilen rapor, sürüm ${version}. Gönderen: ${displayName(user)}.${options.note ? ` Açıklama: ${options.note}` : ''}`);
  const now = new Date();
  doc.versions = [
    ...doc.versions,
    { version, model: JSON.parse(JSON.stringify(model)), summary: await summaryFor(course, exam), options, submittedBy: user._id, submittedByName: displayName(user), submittedAt: now, viewedAt: null },
  ];
  doc.currentVersion = version;
  doc.status = 'GONDERILDI';
  doc.revision = null;
  doc.history = [...doc.history, { status: 'GONDERILDI', version, by: user._id, byName: displayName(user), at: now, ...(options.note && { note: options.note }) }];
  for (const f of ['versions', 'history', 'revision']) doc.markModified(f);
  await doc.save();
  await audit(user, {
    action: 'REPORT_SUBMITTED',
    entityType: 'ReportSubmission',
    entityId: doc._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode}: ${doc.title}${doc.examLabel ? ` (${doc.examLabel})` : ''} sürüm ${version} Bölüm Başkanlığına gönderildi (${options.includeIdentities ? 'öğrenci kimlikleriyle' : 'anonim'}).`,
    after: { version, includeIdentities: options.includeIdentities, papers: options.papers },
  });
  return publicSubmission(doc, 'STAFF');
}

type Viewer = 'STAFF' | 'HEAD';
/** What each side may see: the head never receives drafts or draft options. */
function publicSubmission(doc: ReportSubmissionDocument | (ReportSubmissionDocument & { toObject: () => unknown }), viewer: Viewer) {
  const o = (typeof doc.toObject === 'function' ? doc.toObject() : doc) as unknown as Record<string, unknown> & ReportSubmissionDocument;
  return {
    _id: o._id,
    type: o.type,
    title: o.title,
    course: o.course,
    exam: o.exam,
    examLabel: o.examLabel,
    department: o.department,
    term: o.term,
    status: o.status,
    statusLabel: SUBMISSION_STATUS_LABELS[o.status],
    currentVersion: o.currentVersion,
    revision: o.revision,
    versions: o.versions.map((v) => ({ version: v.version, submittedByName: v.submittedByName, submittedAt: v.submittedAt, viewedAt: v.viewedAt ?? null, includeIdentities: v.options.includeIdentities, note: v.options.note ?? null, summary: v.summary })).reverse(),
    history: o.history.filter((h) => viewer === 'STAFF' || h.status !== 'TASLAK').map((h) => ({ status: h.status, label: SUBMISSION_STATUS_LABELS[h.status], version: h.version, byName: h.byName, at: h.at, note: h.note ?? null })),
    ...(viewer === 'STAFF' && { draft: o.draft, draftUpdatedAt: o.draftUpdatedAt, draftUpdatedByName: o.draftUpdatedByName }),
    updatedAt: o.updatedAt,
  };
}

const COURSE_FIELDS = 'courseCode courseName';
const TERM_FIELDS = 'academicYear season';

/** Submissions of one course for its team. */
export async function listForCourse(user: UserDocument, courseId: string) {
  await assertCourseAccess(user, courseId, 'read');
  const list = await ReportSubmission.find({ course: courseId }).sort({ updatedAt: -1 }).populate('course', COURSE_FIELDS).populate('term', TERM_FIELDS);
  return list.map((d) => publicSubmission(d, 'STAFF'));
}

/** Reports sent to the departments the user heads; drafts are not listed, not even their existence. */
export async function listForHead(user: UserDocument, q: { departmentId?: string; termId?: string; status?: SubmissionStatus }) {
  const mine = await headDepartmentIds(user._id);
  if (!mine.length) throw AppError.forbidden('Gönderilen raporları yalnızca bölüm başkanı görebilir.', 'DEPARTMENT_ACCESS_DENIED');
  if (q.departmentId && !mine.some((d) => d.equals(q.departmentId))) throw AppError.forbidden('Bu bölüm için Bölüm Başkanlığı yetkiniz bulunmuyor.', 'DEPARTMENT_ACCESS_DENIED');
  const list = await ReportSubmission.find({
    department: q.departmentId ? new Types.ObjectId(q.departmentId) : { $in: mine },
    currentVersion: { $gte: 1 },
    ...(q.termId && { term: new Types.ObjectId(q.termId) }),
    ...(q.status && { status: q.status }),
  })
    .sort({ updatedAt: -1 })
    .limit(500)
    .populate('course', COURSE_FIELDS)
    .populate('term', TERM_FIELDS);
  return list.map((d) => publicSubmission(d, 'HEAD'));
}

async function load(user: UserDocument, id: string): Promise<{ doc: ReportSubmissionDocument; viewer: Viewer }> {
  if (!Types.ObjectId.isValid(id)) throw AppError.badRequest('Geçersiz rapor kaydı.');
  const doc = await ReportSubmission.findById(id);
  if (!doc) throw AppError.notFound('Rapor kaydı bulunamadı.');
  if (await getAssignment(user._id, doc.course)) return { doc, viewer: 'STAFF' };
  // Same answer for a draft and a foreign report: the head cannot even learn that a draft exists.
  if (doc.currentVersion >= 1 && (await isHeadOf(user._id, doc.department))) return { doc, viewer: 'HEAD' };
  throw AppError.forbidden('Bu rapora erişim yetkiniz bulunmuyor. Bölüm Başkanlığı yalnızca gönderilmiş raporları görür.', 'REPORT_ACCESS_DENIED');
}

export async function getSubmission(user: UserDocument, id: string) {
  const { doc, viewer } = await load(user, id);
  await doc.populate('course', COURSE_FIELDS);
  await doc.populate('term', TERM_FIELDS);
  return { ...publicSubmission(doc, viewer), viewer };
}

/** The frozen report of one version. The first view by the head is recorded. */
export async function submissionModel(user: UserDocument, id: string, version?: number): Promise<ReportModel> {
  const { doc, viewer } = await load(user, id);
  const v = doc.versions.find((x) => x.version === (version ?? doc.currentVersion));
  if (!v) throw AppError.notFound('Bu rapor henüz gönderilmedi.');
  if (viewer === 'HEAD' && !v.viewedAt) {
    v.viewedAt = new Date();
    doc.markModified('versions');
    await doc.save();
    await audit(user, { action: 'REPORT_VIEWED', entityType: 'ReportSubmission', entityId: doc._id, course: doc.course, department: doc.department, summary: `${doc.title}${doc.examLabel ? ` (${doc.examLabel})` : ''} sürüm ${v.version} görüntülendi.` });
  }
  return withPaperImages(v.model as unknown as ReportModel);
}

export async function requestRevision(user: UserDocument, id: string, reason: string) {
  const { doc } = await load(user, id);
  if (!(await isHeadOf(user._id, doc.department))) throw AppError.forbidden('Revizyonu yalnızca bölüm başkanı isteyebilir.', 'DEPARTMENT_ACCESS_DENIED');
  if (doc.status !== 'GONDERILDI') throw AppError.badRequest(doc.status === 'REVIZYON_ISTENDI' ? 'Bu rapor için zaten revizyon istendi; yeni sürüm bekleniyor.' : 'Henüz gönderilmemiş rapor için revizyon istenemez.');
  const now = new Date();
  doc.status = 'REVIZYON_ISTENDI';
  doc.revision = { version: doc.currentVersion, reason, by: user._id, byName: displayName(user), at: now };
  doc.history = [...doc.history, { status: 'REVIZYON_ISTENDI', version: doc.currentVersion, by: user._id, byName: displayName(user), at: now, note: reason }];
  doc.markModified('revision');
  doc.markModified('history');
  await doc.save();
  const course = await Course.findById(doc.course).select('courseCode').lean();
  await audit(user, { action: 'REPORT_REVISION_REQUESTED', entityType: 'ReportSubmission', entityId: doc._id, course: doc.course, department: doc.department, summary: `${course?.courseCode ?? ''}: ${doc.title}${doc.examLabel ? ` (${doc.examLabel})` : ''} sürüm ${doc.currentVersion} için revizyon istendi.`, reason });
  return publicSubmission(doc, 'HEAD');
}

/** Latest sent figures per course: the only course data in department and faculty overviews. */
export async function submittedSummaries(departmentId: Types.ObjectId | string, termId?: string) {
  const filter: Record<string, unknown> = { department: departmentId, ...(termId && { term: termId }) };
  const [courses, sent] = await Promise.all([
    Course.find(filter).sort({ courseCode: 1 }),
    ReportSubmission.find({ ...filter, currentVersion: { $gte: 1 } }).select('type exam examLabel course status currentVersion versions.version versions.summary versions.submittedAt').lean(),
  ]);
  const terms = new Map((await AcademicTerm.find({ _id: { $in: courses.map((c) => c.term).filter(Boolean) } }).lean()).map((t) => [t._id.toString(), termLabel(t)]));
  return courses.map((course) => {
    const own = sent.filter((s) => s.course.equals(course._id));
    const latest = (type: string) => {
      const s = own.find((x) => x.type === type);
      return s?.versions.find((v) => v.version === s.currentVersion) ?? null;
    };
    const term = latest('DONEM_DEGERLENDIRME') ?? latest('MUDEK');
    return {
      course,
      term: course.term ? terms.get(course.term.toString()) ?? null : null,
      summary: term?.summary ?? null,
      submittedAt: term?.submittedAt ?? null,
      examReports: own.filter((s) => s.type === 'SINAV_DEGERLENDIRME').length,
      waitingRevision: own.filter((s) => s.status === 'REVIZYON_ISTENDI').length,
    };
  });
}
