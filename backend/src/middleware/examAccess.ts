import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/AppError';
import { loadExamForUser } from '../services/exams/examService';
import { accessModeOf } from './courseAccess';

/**
 * Loads :examId and verifies the signed-in user holds an active assignment to
 * the exam's course. Must run after authenticate. Sets req.exam, req.course
 * and req.courseAccess. Non-GET requests also require a writable offering.
 */
export const requireExamAccess = asyncHandler(async (req, _res, next) => {
  if (!req.user) throw AppError.unauthorized();
  const { exam, access } = await loadExamForUser(req.user, req.params.examId, accessModeOf(req));
  req.exam = exam;
  req.course = access.course;
  req.courseAccess = access;
  next();
});
