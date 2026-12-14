import { z } from 'zod';
import { ALL_ROLES, CANCEL_POLICIES, RESET_REQUEST_STATUS, TERM_SEASONS, TERM_STATUS } from '../utils/constants';
import { academicYearSchema, emailSchema, objectIdSchema } from './common';
import { planFields, planGiven } from './courseValidators';

const nameSchema = (label: string) =>
  z
    .string({ error: `${label} zorunludur.` })
    .trim()
    .min(2, `${label} en az 2 karakter olmalıdır.`)
    .max(60, `${label} en fazla 60 karakter olabilir.`);

const roleSchema = z.enum(ALL_ROLES as [string, ...string[]], { error: 'Geçersiz rol.' });

const personnelNumberSchema = z
  .string({ error: 'Personel numarası zorunludur.' })
  .trim()
  .regex(/^[0-9A-Za-z-]{3,20}$/, 'Personel numarası 3-20 karakter olmalı ve yalnızca harf, rakam veya tire içermelidir.');

export const createUserSchema = z.object({
  name: nameSchema('Ad'),
  surname: nameSchema('Soyad'),
  email: emailSchema,
  personnelNumber: personnelNumberSchema,
  role: roleSchema.default('OGRETIM_ELEMANI'),
  department: objectIdSchema.nullable().optional(),
  faculty: objectIdSchema.nullable().optional(),
});

export const updateUserSchema = z
  .object({
    name: nameSchema('Ad'),
    surname: nameSchema('Soyad'),
    email: emailSchema,
    personnelNumber: personnelNumberSchema,
    department: objectIdSchema.nullable(),
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, 'Güncellenecek en az bir alan gönderilmelidir.');

export const updateUserStatusSchema = z.object({
  isActive: z.boolean({ error: 'Durum bilgisi zorunludur.' }),
});

export const updateUserRoleSchema = z.object({ role: roleSchema });

export const listUsersQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  role: roleSchema.optional(),
  status: z.enum(['aktif', 'pasif']).optional(),
  departmentId: objectIdSchema.optional(),
});

export const listResetRequestsQuerySchema = z.object({
  status: z.enum(Object.values(RESET_REQUEST_STATUS) as [string, ...string[]]).optional(),
});

export const rejectResetRequestSchema = z.object({
  note: z.string().trim().max(300, 'Açıklama en fazla 300 karakter olabilir.').optional(),
});

const scoreSchema = (label: string) =>
  z
    .number({ error: `${label} sayısal olmalıdır.` })
    .min(0, `${label} 0 ile 100 arasında olmalıdır.`)
    .max(100, `${label} 0 ile 100 arasında olmalıdır.`);

const positiveInt = (label: string, max = 500) =>
  z
    .number({ error: `${label} sayısal olmalıdır.` })
    .int(`${label} tam sayı olmalıdır.`)
    .min(1, `${label} en az 1 olmalıdır.`)
    .max(max, `${label} en fazla ${max} olabilir.`);

export const OPTICAL_FIELD_LABELS: Record<string, string> = {
  studentNumber: 'Öğrenci numarası',
  studentName: 'Öğrenci adı',
  bookletType: 'Kitapçık türü',
  examType: 'Sınav türü',
  answers: 'Cevaplar',
};

/** 1-based inclusive column range. */
const fieldRange = (label: string) =>
  z
    .object({
      startIndex: positiveInt(`${label} başlangıç sütunu`, 1000),
      endIndex: positiveInt(`${label} bitiş sütunu`, 1000),
    })
    .refine((r) => r.endIndex >= r.startIndex, {
      message: `${label} bitiş sütunu başlangıç sütunundan küçük olamaz.`,
      path: ['endIndex'],
    });

export const updateSettingsSchema = z
  .object({
    institutionName: z.string().trim().min(2).max(150),
    activeAcademicYear: academicYearSchema,
    academicYears: z.array(academicYearSchema).min(1, 'En az bir akademik yıl tanımlanmalıdır.').max(20),
    grading: z
      .object({
        midtermWeight: scoreSchema('Vize ağırlığı'),
        finalWeight: scoreSchema('Final ağırlığı'),
        passingScore: scoreSchema('Geçme notu'),
        minFinalScore: scoreSchema('Final alt sınırı'),
        letterGrades: z
          .array(
            z.object({
              letter: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Harf notu iki büyük harften oluşmalıdır.'),
              minScore: scoreSchema('Alt sınır'),
              coefficient: z.number().min(0, 'Katsayı 0 ile 4 arasında olmalıdır.').max(4, 'Katsayı 0 ile 4 arasında olmalıdır.'),
            }),
          )
          .min(2, 'En az iki harf notu tanımlanmalıdır.')
          .max(15),
      })
      .refine((g) => g.midtermWeight + g.finalWeight === 100, {
        message: 'Vize ve final ağırlıklarının toplamı 100 olmalıdır.',
        path: ['finalWeight'],
      })
      .refine((g) => new Set(g.letterGrades.map((l) => l.letter)).size === g.letterGrades.length, {
        message: 'Harf notları birbirinden farklı olmalıdır.',
        path: ['letterGrades'],
      })
      .refine((g) => g.letterGrades.some((l) => l.minScore === 0), {
        message: 'Alt sınırı 0 olan bir harf notu tanımlanmalıdır.',
        path: ['letterGrades'],
      }),
    opticalForm: z
      .object({
        encoding: z.enum(['windows-1254', 'utf-8'], { error: 'Desteklenmeyen karakter kodlaması.' }),
        fields: z.object({
          studentNumber: fieldRange('Öğrenci numarası'),
          studentName: fieldRange('Öğrenci adı').nullable(),
          bookletType: fieldRange('Kitapçık türü').nullable(),
          examType: fieldRange('Sınav türü').nullable(),
          answers: fieldRange('Cevaplar'),
        }),
      })
      .superRefine((form, ctx) => {
        // Column ranges of different fields must not overlap.
        const entries = Object.entries(form.fields).filter((e): e is [string, { startIndex: number; endIndex: number }] => !!e[1]);
        for (let i = 0; i < entries.length; i++) {
          for (let j = i + 1; j < entries.length; j++) {
            const [, a] = entries[i];
            const [nameB, b] = entries[j];
            if (a.startIndex <= b.endIndex && b.startIndex <= a.endIndex) {
              ctx.addIssue({
                code: 'custom',
                message: `${OPTICAL_FIELD_LABELS[entries[i][0]]} ve ${OPTICAL_FIELD_LABELS[nameB]} alanlarının sütun aralıkları çakışıyor.`,
                path: ['fields', nameB],
              });
            }
          }
        }
      }),
    aiPolicy: z.object({
      allowExternalProcessing: z.boolean({ error: 'Geçersiz değer.' }),
      allowStudentAnswerProcessing: z.boolean({ error: 'Geçersiz değer.' }),
    }),
    analysis: z.object({
      outcomeThreshold: z.number({ error: 'Eşik sayısal olmalıdır.' }).min(0, 'Eşik 0 ile 100 arasında olmalıdır.').max(100, 'Eşik 0 ile 100 arasında olmalıdır.'),
      minStudentsForOutcome: z.number().int('Tam sayı olmalıdır.').min(1, 'En az 1 olmalıdır.').max(1000),
      minStudentsForDiscrimination: z.number().int('Tam sayı olmalıdır.').min(4, 'En az 4 olmalıdır.').max(1000),
    }),
  })
  .partial()
  .refine(
    (data) => !data.activeAcademicYear || !data.academicYears || data.academicYears.includes(data.activeAcademicYear),
    { message: 'Aktif akademik yıl, tanımlı akademik yıllar arasında olmalıdır.', path: ['activeAcademicYear'] },
  );

const opticalFieldsSchema = z.object({
  studentNumber: fieldRange('Öğrenci numarası'),
  studentName: fieldRange('Öğrenci adı').nullable(),
  bookletType: fieldRange('Kitapçık türü').nullable(),
  examType: fieldRange('Sınav türü/kodu').nullable(),
  answers: fieldRange('Cevaplar'),
});

/** Overlap check shared by the legacy settings form and the template editor. */
function noOverlap(fields: Record<string, { startIndex: number; endIndex: number } | null>, ctx: z.RefinementCtx) {
  const entries = Object.entries(fields).filter((e): e is [string, { startIndex: number; endIndex: number }] => !!e[1]);
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const [nameA, a] = entries[i];
      const [nameB, b] = entries[j];
      if (a.startIndex <= b.endIndex && b.startIndex <= a.endIndex) {
        ctx.addIssue({
          code: 'custom',
          message: `${OPTICAL_FIELD_LABELS[nameA]} ve ${OPTICAL_FIELD_LABELS[nameB]} alanlarının sütun aralıkları çakışıyor.`,
          path: ['fields', nameB],
        });
      }
    }
  }
}

const answerKeyRuleSchema = z.object({
  enabled: z.boolean(),
  studentNumberPattern: z
    .string()
    .trim()
    .max(100)
    .refine((p) => {
      try {
        new RegExp(p);
        return true;
      } catch {
        return false;
      }
    }, 'Cevap anahtarı satırı kuralı geçerli bir düzenli ifade olmalıdır.'),
});

/** Layout only (used by the parsing preview of an unsaved template). */
export const opticalLayoutSchema = z
  .object({
    encoding: z.enum(['windows-1254', 'utf-8'], { error: 'Desteklenmeyen karakter kodlaması.' }),
    fields: opticalFieldsSchema,
    answerKeyRule: answerKeyRuleSchema,
  })
  .superRefine((t, ctx) => noOverlap(t.fields, ctx));

const printFormSchema = z.object({
  optionCount: z.number({ error: 'Şık sayısı sayısal olmalıdır.' }).int('Şık sayısı tam sayı olmalıdır.').min(2, 'En az 2 şık olmalıdır.').max(5, 'En fazla 5 şık (A–E) desteklenir.'),
  bookletCount: z.number({ error: 'Kitapçık sayısı sayısal olmalıdır.' }).int('Kitapçık sayısı tam sayı olmalıdır.').min(0, 'Kitapçık sayısı negatif olamaz.').max(26, 'En fazla 26 kitapçık kodu olabilir.'),
  title: z.string().trim().max(100).optional(),
  subtitle: z.string().trim().max(100).optional(),
});
const looseRange = z.object({ startIndex: positiveInt('Başlangıç sütunu', 1000), endIndex: positiveInt('Bitiş sütunu', 1000) });
/** Drawing request of the editor: overlapping ranges are accepted, because showing them is the point. */
export const templateIllustrationSchema = z.object({
  name: z.string().trim().max(100).optional(),
  fields: z.object({ studentNumber: looseRange, studentName: looseRange.nullable(), bookletType: looseRange.nullable(), examType: looseRange.nullable(), answers: looseRange }),
  form: printFormSchema.nullable().optional(),
});
export const templateFormQuerySchema = z.object({ format: z.enum(['pdf', 'svg']).optional(), version: z.string().regex(/^\d{1,4}$/).optional() });
export const templateScanFormQuerySchema = z.object({ format: z.enum(['pdf', 'png']).optional(), version: z.string().regex(/^\d{1,4}$/).optional() });

export const opticalTemplateSchema = z
  .object({
    name: z.string().trim().min(2, 'Şablon adı en az 2 karakter olmalıdır.').max(100),
    description: z.string().trim().max(500).optional(),
    encoding: z.enum(['windows-1254', 'utf-8'], { error: 'Desteklenmeyen karakter kodlaması.' }),
    fields: opticalFieldsSchema,
    answerKeyRule: z.object({
      enabled: z.boolean(),
      studentNumberPattern: z
        .string()
        .trim()
        .max(100)
        .refine((p) => {
          try {
            new RegExp(p);
            return true;
          } catch {
            return false;
          }
        }, 'Cevap anahtarı satırı kuralı geçerli bir düzenli ifade olmalıdır.'),
    }),
    form: printFormSchema.nullable().optional(),
    isDefault: z.boolean().optional(),
    isActive: z.boolean().optional(),
    note: z.string().trim().max(300).optional(),
  })
  .superRefine((t, ctx) => noOverlap(t.fields, ctx));

const letterGradesSchema = z
  .array(
    z.object({
      letter: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Harf notu iki büyük harften oluşmalıdır.'),
      minScore: scoreSchema('Alt sınır'),
      coefficient: z.number().min(0, 'Katsayı 0 ile 4 arasında olmalıdır.').max(4, 'Katsayı 0 ile 4 arasında olmalıdır.'),
    }),
  )
  .min(2, 'En az iki harf notu tanımlanmalıdır.')
  .max(15);

export const institutionPolicySchema = z.object({
  effectiveTermId: objectIdSchema.nullable(),
  ...planFields,
  makeupReplacesFinal: z.boolean(),
  passingScore: scoreSchema('Geçme notu'),
  minFinalScore: scoreSchema('Final alt sınırı').nullable(),
  letterGrades: letterGradesSchema,
  cancelPolicy: z.enum(Object.values(CANCEL_POLICIES) as [string, ...string[]], { error: 'Geçersiz iptal soru kuralı.' }),
  note: z.string().trim().max(300).optional(),
}).refine(planGiven, { message: 'En az bir değerlendirme bileşeni tanımlanmalıdır.', path: ['components'] });

// ------------------------------------------------------------------ organisation

const codeSchema = (label: string) =>
  z
    .string({ error: `${label} zorunludur.` })
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9ÇĞİÖŞÜ]{2,10}$/, `${label} 2-10 harf veya rakamdan oluşmalıdır.`);

export const facultySchema = z.object({
  code: codeSchema('Fakülte kodu'),
  name: z.string().trim().min(3, 'Fakülte adı en az 3 karakter olmalıdır.').max(150),
  isActive: z.boolean().optional(),
});

export const departmentSchema = z.object({
  faculty: objectIdSchema,
  code: codeSchema('Bölüm kodu'),
  name: z.string().trim().min(3, 'Bölüm adı en az 3 karakter olmalıdır.').max(150),
  isActive: z.boolean().optional(),
});

export const departmentHeadSchema = z.object({ userId: objectIdSchema, note: z.string().trim().max(300).optional() });
export const noteSchema = z.object({ note: z.string().trim().max(300).optional() });

export const academicYearCreateSchema = z.object({ code: academicYearSchema });
export const termCreateSchema = z.object({
  academicYear: academicYearSchema,
  season: z.enum(Object.values(TERM_SEASONS) as [string, ...string[]], { error: 'Dönem Güz veya Bahar olmalıdır.' }),
});
export const termStatusSchema = z.object({
  status: z.enum(Object.values(TERM_STATUS) as [string, ...string[]], { error: 'Geçersiz dönem durumu.' }),
  note: z.string().trim().max(300).optional(),
});
export const legacyMapSchema = z.object({ termId: objectIdSchema, departmentId: objectIdSchema });

export const errorLogQuerySchema = z.object({
  level: z.enum(['HATA', 'GUVENLIK']).optional(),
  resolved: z.enum(['true', 'false']).optional(),
  page: z.string().regex(/^\d{1,4}$/).optional(),
});

const dayOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Tarih YYYY-AA-GG biçiminde olmalıdır.').refine((v) => !Number.isNaN(Date.parse(v)), 'Geçersiz tarih.');
export const auditQuerySchema = z.object({
  view: z.enum(['yonetim', 'ders']).optional(),
  category: z.enum(['OTURUM', 'KULLANICI', 'YAPI', 'KURAL', 'SINAV', 'NOT', 'YAPAY_ZEKA', 'RAPOR']).optional(),
  actor: z.string().trim().max(100).optional(),
  q: z.string().trim().max(100).optional(),
  result: z.enum(['BASARILI', 'BASARISIZ']).optional(),
  from: dayOnly.optional(),
  to: dayOnly.optional(),
  format: z.enum(['csv', 'xlsx']).optional(),
  action: z.string().trim().max(60).optional(),
  departmentId: objectIdSchema.optional(),
  courseId: objectIdSchema.optional(),
  page: z.string().regex(/^\d{1,4}$/).optional(),
});
