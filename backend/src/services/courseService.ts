import { Types } from 'mongoose';
import { CourseDefinition } from '../models/Bologna';
import { Course, type CourseDocument } from '../models/Course';
import { ACTIVE_ASSIGNMENT, CourseInstructor } from '../models/CourseInstructor';
import { Exam } from '../models/Exam';
import { TermEvaluation } from '../models/Governance';
import { AcademicTerm, Department, termLabel } from '../models/Organization';
import { User, type UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import {
  ALL_EXAM_TYPES,
  ASSISTANT_ELIGIBLE_ROLES,
  EXAM_STATUS,
  EXAM_TYPE_LABELS,
  REPEATABLE_EXAM_TYPES,
  RESPONSIBLE_ELIGIBLE_ROLES,
  ROLES,
  storedRolesFor,
  type ExamType,
  type OfferingStatus,
} from '../utils/constants';
import { audit, displayName } from './auditService';
import { resolvePolicy } from './policyService';

const INSTRUCTOR_FIELDS = 'name surname email';

// ------------------------------------------------------------------ assignments (shared)

/** Course.instructors mirrors the active assignments for display. */
async function refreshInstructorMirror(course: CourseDocument) {
  const active = await CourseInstructor.find({ course: course._id, ...ACTIVE_ASSIGNMENT }).select('instructor').lean();
  course.instructors = active.map((a) => a.instructor);
  await course.save();
}

export async function listAssignments(courseId: Types.ObjectId) {
  return CourseInstructor.find({ course: courseId })
    .sort({ assignmentRole: 1, createdAt: 1 })
    .populate('instructor', `${INSTRUCTOR_FIELDS} role`)
    .populate('assignedBy', 'name surname')
    .populate('revokedBy', 'name surname')
    .lean();
}

/**
 * Sets the responsible instructors (SORUMLU) of an offering. Removed people
 * are marked KALDIRILDI (kept for the audit trail); assistants are untouched.
 */
/**
 * Who may teach an offering of a department: active instructors and department heads of
 * that department (or not yet bound to one). A Dekanlık account is an administrative
 * account and is eligible only when it belongs to this department (a dean who also teaches).
 */
/**
 * Who can be made responsible for a course of the department: instructors of the department (or without a
 * department) and the Dekanlık accounts of the same faculty. A Dekanlık account does not need a department of
 * its own; being assigned gives it this course only, and the assignment is what the backend checks later.
 */
export function teachingEligibilityFilter(departmentId: Types.ObjectId | null, facultyId: Types.ObjectId | null = null) {
  const teaching = RESPONSIBLE_ELIGIBLE_ROLES.filter((r) => r !== ROLES.DEKANLIK);
  const deanScopes = [...(departmentId ? [{ department: departmentId }] : []), ...(facultyId ? [{ faculty: facultyId }] : [])];
  return {
    isActive: true,
    $or: [
      { role: { $in: storedRolesFor(teaching) }, department: { $in: [departmentId, null] } },
      ...deanScopes.map((scope) => ({ role: { $in: storedRolesFor([ROLES.DEKANLIK]) }, ...scope })),
    ],
  };
}

/** Faculty of a department, for the eligibility of Dekanlık accounts. */
export async function facultyOfDepartment(departmentId: Types.ObjectId | null): Promise<Types.ObjectId | null> {
  if (!departmentId) return null;
  const department = await Department.findById(departmentId).select('faculty').lean();
  return (department?.faculty as Types.ObjectId | undefined) ?? null;
}

export async function setResponsibleInstructors(actor: UserDocument, course: CourseDocument, instructorIds: string[]) {
  const ids = [...new Set(instructorIds)].map((id) => new Types.ObjectId(id));
  const count = await User.countDocuments({ _id: { $in: ids }, ...teachingEligibilityFilter(course.department, await facultyOfDepartment(course.department)) });
  if (count !== ids.length) {
    throw AppError.badRequest('Seçilen öğretim elemanlarından biri bulunamadı, pasif durumda veya sorumlu öğretim elemanı olarak atanamaz.');
  }
  const now = new Date();
  const existing = await CourseInstructor.find({ course: course._id });
  const before = existing.filter((a) => a.status !== 'KALDIRILDI' && a.assignmentRole !== 'YARDIMCI').map((a) => a.instructor.toString());

  for (const a of existing) {
    const keep = ids.some((id) => id.equals(a.instructor));
    if (a.assignmentRole !== 'YARDIMCI' && a.status !== 'KALDIRILDI' && !keep) {
      a.set({ status: 'KALDIRILDI', revokedAt: now, revokedBy: actor._id });
      await a.save();
    }
  }
  for (const id of ids) {
    const a = existing.find((x) => x.instructor.equals(id));
    if (!a) {
      await CourseInstructor.create({ course: course._id, instructor: id, assignmentRole: 'SORUMLU', term: course.term, assignedBy: actor._id, assignedAt: now });
    } else if (a.status === 'KALDIRILDI' || a.assignmentRole === 'YARDIMCI') {
      a.set({ assignmentRole: 'SORUMLU', status: 'AKTIF', term: course.term, assignedBy: actor._id, assignedAt: now, revokedAt: undefined, revokedBy: undefined });
      await a.save();
    }
  }
  await refreshInstructorMirror(course);
  await audit(actor, {
    action: 'INSTRUCTORS_ASSIGNED',
    entityType: 'Course',
    entityId: course._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} dersinin sorumlu öğretim elemanları güncellendi.`,
    before: { instructors: before },
    after: { instructors: ids.map(String) },
  });
  return course.populate('instructors', INSTRUCTOR_FIELDS);
}

// ------------------------------------------------------------------ assistants (responsible instructor)

export async function eligibleAssistants(course: CourseDocument) {
  const assigned = await CourseInstructor.find({ course: course._id, ...ACTIVE_ASSIGNMENT }).select('instructor').lean();
  return User.find({
    _id: { $nin: assigned.map((a) => a.instructor) },
    isActive: true,
    role: { $in: storedRolesFor(ASSISTANT_ELIGIBLE_ROLES) },
    ...(course.department && { department: { $in: [course.department, null] } }),
  })
    .select(`${INSTRUCTOR_FIELDS} role department`)
    .sort({ surname: 1, name: 1 })
    .lean();
}

export async function assignAssistant(actor: UserDocument, course: CourseDocument, userId: string) {
  const user = await User.findById(userId);
  if (!user || !user.isActive) throw AppError.badRequest('Seçilen kullanıcı bulunamadı veya pasif durumda.');
  if (!storedRolesFor(ASSISTANT_ELIGIBLE_ROLES).includes(user.role)) {
    throw AppError.badRequest('Bu kullanıcı yardımcı öğretim elemanı olarak atanamaz.');
  }
  if (user._id.equals(actor._id)) throw AppError.badRequest('Kendinizi yardımcı olarak atayamazsınız.');
  const now = new Date();
  const existing = await CourseInstructor.findOne({ course: course._id, instructor: user._id });
  if (existing && existing.status !== 'KALDIRILDI') {
    throw AppError.conflict(
      existing.assignmentRole === 'SORUMLU' ? 'Bu kişi dersin sorumlu öğretim elemanı.' : 'Bu kişi zaten derse yardımcı olarak atanmış.',
    );
  }
  const assignment = existing
    ? await existing
        .set({ assignmentRole: 'YARDIMCI', status: 'AKTIF', term: course.term, assignedBy: actor._id, assignedAt: now, revokedAt: undefined, revokedBy: undefined })
        .save()
    : await CourseInstructor.create({ course: course._id, instructor: user._id, assignmentRole: 'YARDIMCI', term: course.term, assignedBy: actor._id, assignedAt: now });
  await refreshInstructorMirror(course);
  await audit(actor, {
    action: 'ASSISTANT_ASSIGNED',
    entityType: 'CourseInstructor',
    entityId: assignment._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode}: ${displayName(user)} yardımcı öğretim elemanı olarak atandı.`,
    after: { user: user._id, assignmentRole: 'YARDIMCI' },
    undo: { kind: 'ASSISTANT_ASSIGNED', course: course._id.toString(), user: user._id.toString() },
  });
  return assignment;
}

export async function revokeAssistant(actor: UserDocument, course: CourseDocument, userId: string, reason?: string) {
  const assignment = await CourseInstructor.findOne({ course: course._id, instructor: userId, assignmentRole: 'YARDIMCI', ...ACTIVE_ASSIGNMENT });
  if (!assignment) throw AppError.notFound('Bu derste bu kişiye ait aktif bir yardımcı ataması bulunamadı.');
  assignment.set({ status: 'KALDIRILDI', revokedAt: new Date(), revokedBy: actor._id });
  await assignment.save();
  await refreshInstructorMirror(course);
  const user = await User.findById(userId);
  await audit(actor, {
    action: 'ASSISTANT_REVOKED',
    entityType: 'CourseInstructor',
    entityId: assignment._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode}: ${displayName(user)} için yardımcı yetkisi kaldırıldı.`,
    before: { status: 'AKTIF' },
    after: { status: 'KALDIRILDI' },
    reason,
    undo: { kind: 'ASSISTANT_REVOKED', course: course._id.toString(), user: userId },
  });
  return assignment;
}

// ------------------------------------------------------------------ offerings (department head)

/** Definitions of a department with their offering in the given term ("Ders Açma / Kapatma"). */
export async function listTermOfferings(departmentId: Types.ObjectId, termId: string) {
  const term = await AcademicTerm.findById(termId);
  if (!term) throw AppError.notFound('Akademik dönem bulunamadı.');
  const [definitions, offerings] = await Promise.all([
    CourseDefinition.find({ department: departmentId }).sort({ semester: 1, code: 1 }).lean(),
    Course.find({ department: departmentId, term: term._id }).populate('instructors', INSTRUCTOR_FIELDS).lean(),
  ]);
  const byDef = new Map(offerings.filter((o) => o.courseDefinition).map((o) => [o.courseDefinition!.toString(), o]));
  return {
    term,
    rows: definitions.map((d) => {
      const offering = byDef.get(d._id.toString()) ?? null;
      return {
        definition: { _id: d._id, code: d.code, name: d.name, semester: d.semester, category: d.category, ects: d.ects, credits: d.credits, version: d.version, sourceStatus: d.sourceStatus },
        offering: offering && {
          _id: offering._id,
          offeringStatus: offering.offeringStatus,
          instructors: offering.instructors,
          definitionVersion: offering.definitionVersion,
          statusChangedAt: offering.statusChangedAt,
        },
      };
    }),
  };
}

/**
 * Activates or deactivates a Bologna course for a term. Activating a course
 * for the first time creates its offering; deactivating never deletes it.
 */
export async function setOfferingStatus(
  actor: UserDocument,
  departmentId: Types.ObjectId,
  termId: string,
  definitionId: string,
  status: OfferingStatus,
  reason?: string,
) {
  const term = await AcademicTerm.findById(termId);
  if (!term) throw AppError.notFound('Akademik dönem bulunamadı.');
  if (term.status === 'KAPALI' || term.status === 'ARSIV') {
    throw AppError.badRequest('Kapatılmış veya arşivlenmiş bir dönemde ders açılıp kapatılamaz.');
  }
  const definition = await CourseDefinition.findOne({ _id: definitionId, department: departmentId });
  if (!definition) throw AppError.notFound('Ders tanımı bu bölümde bulunamadı.');

  let offering = await Course.findOne({ courseDefinition: definition._id, term: term._id });
  const before = offering?.offeringStatus ?? null;
  if (!offering) {
    if (status === 'PASIF') throw AppError.badRequest('Bu ders bu dönemde zaten açılmamış.');
    const clash = await Course.exists({ courseCode: definition.code, term: term._id });
    if (clash) throw AppError.conflict(`${definition.code} kodlu ders bu dönemde başka bir kayıtla zaten açılmış.`);
    offering = new Course({
      courseCode: definition.code,
      courseName: definition.name,
      academicYear: term.academicYear,
      term: term._id,
      department: departmentId,
      courseDefinition: definition._id,
      definitionVersion: definition.version,
      instructors: [],
      createdBy: actor._id,
    });
  }
  offering.offeringStatus = status;
  offering.statusChangedBy = actor._id;
  offering.statusChangedAt = new Date();
  await offering.save();
  await audit(actor, {
    action: 'OFFERING_STATUS_CHANGED',
    entityType: 'Course',
    entityId: offering._id,
    course: offering._id,
    department: departmentId,
    summary: `${definition.code} ${definition.name}: ${termLabel(term)} için ${status === 'AKTIF' ? 'açıldı (aktif)' : 'kapatıldı (pasif)'}.`,
    before: { offeringStatus: before },
    after: { offeringStatus: status },
    reason,
    // Reopening/closing an existing offering can be reversed; the first opening creates the offering and is reversed by closing it.
    undo: { kind: 'OFFERING_STATUS', course: offering._id.toString(), department: departmentId.toString(), term: term._id.toString(), definition: definition._id.toString(), previous: before ?? 'PASIF', applied: status },
  });
  return offering;
}

/** Exam completion per offering of a department and term (Bölüm Başkanlığı monitoring). */
export async function departmentCompletion(departmentId: Types.ObjectId, termId: string) {
  const offerings = await Course.find({ department: departmentId, term: termId }).populate('instructors', 'name surname').lean();
  const exams = await Exam.find({ course: { $in: offerings.map((o) => o._id) } }).select('course examType sequence status completedStep evaluationType').lean();
  const finalized = await TermEvaluation.find({ offering: { $in: offerings.map((o) => o._id) } }).select('offering finalizedAt').lean();
  return offerings.map((o) => {
    const own = exams.filter((e) => e.course.equals(o._id));
    return {
      _id: o._id,
      courseCode: o.courseCode,
      courseName: o.courseName,
      offeringStatus: o.offeringStatus,
      instructors: o.instructors,
      examCount: own.length,
      completedCount: own.filter((e) => e.status === EXAM_STATUS.COMPLETED).length,
      exams: own.map((e) => ({ examType: e.examType, sequence: e.sequence, status: e.status, evaluationType: e.evaluationType })),
      termEvaluationFinalizedAt: finalized.find((f) => f.offering.equals(o._id))?.finalizedAt ?? null,
    };
  });
}

// ------------------------------------------------------------------ course detail (instructor)

/** Exams of the course grouped by component, plus the plan the term evaluation uses. */
export async function getExamSummary(course: CourseDocument) {
  const exams = await Exam.find({ course: course._id })
    .select('examType sequence title evaluationType status completedStep updatedAt completedAt')
    .sort({ examType: 1, sequence: 1 })
    .lean();
  const policy = await resolvePolicy(course);
  const completedCount = exams.filter((e) => e.status === EXAM_STATUS.COMPLETED).length;
  return {
    exams,
    components: ALL_EXAM_TYPES.map((type: ExamType) => ({
      examType: type,
      label: EXAM_TYPE_LABELS[type],
      repeatable: REPEATABLE_EXAM_TYPES.includes(type),
      weight: policy.components.find((c) => c.examType === type)?.weight ?? null,
      exams: exams.filter((e) => e.examType === type),
    })),
    termEvaluation: {
      enabled: completedCount > 0,
      examCount: completedCount,
    },
  };
}

export async function getCourseDetail(course: CourseDocument) {
  await course.populate('instructors', INSTRUCTOR_FIELDS);
  await course.populate('term', 'academicYear season status');
  await course.populate('department', 'code name');
  const summary = await getExamSummary(course);
  return { course, ...summary };
}

export { INSTRUCTOR_FIELDS };
