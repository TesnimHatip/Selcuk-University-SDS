import { Router } from 'express';
import * as courses from '../controllers/courseController';
import * as exams from '../controllers/examController';
import { authenticate, requirePasswordChanged } from '../middleware/auth';
import { requireCourseAccess, requireResponsible } from '../middleware/courseAccess';
import { validate } from '../middleware/validate';
import { courseIdParamSchema } from '../validators/common';
import {
  assistantParamSchema,
  assistantSchema,
  finalizeSchema,
  listCoursesQuerySchema,
  offeringPolicySchema,
  reasonBodySchema,
  termBonusSchema,
} from '../validators/courseValidators';
import { createExamSchema } from '../validators/examValidators';

const router = Router();

// Course content is reachable only through an active assignment, whatever the role.
router.use(authenticate, requirePasswordChanged);

router.get('/periods', courses.listPeriods);
router.get('/', validate({ query: listCoursesQuerySchema }), courses.listMyCourses);
router.post('/', courses.createCourseNotAllowed);

const course = [validate({ params: courseIdParamSchema }), requireCourseAccess];

// Every /:courseId route checks the CourseInstructor assignment on the server.
router.get('/:courseId', ...course, courses.getCourse);
router.get('/:courseId/exams', ...course, exams.listCourseExams);
router.get('/:courseId/history', ...course, courses.getHistory);
router.post('/:courseId/exams', ...course, validate({ body: createExamSchema }), exams.createExam);

// Assistants: listing for everyone on the course, changes only by the responsible instructor.
router.get('/:courseId/assignments', ...course, courses.listAssignments);
router.get('/:courseId/assistants/eligible', ...course, requireResponsible, courses.eligibleAssistants);
router.post('/:courseId/assistants', ...course, requireResponsible, validate({ body: assistantSchema }), courses.assignAssistant);
router.delete(
  '/:courseId/assistants/:userId',
  validate({ params: assistantParamSchema, body: reasonBodySchema }),
  requireCourseAccess,
  requireResponsible,
  courses.revokeAssistant,
);

// Assessment plan of the offering and term-end evaluation.
router.get('/:courseId/assessment-policy', ...course, courses.getAssessmentPolicy);
router.put('/:courseId/assessment-policy', ...course, requireResponsible, validate({ body: offeringPolicySchema }), courses.saveAssessmentPolicy);
router.get('/:courseId/term-evaluation', ...course, courses.getTermEvaluation);
router.put('/:courseId/term-bonus', ...course, validate({ body: termBonusSchema }), courses.setTermBonus);
router.post('/:courseId/term-evaluation/finalize', ...course, requireResponsible, validate({ body: finalizeSchema }), courses.finalizeTermEvaluation);

export default router;
