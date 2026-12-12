/**
 * Deterministic demo data shared by the seed script and the sample-file
 * generator: Turkish student names, answer keys and optical reader lines laid
 * out according to the optical form settings.
 */
import ExcelJS from 'exceljs';
import iconv from 'iconv-lite';
import { DEFAULT_OPTICAL_FORM, type IOpticalFormSettings } from '../models/SystemSettings';
import { ANSWER_OPTIONS, bookletCodes } from '../utils/constants';

/** Small seeded PRNG so every run produces the same files. */
export function createRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FIRST_NAMES = ['Ahmet', 'Ayşe', 'Mehmet', 'Zeynep', 'Mustafa', 'Elif', 'Emre', 'Büşra', 'Can', 'Şeyma', 'Oğuz', 'İrem', 'Burak', 'Gülşen', 'Çağrı', 'Özge', 'Hüseyin', 'Ebru', 'Kaan', 'Merve'];
const LAST_NAMES = ['Yılmaz', 'Kaya', 'Demir', 'Şahin', 'Çelik', 'Yıldız', 'Öztürk', 'Aydın', 'Özdemir', 'Arslan', 'Doğan', 'Kılıç', 'Aslan', 'Çetin', 'Kara', 'Koç', 'Kurt', 'Özkan', 'Şimşek', 'Güneş'];

export interface SampleStudent {
  studentNumber: string;
  fullName: string;
}

export function generateStudents(count: number, seed = 7, prefix = '2333110'): SampleStudent[] {
  const rand = createRandom(seed);
  return Array.from({ length: count }, (_, i) => ({
    studentNumber: `${prefix}${String(i + 1).padStart(2, '0')}`,
    fullName: `${FIRST_NAMES[Math.floor(rand() * FIRST_NAMES.length)]} ${LAST_NAMES[Math.floor(rand() * LAST_NAMES.length)]}`,
  }));
}

/** Independent answer key per booklet (A..). */
export function generateAnswerKeys(bookletCount: number, questionCount: number, seed = 11): Record<string, string[]> {
  const rand = createRandom(seed);
  return Object.fromEntries(
    bookletCodes(bookletCount).map((code) => [
      code,
      Array.from({ length: questionCount }, () => ANSWER_OPTIONS[Math.floor(rand() * ANSWER_OPTIONS.length)]),
    ]),
  );
}

export interface OpticalSheet {
  studentNumber: string;
  studentName: string;
  bookletType: string;
  examTypeCode?: string;
  answers: string; // one character per question, ' ' = blank, '*' = invalid
}

/** Simulated answers: each student answers correctly with their own probability. */
export function simulateAnswers(key: string[], rand: () => number, ability: number): string {
  return key
    .map((correct) => {
      const r = rand();
      if (r < ability) return correct;
      if (r < ability + 0.08) return ' ';
      if (r < ability + 0.1) return '*';
      const others = ANSWER_OPTIONS.filter((o) => o !== correct);
      return others[Math.floor(rand() * others.length)];
    })
    .join('');
}

const fit = (value: string, width: number) => value.slice(0, width).padEnd(width, ' ');

/** One fixed-width line, columns taken from the optical form settings (1-based, inclusive). */
export function formatOpticalLine(sheet: OpticalSheet, layout: IOpticalFormSettings = DEFAULT_OPTICAL_FORM): string {
  const width = Math.max(...Object.values(layout.fields).filter(Boolean).map((f) => f!.endIndex));
  const chars = Array.from({ length: width }, () => ' ');
  const put = (range: { startIndex: number; endIndex: number } | null, value: string) => {
    if (!range) return;
    const text = fit(value, range.endIndex - range.startIndex + 1);
    for (let i = 0; i < text.length; i++) chars[range.startIndex - 1 + i] = text[i];
  };
  put(layout.fields.studentNumber, sheet.studentNumber);
  put(layout.fields.studentName, sheet.studentName.toLocaleUpperCase('tr-TR'));
  put(layout.fields.bookletType, sheet.bookletType);
  put(layout.fields.examType, sheet.examTypeCode ?? '1');
  put(layout.fields.answers, sheet.answers);
  return chars.join('').trimEnd();
}

/** Optical files are written as Windows-1254, like most optical readers do. */
export function encodeOpticalFile(lines: string[]): Buffer {
  return iconv.encode(lines.join('\r\n') + '\r\n', 'windows-1254');
}

export function simulateSheets(
  students: SampleStudent[],
  keys: Record<string, string[]>,
  seed: number,
): OpticalSheet[] {
  const rand = createRandom(seed);
  const codes = Object.keys(keys);
  return students.map((s, i) => {
    const booklet = codes[i % codes.length];
    const ability = 0.35 + rand() * 0.6;
    return { studentNumber: s.studentNumber, studentName: s.fullName, bookletType: booklet, answers: simulateAnswers(keys[booklet], rand, ability) };
  });
}

export async function buildSpreadsheet(header: string[], rows: (string | number)[][], sheetName = 'Liste'): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.addRow(header).font = { bold: true };
  rows.forEach((r) => sheet.addRow(r));
  sheet.columns.forEach((c) => {
    c.width = 22;
  });
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export const classListSpreadsheet = (students: SampleStudent[]) =>
  buildSpreadsheet(['Öğrenci No', 'Ad Soyad'], students.map((s) => [s.studentNumber, s.fullName]), 'Sınıf Listesi');
