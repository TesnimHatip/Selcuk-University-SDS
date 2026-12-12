import { Router } from 'express';
import * as admin from '../controllers/adminController';
import * as org from '../controllers/orgController';
import { authenticate, requirePasswordChanged } from '../middleware/auth';

/** Organisation data every signed-in user may read (faculties, departments, terms, active optical templates). */
const router = Router();
router.use(authenticate, requirePasswordChanged);

router.get('/faculties', org.listFaculties);
router.get('/departments', org.listDepartments);
router.get('/terms', org.listTerms);
router.get(
  '/optical-templates',
  (req, _res, next) => {
    req.query.active = 'true';
    next();
  },
  admin.listOpticalTemplates,
);

export default router;
