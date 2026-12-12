/**
 * Completion test (API level, real backend, synthetic data only).
 *
 * Self-contained: seeds the SYNTHETIC database "sds_completion_test" and starts
 * a backend on port 5005 WITHOUT any AI provider. Never touches "sds" or
 * "sds_dev". Covers:
 *  1. academic content preservation (images, Word equations, code, tables)
 *     from synthetic DOCX and PDF question documents, served for review;
 *  2. the minimal program-outcome (PÇ) architecture: versioned PÇ sets,
 *     ÖÇ→PÇ shares, permissions, validation, contribution calculation checked
 *     against an independent recomputation (no double counting), optional
 *     MÜDEK section;
 *  3. OMR: optical form pages inside a PDF as PNG/Flate images; vector PDF rejected;
 *  4. deleting an exam removes its extracted question images.
 *
 *   npx tsx scripts/completion-test.ts
 */
import { spawn, execSync, type ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { classListSpreadsheet, generateAnswerKeys, generateStudents, simulateSheets } from '../src/scripts/sampleData';
import { DEFAULT_OMR_LAYOUT as L, formSvg } from '../src/services/omr/omrService';
import { academicDocx, academicPdf } from './fixtures/academicDocs';

const PORT = 5005;
const DB = 'mongodb://127.0.0.1:27017/sds_completion_test';
const BASE = `http://localhost:${PORT}/api`;
const ROOT = path.resolve(__dirname, '..');
const UPLOAD_DIR = path.join(ROOT, 'uploads-completion-test');
const ASSET_DIR = path.join(UPLOAD_DIR, 'question-assets');

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
let pass = 0;
let fail = 0;
const failures: string[] = [];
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
  let json: Json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, json };
}
async function binary(url: string, token: string) {
  const res = await fetch(BASE + url, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, buf: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') ?? '', cache: res.headers.get('cache-control') ?? '' };
}
async function upload(url: string, token: string, files: { name: string; data: Buffer }[], field = 'file') {
  const form = new FormData();
  for (const f of files) form.append(field, new Blob([f.data]), f.name);
  const res = await fetch(BASE + url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const text = await res.text();
  return { status: res.status, json: JSON.parse(text || 'null') as Json };
}
async function login(email: string, password: string) {
  const r = await call('POST', '/auth/login', undefined, { email, password });
  if (r.status !== 200) throw new Error(`login ${email}: ${JSON.stringify(r.json)}`);
  return r.json.data as { token: string; user: Json };
}
const findCourse = async (token: string, code: string) => ((await call('GET', '/courses?scope=all', token)).json.data.courses as Json[]).find((c) => c.courseCode === code);
const idOf = (v: Json) => (v && typeof v === 'object' ? String(v._id) : String(v));
const near = (a: number | null | undefined, b: number | null | undefined, eps = 0.05) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= eps;
const assetFiles = (examId: string) => (fs.existsSync(ASSET_DIR) ? fs.readdirSync(ASSET_DIR).filter((f) => f.startsWith(examId)) : []);

/** A PDF whose pages are the given images (PNG is stored Flate-compressed by pdfkit). */
function pdfOfImages(images: Buffer[]) {
  return new Promise<Buffer>((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    for (const img of images) {
      doc.addPage({ size: 'A4', margin: 0 });
      doc.image(img, 0, 0, { width: doc.page.width, height: doc.page.height });
    }
    doc.end();
  });
}
function vectorPdf() {
  return new Promise<Buffer>((resolve) => {
    const doc = new PDFDocument({ size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.rect(40, 40, 500, 700).stroke();
    doc.text('Yalnızca vektörel çizim', 60, 60);
    doc.end();
  });
}

let backend: ChildProcess | null = null;
async function startBackend() {
  backend = spawn(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), 'src/server.ts'], {
    cwd: ROOT,
    env: { ...process.env, MONGODB_URI: DB, PORT: String(PORT), UPLOAD_DIR, AI_PROVIDER: '', AI_API_KEY: '', AI_ENABLED: 'false', NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  backend.stdout!.on('data', (d) => (log += d));
  backend.stderr!.on('data', (d) => (log += d));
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

async function main() {
  console.log('# setup: synthetic DB sds_completion_test, backend :5005 (no AI provider)');
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
  execSync('npx tsx src/scripts/seed.ts --force', { cwd: ROOT, env: { ...process.env, MONGODB_URI: DB }, stdio: 'ignore' });
  await startBackend();

  const dean = await login('admin@selcuk.edu.tr', 'Admin2026!');
  const mehmet = await login('mehmet.kaya@selcuk.edu.tr', 'Ogretim2026!'); // head of BM
  const fatma = await login('fatma.celik@selcuk.edu.tr', 'Ogretim2026!'); // head of EEM
  const ayse = await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!');
  const zeynep = await login('zeynep.arslan@selcuk.edu.tr', 'Yardimci2026!');
  const can = await login('can.ozturk@selcuk.edu.tr', 'Ogretim2026!');
  const bil301 = await findCourse(ayse.token, 'BIL301');
  const bil203 = await findCourse(ayse.token, 'BIL203');

  // ================================================================ 1. content preservation
  console.log('# 1. academic content preservation: synthetic DOCX');
  let r = await call('POST', `/courses/${bil301._id}/exams`, ayse.token, { examType: 'QUIZ', evaluationType: 'MULTIPLE_CHOICE', title: 'İçerik' });
  const docExam = r.json.data.exam._id as string;
  const docx = await academicDocx();
  r = await upload(`/exams/${docExam}/files/question`, ayse.token, [{ name: 'akademik.docx', data: docx }]);
  check('academic DOCX uploaded', r.status === 200, r.json);
  r = await call('POST', `/exams/${docExam}/question-extractions`, ayse.token, { useAi: false });
  const dx = r.json?.data?.extraction;
  check('extraction created without AI (deterministic)', r.status === 201 && dx.method === 'METIN', r.json);
  check('nothing invented: exactly the 4 questions, 2 options each, answers as written', dx.items.length === 4 && dx.items.every((it: Json) => it.options.length === 2) && dx.items.map((it: Json) => it.answer[0]).join('') === 'ABBA', dx.items);
  check('image kept at its position as ⟦Görsel g1⟧', dx.items[0].text.includes('⟦Görsel g1⟧') && dx.items[0].contentFlags.includes('GORSEL'));
  check('image stored as asset (PNG preview, size), storage name not exposed', dx.assets?.length === 1 && dx.assets[0].id === 'g1' && dx.assets[0].previewable && dx.assets[0].width === 48 && dx.assets[0].source === 'DOCX' && !('storedName' in dx.assets[0]), dx.assets);
  check(
    'Word equation (fraction, power, radical, sum) as readable linear form',
    dx.items[1].text.includes('⟦Denklem e1: (a+b)/2 + x^2 + √y + ∑_(i=1)^n i⟧') && dx.items[1].contentFlags.includes('DENKLEM'),
    dx.items[1].text,
  );
  const eq = dx.equations?.[0];
  check('equation keeps LaTeX and the original OMML source', eq?.latex === '\\frac{a+b}{2} + {x}^{2} + \\sqrt{y} + \\sum_{i=1}^{n} i' && eq.omml.includes('<m:f>') && eq.omml.includes('<m:rad>') && eq.omml.includes('<m:nary>'), eq);
  check('code kept in a fenced block with its indentation', dx.items[2].text.includes('```\ndef f(n):\n    if n <= 1:\n        return 1\n    return n * f(n - 1)\n```') && dx.items[2].contentFlags.includes('KOD'), dx.items[2].text);
  check(
    'table kept as rows; merged cell padded; "|" inside a cell escaped',
    dx.items[3].text.includes('| Yapı | Ekleme | Arama |') && dx.items[3].text.includes('| Dizi | O(n) | O(log n) ¦ sıralı |') && dx.items[3].text.includes('| Hash tablosu (ortalama) | | O(1) |') && dx.items[3].contentFlags.includes('TABLO'),
    dx.items[3].text,
  );
  check('special content flagged for manual comparison with the original', dx.items.every((it: Json) => it.needsReview || (it.notes ?? []).some((n: string) => n.includes('özgün belge'))) || dx.warnings.some((w: string) => w.includes('özgün')), { items: dx.items.map((i: Json) => [i.needsReview, i.notes]), warnings: dx.warnings });
  check('warnings explain tables, images, equations and code', ['Tablolar hücre', 'görsel çıkarıldı', 'denklemi', 'kod satırı'].every((k) => dx.warnings.some((w: string) => w.includes(k))), dx.warnings);
  const asset = await binary(`/exams/${docExam}/question-extractions/${dx._id}/assets/g1`, ayse.token);
  const meta = asset.status === 200 ? await sharp(asset.buf).metadata() : null;
  check('asset endpoint returns the real image (PNG 48×48), private no-store', asset.status === 200 && asset.type.startsWith('image/png') && meta?.width === 48 && meta?.height === 48 && asset.cache.includes('no-store'), { status: asset.status, type: asset.type });
  const px = meta ? await sharp(asset.buf).raw().toBuffer() : Buffer.alloc(3);
  check('asset pixels are the original colour (no re-drawing)', px[0] === 0xc0 && px[1] === 0x39 && px[2] === 0x2b, [...px.subarray(0, 3)]);
  check('course assistant can view the asset (assigned to BIL301)', (await binary(`/exams/${docExam}/question-extractions/${dx._id}/assets/g1`, zeynep.token)).status === 200);
  check('unassigned instructor cannot view the asset -> 403', (await binary(`/exams/${docExam}/question-extractions/${dx._id}/assets/g1`, can.token)).status === 403);
  check('unknown asset id -> 404', (await binary(`/exams/${docExam}/question-extractions/${dx._id}/assets/g9`, ayse.token)).status === 404);
  check('path-like asset id rejected by validation -> 400', (await binary(`/exams/${docExam}/question-extractions/${dx._id}/assets/..%2F..%2Fpackage.json`, ayse.token)).status === 400);
  const list = await call('GET', `/exams/${docExam}/question-extractions`, ayse.token);
  check('review list returns assets and equations for the review UI', list.status === 200 && list.json.data.extractions[0].assets[0].id === 'g1' && list.json.data.extractions[0].equations[0].id === 'e1' && !JSON.stringify(list.json).includes('storedName'));
  const original = await binary(`/exams/${docExam}/files/question`, ayse.token);
  check('original document stays downloadable, byte-identical', original.status === 200 && original.buf.equals(docx));
  r = await call('POST', `/exams/${docExam}/question-extractions/${dx._id}/reject`, ayse.token, { note: 'Sentetik test: reddedildi' });
  check('reject response does not expose server storage names either', r.status === 200 && !JSON.stringify(r.json).includes('storedName') && r.json.data.extraction.assets[0].id === 'g1', r.json?.message);

  console.log('# 1. academic content preservation: synthetic PDF');
  r = await call('POST', `/courses/${bil301._id}/exams`, ayse.token, { examType: 'QUIZ', evaluationType: 'MULTIPLE_CHOICE', title: 'PDF içerik' });
  const pdfExam = r.json.data.exam._id as string;
  r = await upload(`/exams/${pdfExam}/files/question`, ayse.token, [{ name: 'akademik.pdf', data: await academicPdf() }]);
  r = await call('POST', `/exams/${pdfExam}/question-extractions`, ayse.token, { useAi: false });
  const px2 = r.json?.data?.extraction;
  check('PDF: exactly 3 questions, answers as written', r.status === 201 && px2.items.length === 3 && px2.items.map((it: Json) => it.answer[0]).join('') === 'ABA', px2?.items);
  check('PDF: monospace code kept with indentation', px2.items[0].text.includes('```\nfor i in range(3):\n    if i % 2 == 0:\n        print(i)\n```'), px2.items[0].text);
  check('PDF: column table kept as rows', px2.items[1].text.includes('| Yapı | Ekleme | Arama |') && px2.items[1].text.includes('| Hash | O(1) | O(1) |'), px2.items[1].text);
  check('PDF: embedded image extracted in place and served', px2.items[2].text.includes('⟦Görsel g1⟧') && px2.assets[0].source === 'PDF' && px2.assets[0].page === 1 && (await binary(`/exams/${pdfExam}/question-extractions/${px2._id}/assets/g1`, ayse.token)).status === 200);

  // ================================================================ 4. exam deletion removes assets
  console.log('# 4. deleting an exam removes its extracted question images');
  check('asset files exist on disk for the exam', assetFiles(docExam).length === 1 && assetFiles(pdfExam).length === 1);
  r = await call('DELETE', `/exams/${docExam}`, ayse.token);
  check('exam deleted', r.status === 200, r.json);
  check('its question-asset files are removed; other exam untouched', assetFiles(docExam).length === 0 && assetFiles(pdfExam).length === 1);

  // ================================================================ 3. OMR in PDF (PNG/Flate)
  console.log('# 3. OMR: optical forms inside a PDF as PNG (Flate) pages');
  const students = generateStudents(4, 77, '2333177');
  const key = generateAnswerKeys(1, 10, 91).A;
  const sheets = simulateSheets(students, { A: key }, 9).filter((s) => !s.answers.includes('*'));
  r = await call('POST', `/courses/${bil301._id}/exams`, ayse.token, { examType: 'QUIZ', evaluationType: 'MULTIPLE_CHOICE', title: 'OMR PDF' });
  const omrExam = r.json.data.exam._id as string;
  await upload(`/exams/${omrExam}/files/class-list`, ayse.token, [{ name: 'liste.xlsx', data: await classListSpreadsheet(students) }]);
  const pngs = await Promise.all(sheets.map((s) => sharp(Buffer.from(formSvg(L, { studentNumber: s.studentNumber, booklet: 'A', answers: [...s.answers].map((c) => (c === ' ' ? '' : c)), questions: 10 }))).png().toBuffer()));
  const pngPdf = await pdfOfImages(pngs);
  check('test PDF really embeds Flate (PNG) images, no JPEG', pngPdf.includes(Buffer.from('/FlateDecode')) && !pngPdf.includes(Buffer.from('/DCTDecode')));
  r = await upload(`/exams/${omrExam}/omr/scans`, ayse.token, [{ name: 'formlar.pdf', data: pngPdf }], 'files');
  const scans = (r.json?.data?.scans ?? []) as Json[];
  check(`one scan per PDF page (${sheets.length})`, r.status === 201 && scans.length === sheets.length, r.json?.message);
  const exact = scans.filter((s) => {
    const sh = sheets.find((x) => x.studentNumber === s.studentNumber);
    return sh && [...sh.answers].every((c, i) => (s.answers[i] ?? '') === (c === ' ' ? '' : c));
  });
  check('student numbers and answers read exactly from the PNG-in-PDF pages', exact.length === sheets.length, scans.map((s) => [s.studentNumber, s.answers.join(''), s.needsReview]));
  r = await upload(`/exams/${omrExam}/omr/scans`, ayse.token, [{ name: 'vektorel.pdf', data: await vectorPdf() }], 'files');
  check('vector-only PDF rejected with a clear Turkish message -> 400', r.status === 400 && /görüntüsü bulunamadı/.test(r.json?.message ?? ''), r.json);
  r = await upload(`/exams/${omrExam}/omr/scans`, ayse.token, [{ name: 'foto.heic', data: Buffer.from('....ftypheic....') }], 'files');
  check('HEIC upload rejected (unsupported format) -> 400', r.status === 400, r.json);

  // ================================================================ 2. program outcomes
  console.log('# 2. program outcomes (PÇ): permissions and validation');
  const BM = idOf(bil203.department);
  const EEM = idOf((await findCourse(can.token, 'EEM201')).department);
  const definitionId = idOf(bil203.courseDefinition);
  const dv = bil203.definitionVersion as number;
  r = await call('GET', `/program-outcomes/courses/${bil203._id}/contributions`, ayse.token);
  check('no PÇ defined yet: contributions unavailable with a reason (nothing invented)', r.status === 200 && r.json.data.contributions.available === false && /eşleştirmesi yok|Bologna/.test(r.json.data.contributions.reason), r.json);
  let mudek = (await call('GET', `/reports/model?type=MUDEK&courseId=${bil203._id}`, ayse.token)).json.data.report;
  check('MÜDEK report without PÇ section, with an explanatory note', !mudek.sections.some((s: Json) => s.heading.startsWith('Program Çıktılarına')) && mudek.notes.some((n: string) => n.startsWith('Program çıktısı bölümü yok')), mudek.notes);
  const outcomes = [
    { code: 'PÇ1', description: 'Sentetik test çıktısı 1 (resmî metin değildir)' },
    { code: 'PÇ2', description: 'Sentetik test çıktısı 2 (resmî metin değildir)' },
    { code: 'PÇ3', description: 'Sentetik test çıktısı 3 (resmî metin değildir)' },
    { code: 'PÇ4', description: 'Sentetik test çıktısı 4 (resmî metin değildir)' },
  ];
  check('Dekanlık cannot define PÇ -> 403', (await call('POST', `/program-outcomes/departments/${BM}/sets`, dean.token, { outcomes })).status === 403);
  check('instructor (not head) cannot define PÇ -> 403', (await call('POST', `/program-outcomes/departments/${BM}/sets`, ayse.token, { outcomes })).status === 403);
  check('head of another department cannot define PÇ -> 403', (await call('POST', `/program-outcomes/departments/${BM}/sets`, fatma.token, { outcomes })).status === 403);
  check('duplicate PÇ codes rejected -> 400', (await call('POST', `/program-outcomes/departments/${BM}/sets`, mehmet.token, { outcomes: [outcomes[0], { ...outcomes[1], code: 'pç1' }] })).status === 400);
  check('empty PÇ list rejected -> 400', (await call('POST', `/program-outcomes/departments/${BM}/sets`, mehmet.token, { outcomes: [] })).status === 400);
  r = await call('POST', `/program-outcomes/departments/${BM}/sets`, mehmet.token, { outcomes, note: 'Sentetik test' });
  check('department head defines PÇ set -> version 1', r.status === 201 && r.json.data.set.version === 1 && r.json.data.set.outcomes.length === 4, r.json);
  check('Dekanlık can read the PÇ sets', (await call('GET', `/program-outcomes/departments/${BM}/sets`, dean.token)).json.data.sets.length === 1);
  check('other department head cannot read them -> 403', (await call('GET', `/program-outcomes/departments/${BM}/sets`, fatma.token)).status === 403);
  check('EEM head reads own (empty) department', (await call('GET', `/program-outcomes/departments/${EEM}/sets`, fatma.token)).json.data.sets.length === 0);
  const m = await call('GET', `/program-outcomes/departments/${BM}/mappings/${definitionId}`, mehmet.token);
  check('mapping screen data: Bologna ÖÇ of the course definition', m.status === 200 && m.json.data.definition.outcomes.map((o: Json) => o.code).join(',') === 'ÖÇ1,ÖÇ2,ÖÇ3', m.json);

  const put = (token: string, rows: Json[], extra: Json = {}) => call('PUT', `/program-outcomes/departments/${BM}/mappings/${definitionId}`, token, { definitionVersion: dv, programOutcomeSetVersion: 1, rows, ...extra });
  const good = [
    { courseOutcome: 'ÖÇ1', programOutcome: 'PÇ1', weight: 0.6 },
    { courseOutcome: 'ÖÇ1', programOutcome: 'PÇ2', weight: 0.4 },
    { courseOutcome: 'ÖÇ2', programOutcome: 'PÇ2', weight: 1 },
    { courseOutcome: 'ÖÇ3', programOutcome: 'PÇ3', weight: 0.5 },
    { courseOutcome: 'ÖÇ3', programOutcome: 'PÇ1', weight: 0.5 },
  ];
  r = await put(mehmet.token, [{ courseOutcome: 'ÖÇ1', programOutcome: 'PÇ1', weight: 0.6 }, { courseOutcome: 'ÖÇ1', programOutcome: 'PÇ2', weight: 0.6 }]);
  check('shares of one ÖÇ above 1 (double counting) rejected -> 400', r.status === 400 && /toplamı 1/.test(r.json.message), r.json);
  r = await put(mehmet.token, [{ courseOutcome: 'ÖÇ1', programOutcome: 'PÇ1', weight: 0.5 }]);
  check('shares of one ÖÇ below 1 rejected -> 400', r.status === 400 && /toplamı 1/.test(r.json.message));
  check('unknown PÇ code rejected -> 400', (await put(mehmet.token, [{ courseOutcome: 'ÖÇ1', programOutcome: 'PÇ9', weight: 1 }])).status === 400);
  check('ÖÇ not in this Bologna version rejected -> 400', (await put(mehmet.token, [{ courseOutcome: 'ÖÇ7', programOutcome: 'PÇ1', weight: 1 }])).status === 400);
  check('same PÇ twice for one ÖÇ rejected -> 400', (await put(mehmet.token, [{ courseOutcome: 'ÖÇ1', programOutcome: 'PÇ1', weight: 0.5 }, { courseOutcome: 'ÖÇ1', programOutcome: 'PÇ1', weight: 0.5 }])).status === 400);
  check('non-existent PÇ set version rejected -> 400', (await put(mehmet.token, good, { programOutcomeSetVersion: 5 })).status === 400);
  check('non-existent Bologna version rejected -> 400', (await put(mehmet.token, good, { definitionVersion: 99 })).status === 400);
  check('Dekanlık cannot save the mapping -> 403', (await put(dean.token, good)).status === 403);
  check('instructor cannot save the mapping -> 403', (await put(ayse.token, good)).status === 403);
  r = await put(mehmet.token, good, { note: 'Sentetik eşleştirme' });
  check('head saves a valid mapping -> version 1, bound to Bologna and PÇ versions', r.status === 200 && r.json.data.map.version === 1 && r.json.data.map.definitionVersion === dv && r.json.data.map.programOutcomeSetVersion === 1, r.json);

  console.log('# 2. program outcomes (PÇ): contribution calculation');
  r = await call('GET', `/program-outcomes/courses/${bil203._id}/contributions`, ayse.token);
  const pc = r.json?.data?.contributions;
  check('course instructor reads contributions', r.status === 200 && pc.available === true && pc.mapVersion === 1, r.json);
  check('unassigned instructor cannot read contributions -> 403', (await call('GET', `/program-outcomes/courses/${bil203._id}/contributions`, can.token)).status === 403);
  // Independent recomputation from the per-exam statistics endpoint.
  const exams = ((await call('GET', `/courses/${bil203._id}/exams`, ayse.token)).json.data.exams as Json[]).filter((e) => e.status === 'COMPLETED');
  const acc = new Map<string, { earned: number; available: number }>();
  for (const e of exams) {
    const a = (await call('GET', `/exams/${e._id}/statistics`, ayse.token)).json.data.analysis;
    for (const o of a.outcomes) {
      if (o.achievementPct === null || o.status === 'OLCULMEDI') continue;
      const v = acc.get(o.code) ?? { earned: 0, available: 0 };
      v.earned += o.avgEarned * o.students;
      v.available += o.availableMax * o.students;
      acc.set(o.code, v);
    }
  }
  check('two completed exams measured ÖÇ1–ÖÇ3', exams.length === 2 && ['ÖÇ1', 'ÖÇ2', 'ÖÇ3'].every((c) => (acc.get(c)?.available ?? 0) > 0), { exams: exams.length, acc: [...acc] });
  const expected: Record<string, number | null> = {};
  for (const p of ['PÇ1', 'PÇ2', 'PÇ3', 'PÇ4']) {
    const rows = good.filter((g) => g.programOutcome === p);
    const av = rows.reduce((s, g) => s + g.weight * acc.get(g.courseOutcome)!.available, 0);
    const ea = rows.reduce((s, g) => s + g.weight * acc.get(g.courseOutcome)!.earned, 0);
    expected[p] = av > 0 ? (ea / av) * 100 : null;
  }
  const got = Object.fromEntries(pc.outcomes.map((o: Json) => [o.code, o.achievementPct]));
  check('PÇ achievement equals the independent recomputation (Σ pay·kazanılan / Σ pay·ölçülen)', ['PÇ1', 'PÇ2', 'PÇ3'].every((p) => near(got[p], expected[p])), { got, expected });
  check('unmapped PÇ4 reported as "İlişkilendirilmedi" with no value', pc.outcomes.find((o: Json) => o.code === 'PÇ4').status === 'ILISKILENDIRILMEDI' && pc.outcomes.find((o: Json) => o.code === 'PÇ4').achievementPct === null);
  const measuredTotal = [...acc.values()].reduce((s, v) => s + v.available, 0);
  check('no double counting: points allocated to PÇ = points measured for the ÖÇ', near(pc.check.allocatedPoints, pc.check.measuredPoints, 0.1) && near(pc.check.measuredPoints, measuredTotal, 0.1), { check: pc.check, measuredTotal });
  const perO = ['ÖÇ1', 'ÖÇ2', 'ÖÇ3'].every((c) => near(pc.trace.filter((t: Json) => t.courseOutcome === c).reduce((s: number, t: Json) => s + t.allocatedAvailable, 0), acc.get(c)!.available, 0.05));
  check('each ÖÇ distributes exactly its own measured points (traceable rows)', perO && pc.trace.length === 5 && pc.trace.every((t: Json) => t.measured), pc.trace);
  check('every measured ÖÇ is mapped', pc.unmappedCourseOutcomes.length === 0);

  console.log('# 2. program outcomes (PÇ): versions and MÜDEK section');
  mudek = (await call('GET', `/reports/model?type=MUDEK&courseId=${bil203._id}`, ayse.token)).json.data.report;
  const sec = mudek.sections.find((s: Json) => s.heading === 'Program Çıktılarına Katkı (isteğe bağlı)');
  check('MÜDEK report now has the optional PÇ section with 4 rows', !!sec && sec.table.rows.length === 4 && sec.table.rows[0][0] === 'PÇ1', sec);
  check('MÜDEK PÇ values equal the contribution endpoint', !!sec && sec.table.rows.every((row: Json) => row[3] === got[row[0]]));
  check('MÜDEK section states map/Bologna/PÇ versions and the no-double-count check', !!sec && sec.paragraphs[0].includes('sürüm 1') && sec.paragraphs[0].includes('çift sayım yok'));
  r = await call('POST', `/program-outcomes/departments/${BM}/sets`, mehmet.token, { outcomes: [...outcomes, { code: 'PÇ5', description: 'Sentetik test çıktısı 5' }] });
  check('new PÇ version 2 creates a new record (version 1 kept)', r.status === 201 && r.json.data.set.version === 2 && (await call('GET', `/program-outcomes/departments/${BM}/sets`, mehmet.token)).json.data.sets.length === 2);
  r = await call('GET', `/program-outcomes/courses/${bil203._id}/contributions`, ayse.token);
  check('existing contributions stay bound to PÇ version 1 (no silent re-interpretation)', r.json.data.contributions.programOutcomeSetVersion === 1 && r.json.data.contributions.outcomes.length === 4);
  r = await put(mehmet.token, [
    { courseOutcome: 'ÖÇ1', programOutcome: 'PÇ5', weight: 1 },
    { courseOutcome: 'ÖÇ2', programOutcome: 'PÇ2', weight: 1 },
    { courseOutcome: 'ÖÇ3', programOutcome: 'PÇ3', weight: 1 },
  ], { programOutcomeSetVersion: 2 });
  check('mapping version 2 against PÇ version 2', r.status === 200 && r.json.data.map.version === 2);
  const maps = (await call('GET', `/program-outcomes/departments/${BM}/mappings/${definitionId}`, dean.token)).json.data.maps;
  check('mapping history kept (2 versions, newest first, with author)', maps.length === 2 && maps[0].version === 2 && maps[1].version === 1 && maps[0].createdByName);
  r = await call('GET', `/program-outcomes/courses/${bil203._id}/contributions`, ayse.token);
  check('contributions use the newest mapping for the course Bologna version', r.json.data.contributions.mapVersion === 2 && near(r.json.data.contributions.outcomes.find((o: Json) => o.code === 'PÇ5').achievementPct, (acc.get('ÖÇ1')!.earned / acc.get('ÖÇ1')!.available) * 100));
  const audits = await call('GET', '/admin/audit-logs?limit=100', dean.token);
  check('PÇ changes are audit-logged (4 records: 2 sets, 2 mappings)', audits.status === 200 && (JSON.stringify(audits.json).match(/"PROGRAM_OUTCOMES_SAVED"/g) ?? []).length === 4, audits.json?.message);

  console.log(`\n${pass} passed, ${fail} failed`);
  if (failures.length) console.log('Failures:\n - ' + failures.join('\n - '));
}

main()
  .catch((e) => {
    console.error(e);
    fail++;
  })
  .finally(async () => {
    backend?.kill();
    try {
      const mongoose = (await import('mongoose')).default;
      const conn = await mongoose.createConnection(DB).asPromise();
      await conn.db!.dropDatabase();
      await conn.close();
    } catch {
      /* best effort */
    }
    fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
    process.exit(fail ? 1 : 0);
  });
