/**
 * Strict decimal parsing for imported values (XLSX/CSV/JSON/TXT/documents).
 * Accepts "85", "85.5" and Turkish "85,5"; rejects letters, exponent and hex
 * notation, embedded spaces, "NaN" and "Infinity". Never returns NaN.
 */
const DECIMAL = /^[+-]?\d+(?:[.,]\d+)?$/;

/** null for an empty value; undefined when the text is not a valid number. */
export function parseStrictDecimal(raw: unknown): number | null | undefined {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
  const t = String(raw).trim();
  if (t === '') return null;
  if (!DECIMAL.test(t)) return undefined;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}
