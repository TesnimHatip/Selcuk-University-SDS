/** Escapes user input before using it inside a RegExp. */
export const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** "bil 301" -> "BIL301". Plain toUpperCase keeps ASCII "i" as "I" (not Turkish "İ"). */
export const normalizeCourseCode = (value: string) => value.trim().toUpperCase().replace(/\s+/g, '');

/** Student numbers are compared without surrounding or inner whitespace. */
export const normalizeStudentNumber = (value: string) => value.replace(/\s+/g, '').toUpperCase();

const TURKISH_MAP: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', i: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

/** Lower-case ASCII form used to compare names and spreadsheet headers ("Öğrenci No" -> "ogrencino"). */
export function foldTurkish(value: string): string {
  return value
    .toLocaleLowerCase('tr-TR')
    .replace(/[çğıiöşüâîû]/g, (ch) => TURKISH_MAP[ch] ?? ch)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

export const headerKey = (value: string) => foldTurkish(value).replace(/[^a-z0-9]/g, '');
export const nameKey = (value: string) => foldTurkish(value).replace(/[^a-z]+/g, ' ').trim();

/** Dice coefficient on character bigrams (0..1). */
export function nameSimilarity(a: string, b: string): number {
  const x = nameKey(a).replace(/ /g, '');
  const y = nameKey(b).replace(/ /g, '');
  if (!x || !y) return 0;
  if (x === y) return 1;
  const bigrams = (s: string) => {
    const map = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      map.set(g, (map.get(g) ?? 0) + 1);
    }
    return map;
  };
  const bx = bigrams(x);
  const by = bigrams(y);
  let overlap = 0;
  for (const [g, n] of bx) overlap += Math.min(n, by.get(g) ?? 0);
  return (2 * overlap) / (x.length - 1 + (y.length - 1));
}

export function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

export const round2 = (n: number) => Math.round(n * 100) / 100;
