import type { IOmrLayout, IOpticalPrintForm } from '../../models/Governance';
import type { IOpticalFormSettings } from '../../models/SystemSettings';
import { ANSWER_OPTIONS, bookletCodes } from '../../utils/constants';

/** SDS optical form (A4 at 150 dpi). Coordinates are bubble centres. */
export const DEFAULT_OMR_LAYOUT: IOmrLayout = {
  width: 1240,
  height: 1754,
  bubbleRadius: 13,
  fillThreshold: 0.45,
  uncertainMargin: 0.15,
  studentNumber: { x: 120, y: 300, digits: 10, dx: 40, dy: 36 },
  booklet: { x: 700, y: 300, codes: ['A', 'B', 'C', 'D'], dx: 50 },
  answers: { x: 150, y: 760, questions: 100, perColumn: 25, columnDx: 270, dx: 40, dy: 36, options: [...ANSWER_OPTIONS] },
};

/** Limits of the printed A4 form (space on the page), checked when a template is saved. */
export const OMR_LIMITS = { digits: 12, examCodeDigits: 3, questions: 100, options: 5, booklets: 4 } as const;

const width = (r: { startIndex: number; endIndex: number } | null | undefined) => (r ? r.endIndex - r.startIndex + 1 : 0);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * Scannable A4 form of an optical template, derived from the same definition as the reader file
 * (number digits, name, booklet, exam code, question and option counts), so the printed form, the
 * image reader ("Optik Form Tarama") and the reader-file layout cannot drift apart. The bubble
 * geometry of number, booklet and answers is the measured default; the name/signature box is
 * written by hand (the student is identified by number) and the exam code is read as digits.
 */
export function omrLayoutFor(
  fields: IOpticalFormSettings['fields'],
  form: IOpticalPrintForm | null | undefined,
  header?: { title?: string; subtitle?: string },
): IOmrLayout {
  const f = form ?? { optionCount: 5, bookletCount: 4 };
  const codes = fields.bookletType && f.bookletCount > 0 ? bookletCodes(Math.min(f.bookletCount, OMR_LIMITS.booklets)) : null;
  return {
    ...DEFAULT_OMR_LAYOUT,
    title: header?.title?.trim() || f.title?.trim() || undefined,
    subtitle: header?.subtitle?.trim() || f.subtitle?.trim() || undefined,
    studentNumber: { ...DEFAULT_OMR_LAYOUT.studentNumber, digits: clamp(width(fields.studentNumber), 1, OMR_LIMITS.digits) },
    booklet: codes ? { ...DEFAULT_OMR_LAYOUT.booklet!, codes } : null,
    examCode: fields.examType ? { x: 700, y: 410, digits: clamp(width(fields.examType), 1, OMR_LIMITS.examCodeDigits), dx: 40, dy: 32 } : null,
    // Below the corner-mark search window (top 20 % of the page) so its frame is never taken for a mark.
    nameBox: fields.studentName ? { x: 900, y: 370, w: 280, h: 270 } : null,
    answers: {
      ...DEFAULT_OMR_LAYOUT.answers,
      questions: clamp(width(fields.answers), 1, OMR_LIMITS.questions),
      options: ANSWER_OPTIONS.slice(0, clamp(f.optionCount, 2, OMR_LIMITS.options)) as unknown as string[],
    },
  };
}

/** Why a template cannot be printed as a scannable SDS form (empty when it can). */
export function omrLimitProblems(fields: IOpticalFormSettings['fields'], form: IOpticalPrintForm | null | undefined) {
  const f = form ?? { optionCount: 5, bookletCount: 4 };
  const out: string[] = [];
  if (width(fields.studentNumber) > OMR_LIMITS.digits) out.push(`taranabilir formda öğrenci numarası en çok ${OMR_LIMITS.digits} hane olabilir`);
  if (fields.examType && width(fields.examType) > OMR_LIMITS.examCodeDigits) out.push(`taranabilir formda sınav kodu en çok ${OMR_LIMITS.examCodeDigits} hane olabilir`);
  if (width(fields.answers) > OMR_LIMITS.questions) out.push(`taranabilir formda en çok ${OMR_LIMITS.questions} soru basılır`);
  if (fields.bookletType && f.bookletCount > OMR_LIMITS.booklets) out.push(`taranabilir formda en çok ${OMR_LIMITS.booklets} kitapçık (A–D) basılır`);
  return out;
}

/**
 * Official form of the Faculty of Technology (Selçuk Üniversitesi). Reader-file columns follow the
 * common 10-digit number / 25-letter name / booklet / exam code / 100 answers layout; the scannable
 * form carries the same fields. Instructors choose the number of questions per exam.
 */
export const TEKNOLOJI_FAKULTESI_FORMU = {
  name: 'Teknoloji Fakültesi Optik Formu',
  description: 'Selçuk Üniversitesi Teknoloji Fakültesi Bilgisayar Mühendisliği Bölümü optik cevap formu: öğrenci numarası (10 hane), ad soyad, kitapçık (A–D), sınav kodu (2 hane), en çok 100 soru, 5 şık (A–E). Köşe işaretli A4 form görüntüden de okunur.',
  encoding: 'windows-1254' as const,
  fields: {
    studentNumber: { startIndex: 1, endIndex: 10 },
    studentName: { startIndex: 11, endIndex: 35 },
    bookletType: { startIndex: 36, endIndex: 36 },
    examType: { startIndex: 37, endIndex: 38 },
    answers: { startIndex: 39, endIndex: 138 },
  },
  answerKeyRule: { enabled: true, studentNumberPattern: '^0+$' },
  form: { optionCount: 5, bookletCount: 4, title: 'Selçuk Üniversitesi Teknoloji Fakültesi', subtitle: 'Bilgisayar Mühendisliği Bölümü · Optik Cevap Formu' },
};
