import { Router } from 'express';
import * as admin from '../controllers/adminController';
import * as org from '../controllers/orgController';
import { authenticate, authorize, requirePasswordChanged } from '../middleware/auth';
import { uploadOptical } from '../middleware/upload';
import { validate } from '../middleware/validate';
import { ROLES } from '../utils/constants';
import {
  academicYearCreateSchema,
  auditQuerySchema,
  createUserSchema,
  departmentHeadSchema,
  departmentSchema,
  errorLogQuerySchema,
  facultySchema,
  institutionPolicySchema,
  legacyMapSchema,
  listResetRequestsQuerySchema,
  listUsersQuerySchema,
  noteSchema,
  opticalTemplateSchema,
  rejectResetRequestSchema,
  termCreateSchema,
  termStatusSchema,
  updateSettingsSchema,
  updateUserRoleSchema,
  updateUserSchema,
  updateUserStatusSchema,
} from '../validators/adminValidators';
import { idParamSchema } from '../validators/common';
import { adminListCoursesQuerySchema } from '../validators/courseValidators';

const router = Router();

// Management panel: Dekanlık (faculty-wide) and Bölüm Başkanlığı (own departments only).
router.use(authenticate, requirePasswordChanged, authorize(ROLES.DEKANLIK, ROLES.BOLUM_BASKANI));
const dean = authorize(ROLES.DEKANLIK);

router.get('/overview', admin.getOverview);

// Accounts and password resets (department heads only within their departments; checked in the handlers).
router.get('/users', validate({ query: listUsersQuerySchema }), admin.listUsers);
router.post('/users', validate({ body: createUserSchema }), admin.createUser);
router.patch('/users/:id', validate({ params: idParamSchema, body: updateUserSchema }), admin.updateUser);
router.patch('/users/:id/status', validate({ params: idParamSchema, body: updateUserStatusSchema }), admin.updateUserStatus);
router.patch('/users/:id/role', validate({ params: idParamSchema, body: updateUserRoleSchema }), admin.updateUserRole);
router.post('/users/:id/reset-password', validate({ params: idParamSchema }), admin.resetUserPassword);

router.get('/password-reset-requests', validate({ query: listResetRequestsQuerySchema }), admin.listResetRequests);
router.post('/password-reset-requests/:id/approve', validate({ params: idParamSchema }), admin.approveResetRequest);
router.post(
  '/password-reset-requests/:id/reject',
  validate({ params: idParamSchema, body: rejectResetRequestSchema }),
  admin.rejectResetRequest,
);

router.get('/audit-logs', validate({ query: auditQuerySchema }), admin.listAuditLogs);

// ---- Dekanlık only ----
router.get('/courses', dean, validate({ query: adminListCoursesQuerySchema }), admin.listAllCourses);
router.get('/settings', dean, admin.getSystemSettings);
router.put('/settings', dean, validate({ body: updateSettingsSchema }), admin.updateSystemSettings);

router.get('/optical-templates', dean, admin.listOpticalTemplates);
router.post('/optical-templates', dean, validate({ body: opticalTemplateSchema }), admin.saveOpticalTemplate);
router.post('/optical-templates/preview', dean, uploadOptical.single('file'), admin.previewOpticalTemplate);
router.put('/optical-templates/:id', dean, validate({ params: idParamSchema, body: opticalTemplateSchema }), admin.saveOpticalTemplate);

router.get('/assessment-policies', dean, admin.listPolicies);
router.post('/assessment-policies', dean, validate({ body: institutionPolicySchema }), admin.savePolicy);

router.post('/faculties', dean, validate({ body: facultySchema }), org.createFaculty);
router.put('/faculties/:id', dean, validate({ params: idParamSchema, body: facultySchema }), org.updateFaculty);
router.post('/departments', dean, validate({ body: departmentSchema }), org.createDepartment);
router.put('/departments/:id', dean, validate({ params: idParamSchema, body: departmentSchema }), org.updateDepartment);
router.post('/departments/:id/head', dean, validate({ params: idParamSchema, body: departmentHeadSchema }), org.assignHead);
router.post('/departments/:id/head/end', dean, validate({ params: idParamSchema, body: noteSchema }), org.endHead);
router.get('/departments/:id/head-history', dean, validate({ params: idParamSchema }), org.headHistory);

router.post('/academic-years', dean, validate({ body: academicYearCreateSchema }), org.createAcademicYear);
router.post('/terms', dean, validate({ body: termCreateSchema }), org.createTerm);
router.post('/terms/:id/status', dean, validate({ params: idParamSchema, body: termStatusSchema }), org.changeTermStatus);

router.get('/error-logs', dean, validate({ query: errorLogQuerySchema }), admin.listErrorLogs);
router.post('/error-logs/:id/resolve', dean, validate({ params: idParamSchema, body: noteSchema }), admin.resolveErrorLog);

router.get('/legacy-courses', dean, org.listLegacyCourses);
router.post('/legacy-courses/:id/map', dean, validate({ params: idParamSchema, body: legacyMapSchema }), org.mapLegacyCourse);

export default router;
