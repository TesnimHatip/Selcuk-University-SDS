import { Types } from 'mongoose';
import { Course } from '../models/Course';
import { CourseInstructor, ACTIVE_ASSIGNMENT } from '../models/CourseInstructor';
import { Exam, type ExamDocument } from '../models/Exam';
import { QuestionBankItem, type IQuestionBankItem } from '../models/Phase4';
import type { UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { EXAM_STATUS, ROLES, effectiveRole } from '../utils/constants';
import { audit, displayName } from './auditService';
import { assertCourseAccess, getAssignment } from './courseAccessService';
import { examLabel } from './exams/examService';
import { buildExamAnalysis } from './analysis/analysisService';
import { totalQuestionCount } from './exams/grading';
import { analysisOptionsFor } from './analysis/outcomeService';
import { headDepartmentIds } from './scopeService';

/**
 * "Soru Bankası". Visibility:
 *  - KISISEL: only the owner;
 *  - DERS: instructors assigned to any offering of the same course (Bologna definition or code);
 *  - BOLUM: staff of the department's courses and its head.
 * Dekanlık does not see personal items of instructors. Only the owner edits or deletes.
 */

async function scopeOf(user: UserDocument) {
  const assigned = await CourseInstructor.find({ instructor: user._id, ...ACTIVE_ASSIGNMENT }).select('course').lean();
  const courses = await Course.find({ _id: { $in: assigned.map((a) => a.course) } }).select('courseDefinition courseCode department').lean();
  return {
    definitions: courses.map((c) => c.courseDefinition).filter(Boolean) as Types.ObjectId[],
    codes: [...new Set(courses.map((c) => c.courseCode))],
    departments: [...courses.map((c) => c.department).filter(Boolean), ...(await headDepartmentIds(user._id))] as Types.ObjectId[],
  };
}

async function visibilityFilter(user: UserDocument) {
  if (effectiveRole(user.role) === ROLES.DEKANLIK) return { $or: [{ owner: user._id }, { visibility: { $in: ['DERS', 'BOLUM'] } }] };
  const s = await scopeOf(user);
  return {
    $or: [
      { owner: user._id },
      { visibility: 'DERS', courseDefinition: { $in: s.definitions } },
      { visibility: 'DERS', courseDefinition: null, courseCode: { $in: s.codes } },
      { visibility: 'BOLUM', department: { $in: s.departments } },
    ],
  };
}

export async function listItems(user: UserDocument, q: { courseCode?: string; type?: string; search?: string; outcome?: string }) {
  const filter: Record<string, unknown> = { $and: [await visibilityFilter(user)] };
  if (q.courseCode) filter.courseCode = q.courseCode.toUpperCase();
  if (q.type) filter.type = q.type;
  if (q.outcome) filter.outcomeCodes = q.outcome;
  if (q.search) filter.text = { $regex: q.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const items = await QuestionBankItem.find(filter).sort({ updatedAt: -1 }).limit(300).lean();
  return items.map((i) => ({ ...i, editable: i.owner.equals(user._id), summary: usageSummary(i) }));
}

/** Average statistics over usages with reliable data (completed exams). */
function usageSummary(i: Pick<IQuestionBankItem, 'usages'>) {
  const s = i.usages.map((u) => u.stats).filter((x): x is NonNullable<typeof x> => !!x && x.n > 0);
  const avg = (k: 'correctPct' | 'difficulty' | 'discrimination' | 'meanScorePct') => {
    const v = s.map((x) => x[k]).filter((x): x is number => x !== null && x !== undefined);
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null;
  };
  return { usageCount: i.usages.length, measured: s.length, students: s.reduce((a, x) => a + x.n, 0), correctPct: avg('correctPct'), difficulty: avg('difficulty'), discrimination: avg('discrimination'), meanScorePct: avg('meanScorePct') };
}

export interface BankItemInput {
  courseId: string;
  type: 'COKTAN_SECMELI' | 'ACIK_UCLU';
  text: string;
  options: { label: string; text: string }[];
  answer: string[];
  points: number | null;
  outcomeCodes: string[];
  topic?: string;
  visibility: 'KISISEL' | 'DERS' | 'BOLUM';
}

export async function createItem(user: UserDocument, input: BankItemInput) {
  const { course } = await assertCourseAccess(user, input.courseId, 'read');
  const item = await QuestionBankItem.create({
    courseDefinition: course.courseDefinition,
    courseCode: course.courseCode,
    department: course.department,
    owner: user._id,
    ownerName: displayName(user),
    visibility: input.visibility,
    type: input.type,
    text: input.text.trim(),
    options: input.type === 'COKTAN_SECMELI' ? input.options : [],
    answer: input.type === 'COKTAN_SECMELI' ? input.answer : [],
    points: input.points,
    outcomeCodes: input.outcomeCodes,
    topic: input.topic,
    usages: [],
  });
  await audit(user, { action: 'QUESTION_BANK_SAVED', entityType: 'QuestionBankItem', entityId: item._id, course: course._id, department: course.department, summary: `${course.courseCode}: soru bankasına soru eklendi.` });
  return item;
}

async function ownItem(user: UserDocument, id: string) {
  if (!Types.ObjectId.isValid(id)) throw AppError.badRequest('Geçersiz kayıt.');
  const item = await QuestionBankItem.findById(id);
  if (!item) throw AppError.notFound('Soru bulunamadı.');
  if (!item.owner.equals(user._id)) throw AppError.forbidden('Bu soruyu yalnızca ekleyen öğretim elemanı değiştirebilir.');
  return item;
}

export async function updateItem(user: UserDocument, id: string, input: Partial<Omit<BankItemInput, 'courseId'>>) {
  const item = await ownItem(user, id);
  const fields = ['type', 'text', 'options', 'answer', 'points', 'outcomeCodes', 'topic', 'visibility'] as const;
  const before = Object.fromEntries(fields.map((f) => [f, item.get(f)]));
  item.set(input);
  if (item.type === 'ACIK_UCLU') {
    item.set({ options: [], answer: [] });
  }
  await item.save();
  // Edits are kept in the audit log (before/after) so earlier wording and points remain traceable.
  await audit(user, {
    action: 'QUESTION_BANK_SAVED',
    entityType: 'QuestionBankItem',
    entityId: item._id,
    department: item.department,
    summary: `${item.courseCode}: soru bankasındaki soru güncellendi.`,
    before,
    after: Object.fromEntries(fields.map((f) => [f, item.get(f)])),
  });
  return item;
}

export async function deleteItem(user: UserDocument, id: string) {
  const item = await ownItem(user, id);
  await item.deleteOne();
}

async function statsFor(exam: ExamDocument, question: number) {
  if (exam.status !== EXAM_STATUS.COMPLETED) return null;
  const course = await Course.findById(exam.course);
  if (!course) return null;
  const a = buildExamAnalysis(exam, await analysisOptionsFor(exam, course));
  const q = a.questions.find((x) => x.question === question);
  if (!q || q.cancelled) return null;
  return {
    n: q.n,
    correctPct: q.correctPct,
    difficulty: q.difficulty,
    discrimination: q.discrimination,
    meanScorePct: q.avgEarned !== null && q.maxPoints ? Math.round((q.avgEarned / q.maxPoints) * 10000) / 100 : null,
    computedAt: new Date(),
  };
}

/** Adds the approved questions of an exam to the bank, with their usage and statistics. */
export async function addFromExam(user: UserDocument, examId: string, questions: number[], visibility: BankItemInput['visibility']) {
  if (!Types.ObjectId.isValid(examId)) throw AppError.badRequest('Geçersiz sınav.');
  const exam = await Exam.findById(examId);
  if (!exam) throw AppError.notFound('Sınav bulunamadı.');
  const { course } = await assertCourseAccess(user, exam.course.toString(), 'read');
  const keyA = exam.booklets.find((b) => b.code === 'A')?.answerKey ?? [];
  const created = [];
  for (const n of questions) {
    const q = exam.questions.find((x) => x.question === n);
    const open = exam.openQuestions.find((x) => x.question === n);
    const text = q?.text ?? open?.text;
    if (!text) throw AppError.badRequest(`Soru ${n} için kayıtlı metin yok. Önce soru belgesini okutup onaylayın.`);
    const key = keyA.find((k) => k.question === n);
    created.push(
      await QuestionBankItem.create({
        courseDefinition: course.courseDefinition,
        courseCode: course.courseCode,
        department: course.department,
        owner: user._id,
        ownerName: displayName(user),
        visibility,
        type: open ? 'ACIK_UCLU' : 'COKTAN_SECMELI',
        text,
        options: q?.options ?? [],
        answer: key?.accepted ?? [],
        points: open?.maxScore ?? key?.points ?? null,
        outcomeCodes: [...new Set((exam.outcomeAllocations.length ? exam.outcomeAllocations.filter((a) => a.question === n).map((a) => a.outcome) : exam.learningOutcomes.filter((o) => o.questions.includes(n)).map((o) => o.code)))],
        usages: [{ exam: exam._id, question: n, term: course.term, courseCode: course.courseCode, stats: await statsFor(exam, n) }],
      }),
    );
  }
  await audit(user, { action: 'QUESTION_BANK_SAVED', entityType: 'Exam', entityId: exam._id, course: course._id, department: course.department, summary: `${course.courseCode} ${examLabel(exam)}: ${created.length} soru soru bankasına eklendi.` });
  return created;
}

/** Reuse: records a new usage of a visible item in an exam (statistics appear once the exam is completed). */
export async function useInExam(user: UserDocument, id: string, examId: string, question: number) {
  if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(examId)) throw AppError.badRequest('Geçersiz kayıt.');
  const item = await QuestionBankItem.findOne({ _id: id, ...(await visibilityFilter(user)) });
  if (!item) throw AppError.notFound('Soru bulunamadı veya görüntüleme yetkiniz yok.');
  const exam = await Exam.findById(examId);
  if (!exam) throw AppError.notFound('Sınav bulunamadı.');
  const { course } = await assertCourseAccess(user, exam.course.toString(), 'write');
  const total = totalQuestionCount(exam);
  if (!total || question > total) throw AppError.badRequest(total ? `Soru numarası 1 ile ${total} arasında olmalıdır.` : 'Önce sınavın soru sayısını kaydedin.');
  if (item.usages.some((u) => u.exam.equals(exam._id) && u.question === question)) throw AppError.conflict('Bu kullanım zaten kayıtlı.');
  item.usages.push({ exam: exam._id, question, term: course.term, courseCode: course.courseCode, stats: await statsFor(exam, question) });
  item.markModified('usages');
  await item.save();
  // A completed (finalized) exam is never changed from the question bank: only the usage
  // (link to that exam's question statistics) is recorded.
  if (exam.status !== EXAM_STATUS.COMPLETED && !exam.questions.some((q) => q.question === question)) {
    exam.questions.push({ question, text: item.text, format: item.type, options: item.options });
    exam.updatedBy = user._id;
    await exam.save();
  }
  return item;
}

/** Recomputes usage statistics from the current (shared) analysis. */
export async function refreshStats(user: UserDocument, id: string) {
  const item = await QuestionBankItem.findOne({ _id: id, ...(await visibilityFilter(user)) });
  if (!item) throw AppError.notFound('Soru bulunamadı.');
  for (const u of item.usages) {
    const exam = await Exam.findById(u.exam);
    if (!exam) continue;
    if (!(await getAssignment(user._id, exam.course)) && !item.owner.equals(user._id)) continue;
    u.stats = await statsFor(exam, u.question);
  }
  item.markModified('usages');
  await item.save();
  return { ...item.toObject(), summary: usageSummary(item) };
}
