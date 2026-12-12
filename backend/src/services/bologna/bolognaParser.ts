import ExcelJS from 'exceljs';
import type { IDefinitionData, IOutcomeDefinition } from '../../models/Bologna';
import { AppError } from '../../utils/AppError';
import type { CourseCategory } from '../../utils/constants';
import { foldTurkish, headerKey, normalizeCourseCode } from '../../utils/text';
import { decodeText } from '../files/opticalTextParser';
import { parseStrictDecimal } from '../../utils/number';

/**
 * Reads Bologna course data from XLSX, CSV or JSON into IDefinitionData.
 * Only what the source contains is used: missing fields stay null and are
 * never invented; unknown columns are kept in `extra`.
 */

export interface ParsedBologna {
  courses: (IDefinitionData & { departmentRef?: string })[];
  warnings: string[];
  format: 'XLSX' | 'CSV' | 'JSON';
  /** Fields the source actually contains. Absent fields are neither compared nor overwritten. */
  fields: SourceField[];
}

export type SourceField = keyof Omit<IDefinitionData, 'code'>;
export const ALL_SOURCE_FIELDS: SourceField[] = [
  'name', 'semester', 'category', 'credits', 'ects', 'theoryHours', 'practiceHours', 'language', 'objectives', 'content', 'prerequisites', 'outcomes', 'extra',
];

type Field = keyof Omit<IDefinitionData, 'outcomes' | 'extra'> | 'outcomes' | 'department';

const ALIASES: Record<Field, string[]> = {
  code: ['derskodu', 'kod', 'kodu', 'code', 'coursecode'],
  name: ['dersadi', 'dersinadi', 'ad', 'adi', 'name', 'coursename', 'title'],
  department: ['bolum', 'bolumadi', 'bolumkodu', 'department', 'program'],
  semester: ['yariyil', 'yariyili', 'semester', 'donem'],
  category: ['tur', 'turu', 'derstur', 'derslerinturu', 'zorunlusecmeli', 'statu', 'category', 'type'],
  credits: ['kredi', 'ulusalkredi', 'credit', 'credits'],
  ects: ['akts', 'ects'],
  theoryHours: ['teori', 'teorisaati', 'teorik', 't', 'theory', 'theoryhours'],
  practiceHours: ['uygulama', 'uygulamasaati', 'u', 'practice', 'practicehours', 'lab'],
  language: ['dil', 'ogretimdili', 'dersindili', 'language'],
  objectives: ['amac', 'dersinamaci', 'amaci', 'objectives', 'objective', 'aim'],
  content: ['icerik', 'dersinicerigi', 'icerigi', 'content', 'description', 'aciklama'],
  prerequisites: ['onkosul', 'onkosullar', 'onsart', 'prerequisites', 'prerequisite'],
  outcomes: ['ogrenmeciktilari', 'ogrenmeciktisi', 'ciktilar', 'learningoutcomes', 'outcomes'],
};

const OUTCOME_SHEET_KEYS = { code: ['derskodu', 'code', 'coursecode'], outcomeCode: ['ciktikodu', 'ockodu', 'kod', 'outcomecode'], text: ['aciklama', 'cikti', 'ogrenmeciktisi', 'description', 'outcome'] };

function fieldOf(header: string): Field | null {
  const key = headerKey(header);
  for (const [field, aliases] of Object.entries(ALIASES) as [Field, string[]][]) if (aliases.includes(key)) return field;
  return null;
}

/** Fields present in a header row (unknown columns count as "extra"). */
function fieldsOfHeaders(headers: string[]): Set<SourceField> {
  const set = new Set<SourceField>();
  for (const h of headers) {
    if (!h.trim()) continue;
    const f = fieldOf(h);
    if (f === null) set.add('extra');
    else if (f !== 'code' && f !== 'department') set.add(f);
  }
  return set;
}

function toNumber(raw: string, label: string, row: string, warnings: string[]): number | null {
  const t = raw.trim();
  if (t === '') return null;
  const n = parseStrictDecimal(t);
  if (typeof n === 'number' && n >= 0 && n <= 1000) return n;
  warnings.push(`${row}: "${label}" değeri sayı değil ("${t}"), boş bırakıldı.`);
  return null;
}

function toCategory(raw: string, row: string, warnings: string[]): CourseCategory | null {
  const t = foldTurkish(raw.trim());
  if (t === '') return null;
  if (['zorunlu', 'z', 'compulsory', 'mandatory', 'required'].includes(t)) return 'ZORUNLU';
  if (['secmeli', 's', 'elective', 'optional', 'secimlik'].includes(t)) return 'SECMELI';
  warnings.push(`${row}: Zorunlu/Seçmeli değeri tanınmadı ("${raw.trim()}"), boş bırakıldı.`);
  return null;
}

/** "ÖÇ1: metin | ÖÇ2 - metin" or one outcome per line. Items without a code get their order number (with a warning). */
export function parseOutcomeText(raw: string, row: string, warnings: string[]): IOutcomeDefinition[] {
  const parts = raw
    .split(/\r?\n|\|/)
    .map((p) => p.trim())
    .filter(Boolean);
  let unnamed = 0;
  const outcomes = parts.map((p, i) => {
    const m = /^([A-Za-zÇĞİÖŞÜçğıöşü]{1,4}\s?-?\s?\d{1,2})\s*[:.)-]\s*(.+)$/.exec(p);
    if (m) return { code: m[1].replace(/\s+/g, '').toLocaleUpperCase('tr-TR'), description: m[2].trim() };
    unnamed++;
    return { code: `ÖÇ${i + 1}`, description: p };
  });
  if (unnamed > 0) warnings.push(`${row}: ${unnamed} öğrenme çıktısında kod yok; sıra numarası (ÖÇn) kullanıldı.`);
  return outcomes;
}

function emptyCourse(): IDefinitionData & { departmentRef?: string } {
  return {
    code: '', name: '', semester: null, category: null, credits: null, ects: null, theoryHours: null, practiceHours: null,
    language: null, objectives: null, content: null, prerequisites: null, outcomes: [], extra: {},
  };
}

function fromRow(headers: string[], cells: string[], row: string, warnings: string[]) {
  const course = emptyCourse();
  headers.forEach((header, i) => {
    const value = (cells[i] ?? '').trim();
    if (!header.trim()) return;
    const field = fieldOf(header);
    switch (field) {
      case 'code': course.code = normalizeCourseCode(value); break;
      case 'name': course.name = value; break;
      case 'department': if (value) course.departmentRef = value; break;
      case 'semester': course.semester = toNumber(value, header, row, warnings); break;
      case 'category': course.category = toCategory(value, row, warnings); break;
      case 'credits': case 'ects': case 'theoryHours': case 'practiceHours': course[field] = toNumber(value, header, row, warnings); break;
      case 'language': case 'objectives': case 'content': case 'prerequisites': course[field] = value || null; break;
      case 'outcomes': if (value) course.outcomes = parseOutcomeText(value, row, warnings); break;
      default: if (value) course.extra[header.trim()] = value;
    }
  });
  return course;
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((r) => r.text).join('');
    if ('text' in value && typeof value.text === 'string') return value.text;
    if ('result' in value) return String(value.result ?? '');
    if (value instanceof Date) return value.toISOString().slice(0, 10);
  }
  return String(value);
}

async function parseXlsx(buffer: Buffer, warnings: string[]) {
  if (buffer.subarray(0, 2).toString('latin1') !== 'PK') throw AppError.badRequest('Dosya geçerli bir .xlsx dosyası değil.');
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw AppError.badRequest('Excel dosyası okunamadı. Dosya bozuk olabilir.');
  }
  const sheets = wb.worksheets.map((ws) => {
    const rows: string[][] = [];
    ws.eachRow({ includeEmpty: false }, (r) => rows.push((Array.isArray(r.values) ? r.values.slice(1) : []).map(cellText)));
    return { name: ws.name, rows };
  });
  const courseSheet = sheets.find((s) => s.rows[0]?.some((h) => fieldOf(h) === 'code') && s.rows[0]?.some((h) => fieldOf(h) === 'name'));
  if (!courseSheet) throw AppError.badRequest('Excel dosyasında "Ders Kodu" ve "Ders Adı" sütunlarını içeren bir sayfa bulunamadı.');
  const [headers, ...data] = courseSheet.rows;
  const fields = fieldsOfHeaders(headers);
  const courses = data.map((cells, i) => fromRow(headers, cells, `${courseSheet.name} satır ${i + 2}`, warnings));

  // Optional second sheet with one learning outcome per row.
  const outcomeSheet = sheets.find((s) => s !== courseSheet && s.rows[0]?.some((h) => OUTCOME_SHEET_KEYS.outcomeCode.includes(headerKey(h)) || OUTCOME_SHEET_KEYS.text.includes(headerKey(h))));
  if (outcomeSheet) {
    const keys = outcomeSheet.rows[0].map(headerKey);
    const ci = keys.findIndex((k) => OUTCOME_SHEET_KEYS.code.includes(k));
    const oi = keys.findIndex((k) => OUTCOME_SHEET_KEYS.outcomeCode.includes(k));
    const ti = keys.findIndex((k) => OUTCOME_SHEET_KEYS.text.includes(k));
    fields.add('outcomes');
    if (ci < 0 || ti < 0) {
      warnings.push(`"${outcomeSheet.name}" sayfasında "Ders Kodu" ve "Açıklama" sütunları bulunamadı; öğrenme çıktıları okunmadı.`);
    } else {
      outcomeSheet.rows.slice(1).forEach((cells, i) => {
        const code = normalizeCourseCode(cells[ci] ?? '');
        const course = courses.find((c) => c.code === code);
        const text = (cells[ti] ?? '').trim();
        if (!code || !text) return;
        if (!course) {
          warnings.push(`${outcomeSheet.name} satır ${i + 2}: ${code} kodlu ders ders listesinde yok, çıktı atlandı.`);
          return;
        }
        const outcomeCode = oi >= 0 && cells[oi]?.trim() ? cells[oi].trim().toLocaleUpperCase('tr-TR') : `ÖÇ${course.outcomes.length + 1}`;
        course.outcomes.push({ code: outcomeCode, description: text });
      });
    }
  }
  return { courses, fields: [...fields] };
}

/** Minimal RFC 4180 CSV reader; the delimiter (; or ,) is detected from the header line. */
export function parseCsvRows(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const JSON_KEYS: Record<string, Field> = {};
for (const [field, aliases] of Object.entries(ALIASES) as [Field, string[]][]) for (const a of aliases) JSON_KEYS[a] = field;

function fromJsonObject(obj: Record<string, unknown>, row: string, warnings: string[]) {
  const headers: string[] = [];
  const cells: string[] = [];
  let outcomes: IOutcomeDefinition[] | null = null;
  for (const [key, value] of Object.entries(obj)) {
    if (JSON_KEYS[headerKey(key)] === 'outcomes' && Array.isArray(value)) {
      outcomes = value.map((o, i) =>
        typeof o === 'string'
          ? { code: `ÖÇ${i + 1}`, description: o }
          : { code: String((o as Record<string, unknown>).code ?? (o as Record<string, unknown>).kod ?? `ÖÇ${i + 1}`), description: String((o as Record<string, unknown>).description ?? (o as Record<string, unknown>).aciklama ?? '') },
      );
      continue;
    }
    headers.push(key);
    cells.push(value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  const course = fromRow(headers, cells, row, warnings);
  if (outcomes) course.outcomes = outcomes.filter((o) => o.description.trim());
  return course;
}

export function parseJsonCourses(data: unknown, warnings: string[]) {
  const list = Array.isArray(data) ? data : (data as { courses?: unknown; dersler?: unknown })?.courses ?? (data as { dersler?: unknown })?.dersler;
  if (!Array.isArray(list)) throw AppError.badRequest('JSON dosyası bir ders dizisi ya da "courses" alanı içermelidir.');
  const keys = new Set<string>();
  for (const o of list) if (o && typeof o === 'object') Object.keys(o).forEach((k) => keys.add(k));
  return {
    courses: list.map((o, i) => fromJsonObject(o as Record<string, unknown>, `Kayıt ${i + 1}`, warnings)),
    fields: [...fieldsOfHeaders([...keys])],
  };
}

export async function parseBolognaFile(buffer: Buffer, fileName: string): Promise<ParsedBologna> {
  if (buffer.length === 0) throw AppError.badRequest('Dosya boş.');
  const ext = fileName.toLowerCase().split('.').pop();
  const warnings: string[] = [];
  let courses: ParsedBologna['courses'];
  let format: ParsedBologna['format'];
  let fields: SourceField[];
  if (ext === 'xlsx') {
    format = 'XLSX';
    ({ courses, fields } = await parseXlsx(buffer, warnings));
  } else if (ext === 'csv') {
    format = 'CSV';
    const [headers, ...data] = parseCsvRows(decodeText(buffer, 'windows-1254').text);
    if (!headers?.some((h) => fieldOf(h) === 'code')) throw AppError.badRequest('CSV dosyasında "Ders Kodu" sütunu bulunamadı.');
    fields = [...fieldsOfHeaders(headers)];
    courses = data.map((cells, i) => fromRow(headers, cells, `Satır ${i + 2}`, warnings));
  } else if (ext === 'json') {
    format = 'JSON';
    let parsed: unknown;
    try {
      parsed = JSON.parse(decodeText(buffer, 'utf-8').text);
    } catch {
      throw AppError.badRequest('JSON dosyası okunamadı (geçersiz biçim).');
    }
    ({ courses, fields } = parseJsonCourses(parsed, warnings));
  } else {
    throw AppError.badRequest('Desteklenen biçimler: .xlsx, .csv, .json');
  }
  return { courses, warnings, format, fields };
}
