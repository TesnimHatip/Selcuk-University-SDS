import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requirePasswordChanged } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { undoAction } from '../services/undoService';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import { objectIdSchema } from '../validators/common';

/** E2: "Geri Al". Authorization is checked per action inside undoAction. */
const router = Router();
router.use(authenticate, requirePasswordChanged);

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
