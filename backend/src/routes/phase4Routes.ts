import { Router } from 'express';
import { z } from 'zod';
import * as p4 from '../controllers/phase4Controller';
import { Course } from '../models/Course';
import { assertAcademicAccess } from '../services/academicHistoryService';
import * as pc from '../services/programOutcomeService';
import { AppError } from '../utils/AppError';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import { authenticate, authorize, requirePasswordChanged, requireTeaching } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { ROLES } from '../utils/constants';
import { idParamSchema, objectIdSchema } from '../validators/common';
import {
  archiveListSchema,
  archiveReportSchema,
  bankCreateSchema,
  bankFromExamSchema,
  bankListSchema,
  bankUpdateSchema,
  bankUseSchema,
  contributionMapSchema,
  programOutcomeSetSchema,
  improvementFollowUpSchema,
  improvementListSchema,
  improvementSchema,
  improvementStatusSchema,
  reportQuerySchema,
  revisionSchema,
  submissionListSchema,
  submissionReportQuerySchema,
  submissionSchema,
} from '../validators/phase4Validators';

/** Phase 4 routes that are not scoped to one exam (exam-scoped ones live in examRoutes). */

export const aiRoutes = Router();
aiRoutes.use(authenticate, requirePasswordChanged);
aiRoutes.get('/status', p4.aiStatus);
// Who used the external AI service and when: part of Bilgi İşlem's system settings.
aiRoutes.get('/requests', authorize(ROLES.BILGI_ISLEM), p4.aiRequests);
// Checks key and model with the provider without sending any data (Bilgi İşlem, Sistem Ayarları).
aiRoutes.post('/verify', authorize(ROLES.BILGI_ISLEM), p4.aiVerify);

export const reportRoutes = Router();
reportRoutes.use(authenticate, requirePasswordChanged);
reportRoutes.get('/types', p4.reportTypes);
reportRoutes.get('/model', validate({ query: reportQuerySchema }), p4.reportModel);
reportRoutes.get('/download', validate({ query: reportQuerySchema.extend({ format: z.enum(['pdf', 'xlsx', 'docx']) }) }), p4.reportDownload);
// "Bölüm Başkanlığına Gönder": the instructor sends, the department head reads and may ask for a revision.
reportRoutes.get('/submissions', validate({ query: submissionListSchema }), p4.listSubmissions);
reportRoutes.post('/submissions/draft', validate({ body: submissionSchema }), p4.saveSubmissionDraft);
reportRoutes.post('/submissions', validate({ body: submissionSchema }), p4.sendSubmission);
reportRoutes.get('/submissions/:id', validate({ params: idParamSchema }), p4.getSubmission);
reportRoutes.get('/submissions/:id/report', validate({ params: idParamSchema, query: submissionReportQuerySchema }), p4.submissionReport);
reportRoutes.post('/submissions/:id/revision', validate({ params: idParamSchema, body: revisionSchema }), p4.requestRevision);
reportRoutes.post('/archive', validate({ body: archiveReportSchema }), p4.archiveReport);
reportRoutes.get('/archive', validate({ query: archiveListSchema }), p4.listArchivedReports);
reportRoutes.get('/archive/:id/download', validate({ params: idParamSchema, query: z.object({ format: z.enum(['pdf', 'xlsx', 'docx', 'json']) }) }), p4.downloadArchivedReport);

export const historyRoutes = Router();
historyRoutes.use(authenticate, requirePasswordChanged);
historyRoutes.get('/terms', p4.archiveTerms);
historyRoutes.get('/offerings/:courseId', validate({ params: z.object({ courseId: objectIdSchema }) }), p4.offeringArchive);
historyRoutes.get('/comparison/:courseId', validate({ params: z.object({ courseId: objectIdSchema }) }), p4.termComparison);

export const improvementRoutes = Router();
improvementRoutes.use(authenticate, requirePasswordChanged);
improvementRoutes.get('/', validate({ query: improvementListSchema }), p4.listImprovements);
improvementRoutes.post('/', validate({ body: improvementSchema }), p4.createImprovement);
improvementRoutes.put('/:id/status', validate({ params: idParamSchema, body: improvementStatusSchema }), p4.improvementStatus);
improvementRoutes.post('/:id/follow-up', validate({ params: idParamSchema, body: improvementFollowUpSchema }), p4.improvementFollowUp);

/** Program outcomes (PÇ): definitions and ÖÇ->PÇ shares by the department head; read by head/Dekanlık; contributions per offering. */
export const programOutcomeRoutes = Router();
programOutcomeRoutes.use(authenticate, requirePasswordChanged);
const depParam = validate({ params: z.object({ departmentId: objectIdSchema }) });
const mapParam = validate({ params: z.object({ departmentId: objectIdSchema, definitionId: objectIdSchema }) });
programOutcomeRoutes.get('/departments/:departmentId/sets', depParam, asyncHandler(async (req, res) => sendSuccess(res, { sets: await pc.listSets(req.user!, req.params.departmentId) })));
programOutcomeRoutes.post(
  '/departments/:departmentId/sets',
  depParam,
  validate({ body: programOutcomeSetSchema }),
  asyncHandler(async (req, res) => sendSuccess(res, { set: await pc.createSet(req.user!, req.params.departmentId, req.body) }, 'Program çıktıları kaydedildi.', 201)),
);
programOutcomeRoutes.get('/departments/:departmentId/mappings/:definitionId', mapParam, asyncHandler(async (req, res) => sendSuccess(res, await pc.getMappings(req.user!, req.params.departmentId, req.params.definitionId))));
programOutcomeRoutes.put(
  '/departments/:departmentId/mappings/:definitionId',
  mapParam,
  validate({ body: contributionMapSchema }),
  asyncHandler(async (req, res) => sendSuccess(res, { map: await pc.saveMapping(req.user!, req.params.departmentId, req.params.definitionId, req.body) }, 'ÖÇ→PÇ eşleştirmesi kaydedildi.')),
);
programOutcomeRoutes.get(
  '/courses/:courseId/contributions',
  validate({ params: z.object({ courseId: objectIdSchema }) }),
  asyncHandler(async (req, res) => {
    const course = await Course.findById(req.params.courseId);
    if (!course) throw AppError.notFound('Ders bulunamadı.');
    await assertAcademicAccess(req.user!, course);
    sendSuccess(res, { contributions: await pc.offeringContributions(course) });
  }),
);

export const bankRoutes = Router();
bankRoutes.use(authenticate, requirePasswordChanged, requireTeaching);
bankRoutes.get('/', validate({ query: bankListSchema }), p4.bankList);
bankRoutes.post('/', validate({ body: bankCreateSchema }), p4.bankCreate);
bankRoutes.post('/from-exam', validate({ body: bankFromExamSchema }), p4.bankFromExam);
bankRoutes.put('/:id', validate({ params: idParamSchema, body: bankUpdateSchema }), p4.bankUpdate);
bankRoutes.delete('/:id', validate({ params: idParamSchema }), p4.bankDelete);
bankRoutes.post('/:id/use', validate({ params: idParamSchema, body: bankUseSchema }), p4.bankUse);
bankRoutes.post('/:id/refresh', validate({ params: idParamSchema }), p4.bankRefresh);
