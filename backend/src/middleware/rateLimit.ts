import rateLimit from 'express-rate-limit';

const limitMessage = (message: string) => ({ success: false, message, code: 'RATE_LIMITED' });

export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  // Only failed attempts count, so normal sign-ins never lock anyone out.
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: limitMessage('Çok fazla giriş denemesi yapıldı. Lütfen 15 dakika sonra tekrar deneyin.'),
});

export const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: limitMessage('Çok fazla talep gönderildi. Lütfen daha sonra tekrar deneyin.'),
});
