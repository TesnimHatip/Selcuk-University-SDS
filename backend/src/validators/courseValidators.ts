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

/** Nested plan: groups (e.g. Dönem içi / Dönem sonu) that contain the weighted components. */
export const policyGroupsSchema = z
  .array(
    z.object({
      code: z.string().trim().max(30).optional(),
      label: z.string().trim().min(2, 'Grup adı en az 2 karakter olmalıdır.').max(60),
      weight: z.number({ error: 'Grup ağırlığı sayısal olmalıdır.' }).gt(0, 'Grup ağırlığı 0’dan büyük olmalıdır.').max(100, 'Grup ağırlığı en fazla 100 olabilir.'),
      components: policyComponentsSchema,
    }),
  )
  .max(6);

export const bonusRuleSchema = z
  .object({
    enabled: z.boolean(),
    maxPoints: z.number({ error: 'Bonus üst sınırı sayısal olmalıdır.' }).min(0, 'Bonus üst sınırı negatif olamaz.').max(100, 'Bonus üst sınırı en fazla 100 olabilir.'),
    description: z.string().trim().max(300).optional(),
  })
  .nullable();

/** Either flat components or groups; the service derives the flat weights of a nested plan. */
export const planFields = {
  components: policyComponentsSchema.optional(),
  groups: policyGroupsSchema.optional(),
  bonusRule: bonusRuleSchema.optional(),
};
export const planGiven = (p: { components?: unknown[]; groups?: unknown[] }) => !!p.components?.length || !!p.groups?.length;

export const termBonusSchema = z.object({
  studentNumber: z.string({ error: 'Öğrenci numarası zorunludur.' }).trim().min(1, 'Öğrenci numarası zorunludur.').max(30),
  points: z.number({ error: 'Bonus puanı sayısal olmalıdır.' }).min(0, 'Bonus puanı negatif olamaz.').max(100, 'Bonus puanı en fazla 100 olabilir.'),
  reason: z.string({ error: 'Gerekçe zorunludur.' }).trim().min(3, 'Gerekçe en az 3 karakter olmalıdır.').max(300),
});

export const offeringPolicySchema = z.object({
  ...planFields,
  makeupReplacesFinal: z.boolean(),
  note: z.string().trim().max(300).optional(),
}).refine(planGiven, { message: 'En az bir değerlendirme bileşeni tanımlanmalıdır.', path: ['components'] });

export const finalizeSchema = z.object({ reason: z.string().trim().max(300).optional() }).optional();
