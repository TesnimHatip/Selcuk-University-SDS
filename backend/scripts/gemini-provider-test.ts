/**
 * Gemini provider test (configuration, model availability, failure handling).
 *
 * Self-contained and disposable: seeds the SYNTHETIC database "sds_gemini_test",
 * starts the local AI TEST FIXTURE (scripts/fixtures/aiFixtureServer.ts — not a
 * real model, it imitates the Gemini REST API) and a backend on :5008 with
 * AI_PROVIDER=gemini and AI_BASE_URL pointing at the fixture. Nothing is sent to
 * Google. At the end the backend and fixture stop and "sds_gemini_test" is dropped.
 *
 *   npx tsx scripts/gemini-provider-test.ts      (npm run test:gemini)
 *
 * The full SDS AI workflows with Gemini are covered by `npm run test:phase4:gemini`.
 */
import { execSync, spawn, type ChildProcess } from 'child_process';
import path from 'path';
import mongoose from 'mongoose';
import { startAiFixture, type FixtureServer } from './fixtures/aiFixtureServer';

const DB_NAME = 'sds_gemini_test';
const DB = `mongodb://127.0.0.1:27017/${DB_NAME}`;
const PORT = 5008;
const BASE = `http://localhost:${PORT}/api`;
const ROOT = path.resolve(__dirname, '..');
const GEMINI_KEY = 'AIza-gemini-fixture-key-DO-NOT-LEAK';
const ANTHROPIC_KEY = 'sk-ant-test-should-never-reach-gemini';
const MODEL = 'gemini-test-model';
// Keywords Gemini accepts in responseJsonSchema (documented in the @google/genai SDK).
const GEMINI_SCHEMA_KEYS = new Set(['$id', '$defs', '$ref', '$anchor', 'type', 'format', 'title', 'description', 'enum', 'items', 'prefixItems', 'minItems', 'maxItems', 'minimum', 'maximum', 'anyOf', 'oneOf', 'properties', 'additionalProperties', 'required', 'propertyOrdering']);

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
let pass = 0;
let fail = 0;
const failures: string[] = [];
const seen: string[] = [];

function check(name: string, cond: unknown, extra: unknown = '') {
  if (cond) {
    pass++;
    console.log(`  PASS ${name}`);
  } else {
    fail++;
    failures.push(name);
    console.log(`  FAIL ${name} ${typeof extra === 'string' ? extra : JSON.stringify(extra)?.slice(0, 900)}`);
  }
}
async function call(method: string, url: string, token?: string, body?: unknown): Promise<{ status: number; json: Json }> {
  const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  seen.push(text);
  let json: Json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, json };
}
async function login(email: string, password: string) {
  const r = await call('POST', '/auth/login', undefined, { email, password });
  if (r.status !== 200) throw new Error(`login ${email}: ${JSON.stringify(r.json)}`);
  return r.json.data.token as string;
}

let backend: ChildProcess | null = null;
let fixture: FixtureServer | null = null;
let log = '';
let allLogs = '';

async function startBackend(extra: Record<string, string> = {}) {
  if (backend) {
    backend.kill();
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 400));
      try {
        await fetch(`${BASE}/health`);
      } catch {
        break;
      }
    }
  }
  log = '';
  backend = spawn(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), 'src/server.ts'], {
    cwd: ROOT,
    env: {
      ...process.env,
      MONGODB_URI: DB,
      PORT: String(PORT),
      NODE_ENV: 'test',
      AI_PROVIDER: 'gemini',
      GEMINI_API_KEY: GEMINI_KEY,
      AI_API_KEY: ANTHROPIC_KEY,
      AI_MODEL: MODEL,
      AI_ENABLED: 'true',
      AI_BASE_URL: fixture!.url,
      AI_TIMEOUT_MS: '20000',
      AI_BLOCKED_DATABASES: 'sds,sds_dev',
      ...extra,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  backend.stdout!.on('data', (d) => ((log += d), (allLogs += d)));
  backend.stderr!.on('data', (d) => ((log += d), (allLogs += d)));
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    try {
      if ((await fetch(`${BASE}/health`)).ok) return;
    } catch {
      /* not yet */
    }
  }
  throw new Error(`backend did not start:\n${log}`);
}

const schemaKeys = (node: unknown, acc = new Set<string>()): Set<string> => {
  if (Array.isArray(node)) node.forEach((n) => schemaKeys(n, acc));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      acc.add(k);
      if (k === 'properties' || k === '$defs') Object.values(v as object).forEach((x) => schemaKeys(x, acc));
      else schemaKeys(v, acc);
    }
  }
  return acc;
};

async function main() {
  console.log(`# setup: synthetic DB ${DB_NAME}, Gemini TEST FIXTURE (not Google), backend :${PORT}`);
  execSync('npx tsx src/scripts/seed.ts --force', { cwd: ROOT, env: { ...process.env, MONGODB_URI: DB }, stdio: 'ignore' });
  fixture = await startAiFixture(5098);

  // ---------------------------------------------------------------- configuration
  console.log('# configuration and disabled fallback behaviour');
  await startBackend({ GEMINI_API_KEY: '' });
  const dean = await login('admin@selcuk.edu.tr', 'Admin2026!');
  let ayse = await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!');
  await call('PUT', '/admin/settings', (await login('bilgiislem@selcuk.edu.tr', 'Bilgi2026!')), { aiPolicy: { allowExternalProcessing: true, allowStudentAnswerProcessing: true } });
  check('only Bilgi İşlem changes the AI data policy: Dekanlık -> 403', (await call('PUT', '/admin/settings', dean, { aiPolicy: { allowExternalProcessing: false, allowStudentAnswerProcessing: false } })).status === 403);
  let r = await call('GET', '/ai/status', ayse);
  check('GEMINI_API_KEY missing -> unavailable, AI_API_KEY is NOT used for Gemini', r.json.data.status.available === false && /GEMINI_API_KEY/.test(r.json.data.status.reason) && r.json.data.status.provider === 'gemini');

  const courses = (await call('GET', '/courses?scope=all', ayse)).json.data.courses as Json[];
  const bil203 = courses.find((c) => c.courseCode === 'BIL203');
  const exams = (await call('GET', `/courses/${bil203._id}/exams`, ayse)).json.data.exams as Json[];
  const exam = exams.find((e) => e.status === 'COMPLETED');
  const gradesOf = async () => JSON.stringify((await call('GET', `/exams/${exam._id}`, ayse)).json.data.exam.studentResults.map((s: Json) => [s.studentNumber, s.finalScore, s.letterGrade]));
  const gradesBefore = await gradesOf();
  const evaluate = () => call('POST', `/exams/${exam._id}/evaluations`, ayse);
  const sent0 = fixture.requests.length;
  r = await evaluate();
  check('without a key the AI call is refused (503 AI_UNAVAILABLE) and nothing is sent', r.status === 503 && r.json.code === 'AI_UNAVAILABLE' && fixture.requests.length === sent0 && fixture.modelLookups.length === 0);
  r = await call('POST', `/exams/${exam._id}/evaluations/own`, ayse, { texts: { genelDegerlendirme: 'Yapay zekâ olmadan yazılan değerlendirme.' } });
  check('workflow continues without AI ("Kendi Değerlendirmemi Yaz")', r.status === 201 && r.json.data.evaluation.status === 'KENDI_DEGERLENDIRMESI');

  await startBackend({ AI_MODEL: '' });
  r = await call('GET', '/ai/status', ayse);
  check('AI_MODEL missing -> unavailable (no silent default model for Gemini)', r.json.data.status.available === false && /AI_MODEL/.test(r.json.data.status.reason));
  await startBackend({ AI_MODEL: 'claude-opus-5-5' });
  r = await call('GET', '/ai/status', ayse);
  check('Anthropic model name with AI_PROVIDER=gemini -> unavailable with explanation', r.json.data.status.available === false && /Anthropic modeli/.test(r.json.data.status.reason));
  await startBackend({ AI_ENABLED: 'false' });
  r = await call('GET', '/ai/status', ayse);
  check('AI_ENABLED=false -> unavailable', r.json.data.status.available === false && /bu kurulumda kapalı/.test(r.json.data.status.reason) && !/AI_ENABLED/.test(r.json.data.status.reason));
  await startBackend({ AI_BLOCKED_DATABASES: `sds,sds_dev,${DB_NAME}` });
  r = await call('GET', '/ai/status', ayse);
  check('database on AI_BLOCKED_DATABASES -> unavailable', r.json.data.status.available === false && r.json.data.status.databaseBlocked === true);
  const sent1 = fixture.requests.length;
  r = await evaluate();
  check('blocked database: nothing sent to Gemini (no model lookup, no request)', r.status === 503 && fixture.requests.length === sent1 && fixture.modelLookups.length === 0);
  await startBackend({ AI_PROVIDER: 'openai' });
  r = await call('GET', '/ai/status', ayse);
  check('unknown provider still reported as unsupported (lists anthropic, gemini)', r.json.data.status.available === false && /anthropic, gemini/.test(r.json.data.status.reason));

  // ---------------------------------------------------------------- model availability
  console.log('# model availability check');
  await startBackend({ AI_MODEL: 'gemini-missing-model' });
  r = await call('GET', '/ai/status', ayse);
  check('status itself makes no network call', r.json.data.status.available === true && fixture.modelLookups.length === 0);
  const sent2 = fixture.requests.length;
  r = await evaluate();
  check('model not available to the key -> 503 AI_MODEL_UNAVAILABLE, no generation request sent', r.status === 503 && r.json.code === 'AI_MODEL_UNAVAILABLE' && /bulunamadı/.test(r.json.message) && fixture.requests.length === sent2, r.json);
  check('model lookup used the configured AI_MODEL', fixture.modelLookups.at(-1) === 'gemini-missing-model');
  await startBackend({ AI_MODEL: 'gemini-embedding-test' });
  r = await evaluate();
  check('model without generateContent support -> 503 AI_MODEL_UNAVAILABLE', r.status === 503 && r.json.code === 'AI_MODEL_UNAVAILABLE' && /generateContent/.test(r.json.message), r.json);

  // ---------------------------------------------------------------- normal call
  console.log('# successful call through the official SDK (fixture)');
  await startBackend();
  ayse = await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!');
  r = await call('GET', '/ai/status', ayse);
  check('status: available, provider gemini, model, test fixture flagged, no key', r.json.data.status.available === true && r.json.data.status.provider === 'gemini' && r.json.data.status.model === MODEL && r.json.data.status.testFixture === true && !JSON.stringify(r.json).includes(GEMINI_KEY));
  const lookups = fixture.modelLookups.length;
  const sent3 = fixture.requests.length;
  r = await evaluate();
  const ev = r.json?.data?.evaluation;
  check('evaluation draft created through Gemini, waiting for teacher approval (BEKLIYOR)', r.status === 201 && ev?.status === 'BEKLIYOR' && ev.model === 'test-fixture-model', r.json);
  check('model checked once before the first call', fixture.modelLookups.length === lookups + 1 && fixture.modelLookups.at(-1) === MODEL);
  const req = fixture.requests[sent3];
  check('request: system instruction, JSON output and a JSON schema', !!req && req.body.systemInstruction?.parts?.[0]?.text?.length > 20 && req.body.generationConfig?.responseMimeType === 'application/json' && !!req.body.generationConfig?.responseJsonSchema, req?.body?.generationConfig);
  const keys = [...schemaKeys(req?.body?.generationConfig?.responseJsonSchema)].filter((k) => !GEMINI_SCHEMA_KEYS.has(k));
  check('schema uses only keywords supported by Gemini (no $schema, pattern, lengths)', keys.length === 0, keys);
  check('URL path addresses the configured model; key not in the URL', String(req?.url).includes(`/models/${MODEL}:generateContent`) && !String(req?.url).includes(GEMINI_KEY));
  check('Gemini key sent only in the x-goog-api-key header; Anthropic key never sent', req?.headers.authorization === GEMINI_KEY && !JSON.stringify(fixture.requests).includes(ANTHROPIC_KEY));
  r = await evaluate();
  check('second call reuses the cached model check (no extra lookup)', r.status === 201 && fixture.modelLookups.length === lookups + 1);
  check('grades unchanged by AI calls', (await gradesOf()) === gradesBefore);

  // ---------------------------------------------------------------- failures
  console.log('# failure handling (each: safe Turkish message, nothing stored)');
  const countEvals = async () => (await call('GET', `/exams/${exam._id}/evaluations`, ayse)).json.data.evaluations.length;
  const evalsBefore = await countEvals();
  const cases: [Parameters<FixtureServer['setMode']>[0], number, string, RegExp][] = [
    ['badkey', 502, 'AI_FAILED', /kimlik doğrulamayı reddetti.*GEMINI_API_KEY/],
    ['ratelimit', 502, 'AI_FAILED', /istek sınırına veya kotaya/],
    ['error', 502, 'AI_FAILED', /hata döndürdü \(500\)/],
    ['malformed', 502, 'AI_INVALID_OUTPUT', /beklenen biçimde değildi/],
    ['invalid', 502, 'AI_INVALID_OUTPUT', /doğrulanamadı/],
    ['maxtokens', 502, 'AI_INVALID_OUTPUT', /beklenen biçimde değildi/],
    ['refusal', 502, 'AI_REFUSED', /yanıtlamadı/],
    ['promptblock', 502, 'AI_REFUSED', /yanıtlamadı/],
  ];
  for (const [mode, status, code, message] of cases) {
    fixture.setMode(mode);
    r = await evaluate();
    check(`${mode}: ${status} ${code} with a safe message`, r.status === status && r.json.code === code && message.test(r.json.message) && !JSON.stringify(r.json).includes(GEMINI_KEY), r.json);
  }
  fixture.setMode('normal');
  check('failed calls created no evaluation records', (await countEvals()) === evalsBefore);

  await startBackend({ AI_TIMEOUT_MS: '1500' });
  ayse = await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!');
  fixture.setMode('slow');
  const t0 = Date.now();
  r = await evaluate();
  const took = Date.now() - t0;
  check('timeout: 502 with "zaman aşımı" message, bounded wait', r.status === 502 && /zaman aşımına/.test(r.json?.message) && took < 15000, { status: r.status, msg: r.json?.message, took });
  fixture.setMode('normal');
  await startBackend({ AI_MODEL: MODEL });
  fixture.setMode('badkey');
  r = await evaluate();
  check('invalid key detected already at the model check (502, key not echoed)', r.status === 502 && /GEMINI_API_KEY/.test(r.json.message) && !JSON.stringify(r.json).includes(GEMINI_KEY), r.json);
  fixture.setMode('normal');

  // ---------------------------------------------------------------- bounded retry (503 / Retry-After / RetryInfo)
  console.log('# bounded retry for transient errors (GEMINI_RETRY_BASE_MS=300 for speed)');
  await startBackend({ GEMINI_RETRY_BASE_MS: '300' });
  ayse = await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!');
  await evaluate(); // warm the model check
  let n0 = fixture.requests.length;
  fixture.failNext(2);
  r = await evaluate();
  check('two transient 503s then success: draft created after exactly 3 requests', r.status === 201 && r.json.data.evaluation.status === 'BEKLIYOR' && fixture.requests.length - n0 === 3, { status: r.status, sent: fixture.requests.length - n0 });
  const gaps = fixture.requests.slice(n0).map((q, i, a) => (i ? q.at - a[i - 1].at : 0));
  check('exponential backoff between attempts (≈300 ms, then ≈600 ms)', gaps[1] >= 200 && gaps[2] >= 450 && gaps[2] > gaps[1] * 1.2, gaps);
  n0 = fixture.requests.length;
  fixture.failNext(5);
  r = await evaluate();
  check('persistent 503: stops after GEMINI_RETRY_ATTEMPTS=3 requests, safe "aşırı yoğun" message, nothing stored', r.status === 502 && /aşırı yoğun/.test(r.json.message) && fixture.requests.length - n0 === 3, { status: r.status, msg: r.json?.message, sent: fixture.requests.length - n0 });
  fixture.failNext(0);
  n0 = fixture.requests.length;
  fixture.failNext(1, { retryAfter: '2' });
  r = await evaluate();
  const waitedRA = fixture.requests[n0 + 1]?.at - fixture.requests[n0]?.at;
  check('Retry-After header honoured (waited ≈2 s instead of 300 ms backoff)', r.status === 201 && waitedRA >= 1900 && waitedRA < 5000, { waitedRA });
  n0 = fixture.requests.length;
  fixture.failNext(1, { status: 429, retryInfo: '1s' });
  r = await evaluate();
  const waitedRI = fixture.requests[n0 + 1]?.at - fixture.requests[n0]?.at;
  check('429 with google.rpc.RetryInfo retried after the suggested delay', r.status === 201 && waitedRI >= 900, { waitedRI });
  n0 = fixture.requests.length;
  fixture.failNext(1, { status: 429 });
  r = await evaluate();
  check('429 without a retry hint (quota) is NOT retried: 1 request', r.status === 502 && fixture.requests.length - n0 === 1 && /kotaya/.test(r.json.message));
  n0 = fixture.requests.length;
  fixture.failNext(1, { retryAfter: '120' });
  r = await evaluate();
  check('Retry-After longer than 20 s: no long wait, fails fast after 1 request', r.status === 502 && fixture.requests.length - n0 === 1);
  fixture.failNext(0);
  check('no other model was ever tried (no automatic model fallback)', fixture.requests.every((q) => String(q.url).includes(`/models/${MODEL}:`)));
  const retryLog = log;
  check('retry warnings logged without the key', /Gemini geçici hata \(503 UNAVAILABLE\)/.test(retryLog) && !retryLog.includes(GEMINI_KEY));

  // Listed by models.get but generation refused with 404 -> remembered, later calls fail fast.
  await startBackend({ AI_MODEL: 'gemini-gen404-model' });
  ayse = await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!');
  n0 = fixture.requests.length;
  r = await evaluate();
  check('generation 404 after a successful model check -> 503 AI_MODEL_UNAVAILABLE', r.status === 503 && r.json.code === 'AI_MODEL_UNAVAILABLE' && /kullanılamıyor/.test(r.json.message), r.json);
  r = await evaluate();
  check('after a generation 404 the next call sends nothing (fail fast)', r.status === 503 && fixture.requests.length - n0 === 1);
  await startBackend();

  r = await call('GET', '/ai/requests', (await login('bilgiislem@selcuk.edu.tr', 'Bilgi2026!')));
  const items = r.json.data.items as Json[];
  check('AI request log: provider gemini, requested model, served model and status recorded', items.some((x) => x.provider === 'gemini' && x.requestedModel === MODEL && x.servedModel === 'test-fixture-model' && x.status === 'BASARILI') && items.some((x) => x.status === 'REDDEDILDI_MODEL') && items.some((x) => x.status === 'HATA' && /bulunamadı/.test(x.error ?? '')));
  check('grades still unchanged after all failures', (await gradesOf()) === gradesBefore);

  // ---------------------------------------------------------------- secrets
  console.log('# secrets');
  const blob = seen.join('\n');
  check('Gemini key never in any API response', !blob.includes(GEMINI_KEY));
  check('Gemini key never in the backend log', !allLogs.includes(GEMINI_KEY));
  check('Gemini key never in request bodies sent to the provider', !JSON.stringify(fixture.requests.map((q) => q.body)).includes(GEMINI_KEY));

  console.log(`\n${pass} passed, ${fail} failed`);
  if (failures.length) console.log('Failed:', failures.join(' | '));
}

main()
  .catch((e) => {
    console.error(e);
    fail++;
  })
  .finally(async () => {
    backend?.kill();
    await new Promise((r) => setTimeout(r, 800));
    await fixture?.close();
    try {
      const conn = await mongoose.createConnection(DB).asPromise();
      if (conn.db!.databaseName === DB_NAME) await conn.dropDatabase();
      await conn.close();
      console.log(`# cleanup: ${DB_NAME} dropped`);
    } catch (e) {
      console.log('# cleanup failed', e instanceof Error ? e.message : e);
    }
    process.exit(fail ? 1 : 0);
  });
