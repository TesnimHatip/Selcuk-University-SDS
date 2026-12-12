import { DEFAULT_MONGODB_URI } from '../config/defaults';

/**
 * Seed protection (independently testable). The seed deletes all SDS
 * collections, so it must never run against the original database or its
 * real-data development copy — not even with --force, and not when
 * MONGODB_URI is missing (the runtime default points at "sds").
 */
export const PROTECTED_DATABASES = ['sds', 'sds_dev'] as const;

/** Database name of a MongoDB connection string ('' when the URI names none). */
export function databaseNameOf(uri: string): string {
  const withoutQuery = uri.split('?')[0];
  const afterScheme = withoutQuery.replace(/^mongodb(\+srv)?:\/\//i, '');
  const slash = afterScheme.indexOf('/');
  if (slash < 0) return '';
  return decodeURIComponent(afterScheme.slice(slash + 1)).trim();
}

export interface SeedTargetCheck {
  allowed: boolean;
  database: string;
  /** The URI that would actually be used (the default when none is given). */
  effectiveUri: string;
  reason?: string;
}

/**
 * Decides whether the seed may run. `force` only skips the "database already
 * has users" check in the seed itself; it never overrides this guard.
 */
export function checkSeedTarget(uri: string | null | undefined, _opts: { force?: boolean } = {}): SeedTargetCheck {
  const given = (uri ?? '').trim();
  const effectiveUri = given || DEFAULT_MONGODB_URI;
  const database = databaseNameOf(effectiveUri);
  if (!given) {
    return { allowed: false, database, effectiveUri, reason: `MONGODB_URI tanımsız; varsayılan "${database}" veritabanına seed yapılmaz. Ayrı bir veritabanı belirtin (ör. MONGODB_URI=mongodb://127.0.0.1:27017/sds_demo).` };
  }
  if (!database) {
    return { allowed: false, database, effectiveUri, reason: 'MONGODB_URI bir veritabanı adı içermiyor; seed yalnızca açıkça adlandırılmış ayrı bir veritabanında çalışır.' };
  }
  if ((PROTECTED_DATABASES as readonly string[]).includes(database.toLowerCase())) {
    return { allowed: false, database, effectiveUri, reason: `"${database}" korumalı bir veritabanıdır (gerçek veri). Seed çalıştırılmadı; --force bu korumayı kaldırmaz. Ör: MONGODB_URI=mongodb://127.0.0.1:27017/sds_demo` };
  }
  return { allowed: true, database, effectiveUri };
}
