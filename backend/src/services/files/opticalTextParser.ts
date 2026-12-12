
import iconv from 'iconv-lite';
import type { IOpticalFormSettings, IFieldRange } from '../../models/SystemSettings';
import { AppError } from '../../utils/AppError';
import { ANSWER_OPTIONS } from '../../utils/constants';
import { normalizeStudentNumber } from '../../utils/text';

/**
 * Structure every optical source produces. The TXT parser below fills it from
 * an optical reader file; Phase 3's "AI ile Optik Tara" will produce the same
 * structure from scanned forms, so the rest of the workflow stays unchanged.
 */
export interface ParsedOpticalRecord {
  lineNumber: number;
  studentNumber: string;
  studentName: string;
  bookletType: string;
  examTypeCode: string;
  answers: string[];
}

export interface OpticalParseResult {
  records: ParsedOpticalRecord[];
  /** Lines that the template's answer-key rule recognised (e.g. student number 000000000). Never treated as students. */
  answerKeyCandidates: { lineNumber: number; studentNumber: string; bookletType: string; answers: string[] }[];
  warnings: string[];
  encoding: string;
}

export interface AnswerKeyRule {
  enabled: boolean;
  studentNumberPattern: string;
}

export function compileKeyRule(rule: AnswerKeyRule | null | undefined): RegExp | null {
  if (!rule?.enabled || !rule.studentNumberPattern) return null;
  try {
    return new RegExp(rule.studentNumberPattern);
  } catch {
    throw AppError.badRequest('Cevap anahtarı satırı kuralı geçerli bir düzenli ifade değil.');
  }
}

const MAX_WARNINGS = 50;

/**
 * Decodes the file safely for Turkish text: valid UTF-8 (with or without BOM)
 * is read as UTF-8, anything else with the configured legacy encoding
 * (Windows-1254 by default, which optical readers commonly produce).
 */
export function decodeText(buffer: Buffer, fallback: string): { text: string; encoding: string } {
  // Pure ASCII reads the same in every supported encoding: report the configured one,
  // so the preview never claims a different encoding than the template uses.
  if (!buffer.some((b) => b > 0x7f)) {
    const encoding = iconv.encodingExists(fallback) ? fallback : 'windows-1254';
    return { text: buffer.toString('latin1').replace(/^﻿/, ''), encoding };
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return { text: text.replace(/^﻿/, ''), encoding: 'utf-8' };
  } catch {
    const encoding = iconv.encodingExists(fallback) ? fallback : 'windows-1254';
    return { text: iconv.decode(buffer, encoding), encoding };
  }
}

const slice = (line: string, range: IFieldRange | null) =>
  range ? line.slice(range.startIndex - 1, range.endIndex) : '';

/** Normalises one answer character: '' = blank, A-E = mark, '*' = invalid (e.g. double marking). */
export function normalizeAnswerChar(ch: string): string {
  const c = ch.toUpperCase();
  if (c === ' ' || c === '' || c === '-' || c === '.' || c === '_') return '';
  return (ANSWER_OPTIONS as readonly string[]).includes(c) ? c : '*';
}

export function parseOpticalText(
  buffer: Buffer,
  layout: Pick<IOpticalFormSettings, 'encoding' | 'fields'>,
  keyRule?: AnswerKeyRule | null,
): OpticalParseResult {
  if (buffer.length === 0) throw AppError.badRequest('Optik okuyucu dosyası boş.');
  if (buffer.includes(0)) {
    throw AppError.badRequest('Optik okuyucu dosyası metin biçiminde değil. Lütfen optik okuyucunun ürettiği .txt dosyasını yükleyin.');
  }

  const { text, encoding } = decodeText(buffer, layout.encoding);
  const { fields } = layout;
  const lines = text.split(/\r\n|\r|\n/);
  const records: ParsedOpticalRecord[] = [];
  const answerKeyCandidates: OpticalParseResult['answerKeyCandidates'] = [];
  const keyPattern = compileKeyRule(keyRule);
  const warnings: string[] = [];
  const warn = (msg: string) => warnings.length < MAX_WARNINGS && warnings.push(msg);

  lines.forEach((line, index) => {
    const lineNumber = index + 1;
    if (line.trim() === '') return;

    if (line.length < fields.studentNumber.endIndex) {
      warn(`Satır ${lineNumber}: Satır, öğrenci numarası alanından kısa olduğu için atlandı.`);
      return;
    }
    const studentNumber = normalizeStudentNumber(slice(line, fields.studentNumber));
    if (!studentNumber) {
      warn(`Satır ${lineNumber}: Öğrenci numarası boş olduğu için atlandı.`);
      return;
    }
    if (line.length < fields.answers.startIndex) {
      warn(`Satır ${lineNumber}: Cevap alanı bulunamadığı için atlandı (${studentNumber}).`);
      return;
    }

    const answerText = slice(line, fields.answers);
    const answers = Array.from(answerText).map(normalizeAnswerChar);
    // Trailing blanks are kept implicit; question count is decided in the answer-key step.
    while (answers.length > 0 && answers[answers.length - 1] === '') answers.pop();

    if (keyPattern && keyPattern.test(studentNumber)) {
      answerKeyCandidates.push({ lineNumber, studentNumber, bookletType: slice(line, fields.bookletType).trim().toUpperCase(), answers });
      return;
    }

    records.push({
      lineNumber,
      studentNumber,
      studentName: slice(line, fields.studentName).trim().replace(/\s+/g, ' '),
      bookletType: slice(line, fields.bookletType).trim().toUpperCase(),
      examTypeCode: slice(line, fields.examType).trim().toUpperCase(),
      answers,
    });
  });

  if (records.length === 0) {
    throw AppError.badRequest(
      'Optik okuyucu dosyasında geçerli kayıt bulunamadı. Dosyanın biçimini ve optik form ayarlarını kontrol edin.',
      warnings.slice(0, 5).map((message) => ({ field: 'file', message })),
    );
  }
  return { records, answerKeyCandidates, warnings, encoding };
}
