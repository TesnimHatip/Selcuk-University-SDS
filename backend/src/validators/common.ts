import { Types } from 'mongoose';
import { z } from 'zod';
import { isValidAcademicYear } from '../utils/constants';

export const objectIdSchema = z
  .string({ error: 'Kimlik zorunludur.' })
  .refine((value) => Types.ObjectId.isValid(value), 'Geçersiz kimlik değeri.');

export const academicYearSchema = z
  .string({ error: 'Akademik yıl zorunludur.' })
  .trim()
  .refine(isValidAcademicYear, 'Akademik yıl 2026-2027 biçiminde olmalıdır.');

export const emailSchema = z
  .string({ error: 'E-posta zorunludur.' })
  .trim()
  .toLowerCase()
  .min(1, 'E-posta zorunludur.')
  .pipe(z.email('Geçerli bir e-posta adresi giriniz.'));

/** Password policy: 8-64 characters with at least one letter and one digit. */
export const passwordSchema = z
  .string({ error: 'Şifre zorunludur.' })
  .min(8, 'Şifre en az 8 karakter olmalıdır.')
  .max(64, 'Şifre en fazla 64 karakter olabilir.')
  .regex(/[A-Za-zÇĞİÖŞÜçğıöşü]/, 'Şifre en az bir harf içermelidir.')
  .regex(/[0-9]/, 'Şifre en az bir rakam içermelidir.');

export const idParamSchema = z.object({ id: objectIdSchema });
export const courseIdParamSchema = z.object({ courseId: objectIdSchema });
