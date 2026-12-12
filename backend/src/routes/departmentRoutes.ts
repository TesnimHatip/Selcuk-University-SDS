import { Router } from 'express';
import { z } from 'zod';
import * as dept from '../controllers/departmentController';
import { authenticate, authorize, requirePasswordChanged } from '../middleware/auth';
import { uploadBologna } from '../middleware/upload';
import { validate } from '../middleware/validate';
import { ROLES } from '../utils/constants';
import { objectIdSchema } from '../validators/common';
import { offeringPolicySchema, offeringStatusSchema, setInstructorsSchema } from '../validators/courseValidators';

/**
 * Bölüm Başkanlığı panel. The role gate is coarse; every handler also checks
 * an active head assignment for :departmentId (assertDepartmentHead).
 */
const router = Router();
router.use(authenticate, requirePasswordChanged, authorize(ROLES.BOLUM_BASKANI, ROLES.DEKANLIK));

const dep = validate({ params: z.object({ departmentId: objectIdSchema }) });
const depImport = validate({ params: z.object({ departmentId: objectIdSchema, importId: objectIdSchema }) });
const depCourse = validate({ params: z.object({ departmentId: objectIdSchema, courseId: objectIdSchema }) });
const termQuery = validate({ query: z.object({ termId: objectIdSchema }) });
const noteBody = validate({ body: z.object({ note: z.string().trim().max(300).optional() }).optional() });

router.get('/:departmentId/definitions', dep, dept.listDefinitions);
router.get(
  '/:departmentId/definitions/:definitionId/history',
  validate({ params: z.object({ departmentId: objectIdSchema, definitionId: objectIdSchema }) }),
  dept.definitionHistory,
);

router.get('/:departmentId/bologna/providers', dep, dept.providers);
router.post('/:departmentId/bologna/fetch', dep, validate({ body: z.object({ provider: z.enum(['SELCUK_WEB', 'API', 'SYNTHETIC']), programUrl: z.string().trim().url('Geçerli bir adres girin.').max(300).optional() }) }), dept.fetchBologna);
router.post('/:departmentId/bologna/import-file', dep, uploadBologna.single('file'), dept.importFile);
router.get('/:departmentId/bologna/imports', dep, dept.listImports);
router.get('/:departmentId/bologna/imports/:importId', depImport, dept.getImport);
router.post(
  '/:departmentId/bologna/imports/:importId/apply',
  depImport,
  validate({ body: z.object({ selectedCodes: z.array(z.string().max(15)).max(2000).optional(), note: z.string().trim().max(300).optional() }) }),
  dept.applyImport,
);
router.post('/:departmentId/bologna/imports/:importId/reject', depImport, noteBody, dept.rejectImport);

router.get('/:departmentId/offerings', dep, termQuery, dept.listOfferings);
router.post('/:departmentId/offerings/status', dep, validate({ body: offeringStatusSchema }), dept.setOfferingStatus);
router.get('/:departmentId/instructors', dep, dept.eligibleInstructors);
router.get('/:departmentId/offerings/:courseId/assignments', depCourse, dept.offeringAssignments);
router.put('/:departmentId/offerings/:courseId/instructors', depCourse, validate({ body: setInstructorsSchema }), dept.setInstructors);
router.get('/:departmentId/offerings/:courseId/assessment-policy', depCourse, dept.offeringPolicy);
router.put('/:departmentId/offerings/:courseId/assessment-policy', depCourse, validate({ body: offeringPolicySchema }), dept.saveOfferingPolicy);

router.get('/:departmentId/completion', dep, termQuery, dept.completion);

export default router;
