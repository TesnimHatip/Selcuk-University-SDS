import { Types } from 'mongoose';
import { Department, DepartmentHeadAssignment } from '../models/Organization';
import type { UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { ROLES, effectiveRole, isDean } from '../utils/constants';

/**
 * Departmental scope. Bölüm Başkanlığı rights come from an ACTIVE
 * DepartmentHeadAssignment, not from the role alone, so a head only ever acts
 * on the departments they were assigned to by Dekanlık.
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

/** Departments whose data the user may see: all for Dekanlık, headed ones for a department head. */
export async function visibleDepartmentIds(user: UserDocument): Promise<Types.ObjectId[] | 'ALL'> {
  if (isDean(user.role)) return 'ALL';
  return headDepartmentIds(user._id);
}

/** Whether the actor may manage (edit, reset password, activate) the target account. */
export async function canManageUser(actor: UserDocument, target: UserDocument): Promise<boolean> {
  if (isDean(actor.role)) return true;
  const targetRole = effectiveRole(target.role);
  if (targetRole === ROLES.DEKANLIK || targetRole === ROLES.BOLUM_BASKANI) return false;
  if (!target.department) return false;
  return isHeadOf(actor._id, target.department);
}

export async function assertCanManageUser(actor: UserDocument, target: UserDocument) {
  if (!(await canManageUser(actor, target))) {
    throw AppError.forbidden('Bu kullanıcı hesabını yönetme yetkiniz bulunmuyor.', 'USER_SCOPE_DENIED');
  }
}
