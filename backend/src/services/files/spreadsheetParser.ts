import ExcelJS from 'exceljs';
import { AppError } from '../../utils/AppError';
import { headerKey, normalizeStudentNumber } from '../../utils/text';
import { parseStrictDecimal } from '../../utils/number';

const MAX_WARNINGS = 50;
const HEADER_SEARCH_ROWS = 10;

const STUDENT_NO_HEADERS = ['ogrencino', 'ogrencinumarasi', 'ogrno', 'numara', 'no', 'okulno', 'studentno', 'studentnumber'];
const FULL_NAME_HEADERS = ['adsoyad', 'adisoyadi', 'adsoyadi', 'adisoyad', 'ogrenciadsoyad', 'ogrenciadisoyadi', 'isim', 'isimsoyisim', 'name', 'fullname'];
const FIRST_NAME_HEADERS = ['ad', 'adi', 'isim'];
const LAST_NAME_HEADERS = ['soyad', 'soyadi', 'soyisim'];
const PROJECT_HEADERS = ['projenotu', 'proje', 'projepuani', 'projenot'];

/** Plain text of an ExcelJS cell value (numbers, rich text, formulas, hyperlinks). */
function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : String(value);
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((r) => r.text).join('').trim();
    if ('result' in value) return cellText(value.result as ExcelJS.CellValue);
    if ('text' in value) return String(value.text).trim();
    if ('error' in value) return '';
  }
  return String(value).trim();
}

async function loadRows(buffer: Buffer, label: string): Promise<string[][]> {
  if (buffer.length === 0) throw AppError.badRequest(`${label} boş.`);
  // .xlsx files are ZIP archives and start with "PK".
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw AppError.badRequest(`${label} geçerli bir .xlsx dosyası değil.`);
  }
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw AppError.badRequest(`${label} okunamadı. Dosya bozuk olabilir.`);
  }
  const sheet = workbook.worksheets.find((ws) => ws.actualRowCount > 0);
  if (!sheet) throw AppError.badRequest(`${label} içinde veri bulunamadı.`);

  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const values = Array.isArray(row.values) ? row.values.slice(1) : [];
    rows[rowNumber - 1] = values.map((v) => cellText(v as ExcelJS.CellValue));
  });
  return Array.from(rows, (r) => r ?? []);
}

function findHeader(rows: string[][], required: string[][]): { rowIndex: number; columns: number[] } | null {
  for (let r = 0; r < Math.min(rows.length, HEADER_SEARCH_ROWS); r++) {
    const keys = rows[r].map(headerKey);
    const columns = required.map((aliases) => keys.findIndex((k) => aliases.includes(k)));
    if (columns.every((c) => c >= 0)) return { rowIndex: r, columns };
  }
  return null;
}

export interface ParsedStudent {
  studentNumber: string;
  fullName: string;
}

export async function parseClassList(buffer: Buffer): Promise<{ students: ParsedStudent[]; warnings: string[] }> {
  const label = 'Sınıf listesi';
  const rows = await loadRows(buffer, label);

  let header = findHeader(rows, [STUDENT_NO_HEADERS, FULL_NAME_HEADERS]);
  let nameColumns: number[];
  if (header) {
    nameColumns = [header.columns[1]];
  } else {
    header = findHeader(rows, [STUDENT_NO_HEADERS, FIRST_NAME_HEADERS, LAST_NAME_HEADERS]);
    if (!header) {
      throw AppError.badRequest('Sınıf listesinde "Öğrenci No" ve "Ad Soyad" sütunları bulunamadı. İlk satırlarda bu başlıklar olmalıdır.');
    }
    nameColumns = [header.columns[1], header.columns[2]];
  }
  const numberColumn = header.columns[0];

  const students: ParsedStudent[] = [];
  const warnings: string[] = [];
  const seen = new Map<string, number>();
  const duplicates: string[] = [];

  for (let r = header.rowIndex + 1; r < rows.length; r++) {
    const row = rows[r];
    const excelRow = r + 1;
    const studentNumber = normalizeStudentNumber(row[numberColumn] ?? '');
    const fullName = nameColumns.map((c) => row[c] ?? '').join(' ').replace(/\s+/g, ' ').trim();
    if (!studentNumber && !fullName) continue;
    if (!studentNumber) {
      if (warnings.length < MAX_WARNINGS) warnings.push(`Satır ${excelRow}: Öğrenci numarası boş olduğu için atlandı.`);
      continue;
    }
    if (!/^[0-9A-Z-]{3,20}$/.test(studentNumber)) {
      if (warnings.length < MAX_WARNINGS) warnings.push(`Satır ${excelRow}: "${studentNumber}" geçerli bir öğrenci numarası değil, atlandı.`);
      continue;
    }
    if (!fullName) {
      if (warnings.length < MAX_WARNINGS) warnings.push(`Satır ${excelRow}: ${studentNumber} numaralı öğrencinin adı boş olduğu için atlandı.`);
      continue;
    }
    if (seen.has(studentNumber)) {
      duplicates.push(`${studentNumber} (satır ${seen.get(studentNumber)} ve ${excelRow})`);
      continue;
    }
    seen.set(studentNumber, excelRow);
    students.push({ studentNumber, fullName });
  }

  if (duplicates.length > 0) {
    throw AppError.badRequest(
      `Sınıf listesinde tekrar eden öğrenci numaraları var: ${duplicates.slice(0, 10).join(', ')}${duplicates.length > 10 ? ' …' : ''}. Lütfen dosyayı düzeltip tekrar yükleyin.`,
      duplicates.slice(0, 20).map((message) => ({ field: 'duplicate', message })),
    );
  }
  if (students.length === 0) {
    throw AppError.badRequest('Sınıf listesinde geçerli öğrenci bulunamadı.');
  }
  return { students, warnings };
}

export interface ParsedProjectScore {
  studentNumber: string;
  score: number;
  row: number;
}

export async function parseProjectScores(buffer: Buffer): Promise<{ scores: ParsedProjectScore[]; errors: string[] }> {
  const rows = await loadRows(buffer, 'Proje notları dosyası');
  const header = findHeader(rows, [STUDENT_NO_HEADERS, PROJECT_HEADERS]);
  if (!header) {
    throw AppError.badRequest('Proje notları dosyasında "Öğrenci No" ve "Proje Notu" sütunları bulunamadı.');
  }
  const [numberColumn, scoreColumn] = header.columns;
  const scores: ParsedProjectScore[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();

  for (let r = header.rowIndex + 1; r < rows.length; r++) {
    const row = rows[r];
    const excelRow = r + 1;
    const studentNumber = normalizeStudentNumber(row[numberColumn] ?? '');
    const rawScore = (row[scoreColumn] ?? '').trim();
    if (!studentNumber && !rawScore) continue;
    if (!studentNumber) {
      errors.push(`Satır ${excelRow}: Öğrenci numarası boş.`);
      continue;
    }
    const score = parseStrictDecimal(rawScore);
    if (typeof score !== 'number') {
      errors.push(`Satır ${excelRow}: ${studentNumber} için proje notu sayısal değil.`);
      continue;
    }
    if (score < 0 || score > 100) {
      errors.push(`Satır ${excelRow}: ${studentNumber} için proje notu 0 ile 100 arasında olmalıdır.`);
      continue;
    }
    if (seen.has(studentNumber)) {
      errors.push(`Satır ${excelRow}: ${studentNumber} numarası dosyada birden fazla kez geçiyor.`);
      continue;
    }
    seen.add(studentNumber);
    scores.push({ studentNumber, score: Math.round(score * 100) / 100, row: excelRow });
  }
  if (scores.length === 0 && errors.length === 0) {
    throw AppError.badRequest('Proje notları dosyasında kayıt bulunamadı.');
  }
  return { scores, errors };
}
