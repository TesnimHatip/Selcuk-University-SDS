import { PasswordResetRequest } from '../models/PasswordResetRequest';
import { User } from '../models/User';
import { sendSuccess } from '../utils/apiResponse';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { RESET_REQUEST_STATUS, effectiveRole } from '../utils/constants';
import { comparePassword, hashPassword } from '../utils/password';
import { signToken } from '../utils/token';

const INVALID_CREDENTIALS = 'E-posta veya şifre hatalı.';

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body as { email: string; password: string };

  const user = await User.findOne({ email }).select('+passwordHash +tokenVersion');
  if (!user || !(await comparePassword(password, user.passwordHash))) {
    throw AppError.unauthorized(INVALID_CREDENTIALS, 'INVALID_CREDENTIALS');
  }
  if (!user.isActive) {
    throw AppError.forbidden('Hesabınız pasif durumda. Lütfen sistem yöneticisiyle iletişime geçin.', 'ACCOUNT_DISABLED');
  }

  user.lastLoginAt = new Date();
  await user.save();

  const token = signToken({ sub: user.id, role: effectiveRole(user.role), tv: user.tokenVersion });
  sendSuccess(res, { token, user }, 'Giriş başarılı.');
});

export const me = asyncHandler(async (req, res) => {
  sendSuccess(res, { user: req.user });
});

export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body as { currentPassword: string; newPassword: string };

  const user = await User.findById(req.user!._id).select('+passwordHash +tokenVersion');
  if (!user) throw AppError.unauthorized();
  if (!(await comparePassword(currentPassword, user.passwordHash))) {
    throw AppError.badRequest('Mevcut şifreniz hatalı.', [{ field: 'currentPassword', message: 'Mevcut şifreniz hatalı.' }]);
  }

  user.passwordHash = await hashPassword(newPassword);
  user.mustChangePassword = false;
  user.tokenVersion += 1;
  await user.save();

  // Other sessions are invalidated; this one continues with a fresh token.
  const token = signToken({ sub: user.id, role: effectiveRole(user.role), tv: user.tokenVersion });
  sendSuccess(res, { token, user }, 'Şifreniz başarıyla değiştirildi.');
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
    }
  }

  sendSuccess(
    res,
    null,
    'Talebiniz alındı. Hesabınız sistemde kayıtlıysa sistem yöneticisi talebinizi inceleyecek ve size geçici şifre iletecektir.',
    202,
  );
});
