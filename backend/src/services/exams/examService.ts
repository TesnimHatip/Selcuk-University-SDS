import crypto from 'crypto';
import path from 'path';
import { Types } from 'mongoose';
import { CourseDefinitionVersion } from '../../models/Bologna';
import { AnswerKeyVersion, type AnswerKeySource } from '../../models/History';
import { OmrScan, OpenAnswer, QuestionExtraction, ScoreSuggestion } from '../../models/Phase4';
import type { CourseDocument } from '../../models/Course';
import { Exam, type ExamDocument, type IExam, type ICanonicalMapping, type IHistoryEntry, type IStudentResult, type IUploadedFile } from '../../models/Exam';
import { User, type UserDocument } from '../../models/User';
import type { ProcessedUpload } from '../../middleware/upload';
import { AppError } from '../../utils/AppError';
import {
  ANSWER_OPTIONS,
  EXAM_STATUS,
  EXAM_TYPE_LABELS,
  REPEATABLE_EXAM_TYPES,
  WIZARD_STEPS,
  bookletCodes,
  type CancelPolicy,
  type EvaluationType,
  type ExamType,
  type WizardStep,
} from '../../utils/constants';
import { round2 } from '../../utils/text';
import type { AnswerKeyInput } from '../../validators/examValidators';
import { audit, displayName, type AuditAction } from '../auditService';
import { assertCourseAccess, type CourseAccess } from '../courseAccessService';
import { resolveTemplate } from '../opticalTemplateService';
import { resolvePolicy } from '../policyService';
import { readStoredFile, removeFile, saveFile } from '../storage';
import { parseOpticalText } from '../files/opticalTextParser';
import { parseClassList, parseProjectScores } from '../files/spreadsheetParser';
import {
  computeFinalScore,
  distributePoints,
  missingMappings,
  positionsFor,
  regrade,
  toBookletLetter,
  totalQuestionCount,
  validateCanonicalMap,
} from './grading';
import { autoMatch, buildMatchingView } from './matching';

// ------------------------------------------------------------------ access & progress

export async function loadExamForUser(user: UserDocument, examId: string, mode: 'read' | 'write' = 'read') {
  if (!Types.ObjectId.isValid(examId)) throw AppError.badRequest('Geçersiz sınav kimliği.');
  const exam = await Exam.findById(examId);
  if (!exam) throw AppError.notFound('Sınav bulunamadı.');
  // Same rule as courses: only people actively assigned to the exam's course offering.
  const access = await assertCourseAccess(user, exam.course.toString(), mode);
  return { exam, access };
}

const stepsOf = (exam: Pick<ExamDocument, 'evaluationType'>) => WIZARD_STEPS[exam.evaluationType];
const stepCount = (exam: ExamDocument) => stepsOf(exam).length;
/** 1-based position of a wizard step for the exam's format. */
export function stepNo(exam: Pick<ExamDocument, 'evaluationType'>, step: WizardStep): number {
  const i = stepsOf(exam).indexOf(step);
  if (i < 0) throw AppError.badRequest('Bu işlem bu sınav türünde kullanılmaz.');
  return i + 1;
}

function setCompletedStep(exam: ExamDocument, step: number) {
  exam.completedStep = step;
  const done = step >= stepCount(exam);
  exam.status = done ? EXAM_STATUS.COMPLETED : EXAM_STATUS.IN_PROGRESS;
  exam.completedAt = done ? (exam.completedAt ?? new Date()) : undefined;
}

const markStepDone = (exam: ExamDocument, step: number) => setCompletedStep(exam, Math.max(exam.completedStep, step));

/** Steps must be done in order: step N needs steps 1..N-1. */
function requireStep(exam: ExamDocument, step: number) {
  if (exam.completedStep < step - 1) {
    throw AppError.badRequest('Bu adıma geçmeden önce önceki adımları tamamlamalısınız.');
  }
}

const TYPE_LABEL: Record<EvaluationType, string> = { MULTIPLE_CHOICE: 'çoktan seçmeli', OPEN_ENDED: 'açık uçlu', MIXED: 'karma' };

function requireType(exam: ExamDocument, ...types: EvaluationType[]) {
  if (!types.includes(exam.evaluationType)) {
    throw AppError.badRequest(`Bu işlem yalnızca ${types.map((t) => TYPE_LABEL[t]).join(' veya ')} sınavlar için kullanılabilir.`);
  }
}

const hasOptical = (exam: ExamDocument) => exam.evaluationType !== 'OPEN_ENDED';

/** After a matching change, an exam whose matching is no longer complete goes back before the matching step. */
function syncMatchingProgress(exam: ExamDocument) {
  if (!hasOptical(exam)) return;
  const matching = stepNo(exam, 'MATCHING');
  if (exam.completedStep < matching) return;
  if (!buildMatchingView(exam).summary.canComplete) setCompletedStep(exam, matching - 1);
}

async function save(exam: ExamDocument, user: UserDocument) {
  exam.updatedBy = user._id;
  await exam.save();
  return exam;
}

function historyEntry(user: UserDocument, entry: Omit<IHistoryEntry, 'changedBy' | 'changedByName' | 'changedAt'>, at = new Date()): IHistoryEntry {
  return { ...entry, changedBy: user._id, changedByName: displayName(user), changedAt: at };
}

export function examLabel(exam: Pick<ExamDocument, 'examType' | 'sequence' | 'title'>) {
  const base = EXAM_TYPE_LABELS[exam.examType];
  const label = REPEATABLE_EXAM_TYPES.includes(exam.examType) ? `${base} ${exam.sequence}` : base;
  return exam.title ? `${label}: ${exam.title}` : label;
}

// ------------------------------------------------------------------ serialisation

/** Names for history entries written before changedByName existed. */
async function historyNames(exam: ExamDocument): Promise<Map<string, string>> {
  const ids = new Set<string>();
  for (const s of exam.studentResults) for (const h of s.history) if (!h.changedByName) ids.add(h.changedBy.toString());
  if (ids.size === 0) return new Map();
  const users = await User.find({ _id: { $in: [...ids] } }).select('name surname').lean();
  return new Map(users.map((u) => [u._id.toString(), `${u.name} ${u.surname}`]));
}

export async function serializeExam(exam: ExamDocument, course: CourseDocument, access?: CourseAccess) {
  const maxAnswers = exam.opticalRecords.reduce((m, r) => Math.max(m, r.answers.length), 0);
  const names = await historyNames(exam);
  const json = exam.toJSON() as unknown as Record<string, unknown> & { studentResults: IStudentResult[]; files?: Record<string, unknown> };
  for (const s of json.studentResults) {
    for (const h of s.history) if (!h.changedByName) h.changedByName = names.get(h.changedBy.toString()) ?? 'Bilinmeyen kullanıcı';
  }
  if (json.files?.question) {
    const { storedName: _hidden, ...publicMeta } = json.files.question as Record<string, unknown>;
    json.files.question = publicMeta;
  }
  return {
    ...json,
    // Mongoose omits empty nested objects; the client always gets one.
    files: json.files ?? {},
    label: examLabel(exam),
    course: {
      _id: course._id,
      courseCode: course.courseCode,
      courseName: course.courseName,
      academicYear: course.academicYear,
      term: course.term,
      courseDefinition: course.courseDefinition,
    },
    access: access && { assignmentRole: access.assignmentRole, writable: access.writable, readOnlyReason: access.readOnlyReason },
    steps: stepsOf(exam),
    totalQuestionCount: totalQuestionCount(exam),
    missingBookletMappings: hasOptical(exam) ? missingMappings(exam) : [],
    detectedQuestionCount: maxAnswers || null,
    answerOptions: ANSWER_OPTIONS,
  };
}

export async function listCourseExams(courseId: Types.ObjectId) {
  return Exam.find({ course: courseId })
    .select('examType sequence title evaluationType status completedStep maxScore questionCount updatedAt completedAt')
    .sort({ examType: 1, sequence: 1 })
    .lean();
}

// ------------------------------------------------------------------ create / delete

export async function createExam(
  course: CourseDocument,
  input: { examType: ExamType; evaluationType: EvaluationType; title?: string },
  user: UserDocument,
) {
  const repeatable = REPEATABLE_EXAM_TYPES.includes(input.examType);
  const existing = await Exam.find({ course: course._id, examType: input.examType }).select('sequence').lean();
  if (!repeatable && existing.length > 0) {
    throw new AppError(
      `Bu ders için ${EXAM_TYPE_LABELS[input.examType]} sınavı zaten oluşturulmuş. Mevcut sınavı düzenleyebilirsiniz.`,
      409,
      undefined,
      'EXAM_EXISTS',
    );
  }
  const sequence = existing.reduce((m, e) => Math.max(m, e.sequence ?? 1), 0) + 1;
  const policy = await resolvePolicy(course);
  const created = await Exam.create({
    course: course._id,
    academicYear: course.academicYear,
    term: course.term,
    examType: input.examType,
    sequence,
    title: input.title,
    evaluationType: input.evaluationType,
    cancelPolicy: policy.cancelPolicy,
    createdBy: user._id,
    updatedBy: user._id,
  });
  await auditExam(user, course, created, 'EXAM_CREATED', 'sınav oluşturuldu');
  return created;
}

/** Short audit entry for an exam event without student data. */
export function auditExam(user: UserDocument, course: CourseDocument, exam: ExamDocument, action: AuditAction, what: string) {
  return audit(user, { action, entityType: 'Exam', entityId: exam._id, course: course._id, department: course.department, summary: `${course.courseCode} ${examLabel(exam)}: ${what}.` });
}

export async function deleteExam(exam: ExamDocument, course: CourseDocument, user: UserDocument) {
  if (exam.files?.question?.storedName) await removeFile('questions', exam.files.question.storedName);
  // Phase 4: scanned forms and typed answers are personal data; they go with the exam.
  const scans = await OmrScan.find({ exam: exam._id }).select('storedName').lean();
  await Promise.all(scans.map((sc) => removeFile('omr', sc.storedName)));
  // Images extracted from the question document go too.
  for (const x of await QuestionExtraction.find({ exam: exam._id }).select('assets').lean()) {
    for (const a of (x.assets ?? []) as { storedName: string }[]) await removeFile('question-assets', a.storedName);
  }
  await Promise.all([OmrScan.deleteMany({ exam: exam._id }), OpenAnswer.deleteMany({ exam: exam._id }), ScoreSuggestion.deleteMany({ exam: exam._id }), QuestionExtraction.deleteMany({ exam: exam._id })]);
  await exam.deleteOne();
  await audit(user, {
    action: 'EXAM_DELETED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examLabel(exam)} sınavı silindi (${exam.studentResults.length} öğrenci kaydı ile).`,
  });
}

// ------------------------------------------------------------------ step 1: files

function fileMeta(upload: ProcessedUpload, user: UserDocument, recordCount: number, warnings: string[], encoding?: string): IUploadedFile {
  return {
    originalName: upload.originalName,
    size: upload.size,
    sha256: upload.sha256,
    uploadedAt: new Date(),
    uploadedBy: user._id,
    recordCount,
    encoding,
    warnings,
  };
}

function guardReplace(exam: ExamDocument, existing: unknown, replace: boolean) {
  if (existing && exam.completedStep >= 1 && !replace) {
    throw new AppError(
      'Bu dosyanın yeniden yüklenmesi eşleştirme ve puanlama adımlarını sıfırlar. Onaylayarak tekrar deneyin.',
      409,
      undefined,
      'REPLACE_CONFIRMATION_REQUIRED',
    );
  }
}

/** Clears match-dependent data but keeps bonus, project score and the audit history. */
function resetMatching(student: IStudentResult, user: UserDocument, reason: string) {
  student.opticalRecordId = null;
  student.matchMethod = null;
  student.bookletOverride = null;
  student.dismissedSuggestions = [];
  if (student.manualScore !== null) {
    student.history.push(historyEntry(user, { type: 'MANUAL_SCORE_CLEARED', field: 'finalScore', oldValue: student.manualScore, newValue: null, reason }));
    student.manualScore = null;
  }
}

export async function uploadOpticalFile(
  exam: ExamDocument,
  upload: ProcessedUpload,
  user: UserDocument,
  replace: boolean,
  templateId: string | undefined,
  course: CourseDocument,
) {
  requireType(exam, 'MULTIPLE_CHOICE', 'MIXED');
  guardReplace(exam, exam.files?.optical, replace);

  const template = await resolveTemplate(templateId, course.department);
  const parsed = parseOpticalText(upload.buffer, template.layout, template.answerKeyRule);

  exam.opticalSource = 'TXT_FILE';
  exam.opticalTemplate = { template: template.template, name: template.name, version: template.version, layout: template.layout };
  exam.opticalRecords = parsed.records.map((r) => ({ ...r, _id: new Types.ObjectId() }));
  exam.answerKeyCandidates = parsed.answerKeyCandidates;
  exam.set('files.optical', fileMeta(upload, user, parsed.records.length, parsed.warnings, parsed.encoding));
  for (const s of exam.studentResults) resetMatching(s, user, 'Optik okuyucu dosyası yeniden yüklendi');
  setCompletedStep(exam, 0);
  regrade(exam);
  await save(exam, user);
  return parsed;
}

/**
 * Phase 4 ("AI ile Optik Tara"): reviewed image-read records enter the same
 * pipeline as the TXT file (matching, grading), with opticalSource AI_SCAN.
 */
export async function importScannedRecords(
  exam: ExamDocument,
  records: Omit<IExam['opticalRecords'][number], '_id'>[],
  meta: { originalName: string; size: number; sha256: string; warnings: string[] },
  user: UserDocument,
  replace: boolean,
) {
  requireType(exam, 'MULTIPLE_CHOICE', 'MIXED');
  guardReplace(exam, exam.files?.optical, replace);
  exam.opticalSource = 'AI_SCAN';
  exam.opticalRecords = records.map((r) => ({ ...r, _id: new Types.ObjectId() }));
  exam.answerKeyCandidates = [];
  exam.set('files.optical', { ...meta, uploadedAt: new Date(), uploadedBy: user._id, recordCount: records.length });
  for (const s of exam.studentResults) resetMatching(s, user, 'Optik form görüntüleri sınava aktarıldı');
  setCompletedStep(exam, 0);
  regrade(exam);
  await save(exam, user);
  return exam;
}

export async function uploadClassListFile(exam: ExamDocument, upload: ProcessedUpload, user: UserDocument, replace: boolean) {
  guardReplace(exam, exam.files?.classList, replace);
  const parsed = await parseClassList(upload.buffer);

  // Keep data that does not depend on the old list (project scores) for students who are still listed.
  const previous = new Map(exam.studentResults.map((s) => [s.studentNumber, s]));
  exam.studentResults = parsed.students.map((p) => {
    const old = previous.get(p.studentNumber);
    return {
      _id: new Types.ObjectId(),
      studentNumber: p.studentNumber,
      fullName: p.fullName,
      opticalRecordId: null,
      matchMethod: null,
      bookletOverride: null,
      dismissedSuggestions: [],
      // Open-ended exams: everyone is present until the teacher marks absence.
      attended: exam.evaluationType === 'OPEN_ENDED',
      bookletType: null,
      questionResults: [],
      correctCount: 0,
      wrongCount: 0,
      blankCount: 0,
      invalidCount: 0,
      rawScore: null,
      bonus: 0,
      projectScore: old?.projectScore ?? null,
      manualScore: null,
      finalScore: null,
      history: [],
    } as unknown as IStudentResult;
  });
  exam.set('files.classList', fileMeta(upload, user, parsed.students.length, parsed.warnings));
  setCompletedStep(exam, 0);
  regrade(exam);
  await save(exam, user);
  return parsed;
}


const QUESTION_FILE_TYPES: { ext: string; mime: string; magic: (b: Buffer) => boolean }[] = [
  { ext: '.pdf', mime: 'application/pdf', magic: (b) => b.subarray(0, 4).toString('latin1') === '%PDF' },
  { ext: '.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', magic: (b) => b.subarray(0, 2).toString('latin1') === 'PK' },
  { ext: '.doc', mime: 'application/msword', magic: (b) => b.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0])) },
];

/** Stores the question file privately (not served statically); access goes through the exam's authorization. */
export async function uploadQuestionFile(exam: ExamDocument, upload: ProcessedUpload, user: UserDocument) {
  const ext = path.extname(upload.originalName).toLowerCase();
  const type = QUESTION_FILE_TYPES.find((t) => t.ext === ext);
  if (!type || !type.magic(upload.buffer)) {
    throw AppError.badRequest('Soru dosyası geçerli bir PDF veya Word (.docx/.doc) dosyası olmalıdır.');
  }
  const storedName = `${exam._id.toString()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  await saveFile('questions', storedName, upload.buffer);
  const old = exam.files?.question?.storedName;
  exam.set('files.question', {
    originalName: upload.originalName,
    storedName,
    mimeType: type.mime,
    size: upload.size,
    sha256: upload.sha256,
    uploadedAt: new Date(),
    uploadedBy: user._id,
  });
  await save(exam, user);
  if (old) await removeFile('questions', old);
  return exam;
}

export async function readQuestionFile(exam: ExamDocument) {
  const meta = exam.files?.question;
  if (!meta?.storedName) throw AppError.notFound('Bu sınav için soru dosyası yüklenmemiş.');
  const data = await readStoredFile('questions', meta.storedName);
  if (!data) throw AppError.notFound('Soru dosyası sunucuda bulunamadı.');
  return { data, meta };
}

/** Step 1 (optical exams): both files present -> run automatic matching. */
export async function completeUploadStep(exam: ExamDocument, user: UserDocument) {
  requireType(exam, 'MULTIPLE_CHOICE', 'MIXED');
  if (!exam.files?.optical || exam.opticalRecords.length === 0) {
    throw AppError.badRequest('Optik okuyucu dosyası yüklenmeden devam edilemez.');
  }
  if (!exam.files?.classList || exam.studentResults.length === 0) {
    throw AppError.badRequest('Sınıf listesi yüklenmeden devam edilemez.');
  }
  autoMatch(exam);
  markStepDone(exam, 1);
  regrade(exam);
  return save(exam, user);
}

/** Step 1 (open ended): class list present. */
export async function completeClassListStep(exam: ExamDocument, user: UserDocument) {
  requireType(exam, 'OPEN_ENDED');
  if (!exam.files?.classList || exam.studentResults.length === 0) {
    throw AppError.badRequest('Sınıf listesi yüklenmeden devam edilemez.');
  }
  markStepDone(exam, 1);
  return save(exam, user);
}

// ------------------------------------------------------------------ step 2: answer key

const plainMapping = (m: ICanonicalMapping): ICanonicalMapping => ({ booklet: m.booklet, positions: [...m.positions], options: m.options?.length ? [...m.options] : null });

/** E3: immutable snapshot of the key after every definitive change. */
async function recordAnswerKeyVersion(
  exam: ExamDocument,
  course: CourseDocument,
  user: UserDocument,
  source: AnswerKeySource,
  reason?: string,
  sourceDetail?: string,
) {
  const last = await AnswerKeyVersion.findOne({ exam: exam._id }).sort({ version: -1 }).select('version').lean();
  return AnswerKeyVersion.create({
    exam: exam._id,
    course: course._id,
    version: (last?.version ?? 0) + 1,
    questionCount: exam.questionCount ?? 0,
    bookletCount: exam.bookletCount,
    maxScore: exam.maxScore,
    mcMaxScore: exam.mcMaxScore,
    distributeEvenly: exam.distributeEvenly,
    allowMultipleAnswers: exam.allowMultipleAnswers,
    booklets: exam.booklets.map((b) => ({ code: b.code, answerKey: b.answerKey.map((a) => ({ question: a.question, accepted: [...a.accepted], points: a.points })) })),
    cancelledQuestions: [...exam.cancelledQuestions],
    cancelPolicy: exam.cancelPolicy,
    canonicalMap: exam.canonicalMap.map(plainMapping),
    source,
    sourceDetail,
    reason,
    createdBy: user._id,
    createdByName: displayName(user),
  });
}

/**
 * E2: puts an earlier answer-key version back (as a new version, source GERI_ALMA).
 * Only when the question and booklet counts are unchanged, so no grading data is lost.
 */
export async function restoreAnswerKeyVersion(
  exam: ExamDocument,
  course: CourseDocument,
  user: UserDocument,
  target: { version: number; questionCount: number; bookletCount: number; booklets: IExam['booklets']; maxScore: number | null; mcMaxScore: number | null; distributeEvenly: boolean; allowMultipleAnswers: boolean; cancelledQuestions: number[]; cancelPolicy: CancelPolicy; canonicalMap: ICanonicalMapping[] },
  reason: string,
) {
  requireType(exam, 'MULTIPLE_CHOICE', 'MIXED');
  if (target.questionCount !== exam.questionCount || target.bookletCount !== exam.bookletCount) {
    throw AppError.badRequest('Soru veya kitapçık sayısı değiştiği için bu sürüme otomatik dönülemez; cevap anahtarını elle düzenleyin.');
  }
  exam.booklets = target.booklets;
  exam.maxScore = target.maxScore;
  exam.mcMaxScore = target.mcMaxScore;
  exam.distributeEvenly = target.distributeEvenly;
  exam.allowMultipleAnswers = target.allowMultipleAnswers;
  exam.cancelledQuestions = target.cancelledQuestions;
  exam.cancelPolicy = target.cancelPolicy;
  exam.canonicalMap = target.canonicalMap;
  regrade(exam);
  syncMatchingProgress(exam);
  await save(exam, user);
  const version = await recordAnswerKeyVersion(exam, course, user, 'GERI_ALMA', reason, `Sürüm ${target.version} içeriğine dönüldü`);
  await audit(user, {
    action: 'ANSWER_KEY_SAVED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examLabel(exam)}: cevap anahtarı sürüm ${version.version} (sürüm ${target.version} içeriği) kaydedildi.`,
    reason,
  });
  return exam;
}

export async function listAnswerKeyVersions(exam: ExamDocument) {
  return AnswerKeyVersion.find({ exam: exam._id }).sort({ version: -1 }).lean();
}

/** Open questions of a MIXED exam are numbered after the multiple-choice questions. */
function renumberOpenQuestions(exam: ExamDocument, mcCount: number) {
  if (exam.evaluationType !== 'MIXED') return;
  const map = new Map<number, number>();
  exam.openQuestions = exam.openQuestions.map((q, i) => {
    map.set(q.question, mcCount + i + 1);
    return { question: mcCount + i + 1, maxScore: q.maxScore };
  });
  for (const s of exam.studentResults) {
    for (const r of s.questionResults) if (r.status === 'SCORED' && map.has(r.question)) r.question = map.get(r.question)!;
  }
  for (const o of exam.learningOutcomes) {
    o.questions = o.questions.map((q) => (q > (exam.questionCount ?? 0) ? map.get(q) ?? q : q)).filter((q) => q <= mcCount + exam.openQuestions.length);
  }
}

export async function saveAnswerKey(exam: ExamDocument, input: AnswerKeyInput, user: UserDocument, course: CourseDocument) {
  requireType(exam, 'MULTIPLE_CHOICE', 'MIXED');
  requireStep(exam, 2);
  const draft = !!input.draft;
  if (draft && exam.completedStep >= 2) {
    throw AppError.badRequest('Tamamlanmış bir cevap anahtarı taslak olarak kaydedilemez. Tüm alanları doldurup kaydedin.');
  }

  const { maxScore, questionCount, bookletCount, distributeEvenly, allowMultipleAnswers } = input;
  const codes = bookletCodes(bookletCount);
  const evenPoints = distributePoints(maxScore, questionCount);
  const errors: string[] = [];

  const booklets = codes.map((code) => {
    const source = input.booklets.find((b) => b.code === code);
    const items = Array.from({ length: questionCount }, (_, i) => {
      const item = source?.answerKey.find((a) => a.question === i + 1);
      const accepted = [...new Set(item?.accepted ?? [])].sort();
      return {
        question: i + 1,
        accepted,
        points: distributeEvenly ? evenPoints[i] : round2(item?.points ?? 0),
      };
    });
    return { code, answerKey: items };
  });

  const cancelled = [...new Set(input.cancelledQuestions ?? [])].sort((a, b) => a - b);
  const invalidCancel = cancelled.filter((q) => q < 1 || q > questionCount);
  if (invalidCancel.length) errors.push(`İptal edilen soru numaraları geçersiz: ${invalidCancel.join(', ')}.`);
  if (cancelled.length >= questionCount) errors.push('Sınavdaki soruların tamamı iptal edilemez.');

  // A changed question count makes earlier booklet mappings meaningless.
  const mappingReset = exam.questionCount !== questionCount || exam.bookletCount !== bookletCount;
  const nextMap = mappingReset ? [] : exam.canonicalMap.filter((m) => codes.includes(m.booklet));

  if (!draft) {
    for (const b of booklets) {
      const isCancelled = (q: number) => {
        if (!cancelled.length) return false;
        const pos = positionsFor({ bookletCount, questionCount, canonicalMap: nextMap }, b.code);
        return !!pos && cancelled.some((k) => pos[k - 1] === q);
      };
      const missing = b.answerKey.filter((a) => a.accepted.length === 0 && !isCancelled(a.question)).map((a) => a.question);
      if (missing.length > 0) {
        errors.push(`Kitapçık ${b.code}: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ' …' : ''} numaralı soruların doğru cevabı seçilmedi.`);
      }
      if (!allowMultipleAnswers && b.answerKey.some((a) => a.accepted.length > 1)) {
        errors.push(`Kitapçık ${b.code}: Birden fazla doğru şık seçilen sorular var. "Birden fazla şıkkı doğru kabul et" seçeneğini açın veya tek şık bırakın.`);
      }
      const total = round2(b.answerKey.reduce((s, a) => s + a.points, 0));
      if (Math.abs(total - maxScore) > 0.01) {
        errors.push(`Kitapçık ${b.code}: Soru puanlarının toplamı (${total}) maksimum puana (${maxScore}) eşit olmalıdır.`);
      }
    }
    if (cancelled.length && bookletCount > 1 && missingMappings({ bookletCount, questionCount, canonicalMap: nextMap }).length) {
      errors.push('Çok kitapçıklı sınavda soru iptal etmek için önce "Kitapçık Soru Eşlemesi" tamamlanmalıdır; aksi halde diğer kitapçıklarda hangi sorunun iptal edileceği bilinemez.');
    }
    // A saved option mapping must still agree with the new keys.
    const mapped = nextMap.filter((m) => m.options?.length);
    if (mapped.length) errors.push(...validateCanonicalMap({ bookletCount, questionCount, booklets, cancelledQuestions: cancelled }, mapped).map((i) => i.message));
    if (exam.evaluationType === 'MIXED' && exam.openQuestions.length === 0) {
      errors.push('Karma sınavda en az bir açık uçlu soru tanımlanmalıdır.');
    }
  }

  const hasApprovedKey = !draft && (await AnswerKeyVersion.exists({ exam: exam._id }));
  if (hasApprovedKey && !input.reason) {
    errors.push('Onaylanmış bir cevap anahtarını değiştirmek için değişiklik gerekçesi yazmalısınız.');
  }

  if (errors.length > 0) {
    throw AppError.badRequest(errors[0], errors.map((message) => ({ field: 'booklets', message })));
  }

  const before = { questionCount: exam.questionCount, bookletCount: exam.bookletCount, maxScore: exam.maxScore, cancelledQuestions: [...exam.cancelledQuestions], cancelPolicy: exam.cancelPolicy };
  if (exam.evaluationType === 'MIXED') {
    renumberOpenQuestions(exam, questionCount);
    exam.mcMaxScore = maxScore;
    exam.maxScore = round2(maxScore + exam.openQuestions.reduce((s, q) => s + q.maxScore, 0));
  } else {
    exam.maxScore = maxScore;
  }
  Object.assign(exam, { questionCount, bookletCount, distributeEvenly, allowMultipleAnswers });
  exam.booklets = booklets;
  exam.cancelledQuestions = cancelled;
  if (input.cancelPolicy) exam.cancelPolicy = input.cancelPolicy as CancelPolicy;
  exam.canonicalMap = nextMap;
  if (!draft) markStepDone(exam, 2);
  regrade(exam);
  syncMatchingProgress(exam);
  await save(exam, user);

  if (!draft) {
    const previous = await AnswerKeyVersion.findOne({ exam: exam._id }).sort({ version: -1 }).select('version').lean();
    const version = await recordAnswerKeyVersion(exam, course, user, (input.sourceType as AnswerKeySource) ?? 'MANUEL', input.reason, input.source);
    await audit(user, {
      action: 'ANSWER_KEY_SAVED',
      reason: input.reason,
      ...(previous && { undo: { kind: 'ANSWER_KEY', exam: exam._id.toString(), toVersion: previous.version, createdVersion: version.version } }),
      entityType: 'Exam',
      entityId: exam._id,
      course: course._id,
      department: course.department,
      summary: `${course.courseCode} ${examLabel(exam)}: cevap anahtarı sürüm ${version.version} kaydedildi (${bookletCount} kitapçık, ${questionCount} soru${cancelled.length ? `, iptal: ${cancelled.join(', ')}` : ''}${input.source ? `, kaynak: ${input.source}` : ''}).`,
      before,
      after: { questionCount, bookletCount, maxScore: exam.maxScore, cancelledQuestions: cancelled, cancelPolicy: exam.cancelPolicy },
    });
  }
  return { exam, mappingReset: mappingReset && exam.canonicalMap.length === 0 && bookletCount > 1 };
}

/** Key of a booklet computed from booklet A and the mapping. Points follow the question unless they are shared evenly. */
function derivedKey(exam: ExamDocument, m: ICanonicalMapping) {
  const a = exam.booklets.find((b) => b.code === 'A')!.answerKey;
  const own = exam.booklets.find((b) => b.code === m.booklet)?.answerKey ?? [];
  return m.positions
    .map((pos, i) => {
      const item = a.find((x) => x.question === i + 1)!;
      return {
        question: pos,
        accepted: item.accepted.map((l) => toBookletLetter(m.options![i], l)).filter((l): l is string => !!l).sort(),
        points: exam.distributeEvenly ? own.find((x) => x.question === pos)?.points ?? item.points : item.points,
      };
    })
    .sort((x, y) => x.question - y.question);
}

/** Teacher-defined identity of questions across booklets ("Kitapçık Soru Eşlemesi"). */
export async function saveCanonicalMap(
  exam: ExamDocument,
  input: ICanonicalMapping[],
  user: UserDocument,
  course: CourseDocument,
  reason?: string,
  /** Write the keys of the mapped booklets from booklet A's approved key and the mapping. */
  deriveKeys = false,
  /** New number of booklets: booklets may be added together with their mapping and derived keys. */
  bookletCount?: number,
) {
  const map = input.map(plainMapping);
  requireType(exam, 'MULTIPLE_CHOICE', 'MIXED');
  requireStep(exam, 2);
  if (bookletCount && bookletCount !== exam.bookletCount) {
    const added = bookletCodes(bookletCount).filter((c) => c !== 'A');
    const without = added.filter((c) => !map.some((m) => m.booklet === c));
    if (!deriveKeys || without.length) throw AppError.badRequest(`Kitapçık sayısını değiştirirken bütün kitapçıkların soru ve şık eşlemesi birlikte kaydedilmelidir${without.length ? ` (eksik: ${without.join(', ')})` : ''}.`);
    const a = exam.booklets.find((b) => b.code === 'A');
    exam.bookletCount = bookletCount;
    exam.booklets = bookletCodes(bookletCount).map((code) => {
      const own = exam.booklets.find((b) => b.code === code);
      return own ? { code, answerKey: own.answerKey.map((k) => ({ question: k.question, accepted: [...k.accepted], points: k.points })) } : { code, answerKey: (a?.answerKey ?? []).map((k) => ({ question: k.question, accepted: [], points: k.points })) };
    });
  }
  if (!exam.questionCount || exam.booklets.length === 0) throw AppError.badRequest('Önce cevap anahtarında soru ve kitapçık sayısını kaydedin.');
  if (exam.bookletCount === 1) throw AppError.badRequest('Tek kitapçıklı sınavda soru eşlemesi gerekmez.');
  if (deriveKeys) {
    const missingOptions = map.filter((m) => !m.options?.length).map((m) => m.booklet);
    if (missingOptions.length) throw AppError.badRequest(`Anahtarın türetilebilmesi için ${missingOptions.join(', ')} kitapçığının şık sırası tanımlanmalıdır.`);
    const a = exam.booklets.find((b) => b.code === 'A');
    if (!a || a.answerKey.some((k) => !k.accepted.length && !exam.cancelledQuestions.includes(k.question))) throw AppError.badRequest('Önce A kitapçığının cevap anahtarını tamamlayın; diğer anahtarlar ondan türetilir.');
  }
  const issues = validateCanonicalMap(exam, map, deriveKeys);
  if (issues.length) throw AppError.badRequest(issues[0].message, issues.map((i) => ({ field: i.booklet, message: i.message })));
  if (exam.cancelledQuestions.length && missingMappings({ ...exam.toObject(), canonicalMap: map }).length) {
    throw AppError.badRequest('İptal edilmiş soru varken tüm kitapçıkların eşlemesi tamamlanmalıdır.');
  }
  const before = exam.canonicalMap.map(plainMapping);
  // Correcting an already saved mapping changes analysis results: it needs a recorded reason.
  const changesSaved = before.some((old) => {
    const next = map.find((m) => m.booklet === old.booklet);
    // Adding the option order to a mapping that had none is completion, not a correction.
    return !next || next.positions.join(',') !== old.positions.join(',') || (!!old.options?.length && (next.options ?? []).join(',') !== old.options.join(','));
  });
  const derived = deriveKeys ? map.map((m) => ({ code: m.booklet, answerKey: derivedKey(exam, m) })) : [];
  const overwrites = derived.filter((d) => {
    const old = exam.booklets.find((b) => b.code === d.code)?.answerKey ?? [];
    return old.some((o) => o.accepted.length && [...o.accepted].sort().join() !== (d.answerKey.find((x) => x.question === o.question)?.accepted ?? []).join());
  });
  if (overwrites.length && !reason) {
    throw AppError.badRequest(`${overwrites.map((o) => o.code).join(', ')} kitapçığının mevcut cevap anahtarı değişecek. Onaylamak için gerekçe girin.`, [{ field: 'reason', message: 'Gerekçe zorunludur.' }]);
  }
  if (changesSaved && !reason) throw AppError.badRequest('Kaydedilmiş eşlemeyi değiştirmek için gerekçe girin.', [{ field: 'reason', message: 'Gerekçe zorunludur.' }]);
  exam.canonicalMap = map;
  for (const d of derived) {
    const target = exam.booklets.find((b) => b.code === d.code);
    if (target) target.answerKey = d.answerKey;
  }
  if (derived.length) exam.markModified('booklets');
  // With every booklet's key known, "Cevap Anahtarı" is complete.
  const keysComplete = exam.booklets.length === exam.bookletCount && exam.booklets.every((b) => b.answerKey.every((k) => k.accepted.length > 0)) && !(exam.evaluationType === 'MIXED' && exam.openQuestions.length === 0);
  const completes = derived.length > 0 && keysComplete && exam.completedStep < 2;
  if (completes) markStepDone(exam, 2);
  regrade(exam);
  syncMatchingProgress(exam);
  await save(exam, user);
  // The mapping decides which booklet questions a cancellation hits, so it is part of the key history.
  if (completes || (await AnswerKeyVersion.exists({ exam: exam._id }))) {
    await recordAnswerKeyVersion(exam, course, user, 'KITAPCIK_ESLEME', reason, derived.length ? `Eşleme kaydedildi; ${derived.map((d) => d.code).join(', ')} anahtarı A kitapçığından türetildi` : 'Kitapçık soru ve şık eşlemesi güncellendi');
  }
  await audit(user, {
    action: 'CANONICAL_MAP_SAVED',
    reason,
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examLabel(exam)}: kitapçık eşlemesi kaydedildi (${map.map((m) => `${m.booklet}: soru${m.options?.length ? ' ve şık' : ''} sırası`).join(', ')}${derived.length ? '; anahtarlar A kitapçığından türetildi' : ''}).`,
    before,
    after: exam.canonicalMap,
  });
  return exam;
}

// ------------------------------------------------------------------ step 3: matching

export async function afterMatchingChange(exam: ExamDocument, user: UserDocument) {
  regrade(exam);
  syncMatchingProgress(exam);
  return save(exam, user);
}

export function requireMatchingStep(exam: ExamDocument) {
  requireType(exam, 'MULTIPLE_CHOICE', 'MIXED');
  requireStep(exam, stepNo(exam, 'MATCHING'));
}

export async function completeMatchingStep(exam: ExamDocument, user: UserDocument) {
  requireMatchingStep(exam);
  const { summary } = buildMatchingView(exam);
  if (!summary.canComplete) {
    const parts: string[] = [];
    if (summary.conflicts) parts.push(`${summary.conflicts} çakışan`);
    if (summary.needsReview) parts.push(`${summary.needsReview} manuel kontrol gereken`);
    throw AppError.badRequest(
      parts.length > 0
        ? `Devam etmeden önce ${parts.join(' ve ')} kaydı çözmelisiniz.`
        : 'Devam etmek için en az bir öğrencinin eşleşmesi gerekir.',
    );
  }
  regrade(exam);
  markStepDone(exam, stepNo(exam, 'MATCHING'));
  return save(exam, user);
}

// ------------------------------------------------------------------ grades

function findStudent(exam: ExamDocument, studentId: string) {
  const student = exam.studentResults.find((s) => s._id.toString() === studentId);
  if (!student) throw AppError.notFound('Öğrenci bulunamadı.');
  return student;
}

/** Grade editing is available once results exist (MC/MIXED: "Not Düzenleme"; open-ended: after score entry). */
function requireGradesStep(exam: ExamDocument) {
  requireStep(exam, stepNo(exam, exam.evaluationType === 'OPEN_ENDED' ? 'LEARNING_OUTCOMES' : 'GRADES'));
}

export async function setManualScore(
  exam: ExamDocument,
  studentId: string,
  newValue: number | null,
  reason: string,
  user: UserDocument,
  course: CourseDocument,
) {
  requireGradesStep(exam);
  const student = findStudent(exam, studentId);
  if (!student.attended) throw AppError.badRequest('Sınava girmeyen öğrencinin puanı düzenlenemez.');
  if (newValue === null && student.manualScore === null) {
    throw AppError.badRequest('Bu öğrencinin puanı zaten otomatik hesaplanan puandır.');
  }
  if (newValue !== null && exam.maxScore !== null && newValue > exam.maxScore) {
    throw AppError.badRequest(`Puan, sınavın maksimum puanını (${exam.maxScore}) aşamaz.`);
  }

  const oldValue = student.finalScore;
  const previousManual = student.manualScore;
  student.manualScore = newValue === null ? null : round2(newValue);
  student.finalScore = computeFinalScore(student, exam.maxScore);
  student.history.push(
    historyEntry(user, { type: newValue === null ? 'MANUAL_SCORE_CLEARED' : 'MANUAL_SCORE', field: 'finalScore', oldValue, newValue: student.finalScore, reason }),
  );
  await save(exam, user);
  await audit(user, {
    action: 'GRADE_CHANGED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examLabel(exam)}: ${student.studentNumber} puanı ${oldValue ?? '-'} → ${student.finalScore ?? '-'}.`,
    before: { finalScore: oldValue, manualScore: previousManual },
    after: { finalScore: student.finalScore, manualScore: student.manualScore },
    reason,
    undo: { kind: 'MANUAL_SCORE', exam: exam._id.toString(), student: student._id.toString(), previousManual, appliedManual: student.manualScore },
  });
  return student;
}

export async function addBonus(
  exam: ExamDocument,
  studentIds: 'all' | string[],
  points: number,
  reason: string,
  user: UserDocument,
  course: CourseDocument,
) {
  requireGradesStep(exam);
  const ids = studentIds === 'all' ? null : new Set(studentIds);
  const targets = exam.studentResults.filter((s) => s.attended && (!ids || ids.has(s._id.toString())));
  if (targets.length === 0) throw AppError.badRequest('Bonus eklenecek, sınava girmiş öğrenci bulunamadı.');

  const now = new Date();
  for (const s of targets) {
    const old = s.bonus ?? 0;
    s.bonus = round2(old + points);
    s.finalScore = computeFinalScore(s, exam.maxScore);
    s.history.push(historyEntry(user, { type: 'BONUS', field: 'bonus', oldValue: old, newValue: s.bonus, reason }, now));
  }
  await save(exam, user);
  await audit(user, {
    action: 'BONUS_ADDED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examLabel(exam)}: ${targets.length} öğrenciye ${points} bonus puan.`,
    reason,
    undo: { kind: 'BONUS', exam: exam._id.toString(), students: targets.map((t) => t._id.toString()), points },
  });
  return targets.length;
}

export async function uploadProjectScoresFile(exam: ExamDocument, upload: ProcessedUpload, user: UserDocument) {
  requireGradesStep(exam);
  const parsed = await parseProjectScores(upload.buffer);
  const byNumber = new Map(exam.studentResults.map((s) => [s.studentNumber, s]));
  const errors = [...parsed.errors];
  const now = new Date();
  let updated = 0;

  for (const row of parsed.scores) {
    const student = byNumber.get(row.studentNumber);
    if (!student) {
      errors.push(`Satır ${row.row}: ${row.studentNumber} numaralı öğrenci sınıf listesinde bulunamadı.`);
      continue;
    }
    if (student.projectScore !== row.score) {
      student.history.push(
        historyEntry(user, { type: 'PROJECT_SCORE', field: 'projectScore', oldValue: student.projectScore, newValue: row.score, reason: `Proje notları dosyası: ${upload.originalName}` }, now),
      );
      student.projectScore = row.score;
    }
    updated++;
  }

  if (updated === 0) {
    throw AppError.badRequest(
      'Proje notları dosyasındaki hiçbir kayıt sınıf listesiyle eşleşmedi.',
      errors.slice(0, 50).map((message) => ({ field: 'file', message })),
    );
  }
  exam.set('files.projectScores', fileMeta(upload, user, updated, errors.slice(0, 50)));
  await save(exam, user);
  return { updated, errors };
}

export async function completeGradesStep(exam: ExamDocument, user: UserDocument) {
  requireType(exam, 'MULTIPLE_CHOICE', 'MIXED');
  const step = stepNo(exam, 'GRADES');
  requireStep(exam, step);
  markStepDone(exam, step);
  return save(exam, user);
}

// ------------------------------------------------------------------ learning outcomes (last step)

interface OutcomeInput {
  _id?: string;
  code: string;
  description: string;
  questions: number[];
  externalRef?: string;
}

export async function saveLearningOutcomes(
  exam: ExamDocument,
  outcomes: OutcomeInput[],
  complete: boolean,
  user: UserDocument,
  course: CourseDocument,
  definitionVersion?: number,
) {
  const lastStep = stepCount(exam);
  requireStep(exam, lastStep);
  const questionCount = totalQuestionCount(exam);

  const codes = new Set<string>();
  for (const o of outcomes) {
    const key = o.code.toLocaleUpperCase('tr-TR');
    if (codes.has(key)) throw AppError.badRequest(`"${o.code}" kodu birden fazla öğrenme çıktısında kullanılmış.`);
    codes.add(key);
    const invalid = o.questions.filter((q) => q > questionCount);
    if (invalid.length > 0) throw AppError.badRequest(`Sınavda ${invalid.join(', ')} numaralı soru bulunmuyor.`);
  }

  const mustBeComplete = complete || exam.status === EXAM_STATUS.COMPLETED;
  if (mustBeComplete) {
    if (outcomes.length === 0) throw AppError.badRequest('En az bir öğrenme çıktısı tanımlamalısınız.');
    const empty = outcomes.filter((o) => o.questions.length === 0);
    if (empty.length > 0) {
      throw AppError.badRequest(`${empty.map((o) => o.code).join(', ')} öğrenme çıktısı için en az bir soru işaretlemelisiniz.`);
    }
  }

  // Outcomes copied from Bologna keep the exact definition version; their text must match that version.
  let bolognaOutcomes: Map<string, string> | null = null;
  if (definitionVersion !== undefined) {
    if (!course.courseDefinition) throw AppError.badRequest('Bu ders bir Bologna ders tanımına bağlı değil.');
    const version = await CourseDefinitionVersion.findOne({ definition: course.courseDefinition, version: definitionVersion }).lean();
    if (!version) throw AppError.badRequest('Belirtilen Bologna sürümü bulunamadı.');
    bolognaOutcomes = new Map(version.snapshot.outcomes.map((o) => [o.code, o.description]));
  }

  const existing = new Set(exam.learningOutcomes.map((o) => o._id.toString()));
  exam.learningOutcomes = outcomes.map((o) => {
    const external = !!bolognaOutcomes && !!o.externalRef && bolognaOutcomes.get(o.externalRef) === o.description.trim();
    return {
      _id: o._id && existing.has(o._id) ? new Types.ObjectId(o._id) : new Types.ObjectId(),
      code: o.code.trim(),
      description: o.description.trim(),
      questions: [...new Set(o.questions)].sort((a, b) => a - b),
      source: external ? ('EXTERNAL' as const) : ('MANUAL' as const),
      ...(external && { externalRef: o.externalRef, definitionVersion }),
    };
  });
  exam.outcomeSource =
    bolognaOutcomes && exam.learningOutcomes.some((o) => o.source === 'EXTERNAL')
      ? { definition: course.courseDefinition!, version: definitionVersion! }
      : null;
  if (complete) markStepDone(exam, lastStep);
  return save(exam, user);
}

// ------------------------------------------------------------------ open-ended questions (OPEN_ENDED and MIXED)

function openScoresComplete(exam: ExamDocument) {
  const numbers = new Set(exam.openQuestions.map((q) => q.question));
  const attended = exam.studentResults.filter((s) => s.attended);
  return (
    attended.length > 0 &&
    attended.every((s) => s.questionResults.filter((r) => r.status === 'SCORED' && numbers.has(r.question)).length === exam.openQuestions.length)
  );
}

export async function saveOpenQuestions(exam: ExamDocument, maxScores: number[], complete: boolean, user: UserDocument) {
  requireType(exam, 'OPEN_ENDED', 'MIXED');
  requireStep(exam, 2);
  const offset = exam.evaluationType === 'MIXED' ? exam.questionCount ?? 0 : 0;
  exam.openQuestions = maxScores.map((maxScore, i) => ({ question: offset + i + 1, maxScore: round2(maxScore) }));
  const openTotal = round2(maxScores.reduce((s, n) => s + n, 0));
  if (exam.evaluationType === 'MIXED') {
    exam.maxScore = exam.mcMaxScore !== null ? round2(exam.mcMaxScore + openTotal) : exam.maxScore;
  } else {
    exam.questionCount = maxScores.length;
    exam.maxScore = openTotal;
  }
  const total = totalQuestionCount(exam);
  exam.learningOutcomes.forEach((o) => {
    o.questions = o.questions.filter((q) => q <= total);
  });
  regrade(exam);
  if (complete && exam.evaluationType === 'OPEN_ENDED') markStepDone(exam, 2);
  // New questions make previously complete score entry incomplete.
  const scores = stepNo(exam, 'SCORES');
  if (exam.completedStep >= scores && !openScoresComplete(exam)) setCompletedStep(exam, scores - 1);
  return save(exam, user);
}

export async function saveOpenScores(
  exam: ExamDocument,
  entries: { studentId: string; attended: boolean; scores: (number | null)[] }[],
  complete: boolean,
  user: UserDocument,
) {
  requireType(exam, 'OPEN_ENDED', 'MIXED');
  const step = stepNo(exam, 'SCORES');
  requireStep(exam, step);
  const mixed = exam.evaluationType === 'MIXED';
  const questions = exam.openQuestions;
  const scoresWereComplete = exam.completedStep >= step;
  const now = new Date();

  for (const entry of entries) {
    const student = findStudent(exam, entry.studentId);
    const before = student.finalScore;
    // MIXED: attendance comes from the optical matching and cannot be changed here.
    if (!mixed) student.attended = entry.attended;
    const keep = mixed ? student.questionResults.filter((r) => r.status !== 'SCORED') : [];
    if (!student.attended) {
      student.questionResults = keep;
    } else {
      if (entry.scores.length > questions.length) throw AppError.badRequest('Soru sayısından fazla puan gönderildi.');
      student.questionResults = keep;
      entry.scores.forEach((score, i) => {
        if (score === null || score === undefined) return;
        const q = questions[i];
        if (score > q.maxScore) {
          throw AppError.badRequest(`${student.studentNumber}: Soru ${q.question} için puan en fazla ${q.maxScore} olabilir.`);
        }
        student.questionResults.push({ question: q.question, answer: '', status: 'SCORED', earned: round2(score), source: 'MANUAL' });
      });
    }
    regrade(exam);
    // After the step is completed, changes to a student's total are audited.
    if (scoresWereComplete && before !== student.finalScore) {
      student.history.push(
        historyEntry(user, { type: 'MANUAL_SCORE', field: 'finalScore', oldValue: before, newValue: student.finalScore, reason: 'Açık uçlu not girişi güncellendi' }, now),
      );
    }
  }

  if (complete) {
    const numbers = new Set(questions.map((q) => q.question));
    const missing = exam.studentResults.filter(
      (s) => s.attended && s.questionResults.filter((r) => r.status === 'SCORED' && numbers.has(r.question)).length !== questions.length,
    );
    if (missing.length > 0) {
      throw AppError.badRequest(
        `${missing.length} öğrencinin puanları eksik: ${missing.slice(0, 5).map((s) => s.studentNumber).join(', ')}${missing.length > 5 ? ' …' : ''}`,
      );
    }
    if (!exam.studentResults.some((s) => s.attended)) throw AppError.badRequest('En az bir öğrenci sınava girmiş olmalıdır.');
    markStepDone(exam, step);
  } else if (scoresWereComplete && !openScoresComplete(exam)) {
    setCompletedStep(exam, step - 1);
  }
  return save(exam, user);
}

// ------------------------------------------------------------------ analysis (basic; detailed analysis is Phase 4)

export function buildAnalysis(exam: ExamDocument) {
  const scores = exam.studentResults.filter((s) => s.attended && s.finalScore !== null).map((s) => s.finalScore as number);
  const max = exam.maxScore ?? 100;
  const sorted = [...scores].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = n ? scores.reduce((a, b) => a + b, 0) / n : 0;
  const median = n ? (n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2) : 0;
  const std = n ? Math.sqrt(scores.reduce((s, x) => s + (x - mean) ** 2, 0) / n) : 0;

  const distribution = Array.from({ length: 10 }, (_, i) => ({
    range: `${i * 10}-${i === 9 ? 100 : i * 10 + 9}`,
    count: 0,
  }));
  for (const s of scores) distribution[Math.min(9, Math.floor((s / max) * 10))].count++;

  return {
    studentCount: exam.studentResults.length,
    attendedCount: n,
    absentCount: exam.studentResults.filter((s) => !s.attended).length,
    maxScore: exam.maxScore,
    average: round2(mean),
    median: round2(median),
    highest: n ? sorted[n - 1] : null,
    lowest: n ? sorted[0] : null,
    standardDeviation: round2(std),
    /** Share of attending students at or above half of the maximum score. */
    aboveHalfCount: scores.filter((s) => s >= max / 2).length,
    distribution,
    learningOutcomeCount: exam.learningOutcomes.length,
    questionCount: totalQuestionCount(exam),
    cancelledQuestions: exam.cancelledQuestions,
  };
}
