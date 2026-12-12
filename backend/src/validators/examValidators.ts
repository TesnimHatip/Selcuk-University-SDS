import { z } from 'zod';
import {
  ALL_EVALUATION_TYPES,
  ALL_EXAM_TYPES,
  ANSWER_OPTIONS,
  CANCEL_POLICIES,
  MAX_BOOKLETS,
  MAX_QUESTIONS,
} from '../utils/constants';
import { objectIdSchema } from './common';

export const examIdParamSchema = z.object({ examId: objectIdSchema });
export const studentParamSchema = z.object({ examId: objectIdSchema, studentId: objectIdSchema });

export const createExamSchema = z.object({
  examType: z.enum(ALL_EXAM_TYPES as [string, ...string[]], { error: 'Geçersiz değerlendirme bileşeni.' }),
  evaluationType: z.enum(ALL_EVALUATION_TYPES as [string, ...string[]], { error: 'Sınav türü seçiniz.' }),
  title: z.string().trim().max(100, 'Başlık en fazla 100 karakter olabilir.').optional(),
});

export const replaceQuerySchema = z.object({
  replace: z.enum(['true', 'false']).optional(),
  templateId: objectIdSchema.optional(),
});

const reasonSchema = z
  .string({ error: 'Açıklama zorunludur.' })
  .trim()
  .min(3, 'Açıklama en az 3 karakter olmalıdır.')
  .max(300, 'Açıklama en fazla 300 karakter olabilir.');

const scoreValue = z.number({ error: 'Puan sayısal olmalıdır.' }).min(0, 'Puan negatif olamaz.').max(1000);

// ------------------------------------------------------------------ answer key

const letterSchema = z.enum(ANSWER_OPTIONS as unknown as [string, ...string[]], { error: 'Geçersiz şık.' });

export const answerKeySchema = z.object({
  maxScore: z.number({ error: 'Maksimum puan sayısal olmalıdır.' }).min(1, 'Maksimum puan en az 1 olmalıdır.').max(1000, 'Maksimum puan en fazla 1000 olabilir.'),
  questionCount: z
    .number({ error: 'Soru sayısı sayısal olmalıdır.' })
    .int('Soru sayısı tam sayı olmalıdır.')
    .min(1, 'Soru sayısı en az 1 olmalıdır.')
    .max(MAX_QUESTIONS, `Soru sayısı en fazla ${MAX_QUESTIONS} olabilir.`),
  bookletCount: z
    .number({ error: 'Kitapçık sayısı sayısal olmalıdır.' })
    .int('Kitapçık sayısı tam sayı olmalıdır.')
    .min(1, 'Kitapçık sayısı en az 1 olmalıdır.')
    .max(MAX_BOOKLETS, `Kitapçık sayısı en fazla ${MAX_BOOKLETS} olabilir.`),
  distributeEvenly: z.boolean(),
  allowMultipleAnswers: z.boolean(),
  booklets: z
    .array(
      z.object({
        code: z.string().regex(/^[A-Z]$/, 'Geçersiz kitapçık kodu.'),
        answerKey: z
          .array(
            z.object({
              question: z.number().int().min(1).max(MAX_QUESTIONS),
              accepted: z.array(letterSchema).max(ANSWER_OPTIONS.length),
              points: z.number({ error: 'Soru puanı sayısal olmalıdır.' }).min(0, 'Soru puanı negatif olamaz.').max(1000),
            }),
          )
          .max(MAX_QUESTIONS),
      }),
    )
    .max(MAX_BOOKLETS),
  /** Cancelled questions in canonical numbering (booklet A order). */
  cancelledQuestions: z.array(z.number().int().min(1).max(MAX_QUESTIONS)).max(MAX_QUESTIONS).optional(),
  cancelPolicy: z.enum(Object.values(CANCEL_POLICIES) as [string, ...string[]], { error: 'Geçersiz iptal soru kuralı.' }).optional(),
  /** Where the key came from, recorded in the audit log (e.g. "optik dosyadaki aday satır"). */
  source: z.string().trim().max(100).optional(),
  sourceType: z.enum(['MANUEL', 'OPTIK_ADAY', 'BELGE_ONAYLI', 'AI_ONAYLI']).optional(),
  /** Required when an approved key already exists (change of a definitive key). */
  reason: z.string().trim().min(3, 'Değişiklik gerekçesi en az 3 karakter olmalıdır.').max(300).optional(),
  /** Draft saves skip completeness checks (allowed only before the step is completed). */
  draft: z.boolean().optional(),
});
export type AnswerKeyInput = z.infer<typeof answerKeySchema>;

export const canonicalMapSchema = z.object({
  mappings: z
    .array(
      z.object({
        booklet: z.string().regex(/^[A-Z]$/, 'Geçersiz kitapçık kodu.'),
        positions: z.array(z.number().int()).max(MAX_QUESTIONS),
        options: z.array(z.string().regex(/^[A-E]{2,5}$/, 'Şık sırası yalnızca A–E harflerinden oluşmalıdır.')).max(MAX_QUESTIONS).nullable().optional(),
      }),
    )
    .max(MAX_BOOKLETS),
  deriveKeys: z.boolean().optional(),
  bookletCount: z.number({ error: 'Kitapçık sayısı sayısal olmalıdır.' }).int().min(2, 'Eşleme için en az 2 kitapçık gerekir.').max(MAX_BOOKLETS, `Kitapçık sayısı en fazla ${MAX_BOOKLETS} olabilir.`).optional(),
  reason: z.string().trim().min(3).max(300).optional(),
});

const generateFields = {
  bookletCount: z.number({ error: 'Kitapçık sayısı sayısal olmalıdır.' }).int().min(2, 'En az 2 kitapçık üretilmelidir.').max(10, 'Tek seferde en fazla 10 kitapçık üretilebilir.'),
  shuffleQuestions: z.boolean(),
  shuffleOptions: z.boolean(),
};
const seedSchema = z.string({ error: 'Üretim kodu zorunludur.' }).trim().regex(/^[A-Za-z0-9-]{4,40}$/, 'Geçersiz üretim kodu.');
const somethingShuffled = (v: { shuffleQuestions: boolean; shuffleOptions: boolean }) => v.shuffleQuestions || v.shuffleOptions;
const shuffleIssue = () => ({ message: 'Soru veya şık sırasından en az biri karıştırılmalıdır.', path: ['shuffleQuestions'] });
/** Automatic booklets: the same seed always produces the same booklets, so a preview is applied exactly as shown. */
export const generateBookletsSchema = z.object({ ...generateFields, seed: seedSchema.optional() }).refine(somethingShuffled, shuffleIssue());
export const applyBookletsSchema = z.object({ ...generateFields, seed: seedSchema, reason: z.string().trim().min(3).max(300).optional() }).refine(somethingShuffled, shuffleIssue());
/** "Temsili kâğıtlar": how many papers per group; or explicit students. */
const paperCount = z.coerce.number({ error: 'Kâğıt sayısı sayısal olmalıdır.' }).int('Kâğıt sayısı tam sayı olmalıdır.').min(0, 'Kâğıt sayısı negatif olamaz.').max(20, 'Her gruptan en fazla 20 kâğıt seçilebilir.');
export const papersQuerySchema = z.object({
  high: paperCount.optional(),
  middle: paperCount.optional(),
  low: paperCount.optional(),
  students: z.string().regex(/^[0-9a-f]{24}(,[0-9a-f]{24}){0,99}$/i, 'Geçersiz öğrenci listesi.').optional(),
  anonymize: z.enum(['true', 'false']).optional(),
  format: z.enum(['svg', 'png']).optional(),
});

export const bookletParamSchema = z.object({ examId: objectIdSchema, code: z.string().regex(/^[A-Z]$/, 'Geçersiz kitapçık kodu.') });

// ------------------------------------------------------------------ matching

export const assignMatchSchema = z.object({
  opticalRecordId: objectIdSchema.nullable(),
  /** True when the teacher confirms a suggested (uncertain) match. */
  confirmSuggestion: z.boolean().optional(),
});

export const dismissSuggestionsSchema = z.object({
  opticalRecordIds: z.array(objectIdSchema).min(1).max(50),
});

export const bookletOverrideSchema = z.object({
  bookletType: z.string().regex(/^[A-Z]$/, 'Geçersiz kitapçık.').nullable(),
});

// ------------------------------------------------------------------ grades

export const manualScoreSchema = z.object({
  /** null restores the automatically calculated score. */
  newValue: scoreValue.nullable(),
  reason: reasonSchema,
});

export const bonusSchema = z.object({
  studentIds: z.union([z.literal('all'), z.array(objectIdSchema).min(1, 'En az bir öğrenci seçiniz.').max(1000)]),
  points: z
    .number({ error: 'Bonus puanı sayısal olmalıdır.' })
    .refine((n) => n !== 0, 'Bonus puanı 0 olamaz.')
    .refine((n) => Math.abs(n) <= 100, 'Bonus puanı en fazla 100 olabilir.'),
  reason: reasonSchema,
});

// ------------------------------------------------------------------ learning outcomes

export const learningOutcomesSchema = z.object({
  outcomes: z
    .array(
      z.object({
        _id: objectIdSchema.optional(),
        code: z.string().trim().min(1, 'Öğrenme çıktısı kodu zorunludur.').max(20),
        description: z
          .string()
          .trim()
          .min(3, 'Öğrenme çıktısı açıklaması en az 3 karakter olmalıdır.')
          .max(500, 'Öğrenme çıktısı açıklaması en fazla 500 karakter olabilir.'),
        questions: z.array(z.number().int().min(1).max(MAX_QUESTIONS)).max(MAX_QUESTIONS),
        /** Bologna outcome code when the outcome was taken from the course definition. */
        externalRef: z.string().trim().max(20).optional(),
      }),
    )
    .max(50, 'En fazla 50 öğrenme çıktısı tanımlanabilir.'),
  /** Bologna definition version the outcomes were taken from. */
  definitionVersion: z.number().int().min(1).optional(),
  complete: z.boolean().optional(),
});

// ------------------------------------------------------------------ open-ended

export const openQuestionsSchema = z.object({
  questions: z
    .array(
      z.object({
        maxScore: z
          .number({ error: 'Soru puanı sayısal olmalıdır.' })
          .gt(0, 'Soru puanı 0’dan büyük olmalıdır.')
          .max(1000),
      }),
    )
    .min(1, 'En az bir soru tanımlanmalıdır.')
    .max(MAX_QUESTIONS),
  complete: z.boolean().optional(),
});

export const openScoresSchema = z.object({
  entries: z
    .array(
      z.object({
        studentId: objectIdSchema,
        attended: z.boolean(),
        scores: z.array(scoreValue.nullable()).max(MAX_QUESTIONS),
      }),
    )
    .max(2000),
  complete: z.boolean().optional(),
});
