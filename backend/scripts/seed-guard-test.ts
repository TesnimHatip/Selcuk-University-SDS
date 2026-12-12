/**
 * Seed protection tests. Never runs a destructive operation against a
 * database that may hold real data:
 *  - unit tests call the pure guard function;
 *  - process tests run the real seed script, but protected names are given
 *    with an UNREACHABLE host (127.0.0.1:1), so even a broken guard could not
 *    connect anywhere;
 *  - the positive case seeds a throwaway synthetic database and drops it.
 * The "MONGODB_URI missing" case is verified with the pure function and the
 * shared default; it is intentionally NOT executed as a process, because the
 * process would fall back to the developer's real backend/.env.
 *
 *   npx tsx scripts/seed-guard-test.ts
 */
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { DEFAULT_MONGODB_URI } from '../src/config/defaults';
import { checkSeedTarget, databaseNameOf } from '../src/scripts/seedGuard';

const ROOT = path.resolve(__dirname, '..');
let pass = 0;
let fail = 0;
function check(name: string, cond: unknown, extra: unknown = '') {
  if (cond) {
    pass++;
    console.log(`  PASS ${name}`);
  } else {
    fail++;
    console.log(`  FAIL ${name} ${JSON.stringify(extra).slice(0, 400)}`);
  }
}
const runSeed = (uri: string, args: string[]) =>
  spawnSync(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), 'src/scripts/seed.ts', ...args], {
    cwd: ROOT,
    env: { ...process.env, MONGODB_URI: uri, JWT_SECRET: process.env.JWT_SECRET ?? 'seed-guard-test-secret-0123456789abcdef' },
    encoding: 'utf8',
    timeout: 120_000,
  });

async function main() {
  console.log('# unit: guard function');
  const refused = (uri: string | undefined, why: string) => check(`refused: ${why}`, checkSeedTarget(uri, { force: true }).allowed === false, checkSeedTarget(uri));
  refused('mongodb://127.0.0.1:27017/sds', 'sds');
  refused('mongodb://127.0.0.1:27017/sds_dev', 'sds_dev');
  refused('mongodb://127.0.0.1:27017/SDS', 'upper-case SDS');
  refused('mongodb://127.0.0.1:27017/Sds_Dev', 'mixed-case sds_dev');
  refused('mongodb://127.0.0.1:27017/sds?retryWrites=true&w=majority', 'sds with query options');
  refused('mongodb://user:p%40ss@db.example.local:27017/sds?authSource=admin', 'sds with credentials and authSource');
  refused('mongodb+srv://user:pass@cluster0.example.net/sds_dev', 'mongodb+srv sds_dev');
  refused('mongodb://127.0.0.1:27017/', 'URI without a database name');
  refused('mongodb://127.0.0.1:27017', 'URI without a path');
  const missing = checkSeedTarget(undefined, { force: true });
  check('missing MONGODB_URI: refused even with --force, resolves to the runtime default "sds"', !missing.allowed && missing.database === 'sds' && missing.effectiveUri === DEFAULT_MONGODB_URI, missing);
  check('empty MONGODB_URI: refused', !checkSeedTarget('', { force: true }).allowed && !checkSeedTarget('   ').allowed);
  check('--force does not change the decision for protected databases', checkSeedTarget('mongodb://127.0.0.1:27017/sds', { force: true }).allowed === checkSeedTarget('mongodb://127.0.0.1:27017/sds', { force: false }).allowed);
  check('synthetic databases allowed (sds_demo, sds_test, sds_p4_test)', ['sds_demo', 'sds_test', 'sds_p4_test'].every((d) => checkSeedTarget(`mongodb://127.0.0.1:27017/${d}`).allowed));
  check('database name parsing', databaseNameOf('mongodb+srv://u:p@h/x_y?z=1') === 'x_y' && databaseNameOf('mongodb://h:1/a') === 'a' && databaseNameOf('mongodb://h') === '');
  const envSource = fs.readFileSync(path.join(ROOT, 'src/config/env.ts'), 'utf8');
  check('runtime config uses the same default URI as the guard', envSource.includes("required('MONGODB_URI', DEFAULT_MONGODB_URI)") && DEFAULT_MONGODB_URI.endsWith('/sds'));
  const seedSource = fs.readFileSync(path.join(ROOT, 'src/scripts/seed.ts'), 'utf8');
  const guardAt = seedSource.indexOf('checkSeedTarget(process.env.MONGODB_URI');
  check('seed checks both the raw variable and the effective URI at load time, before seed() connects', guardAt > 0 && seedSource.includes('checkSeedTarget(env.mongodbUri') && guardAt < seedSource.indexOf('async function seed()') && seedSource.indexOf('async function seed()') < seedSource.indexOf('await connectDatabase()'));

  console.log('# process: real seed script, protected names on an unreachable host');
  for (const db of ['sds', 'sds_dev', 'SDS']) {
    const r = runSeed(`mongodb://127.0.0.1:1/${db}`, ['--force']);
    check(`seed --force refused for "${db}" before connecting (exit 1, Turkish message)`, r.status === 1 && /korumalı bir veritabanıdır/.test(r.stderr) && !/MongoDB connected/.test(r.stdout + r.stderr), { status: r.status, err: r.stderr.slice(0, 300) });
  }
  const noDb = runSeed('mongodb://127.0.0.1:1', ['--force']);
  check('seed refused for a URI without database name', noDb.status === 1 && /veritabanı adı içermiyor/.test(noDb.stderr), noDb.stderr.slice(0, 300));

  console.log('# synthetic demo database can still be seeded');
  const demo = 'mongodb://127.0.0.1:27017/sds_seedguard_demo';
  const ok = runSeed(demo, ['--force']);
  check('seed succeeds on a synthetic database', ok.status === 0 && /Done \(sds_seedguard_demo\)/.test(ok.stdout), { status: ok.status, out: ok.stdout.slice(-300), err: ok.stderr.slice(0, 300) });
  const again = runSeed(demo, []);
  check('without --force a populated database is refused (existing protection still works)', again.status !== 0, { status: again.status });
  const conn = await mongoose.createConnection(demo).asPromise();
  check('seeded users exist in the synthetic database', (await conn.db!.collection('users').countDocuments()) > 0);
  await conn.db!.dropDatabase();
  // The seed wrote first-login passwords of the database that was just dropped.
  fs.rmSync(path.resolve(ROOT, `../ILK-GIRIS-BILGILERI-${conn.name}.txt`), { force: true });
  await conn.close();

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
