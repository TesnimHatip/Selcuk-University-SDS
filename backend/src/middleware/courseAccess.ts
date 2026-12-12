import type { Request } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/AppError';
import { assertCourseAccess } from '../services/courseAccessService';

export const accessModeOf = (req: Request) => (req.method === 'GET' || req.method === 'HEAD' ? 'read' : 'write');

/**
 * Loads :courseId and verifies that the signed-in user holds an active
 * assignment to it. Must run after authenticate. Changing the ID in the URL
 * cannot bypass this. Non-GET requests also require a writable offering.
 */
export const requireCourseAccess = asyncHandler(async (req, _res, next) => {
  if (!req.user) throw AppError.unauthorized();
  const access = await assertCourseAccess(req.user, req.params.courseId, accessModeOf(req));
  req.course = access.course;
  req.courseAccess = access;
  next();
});

/** Only the responsible instructor (not an assistant) may continue. */
export const requireResponsible = asyncHandler(async (req, _res, next) => {
  if (req.courseAccess?.assignmentRole !== 'SORUMLU') {
    throw AppError.forbidden('Bu işlemi yalnızca dersin sorumlu öğretim elemanı yapabilir.', 'RESPONSIBLE_ONLY');
  }
  next();
});
