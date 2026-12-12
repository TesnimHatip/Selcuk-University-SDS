import { z } from 'zod';
import { ALL_EXAM_TYPES, OFFERING_STATUS } from '../utils/constants';
import { academicYearSchema, objectIdSchema } from './common';

export const listCoursesQuerySchema = z.object({
  academicYear: academicYearSchema.optional(),
  termId: objectIdSchema.optional(),
  search: z.string().trim().max(100).optional(),
  scope: z.enum(['active', 'all']).optional(),
});

export const adminListCoursesQuerySchema = z.object({
  academicYear: academicYearSchema.optional(),
  termId: objectIdSchema.optional(),
  departmentId: objectIdSchema.optional(),
  search: z.string().trim().max(100).optional(),
});

export const setInstructorsSchema = z.object({
  instructorIds: z.array(objectIdSchema).max(10, 'Bir derse en fazla 10 sorumlu öğretim elemanı atanabilir.'),
});

export const assistantSchema = z.object({ userId: objectIdSchema });
export const assistantParamSchema = z.object({ courseId: objectIdSchema, userId: objectIdSchema });
export const reasonBodySchema = z.object({ reason: z.string().trim().max(300).optional() }).optional();

export const offeringStatusSchema = z.object({
  termId: objectIdSchema,
  definitionId: objectIdSchema,
  status: z.enum(Object.values(OFFERING_STATUS) as [string, ...string[]], { error: 'Geçersiz ders durumu.' }),
  reason: z.string().trim().max(300).optional(),
});

export const policyComponentsSchema = z
  .array(
    z.object({
      examType: z.enum(ALL_EXAM_TYPES as [string, ...string[]], { error: 'Geçersiz değerlendirme bileşeni.' }),
      weight: z.number({ error: 'Ağırlık sayısal olmalıdır.' }).min(0, 'Ağırlık 0 ile 100 arasında olmalıdır.').max(100, 'Ağırlık 0 ile 100 arasında olmalıdır.'),
    }),
  )
  .min(1, 'En az bir değerlendirme bileşeni tanımlanmalıdır.')
  .max(10);

export const offeringPolicySchema = z.object({
  components: policyComponentsSchema,
  makeupReplacesFinal: z.boolean(),
  note: z.string().trim().max(300).optional(),
});

export const finalizeSchema = z.object({ reason: z.string().trim().max(300).optional() }).optional();
