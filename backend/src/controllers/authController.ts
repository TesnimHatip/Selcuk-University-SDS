import { audit } from '../services/auditService';
import { RevokedSession } from '../models/RevokedSession';
import { PasswordResetRequest } from '../models/PasswordResetRequest';
import { User, type UserDocument } from '../models/User';
import { hasTeachingAssignment } from '../services/courseAccessService';
import { sendSuccess } from '../utils/apiResponse';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { RESET_REQUEST_STATUS, ROLE_LABELS, effectiveRole } from '../utils/constants';
import { comparePassword, hashPassword } from '../utils/password';
import { signToken, tokenHash, verifyToken } from '../utils/token';

const INVALID_CREDENTIALS = 'E-posta veya şifre hatalı.';

/** "hoca@selcuk.edu.tr" -> "ho***@selcuk.edu.tr": enough to recognise a typo, not a full address list. */
const maskEmail = (email: string) => email.replace(/^(.{0,2})[^@]*/, '$1***');

/**
 * The signed-in account as the browser needs it. `teaching` only tells the interface whether the
 * "Öğretim Elemanı" workspace makes sense; it grants nothing, every course request is checked again.
 */
const sessionUser = async (user: UserDocument) => ({ ...user.toJSON(), teaching: await hasTeachingAssignment(user._id) });

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body as { email: string; password: string };

  const user = await User.findOne({ email }).select('+passwordHash +tokenVersion');
  if (!user || !(await comparePassword(password, user.passwordHash))) {
    await audit(null, {
      action: 'LOGIN_FAILED',
      entityType: 'User',
      entityId: user?._id,
      department: user?.department ?? null,
      faculty: user?.faculty ?? null,
      actorName: user ? `${user.name} ${user.surname}` : 'Bilinmeyen kullanıcı',
      result: 'BASARISIZ',
      summary: user ? 'Hatalı şifre ile giriş denemesi.' : `Kayıtlı olmayan bir adresle giriş denemesi (${maskEmail(email)}).`,
    });
    throw AppError.unauthorized(INVALID_CREDENTIALS, 'INVALID_CREDENTIALS');
  }
  if (!user.isActive) {
    await audit(user, { action: 'LOGIN_FAILED', entityType: 'User', entityId: user._id, department: user.department, result: 'BASARISIZ', summary: 'Pasif hesapla giriş denemesi.' });
    throw AppError.forbidden('Hesabınız pasif durumda. Lütfen sistem yöneticisiyle iletişime geçin.', 'ACCOUNT_DISABLED');
  }

  user.lastLoginAt = new Date();
  await user.save();
  await audit(user, { action: 'LOGIN_SUCCESS', entityType: 'User', entityId: user._id, department: user.department, summary: `Sisteme giriş yapıldı (${ROLE_LABELS[effectiveRole(user.role)]}).` });

  const token = signToken({ sub: user.id, role: effectiveRole(user.role), tv: user.tokenVersion });
  sendSuccess(res, { token, user: await sessionUser(user) }, 'Giriş başarılı.');
});

/**
 * "Çıkış Yap": ends this session on the server and records it. Closing the browser is not a logout
 * and is never recorded as one; such a session ends when its token expires.
 */
export const logout = asyncHandler(async (req, res) => {
  const token = req.headers.authorization!.slice(7);
  await RevokedSession.updateOne({ tokenHash: tokenHash(token) }, { $set: { expiresAt: new Date(verifyToken(token).exp * 1000) } }, { upsert: true });
  await audit(req.user!, { action: 'LOGOUT', entityType: 'User', entityId: req.user!._id, department: req.user!.department, summary: 'Kullanıcı çıkış yaptı.' });
  sendSuccess(res, null, 'Oturum kapatıldı.');
});

export const me = asyncHandler(async (req, res) => {
  sendSuccess(res, { user: await sessionUser(req.user!) });
});

export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body as { currentPassword: string; newPassword: string };

  const user = await User.findById(req.user!._id).select('+passwordHash +tokenVersion');
  if (!user) throw AppError.unauthorized();
  if (!(await comparePassword(currentPassword, user.passwordHash))) {
    throw AppError.badRequest('Mevcut şifreniz hatalı.', [{ field: 'currentPassword', message: 'Mevcut şifreniz hatalı.' }]);
  }

  const first = user.mustChangePassword;
  user.passwordHash = await hashPassword(newPassword);
  user.mustChangePassword = false;
  user.tokenVersion += 1;
  await user.save();

  await audit(user, { action: 'PASSWORD_CHANGED', entityType: 'User', entityId: user._id, department: user.department, summary: first ? 'Geçici şifre ilk girişte değiştirildi.' : 'Şifre değiştirildi; diğer oturumlar sonlandırıldı.' });

  // Other sessions are invalidated; this one continues with a fresh token.
  const token = signToken({ sub: user.id, role: effectiveRole(user.role), tv: user.tokenVersion });
  sendSuccess(res, { token, user: await sessionUser(user) }, 'Şifreniz başarıyla değiştirildi.');
});

/**
 * Creates a reset request for the administrator. The response is the same
 * whether or not the e-mail exists, so accounts cannot be enumerated.
 */
export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body as { email: string };

  const user = await User.findOne({ email, isActive: true });
  if (user) {
    const pending = await PasswordResetRequest.exists({ user: user._id, status: RESET_REQUEST_STATUS.BEKLEYEN });
    if (!pending) {
      await PasswordResetRequest.create({ user: user._id, email: user.email });
      await audit(user, { action: 'PASSWORD_RESET_REQUESTED', entityType: 'User', entityId: user._id, department: user.department, summary: 'Giriş ekranından şifre sıfırlama talebi oluşturuldu.' });
    }
  }

  sendSuccess(
    res,
    null,
    'Talebiniz alındı. Hesabınız sistemde kayıtlıysa sistem yöneticisi talebinizi inceleyecek ve size geçici şifre iletecektir.',
    202,
  );
});
