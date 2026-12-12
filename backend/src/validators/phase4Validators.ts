import { z } from 'zod';
import { EVALUATION_SECTIONS } from '../models/Phase4';
import { ANSWER_OPTIONS, MAX_QUESTIONS } from '../utils/constants';
import { objectIdSchema } from './common';

const letters = z.array(z.enum(ANSWER_OPTIONS as unknown as [string, ...string[]], { error: 'Geçersiz şık.' })).max(ANSWER_OPTIONS.length);
const note = z.string().trim().max(500).optional();
const questionNo = z.number().int().min(1).max(MAX_QUESTIONS * 2);

export const examSubIdSchema = z.object({ examId: objectIdSchema, id: objectIdSchema });
export const examQuestionParamSchema = z.object({ examId: objectIdSchema, question: z.coerce.number().int().min(1).max(MAX_QUESTIONS * 2) });

// ---------------------------------------------------------------- question extraction
export const extractSchema = z.object({
  useAi: z.boolean().optional(),
  /** Separate, explicit permission to let the AI solve questions whose answer is not in the document. */
  allowInference: z.boolean().optional(),
});
export const approveExtractionSchema = z.object({
  items: z
    .array(
      z.object({
        question: questionNo,
        text: z.string().max(20000),
        format: z.enum(['COKTAN_SECMELI', 'ACIK_UCLU']),
        options: z.array(z.object({ label: z.string().trim().min(1).max(2), text: z.string().max(2000) })).max(ANSWER_OPTIONS.length),
        answer: letters,
        points: z.number({ error: 'Puan sayısal olmalıdır.' }).min(0, 'Puan negatif olamaz.').max(1000, 'Puan en fazla 1000 olabilir.').nullable(),
        confirmed: z.boolean(),
      }),
    )
    .min(1)
    .max(MAX_QUESTIONS * 2),
  maxScore: z.number({ error: 'Maksimum puan sayısal olmalıdır.' }).min(1, 'Maksimum puan en az 1 olmalıdır.').max(1000, 'Maksimum puan en fazla 1000 olabilir.').optional(),
  reason: z.string().trim().min(3, 'Gerekçe en az 3 karakter olmalıdır.').max(300).optional(),
});
export const rejectSchema = z.object({ note });

// ---------------------------------------------------------------- OMR
export const omrReviewSchema = z.object({
  studentNumber: z.string().trim().max(20).nullable().optional(),
  bookletType: z.string().trim().toUpperCase().max(1).nullable().optional(),
  answers: z.array(z.object({ question: questionNo, value: z.string().max(1) })).max(MAX_QUESTIONS).optional(),
});
export const replaceQuery = z.object({ replace: z.enum(['true', 'false']).optional() });

// ---------------------------------------------------------------- outcomes
const allocation = z.object({
  question: questionNo,
  outcome: z.string().trim().min(1).max(20),
  relation: z.enum(['BIRINCIL', 'IKINCIL']),
  weight: z.number().gt(0, 'Pay 0’dan büyük olmalıdır.').max(1, 'Pay en fazla 1 olabilir.'),
});
export const allocationsSchema = z.object({
  allocations: z.array(allocation).max(2000),
  outcomeThreshold: z.number({ error: 'Eşik sayısal olmalıdır.' }).min(0, 'Eşik 0 ile 100 arasında olmalıdır.').max(100, 'Eşik 0 ile 100 arasında olmalıdır.').nullable().optional(),
});
export const suggestionDecisionSchema = z.object({ action: z.enum(['KABUL', 'RED']), allocations: z.array(allocation).max(2000).optional(), note });

// ---------------------------------------------------------------- evaluation
const texts = z.object(Object.fromEntries(EVALUATION_SECTIONS.map((s) => [s, z.string().max(5000).optional()])) as Record<(typeof EVALUATION_SECTIONS)[number], z.ZodOptional<z.ZodString>>);
export const evaluationDecisionSchema = z.object({ action: z.enum(['KABUL', 'DUZENLE', 'RED']), texts: texts.optional(), note });
export const ownEvaluationSchema = z.object({ texts });

// ---------------------------------------------------------------- open-ended / AI score
export const rubricSchema = z.object({ rubric: z.string().trim().min(10, 'Puanlama anahtarı en az 10 karakter olmalıdır.').max(20000), text: z.string().max(20000).optional() });
export const openAnswersSchema = z.object({ answers: z.array(z.object({ studentId: objectIdSchema, text: z.string().max(20000) })).max(2000) });
export const scoreDecisionSchema = z.object({ action: z.enum(['KABUL', 'DUZENLE', 'RED']), score: z.number({ error: 'Puan sayısal olmalıdır.' }).min(0, 'Puan negatif olamaz.').max(1000, 'Puan en fazla 1000 olabilir.').optional(), note });

// ---------------------------------------------------------------- reports
const paperCount = z.coerce.number({ error: 'Kâğıt sayısı sayısal olmalıdır.' }).int('Kâğıt sayısı tam sayı olmalıdır.').min(0, 'Kâğıt sayısı negatif olamaz.').max(20, 'Her gruptan en fazla 20 kâğıt seçilebilir.');
export const reportQuerySchema = z.object({
  type: z.enum(['SINAV_DEGERLENDIRME', 'SINAV_BASARI', 'OGRENCI_PERFORMANS', 'SORU_ANALIZ', 'OGRENME_CIKTISI', 'DONEM_DEGERLENDIRME', 'IYILESTIRME', 'BOLUM', 'FAKULTE', 'MUDEK'], { error: 'Geçersiz rapor türü.' }),
  examId: objectIdSchema.optional(),
  courseId: objectIdSchema.optional(),
  departmentId: objectIdSchema.optional(),
  facultyId: objectIdSchema.optional(),
  termId: objectIdSchema.optional(),
  anonymize: z.enum(['true', 'false']).optional(),
  high: paperCount.optional(),
  middle: paperCount.optional(),
  low: paperCount.optional(),
  format: z.enum(['pdf', 'xlsx', 'docx']).optional(),
});
export const submissionSchema = z.object({
  type: z.enum(['SINAV_DEGERLENDIRME', 'DONEM_DEGERLENDIRME', 'MUDEK'], { error: 'Bu rapor türü gönderilemez.' }),
  examId: objectIdSchema.optional(),
  courseId: objectIdSchema.optional(),
  papers: z.object({ high: paperCount, middle: paperCount, low: paperCount }).optional(),
  includeIdentities: z.boolean().optional(),
  note: z.string().trim().max(500, 'Açıklama en fazla 500 karakter olabilir.').optional(),
});
export const submissionListSchema = z.object({ courseId: objectIdSchema.optional(), departmentId: objectIdSchema.optional(), termId: objectIdSchema.optional(), status: z.enum(['GONDERILDI', 'REVIZYON_ISTENDI']).optional() });
export const submissionReportQuerySchema = z.object({ version: z.string().regex(/^\d{1,4}$/).optional(), format: z.enum(['pdf', 'xlsx', 'docx', 'json']).optional() });
export const revisionSchema = z.object({ reason: z.string({ error: 'Gerekçe zorunludur.' }).trim().min(5, 'Gerekçe en az 5 karakter olmalıdır.').max(500, 'Gerekçe en fazla 500 karakter olabilir.') });
export const archiveReportSchema = z.object({
  type: reportQuerySchema.shape.type,
  examId: objectIdSchema.optional(),
  courseId: objectIdSchema.optional(),
  departmentId: objectIdSchema.optional(),
  facultyId: objectIdSchema.optional(),
  termId: objectIdSchema.optional(),
  anonymize: z.boolean().optional(),
  note: z.string().trim().max(300).optional(),
});
export const archiveListSchema = z.object({ courseId: objectIdSchema.optional(), departmentId: objectIdSchema.optional() });
export const formatQuerySchema = z.object({ format: z.enum(['pdf', 'xlsx', 'docx']) });

// ---------------------------------------------------------------- improvement
export const improvementSchema = z.object({
  courseId: objectIdSchema,
  outcomeCode: z.string().trim().max(20).optional(),
  issue: z.string().trim().min(5, 'Sorun en az 5 karakter olmalıdır.').max(1000),
  evidence: z.object({ text: z.string().trim().min(3, 'Kanıt açıklaması zorunludur.').max(1000), metric: z.string().trim().max(60).optional(), value: z.number({ error: 'Kanıt değeri sayısal olmalıdır.' }).nullable().optional() }),
  plannedAction: z.string().trim().min(5, 'Planlanan eylem en az 5 karakter olmalıdır.').max(2000),
  responsible: z.string().trim().min(2, 'Sorumlu kişi zorunludur.').max(120),
  targetTermId: objectIdSchema.nullable().optional(),
});
export const improvementListSchema = z.object({ courseId: objectIdSchema.optional(), departmentId: objectIdSchema.optional(), status: z.enum(['PLANLANDI', 'UYGULANIYOR', 'TAMAMLANDI', 'IPTAL']).optional() });
export const improvementStatusSchema = z
  .object({ status: z.enum(['PLANLANDI', 'UYGULANIYOR', 'TAMAMLANDI', 'IPTAL']), note })
  .superRefine((v, ctx) => {
    // Closing an action (completed / cancelled) must be justified; the note is kept in the history.
    if ((v.status === 'TAMAMLANDI' || v.status === 'IPTAL') && (v.note ?? '').length < 5) {
      ctx.addIssue({ code: 'custom', path: ['note'], message: v.status === 'TAMAMLANDI' ? 'Tamamlama gerekçesi zorunludur (en az 5 karakter).' : 'İptal gerekçesi zorunludur (en az 5 karakter).' });
    }
  });
export const improvementFollowUpSchema = z.object({ result: z.string().trim().min(3, 'İzleme sonucu zorunludur.').max(1000), note });

// ---------------------------------------------------------------- program outcomes (PÇ)
const pcCode = z.string().trim().min(1, 'Kod zorunludur.').max(20).regex(/^[\p{L}\p{N}._-]+$/u, 'Kod yalnızca harf, rakam, nokta, alt çizgi veya tire içerebilir.');
export const programOutcomeSetSchema = z.object({
  outcomes: z.array(z.object({ code: pcCode, description: z.string().trim().min(3, 'Açıklama en az 3 karakter olmalıdır.').max(1000) })).min(1, 'En az bir program çıktısı girilmelidir.').max(60),
  effectiveTermId: objectIdSchema.nullable().optional(),
  note: z.string().trim().max(300).optional(),
});
export const contributionMapSchema = z.object({
  definitionVersion: z.number().int().min(1),
  programOutcomeSetVersion: z.number().int().min(1),
  rows: z.array(z.object({ courseOutcome: pcCode, programOutcome: pcCode, weight: z.number().gt(0, 'Pay 0’dan büyük olmalıdır.').max(1, 'Pay en fazla 1 olabilir.') })).min(1, 'En az bir eşleştirme girilmelidir.').max(600),
  note: z.string().trim().max(300).optional(),
});

// ---------------------------------------------------------------- question bank
const bankBase = {
  type: z.enum(['COKTAN_SECMELI', 'ACIK_UCLU']),
  text: z.string().trim().min(3, 'Soru metni zorunludur.').max(20000),
  options: z.array(z.object({ label: z.string().trim().min(1).max(2), text: z.string().max(2000) })).max(ANSWER_OPTIONS.length),
  answer: letters,
  points: z
    .number({ error: (iss) => (iss.input === undefined || iss.input === null ? 'Puan zorunludur.' : 'Puan sayısal olmalıdır.') })
    .gt(0, 'Puan 0’dan büyük olmalıdır.')
    .max(1000, 'Puan en fazla 1000 olabilir.'),
  outcomeCodes: z.array(z.string().trim().min(1).max(20)).max(20),
  topic: z.string().trim().max(200).optional(),
  visibility: z.enum(['KISISEL', 'DERS', 'BOLUM']),
};
export const bankCreateSchema = z.object({ courseId: objectIdSchema, ...bankBase });
export const bankUpdateSchema = z.object(bankBase).partial();
export const bankListSchema = z.object({ courseCode: z.string().trim().max(15).optional(), type: z.enum(['COKTAN_SECMELI', 'ACIK_UCLU']).optional(), search: z.string().trim().max(100).optional(), outcome: z.string().trim().max(20).optional() });
export const bankFromExamSchema = z.object({ examId: objectIdSchema, questions: z.array(questionNo).min(1).max(MAX_QUESTIONS * 2), visibility: bankBase.visibility });
export const bankUseSchema = z.object({ examId: objectIdSchema, question: questionNo });
