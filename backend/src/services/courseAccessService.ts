import { Types } from 'mongoose';
import { Course, type CourseDocument } from '../models/Course';
import { ACTIVE_ASSIGNMENT, CourseInstructor } from '../models/CourseInstructor';
import { AcademicTerm } from '../models/Organization';
import type { UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { ASSIGNMENT_ROLES, type AssignmentRole } from '../utils/constants';

/** IDs of the course offerings the user is actively assigned to (as SORUMLU or YARDIMCI). */
export async function getAssignedCourseIds(userId: Types.ObjectId): Promise<Types.ObjectId[]> {
  const assignments = await CourseInstructor.find({ instructor: userId, ...ACTIVE_ASSIGNMENT }).select('course').lean();
  return assignments.map((a) => a.course);
}

/** Whether the person teaches (or assists) at least one course now. The role alone never counts as teaching. */
export async function hasTeachingAssignment(userId: Types.ObjectId): Promise<boolean> {
  return !!(await CourseInstructor.exists({ instructor: userId, ...ACTIVE_ASSIGNMENT }));
}

export async function getAssignment(userId: Types.ObjectId, courseId: Types.ObjectId) {
  return CourseInstructor.findOne({ instructor: userId, course: courseId, ...ACTIVE_ASSIGNMENT });
}

export interface CourseAccess {
  course: CourseDocument;
  assignmentRole: AssignmentRole;
  /** False when the offering is inactive or its term is not open: data stays readable, changes are refused. */
  writable: boolean;
  readOnlyReason?: string;
}

/**
 * Course content (exams, grades, analyses) is reachable only through an
 * active assignment to the offering. Neither Dekanlık nor a department head
 * gets student-level course data from their role alone.
 *
 * mode 'write' additionally requires an active offering in an open term (or
 * an unmapped legacy course); a revoked assignment loses access immediately
 * because this check reads the database on every request.
 */
export async function assertCourseAccess(
  user: UserDocument,
  courseId: string,
  mode: 'read' | 'write' = 'read',
): Promise<CourseAccess> {
  if (!Types.ObjectId.isValid(courseId)) {
    throw AppError.badRequest('Geçersiz ders kimliği.');
  }
  const course = await Course.findById(courseId);
  if (!course) {
    throw AppError.notFound('Ders bulunamadı.');
  }
  const assignment = await getAssignment(user._id, course._id);
  if (!assignment) {
    throw AppError.forbidden('Bu derse erişim yetkiniz bulunmuyor.', 'COURSE_ACCESS_DENIED');
  }

  let readOnlyReason: string | undefined;
  if (course.offeringStatus === 'PASIF') {
    readOnlyReason = 'Bu ders bu dönem için kapalı (pasif). Kayıtlar yalnızca görüntülenebilir.';
  } else if (course.term) {
    const term = await AcademicTerm.findById(course.term).select('status').lean();
    if (!term) readOnlyReason = 'Dersin bağlı olduğu dönem bulunamadı.';
    else if (term.status === 'TASLAK') readOnlyReason = 'Dönem henüz açılmadı. Dönem açıldığında işlem yapabilirsiniz.';
    else if (term.status === 'KAPALI') readOnlyReason = 'Dönem kapatıldı. Kayıtlar yalnızca görüntülenebilir.';
    else if (term.status === 'ARSIV') readOnlyReason = 'Dönem arşivlendi. Kayıtlar yalnızca görüntülenebilir.';
  }
  if (mode === 'write' && readOnlyReason) {
    throw AppError.forbidden(readOnlyReason, 'COURSE_READ_ONLY');
  }
  return {
    course,
    assignmentRole: (assignment.assignmentRole ?? ASSIGNMENT_ROLES.SORUMLU) as AssignmentRole,
    writable: !readOnlyReason,
    readOnlyReason,
  };
}
