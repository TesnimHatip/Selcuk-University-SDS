import { env } from '../../config/env';
import type { DepartmentDocument } from '../../models/Organization';
import { AppError } from '../../utils/AppError';
import { ALL_SOURCE_FIELDS, parseJsonCourses, type ParsedBologna } from './bolognaParser';
import { fetchSelcukProgram, SELCUK_BOLOGNA_HOST } from './selcukBolognaWeb';

/**
 * Sources for "Bologna'dan Dersleri Getir".
 *
 * The university does not publish a documented Bologna API, so:
 *  - SELCUK_WEB: reads the public course pages of the official Selçuk Üniversitesi
 *    Bologna site (see selcukBolognaWeb.ts) for a program URL the department head gives.
 *  - API: used only when BOLOGNA_API_URL is configured by the institution. No
 *    endpoint or credential is assumed. The adapter expects the SDS JSON import
 *    format (see README "Bologna içe aktarma biçimi"); a real service with a
 *    different contract needs its own mapping here.
 *  - SYNTHETIC: clearly labelled development data, disabled in production.
 * File import ("Dosyadan Bologna Verisi İçe Aktar") works without either.
 */
export type BolognaProviderId = 'SELCUK_WEB' | 'API' | 'SYNTHETIC';
export interface BolognaProviderInfo {
  id: BolognaProviderId;
  label: string;
  available: boolean;
  reason?: string;
  /** SELCUK_WEB: suggested program address (BOLOGNA_SELCUK_PROGRAM_URL, default: Bilgisayar Mühendisliği programı). */
  defaultUrl?: string;
  needsUrl?: boolean;
}

export function listProviders(): BolognaProviderInfo[] {
  const apiConfigured = !!process.env.BOLOGNA_API_URL;
  const webDisabled = process.env.BOLOGNA_WEB_ENABLED === 'false';
  return [
    {
      id: 'SELCUK_WEB',
      label: 'Selçuk Üniversitesi Bologna sitesi (resmî, canlı)',
      available: !webDisabled,
      reason: webDisabled ? 'Resmî siteden veri alma yönetici tarafından kapatılmış.' : `${SELCUK_BOLOGNA_HOST} üzerindeki program ders sayfası okunur. İnternet bağlantısı gerekir.`,
      defaultUrl: process.env.BOLOGNA_SELCUK_PROGRAM_URL || 'https://bolognayeni.selcuk.edu.tr/teknoloji_fakultesi-bilgisayar_muhendisligi/dersler',
      needsUrl: true,
    },
    {
      id: 'API',
      label: 'Resmî Bologna servisi',
      available: apiConfigured,
      reason: apiConfigured ? undefined : 'Üniversitenin resmî Bologna servisi yapılandırılmamış. Verileri dosyadan içe aktarabilirsiniz.',
    },
    // Development data is not offered at all in production; the fetch endpoint refuses it there as well.
    ...(env.isProduction
      ? []
      : [{ id: 'SYNTHETIC' as const, label: 'Sentetik geliştirme verisi (gerçek Bologna verisi DEĞİLDİR)', available: true }]),
  ];
}

async function fetchFromApi(department: DepartmentDocument): Promise<ParsedBologna> {
  const base = process.env.BOLOGNA_API_URL;
  if (!base) throw AppError.badRequest('Resmî Bologna servisi yapılandırılmamış.');
  const url = new URL(base);
  url.searchParams.set('department', department.code);
  const res = await fetch(url, {
    headers: { Accept: 'application/json', ...(process.env.BOLOGNA_API_TOKEN && { Authorization: `Bearer ${process.env.BOLOGNA_API_TOKEN}` }) },
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!res || !res.ok) throw new AppError('Bologna servisine ulaşılamadı. Daha sonra tekrar deneyin veya dosyadan içe aktarın.', 502);
  const warnings: string[] = [];
  const { courses, fields } = parseJsonCourses(await res.json(), warnings);
  return { courses, warnings, format: 'JSON', fields };
}

/** Deterministic synthetic catalogue for development and tests (10 electives + 4 mandatory courses). */
export function syntheticCatalogue(department: DepartmentDocument): ParsedBologna {
  const prefix = department.code.slice(0, 3).toLocaleUpperCase('tr-TR').replace(/[^A-ZÇĞİÖŞÜ]/g, 'X').padEnd(3, 'X');
  const mandatory = ['Programlamaya Giriş', 'Veri Yapıları', 'Veritabanı Sistemleri', 'İşletim Sistemleri'];
  const electives = [
    'Makine Öğrenmesi', 'Bulut Bilişim', 'Mobil Uygulama Geliştirme', 'Siber Güvenlik', 'Görüntü İşleme',
    'Doğal Dil İşleme', 'Gömülü Sistemler', 'Oyun Programlama', 'Büyük Veri', 'Bilgisayar Grafiği',
  ];
  const course = (name: string, i: number, elective: boolean) => ({
    code: `${prefix}${elective ? 451 + i : (i + 1) * 100 + 1}`,
    name: `${name} (Sentetik)`,
    semester: elective ? 7 + (i % 2) : 1 + i * 2,
    category: (elective ? 'SECMELI' : 'ZORUNLU') as 'SECMELI' | 'ZORUNLU',
    credits: 3,
    ects: elective ? 5 : 6,
    theoryHours: elective ? 3 : 2,
    practiceHours: elective ? 0 : 2,
    language: 'Türkçe',
    objectives: `SENTETİK GELİŞTİRME VERİSİ: ${name} dersinin amacı örnek olarak yazılmıştır.`,
    content: 'Bu içerik test amaçlı üretilmiştir; gerçek Bologna verisi değildir.',
    prerequisites: null,
    outcomes: [1, 2, 3].map((n) => ({ code: `ÖÇ${n}`, description: `${name} ile ilgili sentetik öğrenme çıktısı ${n}.` })),
    extra: { Kaynak: 'Sentetik geliştirme verisi' },
  });
  return {
    courses: [...mandatory.map((n, i) => course(n, i, false)), ...electives.map((n, i) => course(n, i, true))],
    warnings: ['Bu veriler SENTETİKTİR; gerçek üniversite Bologna verisi değildir.'],
    format: 'JSON',
    fields: ALL_SOURCE_FIELDS,
  };
}

export async function fetchFromProvider(id: BolognaProviderId, department: DepartmentDocument, opts: { programUrl?: string } = {}): Promise<ParsedBologna & { sourceUrl?: string }> {
  const info = listProviders().find((p) => p.id === id);
  if (!info?.available) throw AppError.badRequest(info?.reason ?? 'Seçilen kaynak kullanılamıyor.');
  if (id === 'SELCUK_WEB') {
    const url = opts.programUrl || info.defaultUrl;
    if (!url) throw AppError.badRequest('Bölümün Bologna ders sayfası adresini girin.');
    return fetchSelcukProgram(url);
  }
  return id === 'API' ? fetchFromApi(department) : syntheticCatalogue(department);
}
