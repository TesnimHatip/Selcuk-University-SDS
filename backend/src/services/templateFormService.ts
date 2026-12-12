import PDFDocument from 'pdfkit';
import type { IOpticalPrintForm } from '../models/Governance';
import type { IOpticalFormSettings } from '../models/SystemSettings';
import { ANSWER_OPTIONS, MAX_QUESTIONS, bookletCodes } from '../utils/constants';
import { SHEET, shapesToPdf, shapesToSvg, type Shape } from './analysis/paperService';

/**
 * Illustration of the printed optical form that belongs to a template: the template itself only
 * knows the reader file's column ranges, so a person cannot see whether "51 columns for answers"
 * really is the form on the table. The drawing is derived from the same ranges (10 columns for the
 * number = 10 digit columns on the form), so a wrong range is visible immediately.
 * It is a schematic view, not a scan and not the SDS form read by "Optik Form Tarama".
 */
export type TemplateFields = IOpticalFormSettings['fields'];
export const DEFAULT_PRINT_FORM: IOpticalPrintForm = { optionCount: 5, bookletCount: 4 };

const FIELD_LABELS = { studentNumber: 'Öğrenci numarası', studentName: 'Ad soyad', bookletType: 'Kitapçık', examType: 'Sınav kodu', answers: 'Cevaplar' } as const;
export type FieldKey = keyof typeof FIELD_LABELS;
/** One colour per field, the same in the column ruler and on the form. */
export const FIELD_COLORS: Record<FieldKey, string> = { studentNumber: '#2563EB', studentName: '#7C3AED', bookletType: '#C2410C', examType: '#0F766E', answers: '#A16207' };

const width = (r: { startIndex: number; endIndex: number } | null | undefined) => (r ? r.endIndex - r.startIndex + 1 : 0);

export interface TemplateCheck {
  errors: string[];
  warnings: string[];
  counts: { number: number; name: number; booklet: number; examCode: number; questions: number; options: number; booklets: number };
}

/** Problems a person would otherwise notice only after reading a whole exam. */
export function checkTemplate(fields: TemplateFields, form: IOpticalPrintForm | null | undefined): TemplateCheck {
  const f = form ?? DEFAULT_PRINT_FORM;
  const errors: string[] = [];
  const warnings: string[] = [];
  const entries = (Object.keys(FIELD_LABELS) as FieldKey[]).filter((k) => fields[k]).map((k) => ({ k, r: fields[k]! }));
  for (const { k, r } of entries) {
    if (!(r.startIndex >= 1) || !(r.endIndex >= r.startIndex)) errors.push(`${FIELD_LABELS[k]}: bitiş sütunu başlangıçtan küçük olamaz.`);
  }
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i];
      const b = entries[j];
      const from = Math.max(a.r.startIndex, b.r.startIndex);
      const to = Math.min(a.r.endIndex, b.r.endIndex);
      if (from <= to) errors.push(`${FIELD_LABELS[a.k]} ve ${FIELD_LABELS[b.k]} çakışıyor (sütun ${from === to ? from : `${from}–${to}`}).`);
    }
  }
  const counts = { number: width(fields.studentNumber), name: width(fields.studentName), booklet: width(fields.bookletType), examCode: width(fields.examType), questions: width(fields.answers), options: f.optionCount, booklets: f.bookletCount };
  if (counts.questions > MAX_QUESTIONS) errors.push(`Cevap alanı ${counts.questions} sütun; en fazla ${MAX_QUESTIONS} soru desteklenir.`);
  if (counts.number < 6) warnings.push(`Öğrenci numarası ${counts.number} haneli; numara kesilebilir.`);
  if (counts.number > 12) warnings.push(`Öğrenci numarası alanı ${counts.number} hane; komşu bir alan da okunuyor olabilir.`);
  if (!fields.studentName) warnings.push('Ad soyad alanı yok; numarası hatalı formlar isimden önerilemez.');
  if (!fields.bookletType && f.bookletCount > 1) warnings.push('Formda birden fazla kitapçık var ama kitapçık sütunu tanımlı değil.');
  if (fields.bookletType && counts.booklet > 1) warnings.push(`Kitapçık alanı ${counts.booklet} sütun; tek karakter beklenir.`);
  if (fields.bookletType && f.bookletCount === 0) warnings.push('Kitapçık sütunu tanımlı, ancak formdaki kitapçık sayısı 0.');
  const sorted = [...entries].sort((a, b) => a.r.startIndex - b.r.startIndex);
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i].r.startIndex - sorted[i - 1].r.endIndex - 1;
    if (gap > 0) warnings.push(`${FIELD_LABELS[sorted[i - 1].k]} ile ${FIELD_LABELS[sorted[i].k]} arasında okunmayan ${gap} sütun var (${sorted[i - 1].r.endIndex + 1}${gap > 1 ? `–${sorted[i].r.startIndex - 1}` : ''}).`);
  }
  return { errors, warnings, counts };
}

const INK = '#17191F';
const GREY = '#6B7280';
const TURKISH = ['A', 'B', 'C', 'Ç', 'D', 'E', 'F', 'G', 'Ğ', 'H', 'I', 'İ', 'J', 'K', 'L', 'M', 'N', 'O', 'Ö', 'P', 'R', 'S', 'Ş', 'T', 'U', 'Ü', 'V', 'Y', 'Z'];

export function templateShapes(name: string, fields: TemplateFields, form: IOpticalPrintForm | null | undefined): Shape[] {
  const f = form ?? DEFAULT_PRINT_FORM;
  const out: Shape[] = [];
  const text = (x: number, y: number, s: string, size = 16, o: Partial<Extract<Shape, { t: 'text' }>> = {}) => out.push({ t: 'text', x, y, s, size, ...o });
  const frame = (k: FieldKey, x: number, y: number, w: number, h: number, note: string) => {
    out.push({ t: 'rect', x, y, w, h, fill: '#FFFFFF', stroke: FIELD_COLORS[k], sw: 3, r: 10, f: k });
    out.push({ t: 'rect', x, y, w, h: 34, fill: FIELD_COLORS[k], r: 10, f: k });
    text(x + 12, y + 23, `${FIELD_LABELS[k].toLocaleUpperCase('tr-TR')}`, 15, { bold: true, fill: '#FFFFFF', f: k });
    if (note) text(x + w - 12, y + 23, note, 13, { fill: '#FFFFFF', anchor: 'end', f: k });
  };
  const bubble = (x: number, y: number, r: number, label: string, k: FieldKey) => {
    out.push({ t: 'circle', x, y, r, fill: '#FFFFFF', stroke: '#9CA3AF', sw: 1.4, f: k });
    text(x, y + r * 0.42, label, Math.max(7, r * 1.15), { anchor: 'middle', fill: GREY, f: k });
  };
  /** Bubble columns with a writing box on top, as on reader forms. */
  const grid = (k: FieldKey, x: number, y: number, cols: number, rows: string[], dx: number, dy: number, r: number) => {
    for (let c = 0; c < cols; c++) {
      out.push({ t: 'rect', x: x + c * dx - dx / 2 + 1, y: y - dy * 1.7, w: dx - 2, h: dy * 1.15, stroke: '#9CA3AF', sw: 1.2, f: k });
      rows.forEach((l, i) => bubble(x + c * dx, y + i * dy, r, l, k));
    }
  };
  const col = (r: { startIndex: number; endIndex: number }) => `sütun ${r.startIndex === r.endIndex ? r.startIndex : `${r.startIndex}–${r.endIndex}`}`;

  out.push({ t: 'rect', x: 0, y: 0, w: SHEET.width, h: SHEET.height, fill: '#FFFFFF' });
  out.push({ t: 'rect', x: 20, y: 20, w: SHEET.width - 40, h: SHEET.height - 40, stroke: INK, sw: 2, r: 8 });
  for (const [x, y] of [[36, 36], [SHEET.width - 66, 36], [36, SHEET.height - 66], [SHEET.width - 66, SHEET.height - 66]]) out.push({ t: 'rect', x, y, w: 30, h: 30, fill: INK });
  text(SHEET.width / 2, 66, (f.title?.trim() || 'SELÇUK ÜNİVERSİTESİ OPTİK CEVAP FORMU').toLocaleUpperCase('tr-TR').slice(0, 60), 24, { bold: true, anchor: 'middle' });
  text(SHEET.width / 2, 94, `${name.slice(0, 60)} şablonu · temsili görünüm (taranmış form değildir)`, 15, { anchor: 'middle', fill: GREY });

  const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  const top = 122;
  // Name (left)
  const nameCols = Math.min(width(fields.studentName), 40);
  let right = 60;
  if (fields.studentName && nameCols > 0) {
    const dx = Math.min(22, 560 / nameCols);
    const w = Math.max(230, nameCols * dx + 34);
    frame('studentName', 60, top, w, 604, `${width(fields.studentName)} harf · ${col(fields.studentName)}`);
    grid('studentName', 60 + 17 + dx / 2, top + 88, nameCols, TURKISH, dx, 17.6, Math.min(8, dx * 0.42));
    right = 60 + w + 20;
  }
  // Number
  const numCols = Math.min(width(fields.studentNumber), 20);
  const numDx = Math.min(30, (SHEET.width - 60 - right - 40) / Math.max(1, numCols));
  const numW = Math.max(300, numCols * numDx + 40);
  frame('studentNumber', right, top, numW, 356, `${width(fields.studentNumber)} hane · ${col(fields.studentNumber)}`);
  grid('studentNumber', right + 20 + numDx / 2, top + 98, numCols, digits, numDx, 26, Math.min(11, numDx * 0.4));
  // Booklet and exam code
  let y = top + 376;
  if (fields.bookletType) {
    const codes = bookletCodes(Math.max(1, Math.min(f.bookletCount || 1, 26)));
    const perRow = 10;
    const h = 62 + Math.ceil(codes.length / perRow) * 34;
    frame('bookletType', right, y, numW, h, col(fields.bookletType));
    codes.forEach((c, i) => bubble(right + 34 + (i % perRow) * Math.min(34, (numW - 50) / perRow), y + 62 + Math.floor(i / perRow) * 34, 12, c, 'bookletType'));
    y += h + 16;
  }
  if (fields.examType) {
    const n = Math.min(width(fields.examType), 10);
    const free = SHEET.width - 60 - (right + numW + 20);
    const side = free >= 110;
    const x = side ? right + numW + 20 : right;
    const w = side ? Math.min(free, Math.max(110, n * 28 + 40)) : numW;
    const yy = side ? top : y;
    const h = side ? 356 : Math.min(228, 726 - (yy - top));
    frame('examType', x, yy, w, h, side ? '' : col(fields.examType));
    grid('examType', x + 34, yy + (side ? 98 : 74), n, side ? digits : digits.slice(0, Math.max(3, Math.floor((h - 70) / 18))), 28, side ? 26 : 18, side ? 10 : 8);
  }

  // Answers
  const n = Math.min(width(fields.answers), MAX_QUESTIONS);
  const options = ANSWER_OPTIONS.slice(0, f.optionCount) as unknown as string[];
  const ay = 750;
  const ah = SHEET.height - ay - 100;
  frame('answers', 60, ay, SHEET.width - 120, ah, `${width(fields.answers)} soru · ${options.length} şık (${options[0]}–${options[options.length - 1]}) · ${col(fields.answers)}`);
  const columns = Math.max(1, Math.min(8, Math.ceil(n / 25)));
  const perColumn = Math.max(25, Math.ceil(n / columns));
  const cw = (SHEET.width - 150) / Math.max(columns, 4);
  const dy = (ah - 90) / perColumn;
  const dx = Math.min(30, (cw - 52) / options.length);
  for (let q = 1; q <= n; q++) {
    const c = Math.floor((q - 1) / perColumn);
    const row = (q - 1) % perColumn;
    const x = 80 + c * cw;
    const yy = ay + 70 + row * dy;
    text(x + 26, yy + 5, String(q), 14, { anchor: 'end', bold: true, f: 'answers' });
    options.forEach((o, i) => bubble(x + 46 + i * dx, yy, Math.min(11, dx * 0.42, dy * 0.42), o, 'answers'));
  }
  text(SHEET.width / 2, SHEET.height - 44, `Okuyucu satırı: ${fields.answers.endIndex >= 1 ? Math.max(...(Object.keys(FIELD_LABELS) as FieldKey[]).map((k) => fields[k]?.endIndex ?? 0)) : 0} karakter`, 14, { anchor: 'middle', fill: GREY });
  return out;
}

export const templateSvg = (name: string, fields: TemplateFields, form?: IOpticalPrintForm | null) => shapesToSvg(templateShapes(name, fields, form));

export function templatePdf(name: string, fields: TemplateFields, form?: IOpticalPrintForm | null): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `${name} – optik form görünümü`, Author: 'Selçuk Üniversitesi SDS' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    shapesToPdf(doc, templateShapes(name, fields, form), { x: 0, y: 0, w: doc.page.width });
    doc.end();
  });
}
