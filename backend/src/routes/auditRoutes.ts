import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePasswordChanged } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { auditOptions, downloadAuditLogs, listAuditLogs } from '../controllers/adminController';
import { undoAction } from '../services/undoService';
import { auditQuerySchema } from '../validators/adminValidators';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import { objectIdSchema } from '../validators/common';

/** Audit trail of the signed-in person's scope (see auditQueryService), and E2 "Geri Al". Authorization is checked per action inside undoAction. */
const router = Router();
router.use(authenticate, requirePasswordChanged);

router.get('/options', auditOptions);
router.get('/logs', validate({ query: auditQuerySchema }), listAuditLogs);
router.get('/export', validate({ query: auditQuerySchema }), downloadAuditLogs);

router.post(
  '/:id/undo',
  validate({
    params: z.object({ id: objectIdSchema }),
    body: z.object({ reason: z.string({ error: 'Gerekçe zorunludur.' }).trim().min(3, 'Gerekçe en az 3 karakter olmalıdır.').max(300) }),
  }),
  asyncHandler(async (req, res) => {
    const result = await undoAction(req.user!, req.params.id, req.body.reason);
    sendSuccess(res, result, 'İşlem geri alındı.');
  }),
);

export default router;
