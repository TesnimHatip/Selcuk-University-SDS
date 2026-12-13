import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { User } from '../models/User';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { ROLES, effectiveRole, type Role } from '../utils/constants';
import { hasTeachingAssignment } from '../services/courseAccessService';
import { RevokedSession } from '../models/RevokedSession';
import { tokenHash, verifyToken } from '../utils/token';

/**
 * Verifies the bearer token and loads the user from the database on every
 * request, so role changes, deactivation and password resets apply at once.
 */
export const authenticate = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    throw AppError.unauthorized();
  }

  let payload;
  try {
    payload = verifyToken(header.slice(7));
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw AppError.unauthorized('Oturumunuzun süresi doldu. Lütfen tekrar giriş yapın.', 'TOKEN_EXPIRED');
    }
    throw AppError.unauthorized('Geçersiz oturum. Lütfen tekrar giriş yapın.', 'INVALID_TOKEN');
  }

  const [user, revoked] = await Promise.all([
    User.findById(payload.sub).select('+tokenVersion'),
    RevokedSession.exists({ tokenHash: tokenHash(header.slice(7)) }),
  ]);
  if (revoked) throw AppError.unauthorized('Oturum kapatıldı. Lütfen tekrar giriş yapın.', 'SESSION_ENDED');
  if (!user || user.tokenVersion !== payload.tv) {
    throw AppError.unauthorized('Oturumunuz geçersiz hale geldi. Lütfen tekrar giriş yapın.', 'INVALID_TOKEN');
  }
  if (!user.isActive) {
    throw AppError.unauthorized('Hesabınız pasif durumda. Lütfen sistem yöneticisiyle iletişime geçin.', 'ACCOUNT_DISABLED');
  }

  req.user = user;
  next();
});

/** Blocks every endpoint except password change until a temporary password is replaced. */
export const requirePasswordChanged: RequestHandler = (req, _res, next) => {
  if (req.user?.mustChangePassword) {
    return next(
      AppError.forbidden('Devam etmeden önce şifrenizi değiştirmeniz gerekiyor.', 'PASSWORD_CHANGE_REQUIRED'),
    );
  }
  next();
};

export const authorize =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    // Legacy role values of an unmigrated database are mapped to the functional role.
    if (!req.user || !roles.includes(effectiveRole(req.user.role))) {
      return next(AppError.forbidden());
    }
    next();
  };

/**
 * Private teaching material (question bank). Faculty and technical accounts need an own, active
 * course assignment; choosing a workspace in the browser changes nothing here.
 */
export const requireTeaching: RequestHandler = asyncHandler(async (req, _res, next) => {
  const role = effectiveRole(req.user!.role);
  if ((role === ROLES.DEKANLIK || role === ROLES.BILGI_ISLEM) && !(await hasTeachingAssignment(req.user!._id))) {
    throw AppError.forbidden('Bu bölüm yalnızca ders ataması olan kullanıcılara açıktır.', 'TEACHING_ASSIGNMENT_REQUIRED');
  }
  next();
});
