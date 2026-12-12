/**
 * Migration runner.
 *
 *   npm run migrate                    -> dry run: shows what would change, writes nothing
 *   npm run migrate -- --apply         -> backs up the database, then applies pending migrations
 *   npm run migrate -- --status        -> lists applied / pending migrations
 *
 * Applying to the main "sds" database additionally requires --i-understand,
 * so that the user's real data is never changed by accident. Every apply is
 * preceded by a verified backup (see src/scripts/dbBackup.ts); restore with
 *   npm run db:restore -- --from <backup folder> --to <database> --replace
 */
import mongoose from 'mongoose';
import { env } from '../config/env';
import '../models';
import { backupDatabase } from '../scripts/dbBackup';
import { MIGRATIONS } from './index';

const flag = (name: string) => process.argv.includes(name);

async function main() {
  const conn = await mongoose.createConnection(env.mongodbUri, { serverSelectionTimeoutMS: 5000 }).asPromise();
  const db = conn.db!;
  const dbName = db.databaseName;
  try {
    const applied = new Map((await db.collection('migrations').find().toArray()).map((m) => [m.id as string, m.appliedAt as Date]));
    if (flag('--status')) {
      console.log(`[migrate] Veritabanı: ${dbName}`);
      for (const m of MIGRATIONS) {
        console.log(`  ${applied.has(m.id) ? 'UYGULANDI ' + applied.get(m.id)!.toISOString() : 'BEKLİYOR'}  ${m.id} — ${m.description}`);
      }
      return;
    }

    const apply = flag('--apply');
    const pending = MIGRATIONS.filter((m) => !applied.has(m.id));
    if (pending.length === 0) {
      console.log(`[migrate] ${dbName}: bekleyen migration yok.`);
      return;
    }
    if (apply && dbName === 'sds' && !flag('--i-understand')) {
      throw new Error('"sds" ana veritabanına migration uygulamak için --i-understand bayrağını ekleyin (önce dry-run çıktısını inceleyin).');
    }
    if (apply) {
      const dir = await backupDatabase(env.mongodbUri);
      console.log(`[migrate] Yedek alındı ve doğrulandı: ${dir}`);
    }
    for (const m of pending) {
      const lines: string[] = [];
      console.log(`[migrate] ${apply ? 'UYGULANIYOR' : 'DRY-RUN'}: ${m.id} — ${m.description}`);
      await m.run(conn, { dryRun: !apply, log: (line) => { lines.push(line); console.log(`  - ${line}`); } });
      if (lines.length === 0) console.log('  (değişiklik gerekmiyor)');
      if (apply) await db.collection('migrations').insertOne({ id: m.id, appliedAt: new Date(), summary: lines });
    }
    if (!apply) {
      console.log('[migrate] Dry-run tamamlandı; hiçbir veri değişmedi. Uygulamak için: npm run migrate -- --apply');
    } else {
      // New indexes of the Phase 3 schema (existing ones are left alone; obsolete ones were dropped explicitly above).
      for (const name of mongoose.modelNames()) await conn.model(name, mongoose.model(name).schema).createIndexes();
      console.log("[migrate] Yeni index'ler oluşturuldu. Tamamlandı.");
    }
  } finally {
    await conn.close();
  }
}

main().catch((error) => {
  console.error(`[migrate] HATA: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
});
