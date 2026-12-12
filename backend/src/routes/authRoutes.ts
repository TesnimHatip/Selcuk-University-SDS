import { Router } from 'express';
import * as auth from '../controllers/authController';
import { authenticate } from '../middleware/auth';
import { forgotPasswordLimiter, loginLimiter } from '../middleware/rateLimit';
import { validate } from '../middleware/validate';
import { changePasswordSchema, forgotPasswordSchema, loginSchema } from '../validators/authValidators';

const router = Router();

router.post('/login', loginLimiter, validate({ body: loginSchema }), auth.login);
router.post('/forgot-password', forgotPasswordLimiter, validate({ body: forgotPasswordSchema }), auth.forgotPassword);

// Reachable while mustChangePassword is true.
router.get('/me', authenticate, auth.me);
router.post('/logout', authenticate, auth.logout);
router.post('/change-password', authenticate, validate({ body: changePasswordSchema }), auth.changePassword);

export default router;
