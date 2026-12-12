import { Types } from 'mongoose';
import { Department, DepartmentHeadAssignment, Faculty } from '../models/Organization';
import { User, type UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { ROLES, effectiveRole, isDean, isTechnicalAdmin } from '../utils/constants';

/**
 * Organisational scope.
 *  - Bölüm Başkanlığı: rights come from an ACTIVE DepartmentHeadAssignment, not from the role
 *    alone, so a head only ever acts on the departments they were assigned to.
 *  - Dekanlık: exactly one faculty (own department's faculty, or User.faculty). Nothing of another
 *    faculty is readable or writable.
 *  - Bilgi İşlem Yöneticisi: technical accounts only; no department or course is in scope.
 */
export async function headDepartmentIds(userId: Types.ObjectId): Promise<Types.ObjectId[]> {
  const rows = await DepartmentHeadAssignment.find({ user: userId, status: 'AKTIF' }).select('department').lean();
  return rows.map((r) => r.department);
}

export async function isHeadOf(userId: Types.ObjectId, departmentId: Types.ObjectId | string): Promise<boolean> {
  return !!(await DepartmentHeadAssignment.exists({ user: userId, department: departmentId, status: 'AKTIF' }));
}

/** Loads the department and verifies the user is its active head. */
export async function assertDepartmentHead(user: UserDocument, departmentId: string) {
  if (!Types.ObjectId.isValid(departmentId)) throw AppError.badRequest('Geçersiz bölüm kimliği.');
  const department = await Department.findById(departmentId);
  if (!department) throw AppError.notFound('Bölüm bulunamadı.');
  if (!(await isHeadOf(user._id, department._id))) {
    throw AppError.forbidden('Bu bölüm için Bölüm Başkanlığı yetkiniz bulunmuyor.', 'DEPARTMENT_ACCESS_DENIED');
  }
  return department;
}

// ------------------------------------------------------------------ faculty scope (Dekanlık)

/** The only faculty of the installation, or null when there are none or several. */
async function singleFacultyId(): Promise<Types.ObjectId | null> {
  const rows = await Faculty.find().select('_id').limit(2).lean();
  return rows.length === 1 ? rows[0]._id : null;
}

export async function facultyOfDepartment(departmentId: Types.ObjectId | string | null | undefined) {
  if (!departmentId) return null;
  return (await Department.findById(departmentId).select('faculty').lean())?.faculty ?? null;
}

/**
 * Faculty of a user. Accounts created before faculty scoping carry no faculty; they resolve to the
 * single faculty of the installation. With several faculties such an account has no scope until it is
 * bound explicitly — access is never widened by a missing value.
 */
export async function facultyIdOf(user: Pick<UserDocument, 'faculty' | 'department'>): Promise<Types.ObjectId | null> {
  return user.faculty ?? (await facultyOfDepartment(user.department)) ?? (await singleFacultyId());
}

export async function requireFaculty(user: UserDocument): Promise<Types.ObjectId> {
  const id = await facultyIdOf(user);
  if (!id) {
    throw AppError.forbidden('Hesabınız bir fakülteye bağlı değil. Bilgi İşlem Yöneticisinden fakülte tanımı isteyin.', 'FACULTY_SCOPE_MISSING');
  }
  return id;
}

export async function facultyDepartmentIds(facultyId: Types.ObjectId): Promise<Types.ObjectId[]> {
  return (await Department.find({ faculty: facultyId }).select('_id').lean()).map((d) => d._id);
}

/** Loads a department and verifies it belongs to the dean's own faculty. */
export async function assertFacultyDepartment(user: UserDocument, departmentId: string) {
  if (!Types.ObjectId.isValid(departmentId)) throw AppError.badRequest('Geçersiz bölüm kimliği.');
  const department = await Department.findById(departmentId);
  if (!department) throw AppError.notFound('Bölüm bulunamadı.');
  const own = await requireFaculty(user);
  if (!isDean(user.role) || !department.faculty.equals(own)) {
    throw AppError.forbidden('Bu bölüm sizin fakültenize bağlı değil.', 'FACULTY_ACCESS_DENIED');
  }
  return department;
}

/** Departments whose data the user may see: own faculty for Dekanlık, headed ones for a department head. */
export async function visibleDepartmentIds(user: UserDocument): Promise<Types.ObjectId[]> {
  if (isDean(user.role)) {
    const faculty = await facultyIdOf(user);
    return faculty ? facultyDepartmentIds(faculty) : [];
  }
  return headDepartmentIds(user._id);
}

// ------------------------------------------------------------------ accounts

/** Mongo filter for the accounts the actor may see and manage. */
export async function userScopeFilter(actor: UserDocument): Promise<Record<string, unknown>> {
  const role = effectiveRole(actor.role);
  if (role === ROLES.BILGI_ISLEM) return { role: { $in: [ROLES.DEKANLIK, ROLES.BILGI_ISLEM, 'ADMIN', 'ADMIN_OGRETIM_UYESI'] } };
  if (role === ROLES.DEKANLIK) {
    const faculty = await facultyIdOf(actor);
    if (!faculty) return { _id: actor._id };
    const single = await singleFacultyId();
    return {
      role: { $ne: ROLES.BILGI_ISLEM },
      $or: [
        { department: { $in: await facultyDepartmentIds(faculty) } },
        { department: null, faculty },
        // Accounts from before faculty scoping: visible only when no other faculty could own them.
        ...(single ? [{ department: null, faculty: null }] : []),
      ],
    };
  }
  return { department: { $in: await headDepartmentIds(actor._id) }, role: { $ne: ROLES.BILGI_ISLEM } };
}

/** Whether the actor may manage (edit, reset password, activate) the target account. */
export async function canManageUser(actor: UserDocument, target: UserDocument): Promise<boolean> {
  const targetRole = effectiveRole(target.role);
  if (isTechnicalAdmin(actor.role)) return targetRole === ROLES.DEKANLIK || targetRole === ROLES.BILGI_ISLEM;
  if (isDean(actor.role)) {
    if (targetRole === ROLES.BILGI_ISLEM) return false;
    return !!(await User.exists({ $and: [{ _id: target._id }, await userScopeFilter(actor)] }));
  }
  if (targetRole === ROLES.DEKANLIK || targetRole === ROLES.BOLUM_BASKANI || targetRole === ROLES.BILGI_ISLEM) return false;
  if (!target.department) return false;
  return isHeadOf(actor._id, target.department);
}

export async function assertCanManageUser(actor: UserDocument, target: UserDocument) {
  if (!(await canManageUser(actor, target))) {
    throw AppError.forbidden('Bu kullanıcı hesabını yönetme yetkiniz bulunmuyor.', 'USER_SCOPE_DENIED');
  }
}
