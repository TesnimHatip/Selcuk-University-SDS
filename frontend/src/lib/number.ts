/**
 * Strict numeric input handling shared by every numeric form field.
 * Accepts digits with an optional sign and one decimal separator ("," Turkish
 * notation or "."). Letters, exponent notation ("1e3"), hex ("0x10"), spaces
 * inside the number, "NaN" and "Infinity" are rejected — nothing is silently
 * turned into 0, null or NaN.
 */

const FULL = /^[+-]?\d+(?:[.,]\d+)?$/;
const DRAFT = /^[+-]?\d*(?:[.,]\d*)?$/;
const DRAFT_UNSIGNED = /^\d*(?:[.,]\d*)?$/;

/** True while the user is still typing a number (e.g. "4," or "-"). */
export function isNumericDraft(text: string, allowNegative = false): boolean {
  return (allowNegative ? DRAFT : DRAFT_UNSIGNED).test(text.trim());
}

/** null for an empty value, NaN for an invalid one, otherwise the number. */
export function parseDecimal(text: string | number | null | undefined): number | null {
  if (text === null || text === undefined) return null;
  if (typeof text === 'number') return Number.isFinite(text) ? text : Number.NaN;
  const t = text.trim();
  if (t === '') return null;
  if (!FULL.test(t)) return Number.NaN;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : Number.NaN;
}

export interface NumberRules {
  /** Field name used in messages, e.g. "Puan". */
  label?: string;
  required?: boolean;
  min?: number;
  max?: number;
  /** Strictly greater than (e.g. a weight must be > 0). */
  gt?: number;
  integer?: boolean;
}

const tr = (n: number) => String(n).replace('.', ',');

/** Turkish validation message, or null when the value is acceptable. */
export function numberError(value: string | number | null | undefined, rules: NumberRules = {}): string | null {
  const label = rules.label ?? 'Değer';
  const n = parseDecimal(value);
  if (n === null) return rules.required ? `${label} zorunludur.` : null;
  if (Number.isNaN(n)) return `${label} geçerli bir sayı olmalıdır.`;
  if (rules.integer && !Number.isInteger(n)) return `${label} tam sayı olmalıdır.`;
  if (rules.gt !== undefined && !(n > rules.gt)) return `${label} ${tr(rules.gt)} değerinden büyük olmalıdır.`;
  if (rules.min !== undefined && rules.max !== undefined && (n < rules.min || n > rules.max)) return `${label} ${tr(rules.min)} ile ${tr(rules.max)} arasında olmalıdır.`;
  if (rules.min !== undefined && n < rules.min) return rules.min === 0 ? `${label} negatif olamaz.` : `${label} en az ${tr(rules.min)} olmalıdır.`;
  if (rules.max !== undefined && n > rules.max) return `${label} en fazla ${tr(rules.max)} olabilir.`;
  return null;
}

/** Display form of a stored number (Turkish decimal comma). */
export function formatDecimalInput(n: number | null | undefined): string {
  return n === null || n === undefined || Number.isNaN(n) ? '' : tr(n);
}
