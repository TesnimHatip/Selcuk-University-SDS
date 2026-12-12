import { User, type UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { ROLES, ROLE_LABELS, effectiveRole, isDean, storedRolesFor, type Role } from '../utils/constants';
import { generateTemporaryPassword, hashPassword } from '../utils/password';
import { audit, displayName } from './auditService';
import { facultyIdOf } from './scopeService';

/** Prevents a faculty from being left without an active Dekanlık account. */
async function ensureAnotherActiveDean(target: UserDocument) {
  const faculty = await facultyIdOf(target);
  const others = await User.find({ _id: { $ne: target._id }, role: { $in: storedRolesFor([ROLES.DEKANLIK]) }, isActive: true }).select('faculty department');
  for (const o of others) {
    const f = await facultyIdOf(o);
    if (!faculty || !f || f.equals(faculty)) return;
  }
  throw AppError.badRequest('Fakültede en az bir aktif Dekanlık Yönetimi hesabı bulunmalıdır.');
}

export async function findUserOrFail(id: string) {
  const user = await User.findById(id);
  if (!user) throw AppError.notFound('Kullanıcı bulunamadı.');
  return user;
}

export async function setUserActive(actor: UserDocument, target: UserDocument, isActive: boolean) {
  if (actor._id.equals(target._id)) {
    throw AppError.badRequest('Kendi hesabınızın durumunu değiştiremezsiniz.');
  }
  if (!isActive && isDean(target.role) && target.isActive) {
    await ensureAnotherActiveDean(target);
  }
  const before = target.isActive;
  target.isActive = isActive;
  await target.save();
  await audit(actor, {
    action: 'USER_STATUS_CHANGED',
    entityType: 'User',
    entityId: target._id,
    department: target.department,
    faculty: target.faculty,
    summary: `${displayName(target)} hesabı ${isActive ? 'aktif' : 'pasif'} yapıldı.`,
    before: { isActive: before },
    after: { isActive },
  });
  return target;
}

/**
 * Changes the functional role. Bölüm Başkanlığı is not given here: it comes
 * with a department-head assignment, which carries the departmental scope.
 */
export async function setUserRole(actor: UserDocument, target: UserDocument, role: Role) {
  if (actor._id.equals(target._id)) {
    throw AppError.badRequest('Kendi yetkinizi değiştiremezsiniz.');
  }
  if (role === ROLES.BOLUM_BASKANI) {
    throw AppError.badRequest('Bölüm başkanlığı "Bölüm Başkanı Atama" ekranından verilir.');
  }
  const before = effectiveRole(target.role);
  if (before === ROLES.BOLUM_BASKANI) {
    throw AppError.badRequest('Bu kullanıcı bölüm başkanı. Rolü değiştirmek için önce bölüm başkanlığını sonlandırın.');
  }
  if (isDean(target.role) && role !== ROLES.DEKANLIK && target.isActive) {
    await ensureAnotherActiveDean(target);
  }
  target.role = role;
  await target.save();
  await audit(actor, {
    action: 'USER_ROLE_CHANGED',
    entityType: 'User',
    entityId: target._id,
    department: target.department,
    faculty: target.faculty,
    summary: `${displayName(target)}: ${ROLE_LABELS[before]} → ${ROLE_LABELS[role]}.`,
    before: { role: before },
    after: { role },
  });
  return target;
}

/**
 * Assigns a new temporary password. The user must change it at next login and
 * all of their existing sessions are invalidated.
 */
export async function assignTemporaryPassword(userId: string, actor?: UserDocument) {
  const temporaryPassword = generateTemporaryPassword();
  const user = await User.findByIdAndUpdate(
    userId,
    {
      passwordHash: await hashPassword(temporaryPassword),
      mustChangePassword: true,
      $inc: { tokenVersion: 1 },
    },
    { returnDocument: 'after' },
  );
  if (!user) throw AppError.notFound('Kullanıcı bulunamadı.');
  if (actor) {
    await audit(actor, {
      action: 'USER_PASSWORD_RESET',
      entityType: 'User',
      entityId: user._id,
      department: user.department,
      faculty: user.faculty,
      summary: `${displayName(user)} için geçici şifre oluşturuldu (şifre kayda yazılmaz).`,
    });
  }
  return { user, temporaryPassword };
}
