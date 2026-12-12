import { z } from 'zod';
import { emailSchema, passwordSchema } from './common';

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string({ error: 'Şifre zorunludur.' }).min(1, 'Şifre zorunludur.'),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string({ error: 'Mevcut şifre zorunludur.' }).min(1, 'Mevcut şifre zorunludur.'),
    newPassword: passwordSchema,
    confirmPassword: z.string({ error: 'Şifre tekrarı zorunludur.' }),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Yeni şifre ile şifre tekrarı eşleşmiyor.',
    path: ['confirmPassword'],
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: 'Yeni şifre mevcut şifreden farklı olmalıdır.',
    path: ['newPassword'],
  });

export const forgotPasswordSchema = z.object({ email: emailSchema });
