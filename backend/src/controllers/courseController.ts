import { Types } from 'mongoose';
import { Course } from '../models/Course';
import { AcademicTerm } from '../models/Organization';
import { getAssignedCourseIds } from '../services/courseAccessService';
import * as courseService from '../services/courseService';
import * as policyService from '../services/policyService';
import * as termEvaluationService from '../services/termEvaluationService';
import { courseHistory } from '../services/undoService';
import { sendSuccess } from '../utils/apiResponse';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { escapeRegex } from '../utils/text';

/**
 * Courses of the signed-in person (assigned as SORUMLU or YARDIMCI).
 * scope=active (default): active offerings of open terms plus unmapped legacy
 * courses — the teaching workflow. scope=all: also inactive/closed/archived.
 */
export const listMyCourses = asyncHandler(async (req, res) => {
  const { academicYear, termId, search, scope } = req.query as { academicYear?: string; termId?: string; search?: string; scope?: 'active' | 'all' };
  const courseIds = await getAssignedCourseIds(req.user!._id);

  const filter: Record<string, unknown> = { _id: { $in: courseIds } };
  if (termId) filter.term = new Types.ObjectId(termId);
  else if (academicYear) filter.academicYear = academicYear;
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ courseCode: pattern }, { courseName: pattern }];
  }
  if (scope !== 'all') {
    const openTerms = await AcademicTerm.find({ status: 'ACIK' }).select('_id').lean();
    filter.offeringStatus = { $ne: 'PASIF' };
    filter.$and = [{ $or: [{ term: null }, { term: { $in: openTerms.map((t) => t._id) } }] }];
  }

  const courses = await Course.find(filter)
    .sort({ courseCode: 1 })
    .populate('instructors', courseService.INSTRUCTOR_FIELDS)
    .populate('term', 'academicYear season status')
    .populate('department', 'code name');
  sendSuccess(res, { courses });
});

/** Terms and legacy academic years in which the person has courses, plus currently open terms. */
export const listPeriods = asyncHandler(async (req, res) => {
  const courseIds = await getAssignedCourseIds(req.user!._id);
  const counts = await Course.aggregate<{ _id: { term: Types.ObjectId | null; year: string }; count: number; active: number }>([
    { $match: { _id: { $in: courseIds } } },
    {
      $group: {
        _id: { term: '$term', year: '$academicYear' },
        count: { $sum: 1 },
        active: { $sum: { $cond: [{ $ne: ['$offeringStatus', 'PASIF'] }, 1, 0] } },
      },
    },
  ]);
  const termIds = counts.filter((c) => c._id.term).map((c) => c._id.term!);
  const terms = await AcademicTerm.find({ $or: [{ _id: { $in: termIds } }, { status: 'ACIK' }] }).sort({ order: -1 }).lean();
  sendSuccess(res, {
    terms: terms.map((t) => {
      const c = counts.find((x) => x._id.term?.equals(t._id));
      return { _id: t._id, academicYear: t.academicYear, season: t.season, status: t.status, courseCount: c?.active ?? 0, totalCount: c?.count ?? 0 };
    }),
    legacyYears: counts
      .filter((c) => !c._id.term)
      .map((c) => ({ year: c._id.year, courseCount: c.count }))
      .sort((a, b) => b.year.localeCompare(a.year)),
  });
});

/** Phase 3: offerings come from the Bologna catalogue, opened by the department head. */
export const createCourseNotAllowed = asyncHandler(async () => {
  throw AppError.forbidden(
    'Dersler artık Bölüm Başkanlığı tarafından Bologna ders kataloğundan dönem bazında açılır. Dersiniz listede yoksa bölüm başkanınızla iletişime geçin.',
    'COURSE_CREATION_MOVED',
  );
});

export const getCourse = asyncHandler(async (req, res) => {
  const detail = await courseService.getCourseDetail(req.course!);
  sendSuccess(res, { ...detail, access: req.courseAccess && { assignmentRole: req.courseAccess.assignmentRole, writable: req.courseAccess.writable, readOnlyReason: req.courseAccess.readOnlyReason } });
});

export const getHistory = asyncHandler(async (req, res) => {
  sendSuccess(res, { history: await courseHistory(req.course!._id, req.user!, req.courseAccess?.assignmentRole ?? null) });
});

// ------------------------------------------------------------------ assistants

export const listAssignments = asyncHandler(async (req, res) => {
  sendSuccess(res, { assignments: await courseService.listAssignments(req.course!._id) });
});

export const eligibleAssistants = asyncHandler(async (req, res) => {
  sendSuccess(res, { users: await courseService.eligibleAssistants(req.course!) });
});

export const assignAssistant = asyncHandler(async (req, res) => {
  await courseService.assignAssistant(req.user!, req.course!, req.body.userId);
  sendSuccess(res, { assignments: await courseService.listAssignments(req.course!._id) }, 'Yardımcı öğretim elemanı atandı.', 201);
});

export const revokeAssistant = asyncHandler(async (req, res) => {
  await courseService.revokeAssistant(req.user!, req.course!, req.params.userId, req.body?.reason);
  sendSuccess(res, { assignments: await courseService.listAssignments(req.course!._id) }, 'Yardımcı yetkisi kaldırıldı.');
});

// ------------------------------------------------------------------ assessment plan

export const getAssessmentPolicy = asyncHandler(async (req, res) => {
  const [resolved, history] = await Promise.all([policyService.resolvePolicy(req.course!), policyService.listOfferingPolicies(req.course!._id)]);
  sendSuccess(res, { policy: resolved, history });
});

export const saveAssessmentPolicy = asyncHandler(async (req, res) => {
  await policyService.saveOfferingPolicy(req.user!, req.course!, req.body);
  const [resolved, history] = await Promise.all([policyService.resolvePolicy(req.course!), policyService.listOfferingPolicies(req.course!._id)]);
  sendSuccess(res, { policy: resolved, history }, 'Değerlendirme planı kaydedildi.');
});

// ------------------------------------------------------------------ term evaluation

export const getTermEvaluation = asyncHandler(async (req, res) => {
  sendSuccess(res, await termEvaluationService.getTermEvaluation(req.course!));
});

export const setTermBonus = asyncHandler(async (req, res) => {
  await termEvaluationService.setTermBonus(req.user!, req.course!, req.body);
  sendSuccess(res, await termEvaluationService.getTermEvaluation(req.course!), 'Bonus puan kaydedildi.');
});

export const finalizeTermEvaluation = asyncHandler(async (req, res) => {
  await termEvaluationService.finalizeTermEvaluation(req.user!, req.course!, req.body?.reason);
  sendSuccess(res, await termEvaluationService.getTermEvaluation(req.course!), 'Dönem sonu notları kesinleştirildi.');
});
