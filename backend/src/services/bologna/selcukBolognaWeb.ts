import https from 'https';
import tls from 'tls';
import type { IDefinitionData } from '../../models/Bologna';
import { AppError } from '../../utils/AppError';
import { parseStrictDecimal } from '../../utils/number';
import type { ParsedBologna, SourceField } from './bolognaParser';

/**
 * Selçuk Üniversitesi Bologna Bilgi Sistemi (https://bolognayeni.selcuk.edu.tr).
 *
 * There is no documented public API. The official site renders the course list of a
 * program as HTML (/<program>/dersler) and its own page script loads each course's
 * details from /ajax/ajax_course_details.php?hash=<hash given in the list>. Both are
 * public pages without authentication; this adapter reads exactly those two pages,
 * the same way a visitor's browser does, at a modest rate. Only values that appear
 * on the pages are used; anything missing stays null. If the site changes its
 * markup, parsing fails loudly and file import remains available.
 */

export const SELCUK_BOLOGNA_HOST = 'bolognayeni.selcuk.edu.tr';
const MAX_COURSES = 150;
const CONCURRENCY = 3;
const USER_AGENT = 'SDS-Bologna-Aktarim/1.0 (Selcuk Universitesi bitirme projesi)';

/** Validates a program course-list URL of the official site; returns its normalized form. */
export function normalizeProgramUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw AppError.badRequest('Geçerli bir Bologna program adresi girin.');
  }
  const path = url.pathname.replace(/\/+$/, '');
  if (url.protocol !== 'https:' || url.hostname !== SELCUK_BOLOGNA_HOST || !/^\/[a-z0-9_-]+(\/dersler)?$/i.test(path)) {
    throw AppError.badRequest(`Adres https://${SELCUK_BOLOGNA_HOST}/<program>/dersler biçiminde olmalıdır.`);
  }
  return new URL(`https://${SELCUK_BOLOGNA_HOST}${path.endsWith('/dersler') ? path : `${path}/dersler`}`);
}

// ------------------------------------------------------------------ small HTML helpers

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
function decode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z]+|#39);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

export function cellText(html: string): string {
  return decode(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|li)>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** Rows of all tables in a fragment: each row is its th/td cell texts. */
export function tableRows(html: string): string[][] {
  const rows: string[][] = [];
  for (const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    rows.push([...tr[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => cellText(c[1])));
  }
  return rows;
}

/** The first table that follows a heading text. */
function tableAfter(html: string, heading: RegExp): string | null {
  const m = heading.exec(html);
  if (!m) return null;
  const rest = html.slice(m.index);
  const start = rest.search(/<table\b/i);
  if (start < 0) return null;
  const end = rest.indexOf('</table>', start);
  return end < 0 ? null : rest.slice(start, end + 8);
}

// ------------------------------------------------------------------ parsing

export interface ListedCourse {
  code: string;
  name: string;
  coordinator: string | null;
  ects: number | null;
  type: string | null;
  language: string | null;
  hash: string;
}

/** Course rows of the program list page (rows that open a course detail). */
export function parseCourseList(html: string): { courses: ListedCourse[]; skipped: number } {
  const courses: ListedCourse[] = [];
  let skipped = 0;
  for (const tr of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const row = tr[1];
    if (/entegre-detail-trigger/.test(row)) {
      skipped++;
      continue;
    }
    const hash = /course-detail-trigger[^>]*data-hash="([a-f0-9]{16,128})"/i.exec(row)?.[1] ?? /data-hash="([a-f0-9]{16,128})"[^>]*course-detail-trigger/i.exec(row)?.[1];
    if (!hash) continue;
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => cellText(c[1]));
    if (cells.length < 6) continue;
    const ects = parseStrictDecimal(cells[3]);
    courses.push({
      code: cells[0].replace(/\s+/g, '').toUpperCase(),
      name: cells[1].replace(/\s+/g, ' ').trim(),
      coordinator: cells[2] || null,
      ects: typeof ects === 'number' ? ects : null,
      type: cells[4] || null,
      language: cells[5] || null,
      hash,
    });
  }
  return { courses, skipped };
}

const categoryOf = (type: string | null) => {
  if (!type) return null;
  const t = type.toLocaleLowerCase('tr-TR');
  if (t.includes('seçmeli') || t.includes('secmeli')) return 'SECMELI' as const;
  if (t.includes('zorunlu')) return 'ZORUNLU' as const;
  return null;
};

const num = (s: string | undefined) => {
  const n = parseStrictDecimal(s ?? '');
  return typeof n === 'number' && n >= 0 ? n : null;
};

/** Course detail fragment → definition data (only values present on the page). */
export function parseCourseDetail(html: string, listed: ListedCourse): { data: IDefinitionData; warnings: string[] } {
  const warnings: string[] = [];
  const clean = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
  const rows = tableRows(clean);
  const label = (name: string) => rows.find((r) => r.length >= 2 && r[0].toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR'))?.[1] ?? null;

  // Header row: Dönem | Dersin Kodu | Teorik Saati / Uygulama Saati | Dersin AKTS (ECTS)
  const hi = rows.findIndex((r) => r[0] === 'Dönem' && r[1] === 'Dersin Kodu');
  const head = hi >= 0 ? rows[hi + 1] ?? [] : [];
  if (hi < 0) warnings.push(`${listed.code}: ders detayında dönem/kod satırı bulunamadı.`);
  const code = (head[1] ?? listed.code).replace(/\s+/g, '').toUpperCase();
  if (head[1] && code !== listed.code) warnings.push(`${listed.code}: listedeki kod ile detay sayfasındaki kod (${code}) farklı; liste kodu kullanıldı.`);
  const [theory, practice] = (head[2] ?? '').split('/').map((x) => num(x));

  const outcomesTable = tableAfter(clean, /Ders Öğrenim Çıktıları<\/div>/i);
  const outcomes = outcomesTable
    ? tableRows(outcomesTable)
        .filter((r) => r.length >= 2 && /^\d+$/.test(r[0]) && r[1])
        .map((r) => ({ code: `ÖÇ${r[0]}`, description: r[1].replace(/\s+/g, ' ').trim().slice(0, 1000) }))
    : [];
  if (!outcomes.length) warnings.push(`${listed.code}: ders öğrenim çıktısı bulunamadı.`);

  const weeklyTable = tableAfter(clean, />\s*HAFTA\s*<\/th>/i);
  const weeks = weeklyTable ? tableRows(weeklyTable).filter((r) => r.length >= 2 && /^\d+$/.test(r[0]) && r[1]) : [];
  const content = weeks.length ? weeks.map((r) => `${r[0]}. hafta: ${r[1].replace(/\s+/g, ' ')}`).join('\n').slice(0, 20000) : null;

  const assessmentTable = tableAfter(clean, /Ders Değerlendirme Sistemi/i);
  const assessment = assessmentTable
    ? tableRows(assessmentTable)
        .filter((r) => r.length >= 5 && r[0] && r[0] !== 'Toplam' && !/^Çalışmalar$/i.test(r[0]))
        .map((r) => {
          const inTerm = num(r[2]);
          const end = num(r[4]);
          const parts = [inTerm ? `yarıyıl içi %${inTerm}` : null, end ? `yarıyıl sonu %${end}` : null].filter(Boolean);
          return parts.length ? `${r[0]}: ${parts.join(', ')}` : null;
        })
        .filter(Boolean)
        .join('; ')
    : '';

  const coordinator = rows.find((r) => r[0] === 'Koordinatör')?.[1] ?? listed.coordinator;
  const extra: Record<string, string> = { Kaynak: 'Selçuk Üniversitesi Bologna Bilgi Sistemi (resmî web sitesi)' };
  if (coordinator) extra['Koordinatör'] = coordinator;
  const level = label('Dersin Düzeyi');
  if (level) extra['Dersin Düzeyi'] = level;
  const mode = label('Dersin Veriliş Biçimi');
  if (mode) extra['Veriliş Biçimi'] = mode;
  if (assessment) extra['Değerlendirme'] = assessment;
  if (listed.type) extra['Ders Tipi'] = listed.type;

  const semester = num(head[0]);
  return {
    warnings,
    data: {
      code,
      name: listed.name,
      semester: semester !== null && Number.isInteger(semester) && semester >= 1 && semester <= 12 ? semester : null,
      category: categoryOf(listed.type),
      // National credit is not shown on the page: left empty, never estimated.
      credits: null,
      ects: num(head[3]) ?? listed.ects,
      theoryHours: theory ?? null,
      practiceHours: practice ?? null,
      language: label('Dersin Dili') ?? listed.language,
      objectives: label('Dersin Amacı'),
      content,
      prerequisites: label('Ön Koşul Dersleri') ?? label('Ön Koşul') ?? null,
      outcomes,
      extra,
    },
  };
}

/** Fields this source provides (credits are not published on the site, so they are never compared or overwritten). */
export const SELCUK_WEB_FIELDS: SourceField[] = ['name', 'semester', 'category', 'ects', 'theoryHours', 'practiceHours', 'language', 'objectives', 'content', 'outcomes', 'extra'];

// ------------------------------------------------------------------ fetching

/**
 * Certificates trusted for this site: Node's bundled CA list PLUS the operating
 * system's store. The site's server does not send its full certificate chain, so
 * Node's bundled list alone cannot verify it (UNABLE_TO_VERIFY_LEAF_SIGNATURE) while
 * browsers and the OS can. Verification stays ON; only the trust list is widened to
 * what the OS already trusts. Needs Node >= 22.15 (tls.getCACertificates); on older
 * Node the default list is used.
 */
let trustedCas: string[] | undefined | null = null;
function trustedCertificates(): string[] | undefined {
  if (trustedCas !== null) return trustedCas;
  const get = (tls as unknown as { getCACertificates?: (type: 'default' | 'system') => string[] }).getCACertificates;
  try {
    trustedCas = get ? [...new Set([...get('default'), ...get('system')])] : undefined;
  } catch {
    trustedCas = undefined;
  }
  return trustedCas;
}

const MAX_RESPONSE_BYTES = 3_000_000;

function getHtml(url: URL): Promise<string> {
  const unreachable = () => new AppError('Selçuk Üniversitesi Bologna sitesine ulaşılamadı. İnternet bağlantısını kontrol edin veya dosyadan içe aktarın.', 502);
  return new Promise((resolve, reject) => {
    // Redirects are not followed (a non-200 answer is an error), like fetch(..., { redirect: 'error' }).
    const req = https.get(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' }, ca: trustedCertificates(), timeout: 20000 }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new AppError(`Bologna sitesi ${res.statusCode} yanıtı verdi. Adresi kontrol edin veya dosyadan içe aktarın.`, 502));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (c: Buffer) => {
        size += c.length;
        if (size > MAX_RESPONSE_BYTES) {
          req.destroy();
          reject(new AppError('Bologna sitesinden beklenmeyen büyüklükte yanıt alındı.', 502));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', () => reject(unreachable()));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e: NodeJS.ErrnoException) => {
      // An expired or invalid certificate is not a network problem: say so instead of "check the connection".
      if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/i.test(String(e.code ?? ''))) {
        reject(new AppError(`Bologna sitesiyle güvenli bağlantı kurulamadı: sitenin güvenlik sertifikası geçersiz (${e.code === 'CERT_HAS_EXPIRED' ? 'süresi dolmuş' : e.code}). Veriler güvenli olmayan bağlantıyla alınmaz; site düzeltilince yeniden deneyin veya dosyadan içe aktarın.`, 502));
        return;
      }
      reject(unreachable());
    });
  });
}

export async function fetchSelcukProgram(programUrl: string): Promise<ParsedBologna & { sourceUrl: string }> {
  const listUrl = normalizeProgramUrl(programUrl);
  const { courses: listed, skipped } = parseCourseList(await getHtml(listUrl));
  if (!listed.length) {
    throw new AppError('Bologna sayfasında ders listesi okunamadı (sayfa yapısı değişmiş olabilir). Dosyadan içe aktarmayı kullanın.', 502);
  }
  const warnings: string[] = ['Kaynak: Selçuk Üniversitesi Bologna Bilgi Sistemi resmî web sitesi. Ulusal kredi sitede yayımlanmadığı için boş bırakıldı.'];
  if (skipped) warnings.push(`${skipped} seçmeli ders grubu satırı (tek bir ders olmadığı için) atlandı.`);
  if (listed.length > MAX_COURSES) warnings.push(`Listede ${listed.length} ders var; ilk ${MAX_COURSES} ders alındı.`);
  const unique = [...new Map(listed.slice(0, MAX_COURSES).map((c) => [c.code, c])).values()];

  const out: IDefinitionData[] = [];
  let failed = 0;
  for (let i = 0; i < unique.length; i += CONCURRENCY) {
    const batch = unique.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (c) => {
        try {
          const detailUrl = new URL(`https://${SELCUK_BOLOGNA_HOST}/ajax/ajax_course_details.php`);
          detailUrl.searchParams.set('hash', c.hash);
          return parseCourseDetail(await getHtml(detailUrl), c);
        } catch {
          // Skipped rather than imported half-empty: a partial record would look like removed outcomes.
          failed++;
          warnings.push(`${c.code} ${c.name}: ders detayı alınamadı, bu ders içe aktarılmadı.`);
          return null;
        }
      }),
    );
    for (const r of results) {
      if (!r) continue;
      out.push(r.data);
      warnings.push(...r.warnings);
    }
  }
  if (failed === unique.length) throw new AppError('Ders detaylarının hiçbiri alınamadı. Daha sonra tekrar deneyin veya dosyadan içe aktarın.', 502);
  return { courses: out, warnings, format: 'JSON', fields: SELCUK_WEB_FIELDS, sourceUrl: listUrl.toString() };
}
