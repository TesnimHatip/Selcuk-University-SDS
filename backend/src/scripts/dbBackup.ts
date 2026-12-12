/**
 * Database backup and restore without external tools (mongodump is not required).
 * Every collection is written as Extended JSON, so ObjectIds and dates survive
 * a round trip exactly. Indexes are recorded too.
 *
 *   npm run db:backup                       -> backs up MONGODB_URI
 *   npm run db:backup -- --out <dir>        -> custom target directory
 *   npm run db:restore -- --from <dir> --to <dbName>
 *       Restores into <dbName>. Refuses a non-empty target unless --replace is given.
 *       Restoring over the main "sds" database additionally needs --i-understand.
 */
import fs from 'fs/promises';
import path from 'path';
import mongoose from 'mongoose';
import { env } from '../config/env';

const { EJSON } = mongoose.mongo.BSON;
const DEFAULT_ROOT = path.resolve(__dirname, '../../../../SDS-TS-backups');

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(name);

function withDatabase(uri: string, dbName: string): string {
  const url = new URL(uri);
  url.pathname = `/${dbName}`;
  return url.toString();
}

export async function backupDatabase(uri: string, outRoot = DEFAULT_ROOT): Promise<string> {
  const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 5000 }).asPromise();
  try {
    const db = conn.db!;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dir = path.join(outRoot, `db-${db.databaseName}-${stamp}`);
    await fs.mkdir(dir, { recursive: true });
    const manifest: { database: string; createdAt: string; collections: { name: string; count: number }[] } = {
      database: db.databaseName,
      createdAt: new Date().toISOString(),
      collections: [],
    };
    for (const info of await db.listCollections({}, { nameOnly: true }).toArray()) {
      const col = db.collection(info.name);
      const docs = await col.find({}).toArray();
      const indexes = await col.indexes();
      await fs.writeFile(path.join(dir, `${info.name}.json`), EJSON.stringify(docs, undefined, 0, { relaxed: false }));
      await fs.writeFile(path.join(dir, `${info.name}.indexes.json`), JSON.stringify(indexes, null, 2));
      manifest.collections.push({ name: info.name, count: docs.length });
    }
    await fs.writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    // Verify: every file parses back to the recorded number of documents.
    for (const c of manifest.collections) {
      const parsed = EJSON.parse(await fs.readFile(path.join(dir, `${c.name}.json`), 'utf8')) as unknown[];
      if (parsed.length !== c.count) throw new Error(`Yedek doğrulanamadı: ${c.name}`);
    }
    return dir;
  } finally {
    await conn.close();
  }
}

export async function restoreDatabase(fromDir: string, uri: string, replace: boolean): Promise<void> {
  const manifest = JSON.parse(await fs.readFile(path.join(fromDir, 'manifest.json'), 'utf8')) as {
    collections: { name: string; count: number }[];
  };
  const conn = await mongoose.createConnection(uri, { serverSelectionTimeoutMS: 5000 }).asPromise();
  try {
    const db = conn.db!;
    const existing = await db.listCollections({}, { nameOnly: true }).toArray();
    if (existing.length > 0 && !replace) {
      throw new Error(`Hedef veritabanı (${db.databaseName}) boş değil. Üzerine yazmak için --replace kullanın.`);
    }
    if (replace) await db.dropDatabase();
    for (const c of manifest.collections) {
      const docs = EJSON.parse(await fs.readFile(path.join(fromDir, `${c.name}.json`), 'utf8'), { relaxed: false }) as Record<string, unknown>[];
      const col = db.collection(c.name);
      if (docs.length > 0) await col.insertMany(docs);
      const indexes = JSON.parse(await fs.readFile(path.join(fromDir, `${c.name}.indexes.json`), 'utf8')) as {
        name: string;
        key: Record<string, 1 | -1>;
        unique?: boolean;
        partialFilterExpression?: Record<string, unknown>;
        sparse?: boolean;
      }[];
      for (const idx of indexes) {
        if (idx.name === '_id_') continue;
        await col.createIndex(idx.key, {
          name: idx.name,
          ...(idx.unique && { unique: true }),
          ...(idx.sparse && { sparse: true }),
          ...(idx.partialFilterExpression && { partialFilterExpression: idx.partialFilterExpression }),
        });
      }
      console.log(`  ${c.name}: ${docs.length}`);
    }
  } finally {
    await conn.close();
  }
}

async function main() {
  const command = process.argv[2];
  if (command === 'backup') {
    const dir = await backupDatabase(env.mongodbUri, arg('--out') ?? DEFAULT_ROOT);
    console.log(`[backup] Yedek oluşturuldu ve doğrulandı: ${dir}`);
  } else if (command === 'restore') {
    const from = arg('--from');
    const to = arg('--to');
    if (!from || !to) throw new Error('Kullanım: npm run db:restore -- --from <klasör> --to <veritabanıAdı> [--replace]');
    if (to === 'sds' && !flag('--i-understand')) {
      throw new Error('"sds" ana veritabanına geri yükleme için ayrıca --i-understand bayrağı gerekir.');
    }
    await restoreDatabase(path.resolve(from), withDatabase(env.mongodbUri, to), flag('--replace'));
    console.log(`[restore] ${to} veritabanına geri yüklendi.`);
  } else {
    throw new Error('Kullanım: tsx src/scripts/dbBackup.ts backup|restore');
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`[db] ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
