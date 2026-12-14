/**
 * Tests for the corrections requested by the supervising professor (12.12.2026).
 *
 * Self-contained and disposable: seeds the SYNTHETIC database "sds_prof_test", starts a backend on
 * :5011 (files stored in GridFS, AI disabled), runs the checks, then drops the database. The
 * databases sds, sds_dev, sds_demo and sds_ai_demo are never opened.
 *
 *   npm run test:professor
 *
 * Covers: role hierarchy incl. cross-course / cross-department / cross-faculty attempts, audit
 * trail (login, logout, failed login, scopes, export), initial passwords and session end, answers
 * marked in DOCX/PDF, booklets with different question AND option order, booklet generation,
 * nested weights and bonus (independently calculated), best/middle/weakest papers (every coloured
 * bubble verified), optical template preview, report submission and revision, production setup.
 */
import { execSync, spawn, spawnSync, type ChildProcess } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { AlignmentType, Document, LevelFormat, Packer, Paragraph, TextRun } from 'docx';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import mongoose from 'mongoose';
import PDFDocument from 'pdfkit';
import { paperShapes, shapesToSvg, type PaperModel } from '../src/services/analysis/paperService';
import { selectRepresentatives } from '../src/services/analysis/analysisService';
import { parseQuestionDocument, pdfText } from '../src/services/files/questionDocParser';
import { DEFAULT_OMR_LAYOUT, formSvg, renderForm } from '../src/services/omr/omrService';
import { classListSpreadsheet, encodeOpticalFile, formatOpticalLine } from '../src/scripts/sampleData';

const DB_NAME = 'sds_prof_test';
const DB = `mongodb://127.0.0.1:27017/${DB_NAME}`;
const PROD_DB = 'sds_prod_test';
const PORT = 5011;
const BASE = `http://localhost:${PORT}/api`;
const ROOT = path.resolve(__dirname, '..');
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-prof-'));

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
const eq = (name: string, got: unknown, want: unknown) => check(name, JSON.stringify(got) === JSON.stringify(want), { got, want });

async function call(method: string, url: string, token?: string, body?: unknown): Promise<{ status: number; json: Json }> {
  const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
}
async function upload(url: string, token: string, files: { name: string; data: Buffer }[], field = 'file') {
  const form = new FormData();
  for (const f of files) form.append(field, new Blob([new Uint8Array(f.data)]), f.name);
  const res = await fetch(BASE + url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  return { status: res.status, json: (await res.json().catch(() => null)) as Json };
}
async function binary(url: string, token: string) {
  const res = await fetch(BASE + url, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, buf: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') ?? '' };
}
async function login(email: string, password: string) {
  const r = await call('POST', '/auth/login', undefined, { email, password });
  if (r.status !== 200) throw new Error(`login ${email}: ${JSON.stringify(r.json)}`);
  return r.json.data as { token: string; user: Json };
}
/** Temporary password -> first login -> forced change; returns a usable session. */
async function firstLogin(email: string, temporary: string, next: string) {
  const s = await login(email, temporary);
  const r = await call('POST', '/auth/change-password', s.token, { currentPassword: temporary, newPassword: next, confirmPassword: next });
  if (r.status !== 200) throw new Error(`change password ${email}: ${JSON.stringify(r.json)}`);
  return r.json.data as { token: string; user: Json };
}

let backend: ChildProcess | null = null;
async function startBackend() {
  backend = spawn(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), 'src/server.ts'], {
    cwd: ROOT,
    env: { ...process.env, MONGODB_URI: DB, PORT: String(PORT), UPLOAD_DIR: UPLOADS, FILE_STORAGE: 'gridfs', NODE_ENV: 'test', AI_ENABLED: 'false', AI_API_KEY: '', GEMINI_API_KEY: '', BOLOGNA_WEB_ENABLED: 'false' },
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
async function dropDatabase(name: string) {
  if (!/^sds_(prof|prod)_test$/.test(name)) throw new Error(`refusing to drop ${name}`);
  const conn = await mongoose.createConnection(`mongodb://127.0.0.1:27017/${name}`).asPromise();
  await conn.dropDatabase();
  await conn.close();
}
async function cleanup() {
  if (backend && backend.exitCode === null) {
    backend.kill();
    await new Promise((r) => setTimeout(r, 800));
  }
  for (const name of [DB_NAME, PROD_DB]) await dropDatabase(name).catch((e) => console.log('# cleanup:', e.message));
  fs.rmSync(UPLOADS, { recursive: true, force: true });
  console.log('# cleanup: test databases dropped');
}

// ------------------------------------------------------------------ synthetic documents

interface Q {
  text: string;
  options: string[];
  answer: number;
}
/** Ten questions; every option text is unique inside its question, so mappings have one solution. */
const QUESTIONS: Q[] = Array.from({ length: 10 }, (_, i) => ({
  text: `Sentetik soru ${['bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz', 'on'][i]}: aşağıdaki ifadelerden hangisi ${i * 7 + 3} numaralı tanıma uyar?`,
  options: ['elma', 'armut', 'kiraz', 'üzüm', 'incir'].map((x) => `${x} seçeneği ${i + 1}`),
  answer: [2, 0, 4, 1, 3, 2, 1, 4, 0, 3][i],
}));
const L = 'ABCDE';

type Mark = 'bold' | 'highlight' | 'color' | 'tick' | 'none';
interface DocQ extends Q {
  mark?: Mark;
  /** Extra option indexes marked the same way (ambiguity). */
  also?: number[];
  allBold?: boolean;
  written?: string;
}
async function docx(questions: DocQ[]) {
  const children: Paragraph[] = [];
  questions.forEach((q, i) => {
    children.push(new Paragraph({ children: [new TextRun(`${i + 1}. ${q.text} (10 puan)`)] }));
    q.options.forEach((o, k) => {
      const marked = k === q.answer || q.also?.includes(k);
      const m = marked ? q.mark ?? 'none' : 'none';
      children.push(
        new Paragraph({
          children: [new TextRun({ text: `${L[k]}) ${o}${m === 'tick' ? ' ✓' : ''}`, bold: q.allBold || m === 'bold', ...(m === 'highlight' && { highlight: 'yellow' }), ...(m === 'color' && { color: 'C00000' }) })],
        }),
      );
    });
    if (q.written) children.push(new Paragraph(`Cevap: ${q.written}`));
  });
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}
/** Options numbered by Word ("A)" exists only in numbering.xml), correct option highlighted. */
async function autoNumberedDocx(questions: Q[]) {
  const children: Paragraph[] = [];
  questions.forEach((q) => {
    children.push(new Paragraph({ numbering: { reference: 'sorular', level: 0 }, children: [new TextRun(q.text)] }));
    q.options.forEach((o, k) => children.push(new Paragraph({ numbering: { reference: 'sorular', level: 1 }, children: [new TextRun({ text: o, ...(k === q.answer && { highlight: 'yellow' }) })] })));
  });
  return Packer.toBuffer(
    new Document({
      numbering: { config: [{ reference: 'sorular', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.START }, { level: 1, format: LevelFormat.UPPER_LETTER, text: '%2)', alignment: AlignmentType.START }] }] },
      sections: [{ children }],
    }),
  );
}
const FONT = path.join(path.dirname(require.resolve('dejavu-fonts-ttf/package.json')), 'ttf');
async function pdf(questions: DocQ[], kind: 'bold' | 'rect' | 'annotation') {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((r) => doc.on('end', () => r(Buffer.concat(chunks))));
  doc.registerFont('R', path.join(FONT, 'DejaVuSans.ttf')).registerFont('B', path.join(FONT, 'DejaVuSans-Bold.ttf'));
  questions.forEach((q, i) => {
    if (doc.y > 600) doc.addPage();
    doc.font('R').fontSize(10).fillColor('#000').text(`${i + 1}. ${q.text}`, 50);
    q.options.forEach((o, k) => {
      const t = `${L[k]}) ${o}`;
      const on = k === q.answer;
      doc.font(on && kind === 'bold' ? 'B' : 'R').fontSize(10);
      const y = doc.y;
      const w = doc.widthOfString(t);
      if (on && kind === 'rect') doc.rect(60, y - 1, w, 13).fill('#ffff00');
      if (on && kind === 'annotation') doc.highlight(60, y, w, 12);
      doc.fillColor('#000').text(t, 60, y);
    });
    doc.moveDown(0.5);
  });
  doc.end();
  return done;
}

/** A booklet: position -> canonical question, and per canonical question the option order. */
interface Plan {
  order: number[]; // order[p-1] = canonical question printed at position p
  options: string[]; // options[k-1] = letters printed for canonical A, B, C, D, E
}
const positionsOf = (p: Plan) => p.order.map((_, i) => p.order.indexOf(i + 1) + 1);
const bookletQuestions = (p: Plan): Q[] =>
  p.order.map((k) => {
    const q = QUESTIONS[k - 1];
    const order = p.options[k - 1];
    const options = [...L].map((printed) => q.options[order.indexOf(printed)]);
    return { text: q.text, options, answer: L.indexOf(order[q.answer]) };
  });
const PLAN_B: Plan = { order: [4, 1, 7, 10, 2, 5, 9, 3, 8, 6], options: ['BCDEA', 'EDCBA', 'CABDE', 'DEABC', 'ABCDE', 'BADCE', 'CDEAB', 'EABCD', 'ACEBD', 'DCBAE'] };
const PLAN_C: Plan = { order: [10, 9, 8, 7, 6, 5, 4, 3, 2, 1], options: ['CDEAB', 'ABCDE', 'EDCBA', 'BCDEA', 'DEABC', 'EABCD', 'BADCE', 'DCBAE', 'CABDE', 'ACEBD'] };
const PLANS: Record<string, Plan> = { A: { order: QUESTIONS.map((_, i) => i + 1), options: QUESTIONS.map(() => L) }, B: PLAN_B, C: PLAN_C };

async function main() {
  console.log(`# setup: synthetic DB ${DB_NAME}, backend :${PORT}, files in GridFS`);
  execSync('npx tsx src/scripts/seed.ts --force', { cwd: ROOT, env: { ...process.env, MONGODB_URI: DB }, stdio: 'ignore' });

  // ================================================================ documents (no server needed)
  console.log('# answers marked in the question document (deterministic, no AI)');
  const answersOf = (items: Json[]) => items.map((i) => i.answer.join('')).join(',');
  const truth = QUESTIONS.map((q) => L[q.answer]).join(',');
  for (const mark of ['bold', 'highlight', 'color', 'tick'] as Mark[]) {
    const p = await parseQuestionDocument(await docx(QUESTIONS.map((q) => ({ ...q, mark }))), 'a.docx');
    check(`DOCX, correct option marked by ${mark}: all 10 answers read as marked in the document`, answersOf(p.items) === truth && p.items.every((i) => i.answerSource === 'BELGE_ISARET' && i.status === 'OKUNDU'), { got: answersOf(p.items), truth });
  }
  for (const kind of ['bold', 'rect', 'annotation'] as const) {
    const p = await parseQuestionDocument(await pdf(QUESTIONS, kind), 'a.pdf');
    check(`PDF, correct option marked by ${kind === 'bold' ? 'a bold font' : kind === 'rect' ? 'a coloured background' : 'a highlight annotation'}`, answersOf(p.items) === truth && p.items.every((i) => i.answerSource === 'BELGE_ISARET'), { got: answersOf(p.items), truth });
  }
  {
    const p = await parseQuestionDocument(await autoNumberedDocx(QUESTIONS), 'a.docx');
    check('DOCX with automatic Word numbering: questions, option letters and highlighted answers read', p.items.length === 10 && p.items.every((i) => i.options.length === 5) && answersOf(p.items) === truth, { n: p.items.length, got: answersOf(p.items) });
  }
  {
    const p = await parseQuestionDocument(await docx(QUESTIONS.map((q) => ({ ...q, allBold: true }))), 'a.docx');
    check('every option bold: formatting does not mark an answer, all answers reported missing', p.items.every((i) => i.answer.length === 0 && i.answerSource === 'YOK') && p.warnings.some((w) => w.includes('tahmin edilmedi')));
  }
  {
    const p = await parseQuestionDocument(await docx([{ ...QUESTIONS[0], mark: 'bold', also: [(QUESTIONS[0].answer + 1) % 5] }, ...QUESTIONS.slice(1).map((q) => ({ ...q, mark: 'bold' as Mark }))]), 'a.docx');
    check('two marked options in one question: left empty and marked uncertain', p.items[0].answer.length === 0 && p.items[0].status === 'BELIRSIZ' && p.items[1].answer.length === 1, p.items[0]);
  }
  {
    const p = await parseQuestionDocument(await docx(QUESTIONS.map((q, i) => ({ ...q, mark: i === 3 ? ('bold' as Mark) : ('none' as Mark) }))), 'a.docx');
    check('a single bold option in the whole document is uncertain (probably emphasis)', p.items[3].status === 'BELIRSIZ' && p.items.filter((i) => i.answer.length).length === 1, p.items[3]);
  }
  {
    const wrong = L[(QUESTIONS[2].answer + 2) % 5];
    const p = await parseQuestionDocument(await docx(QUESTIONS.map((q, i) => ({ ...q, mark: 'highlight' as Mark, ...(i === 2 && { written: wrong }) }))), 'a.docx');
    check('written answer contradicts the highlighted option: uncertain, nothing decided silently', p.items[2].status === 'BELIRSIZ' && p.items[2].notes.some((n) => n.includes('farklı')), p.items[2].notes);
  }
  {
    const p = await parseQuestionDocument(await docx(QUESTIONS.map((q) => ({ ...q, mark: 'none' as Mark, written: L[q.answer] }))), 'a.docx');
    check('answers written in words keep the source "belge"', answersOf(p.items) === truth && p.items.every((i) => i.answerSource === 'BELGE'));
  }

  console.log('# representative papers: deterministic selection');
  {
    const s = (no: string, score: number | null, attended = true) => ({ _id: new mongoose.Types.ObjectId(), studentNumber: no, attended, finalScore: score });
    const list = [s('105', 90), s('101', 90), s('103', 70), s('104', 50), s('102', 50), s('106', 10), s('107', 10), s('108', null), s('109', null, false)] as Json[];
    const no = (ids: string[]) => ids.map((id) => list.find((x) => x._id.toString() === id).studentNumber);
    const a = selectRepresentatives(list, { high: 2, middle: 1, low: 2 });
    eq('ties ordered by student number; unscored and absent students never selected', [no(a.yuksek), no(a.orta), no(a.dusuk)], [['101', '105'], ['102'], ['106', '107']]);
    const b = selectRepresentatives([...list].reverse(), { high: 2, middle: 1, low: 2 });
    eq('same result whatever the input order', [no(b.yuksek), no(b.orta), no(b.dusuk)], [no(a.yuksek), no(a.orta), no(a.dusuk)]);
    const c = selectRepresentatives(list, { high: 5, middle: 5, low: 5 });
    const all = [...c.yuksek, ...c.orta, ...c.dusuk];
    check('large counts in a small class: nobody appears twice', new Set(all).size === all.length && all.length === 7);
  }

  await startBackend();
  const dean = await login('admin@selcuk.edu.tr', 'Admin2026!');
  const it = await login('bilgiislem@selcuk.edu.tr', 'Bilgi2026!');
  const head = await login('mehmet.kaya@selcuk.edu.tr', 'Ogretim2026!');
  const eemHead = await login('fatma.celik@selcuk.edu.tr', 'Ogretim2026!');
  const ayse = await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!');
  const can = await login('can.ozturk@selcuk.edu.tr', 'Ogretim2026!');
  let zeynep = await login('zeynep.arslan@selcuk.edu.tr', 'Yardimci2026!');
  const deps = (await call('GET', '/org/departments', dean.token)).json.data.departments as Json[];
  const BM = deps.find((d) => d.code === 'BM');
  const EEM = deps.find((d) => d.code === 'EEM');
  const terms = (await call('GET', '/org/terms', dean.token)).json.data.terms as Json[];
  const guz = terms.find((t) => t.academicYear === '2026-2027' && t.season === 'GUZ');
  const courseOf = async (token: string, code: string) => ((await call('GET', `/courses?termId=${guz._id}`, token)).json.data.courses as Json[]).find((c) => c.courseCode === code);
  const bil301 = await courseOf(ayse.token, 'BIL301');
  const bil203 = await courseOf(ayse.token, 'BIL203');
  let r: { status: number; json: Json };

  // ================================================================ roles
  console.log('# role hierarchy: faculty, department, course');
  const tf = (await call('GET', '/org/faculties', dean.token)).json.data.faculties[0];
  r = await call('POST', '/admin/faculties', dean.token, { code: 'XX', name: 'Deneme Fakültesi' });
  check('Dekanlık cannot open a faculty -> 403', r.status === 403);
  r = await call('POST', '/admin/faculties', it.token, { code: 'MF', name: 'Mühendislik Fakültesi' });
  const mf = r.json.data.faculty;
  r = await call('POST', '/admin/users', it.token, { name: 'Derya', surname: 'Dekan', email: 'derya.dekan@selcuk.edu.tr', personnelNumber: 'D002', role: 'DEKANLIK', faculty: mf._id });
  check('Bilgi İşlem creates the dean account of another faculty', r.status === 201 && !!r.json.data.temporaryPassword, r.json);
  const tempDean2 = r.json.data.temporaryPassword as string;
  r = await call('POST', '/admin/users', it.token, { name: 'Derya', surname: 'Dekan', email: 'derya2@selcuk.edu.tr', personnelNumber: 'D003', role: 'DEKANLIK' });
  check('a dean account needs a faculty -> 400', r.status === 400);
  r = await call('POST', '/admin/users', it.token, { name: 'Deneme', surname: 'Hoca', email: 'x1@selcuk.edu.tr', personnelNumber: 'X001', role: 'OGRETIM_ELEMANI', department: BM._id });
  check('Bilgi İşlem cannot create academic accounts -> 403', r.status === 403);
  const dean2 = await firstLogin('derya.dekan@selcuk.edu.tr', tempDean2, 'YeniSifre!47');
  r = await call('POST', '/admin/departments', dean2.token, { faculty: mf._id, code: 'MAK', name: 'Makine Mühendisliği' });
  check('second dean manages the own faculty', r.status === 201);
  const mak = r.json.data.department;
  check('second dean sees only its own departments', (await call('GET', '/org/departments', dean2.token)).json.data.departments.every((d: Json) => d.faculty.code === 'MF'));
  r = await call('GET', '/admin/users', dean2.token);
  check('second dean sees no user of the first faculty', r.json.data.users.every((u: Json) => !['ayse.yilmaz@selcuk.edu.tr', 'mehmet.kaya@selcuk.edu.tr', 'admin@selcuk.edu.tr'].includes(u.email)), r.json.data.users.map((u: Json) => u.email));
  for (const [name, p] of [
    ['reset a password', call('POST', `/admin/users/${ayse.user._id}/reset-password`, dean2.token)],
    ['deactivate an account', call('PATCH', `/admin/users/${ayse.user._id}/status`, dean2.token, { isActive: false })],
    ['appoint a department head', call('POST', `/admin/departments/${BM._id}/head`, dean2.token, { userId: ayse.user._id })],
    ['end a headship', call('POST', `/admin/departments/${BM._id}/head/end`, dean2.token, {})],
    ['read head history', call('GET', `/admin/departments/${BM._id}/head-history`, dean2.token)],
    ['rename a department', call('PUT', `/admin/departments/${BM._id}`, dean2.token, { faculty: mf._id, code: 'BM', name: 'Ele geçirilmiş' })],
    ['filter courses by a foreign department', call('GET', `/admin/courses?departmentId=${BM._id}`, dean2.token)],
    ['filter audit records by a foreign department', call('GET', `/audit/logs?departmentId=${BM._id}`, dean2.token)],
    ['read a foreign department report', call('GET', `/reports/model?type=BOLUM&departmentId=${BM._id}`, dean2.token)],
    ['read a foreign faculty report', call('GET', `/reports/model?type=FAKULTE&facultyId=${tf._id}`, dean2.token)],
  ] as [string, Promise<{ status: number }>][]) {
    check(`cross-faculty: second dean cannot ${name} -> 403`, (await p).status === 403);
  }
  r = await call('POST', `/admin/departments/${mak._id}/head`, dean2.token, { userId: ayse.user._id });
  check('cross-faculty: a person of another faculty cannot be appointed head -> 403', r.status === 403);
  r = await call('POST', '/admin/users', head.token, { name: 'Deneme', surname: 'Kişi', email: 'd1@selcuk.edu.tr', personnelNumber: 'X009', role: 'BILGI_ISLEM', department: BM._id });
  check('department head cannot create a Bilgi İşlem account -> 403', r.status === 403);
  r = await call('PATCH', `/admin/users/${ayse.user._id}/role`, dean.token, { role: 'BILGI_ISLEM' });
  check('Dekanlık cannot give the Bilgi İşlem role -> 403', r.status === 403);
  r = await call('PATCH', `/admin/users/${it.user._id}/status`, dean.token, { isActive: false });
  check('Dekanlık cannot manage the Bilgi İşlem account -> 403', r.status === 403);
  for (const [who, t] of [['Dekanlık', dean.token], ['Bilgi İşlem', it.token], ['Bölüm Başkanı', head.token], ['other department head', eemHead.token], ['unassigned instructor', can.token]] as const) {
    const codes = await Promise.all([call('GET', `/courses/${bil301._id}`, t), call('GET', `/courses/${bil301._id}/exams`, t), call('GET', `/courses/${bil301._id}/term-evaluation`, t), call('GET', `/history/comparison/${bil301._id}`, t), call('GET', `/improvements?courseId=${bil301._id}`, t)]);
    check(`${who} cannot open BIL301, its exams, grades, comparison or improvement records`, codes.every((x) => x.status === 403), codes.map((x) => x.status));
  }
  r = await call('GET', '/question-bank', dean.token);
  check('Dekanlık without a course cannot open the question bank -> 403', r.status === 403 && r.json.code === 'TEACHING_ASSIGNMENT_REQUIRED', r.json);

  console.log('# one account, two workspaces: a dean who also teaches');
  {
    const teachingOf = async (t: string) => (await call('GET', '/auth/me', t)).json.data.user.teaching as boolean;
    r = await call('POST', '/admin/users', dean.token, { name: 'Derya', surname: 'Yalçın', email: 'derya.yalcin@selcuk.edu.tr', personnelNumber: 'D010', role: 'DEKANLIK', department: BM._id });
    check('Dekanlık creates a dean account that belongs to a department', r.status === 201, r.json);
    const derya = await firstLogin('derya.yalcin@selcuk.edu.tr', r.json.data.temporaryPassword, 'YeniSifre!63');
    const accounts = async () => (await call('GET', '/admin/users?search=derya.yalcin', dean.token)).json.data.users as Json[];
    check('belonging to a department is not teaching: no teaching workspace', derya.user.teaching === false && (await teachingOf(derya.token)) === false);
    check('the ordinary dean account is not marked as teaching', dean.user.teaching === false);
    const bil305 = ((await call('GET', `/department/${BM._id}/offerings?termId=${guz._id}`, head.token)).json.data.rows ?? (await call('GET', `/department/${BM._id}/offerings?termId=${guz._id}`, head.token)).json.data.offerings).find((x: Json) => (x.definition?.code ?? x.courseCode) === 'BIL305');
    const courseId = (bil305.offering?._id ?? bil305._id) as string;
    const privateExam = ((await call('GET', `/courses/${bil203._id}/exams`, ayse.token)).json.data.exams as Json[])[0]._id as string;
    const before = await Promise.all([call('GET', `/courses/${courseId}`, derya.token), call('GET', `/courses/${bil301._id}`, derya.token), call('GET', `/exams/${privateExam}`, derya.token), call('GET', `/exams/${privateExam}/papers`, derya.token), call('POST', `/courses/${courseId}/exams`, derya.token, { examType: 'MIDTERM', evaluationType: 'OPEN_ENDED' }), call('GET', '/question-bank', derya.token)]);
    check('before the assignment every course, exam and question request -> 403', before.every((x) => x.status === 403), before.map((x) => x.status));
    check('and the course list is empty', (await call('GET', `/courses?termId=${guz._id}`, derya.token)).json.data.courses.length === 0);
    const assign = (t: string, ids: string[]) => call('PUT', `/department/${BM._id}/offerings/${courseId}/instructors`, t, { instructorIds: ids });
    const old = (bil305.offering?.instructors ?? bil305.instructors).map((i: Json) => i._id as string);
    check('the dean cannot assign a course to oneself -> 403', (await assign(derya.token, [...old, derya.user._id])).status === 403);
    r = await assign(head.token, [...old, derya.user._id]);
    check('the department head assigns one course to the dean', r.status === 200, r.json);
    check('the same account is now reported as teaching, its role stays Dekanlık', (await teachingOf(derya.token)) === true && (await accounts()).length === 1 && (await accounts())[0].role === 'DEKANLIK');
    const mine = (await call('GET', `/courses?termId=${guz._id}`, derya.token)).json.data.courses as Json[];
    eq('teaching workspace lists exactly the assigned course', mine.map((c) => c.courseCode), ['BIL305']);
    r = await call('POST', `/courses/${courseId}/exams`, derya.token, { examType: 'MIDTERM', evaluationType: 'OPEN_ENDED' });
    check('full instructor rights in the own course', r.status === 201 && (await call('GET', `/courses/${courseId}`, derya.token)).json.data.access.assignmentRole === 'SORUMLU');
    const others = await Promise.all([call('GET', `/courses/${bil301._id}`, derya.token), call('GET', `/exams/${privateExam}`, derya.token), call('GET', `/exams/${privateExam}/statistics`, derya.token), call('GET', `/reports/model?type=SINAV_BASARI&examId=${privateExam}`, derya.token), call('POST', `/courses/${bil301._id}/exams`, derya.token, { examType: 'QUIZ', evaluationType: 'OPEN_ENDED' })]);
    check('other courses and exams stay closed -> 403', others.every((x) => x.status === 403), others.map((x) => x.status));
    const admin = async () => Promise.all([call('GET', '/admin/overview', derya.token), call('GET', '/admin/users', derya.token), call('GET', '/reports/model?type=FAKULTE', derya.token)]);
    check('faculty functions keep working with the same session', (await admin()).every((x) => x.status === 200), (await admin()).map((x) => x.status));
    check('a faculty function is not widened: opening a faculty is still refused', (await call('POST', '/admin/faculties', derya.token, { code: 'YY', name: 'Deneme Fakültesi' })).status === 403);
    const views = await Promise.all([call('GET', '/audit/logs', derya.token), call('GET', '/audit/logs?view=ders', derya.token)]);
    check('records: faculty scope in one workspace, own course in the other', views[0].json.data.logs.length > views[1].json.data.logs.length && views[1].json.data.logs.length > 0, views.map((v) => v.json.data?.logs?.length));
    await assign(head.token, old);
    const after = await Promise.all([call('GET', `/courses/${courseId}`, derya.token), call('GET', '/question-bank', derya.token)]);
    check('when the assignment ends the teaching access ends at once, the dean role stays', after.every((x) => x.status === 403) && (await teachingOf(derya.token)) === false && (await admin()).every((x) => x.status === 200), after.map((x) => x.status));
  }

  console.log('# simplified menus: retired screens keep their rules and data');
  {
    r = await call('PUT', '/admin/settings', dean.token, { aiPolicy: { allowExternalProcessing: false, allowStudentAnswerProcessing: false } });
    check('AI data permissions: Dekanlık -> 403 AI_POLICY_TECHNICAL_ONLY', r.status === 403 && r.json.code === 'AI_POLICY_TECHNICAL_ONLY', r.json);
    r = await call('PUT', '/admin/settings', it.token, { aiPolicy: { allowExternalProcessing: false, allowStudentAnswerProcessing: false } });
    check('AI data permissions: Bilgi İşlem saves them', r.status === 200 && r.json.data.settings.aiPolicy.allowExternalProcessing === false, r.json);
    check('AI request log: Dekanlık -> 403, Bilgi İşlem -> 200', (await call('GET', '/ai/requests', dean.token)).status === 403 && (await call('GET', '/ai/requests', it.token)).status === 200);
    check('analysis thresholds stay readable for the Dekanlık', (await call('GET', '/admin/settings', dean.token)).json.data.settings.analysis.outcomeThreshold >= 0);
    const eligibleBM = ((await call('GET', `/department/${BM._id}/instructors`, head.token)).json.data.users as Json[]).map((u) => u.email);
    check('assignment list: the Dekanlık account of the same faculty is offered, the other faculty\'s is not', eligibleBM.includes('admin@selcuk.edu.tr') && !eligibleBM.includes('derya.dekan@selcuk.edu.tr'), eligibleBM);
    const bil305 = ((await call('GET', `/department/${BM._id}/offerings?termId=${guz._id}`, head.token)).json.data.rows as Json[]).find((x) => x.definition?.code === 'BIL305');
    const offering305 = bil305.offering._id as string;
    const keep305 = (bil305.offering.instructors as Json[]).map((i) => String(i._id ?? i));
    r = await call('PUT', `/department/${BM._id}/offerings/${offering305}/instructors`, head.token, { instructorIds: [...keep305, dean2.user._id] });
    check('a Dekanlık account of another faculty cannot be assigned -> 400', r.status === 400, r.json);
    r = await call('GET', `/program-outcomes/departments/${BM._id}/sets`, head.token);
    check('program outcomes: no screen any more, data and API kept for the department head', r.status === 200 && Array.isArray(r.json.data.sets), r.json);
    check('program outcomes: other roles still refused', (await call('GET', `/program-outcomes/departments/${BM._id}/sets`, ayse.token)).status === 403);
  }

  console.log('# legacy course records are placed by the department');
  r = await call('GET', '/admin/legacy-courses', dean.token);
  check('Dekanlık no longer maps legacy courses -> 403', r.status === 403);
  r = await call('GET', '/admin/legacy-courses', head.token);
  const legacy = r.json.data.courses.find((c: Json) => c.courseCode === 'BIL207');
  check('the responsible department head sees the old BIL207 record', !!legacy);
  r = await call('GET', '/admin/legacy-courses', eemHead.token);
  check('the head of another department does not', r.json.data.courses.every((c: Json) => c.courseCode !== 'BIL207'));
  const y2425 = await call('POST', '/admin/terms', dean.token, { academicYear: '2024-2025', season: 'GUZ' });
  r = await call('POST', `/admin/legacy-courses/${legacy._id}/map`, eemHead.token, { termId: y2425.json.data.term._id, departmentId: EEM._id });
  check('cross-department: foreign record cannot be taken over -> 403', r.status === 403);
  r = await call('POST', `/admin/legacy-courses/${legacy._id}/map`, head.token, { termId: y2425.json.data.term._id, departmentId: EEM._id });
  check('a head cannot map a record to another department -> 403', r.status === 403);
  r = await call('POST', `/admin/legacy-courses/${legacy._id}/map`, head.token, { termId: y2425.json.data.term._id, departmentId: BM._id });
  check('the head maps it to the own department', r.status === 200);

  // ================================================================ passwords and sessions
  console.log('# initial passwords, forced change, logout');
  const temps: string[] = [];
  for (let i = 0; i < 6; i++) {
    const c = await call('POST', '/admin/users', head.token, { name: 'Deneme', surname: 'Kullanıcı', email: `deneme${i}@selcuk.edu.tr`, personnelNumber: `T10${i}`, role: 'OGRETIM_ELEMANI', department: BM._id });
    temps.push(c.json.data.temporaryPassword);
  }
  check('every new account gets its own random 14-character password (no name, year or common pattern)', new Set(temps).size === 6 && temps.every((t) => t.length === 14 && /[A-Za-z]/.test(t) && /\d/.test(t) && !/20\d\d|selcuk|ogretim|gecici|deneme|kullan/i.test(t)));
  const fresh = await login('deneme0@selcuk.edu.tr', temps[0]);
  r = await call('GET', '/courses', fresh.token);
  check('first login: nothing is usable before the password is changed', r.status === 403 && r.json.code === 'PASSWORD_CHANGE_REQUIRED');
  r = await call('POST', '/auth/change-password', fresh.token, { currentPassword: temps[0], newPassword: 'kisa', confirmPassword: 'kisa' });
  check('weak new password refused -> 400', r.status === 400);
  r = await call('POST', '/auth/change-password', fresh.token, { currentPassword: temps[0], newPassword: temps[0], confirmPassword: temps[0] });
  check('the temporary password cannot be kept as the new password -> 400', r.status === 400 && (await call('GET', '/courses', fresh.token)).status === 403);
  const deneme0 = await (async () => (await call('POST', '/auth/change-password', fresh.token, { currentPassword: temps[0], newPassword: 'Kalici!Sifre8', confirmPassword: 'Kalici!Sifre8' })).json.data)();
  check('after the change the account works and the temporary password does not', (await call('GET', '/courses', deneme0.token)).status === 200 && (await call('POST', '/auth/login', undefined, { email: 'deneme0@selcuk.edu.tr', password: temps[0] })).status === 401);
  r = await call('POST', `/admin/users/${deneme0.user._id}/reset-password`, head.token);
  const again = await login('deneme0@selcuk.edu.tr', r.json.data.temporaryPassword);
  check('after a reset: new random 14-character password, the change is forced again and old sessions end', r.json.data.temporaryPassword.length === 14 && r.json.data.temporaryPassword !== temps[0] && again.user.mustChangePassword === true && (await call('GET', '/courses', deneme0.token)).status === 401);
  const second = await login('zeynep.arslan@selcuk.edu.tr', 'Yardimci2026!');
  r = await call('POST', '/auth/logout', second.token);
  check('logout ends this session on the server; the other session continues', r.status === 200 && (await call('GET', '/auth/me', second.token)).status === 401 && (await call('GET', '/auth/me', zeynep.token)).status === 200);
  zeynep = await login('zeynep.arslan@selcuk.edu.tr', 'Yardimci2026!');

  // ================================================================ three booklets
  console.log('# three booklets: different question order and option order');
  const students = Array.from({ length: 30 }, (_, i) => ({ studentNumber: String(241000100 + i), fullName: `Sentetik Öğrenci ${String.fromCharCode(65 + (i % 26))}${i < 26 ? '' : 'X'}` }));
  // Answers are defined on canonical questions/options, then printed the way each booklet shows them.
  const rnd = ((seed) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff))(20261212);
  const sheets = students.slice(0, 28).map((s, i) => {
    const booklet = 'ABC'[i % 3];
    const skill = 0.35 + (i / 28) * 0.6;
    const canonical = QUESTIONS.map((q) => {
      const x = rnd();
      if (x < skill) return L[q.answer];
      if (x > 0.95) return '';
      if (x > 0.92) return '*';
      return L[(q.answer + 1 + Math.floor(rnd() * 4)) % 5];
    });
    const plan = PLANS[booklet];
    const printed = plan.order.map((k) => {
      const a = canonical[k - 1];
      return a === '' || a === '*' ? a : plan.options[k - 1][L.indexOf(a)];
    });
    return { ...s, booklet, canonical, printed };
  });
  const opt = (list: typeof sheets) => encodeOpticalFile(list.map((s) => formatOpticalLine({ studentNumber: s.studentNumber, studentName: s.fullName.toLocaleUpperCase('tr-TR'), bookletType: s.booklet, answers: s.printed.map((a) => a || ' ').join('') } as never)));

  r = await call('POST', `/courses/${bil301._id}/exams`, ayse.token, { examType: 'QUIZ', evaluationType: 'MULTIPLE_CHOICE', title: 'Üç kitapçık' });
  const exam3 = r.json.data.exam._id as string;
  await upload(`/exams/${exam3}/files/class-list`, ayse.token, [{ name: 'liste.xlsx', data: await classListSpreadsheet(students) }]);
  const withUnknown = [...sheets];
  withUnknown[27] = { ...sheets[27], booklet: 'F' }; // a booklet code that does not exist in this exam
  r = await upload(`/exams/${exam3}/files/optical`, zeynep.token, [{ name: 'optik.txt', data: opt(withUnknown) }]);
  check('assistant uploads the reader file of the assigned course', r.status === 200, r.json?.message);
  await upload(`/exams/${exam3}/files/question`, ayse.token, [{ name: 'A.docx', data: await docx(QUESTIONS.map((q) => ({ ...q, mark: 'highlight' }))) }]);
  await call('POST', `/exams/${exam3}/steps/upload/complete`, ayse.token);
  r = await call('POST', `/exams/${exam3}/question-extractions`, ayse.token, { useAi: false });
  const ex = r.json.data.extraction;
  check('document reading proposes the highlighted answers; the key is still empty', answersOf(ex.items) === truth && (await call('GET', `/exams/${exam3}`, ayse.token)).json.data.exam.booklets.length === 0);
  r = await call('POST', `/exams/${exam3}/question-extractions/${ex._id}/approve`, ayse.token, { items: ex.items.map((i: Json) => ({ question: i.question, text: i.text, format: i.format, options: i.options, answer: i.answer, points: i.points, confirmed: true })) });
  check('instructor approval writes booklet A’s key with source "belge"', r.status === 200 && (await call('GET', `/exams/${exam3}/answer-key-versions`, ayse.token)).json.data.versions[0].source === 'BELGE_ONAYLI');

  const keyA = QUESTIONS.map((q, i) => ({ question: i + 1, accepted: [L[q.answer]], points: 10 }));
  const wrongKeys = ['B', 'C'].map((code) => ({ code, answerKey: Array.from({ length: 10 }, (_, i) => ({ question: i + 1, accepted: ['A'], points: 10 })) }));
  const keyBody = (booklets: Json[], reason: string) => ({ maxScore: 100, questionCount: 10, bookletCount: 3, distributeEvenly: true, allowMultipleAnswers: false, booklets: [{ code: 'A', answerKey: keyA }, ...booklets], reason });
  r = await call('PUT', `/exams/${exam3}/answer-key`, ayse.token, keyBody(wrongKeys, 'Kitapçık sayısı eklendi'));
  check('three booklets defined', r.status === 200, r.json?.message);
  const suggest = async (code: 'B' | 'C') => (await upload(`/exams/${exam3}/booklets/${code}/suggest-mapping`, ayse.token, [{ name: `${code}.docx`, data: await docx(bookletQuestions(PLANS[code])) }])).json.data?.suggestion;
  const sb = await suggest('B');
  const sc = await suggest('C');
  eq('booklet B recognised: question positions', sb?.rows.map((x: Json) => x.position), positionsOf(PLAN_B));
  eq('booklet B recognised: option order of every question', sb?.rows.map((x: Json) => x.options), PLAN_B.options);
  eq('booklet C recognised: positions and options', [sc?.rows.map((x: Json) => x.position), sc?.rows.map((x: Json) => x.options)], [positionsOf(PLAN_C), PLAN_C.options]);
  check('suggestion saves nothing', (await call('GET', `/exams/${exam3}`, ayse.token)).json.data.exam.canonicalMap.length === 0);
  const mappings = [{ booklet: 'B', positions: positionsOf(PLAN_B), options: PLAN_B.options }, { booklet: 'C', positions: positionsOf(PLAN_C), options: PLAN_C.options }];
  r = await call('PUT', `/exams/${exam3}/canonical-map`, ayse.token, { mappings });
  check('mapping that contradicts the booklet keys is refused with the exact question', r.status === 400 && /olmalı, ancak/.test(r.json.message), r.json?.message);
  r = await call('PUT', `/exams/${exam3}/canonical-map`, ayse.token, { mappings, deriveKeys: true });
  check('replacing existing keys needs a reason -> 400', r.status === 400);
  r = await call('PUT', `/exams/${exam3}/canonical-map`, ayse.token, { mappings, deriveKeys: true, reason: 'B ve C anahtarları A kitapçığından türetildi' });
  check('mapping saved and keys derived', r.status === 200, r.json?.message);
  let exam = r.json.data.exam as Json;
  const keyOf = (code: string) => exam.booklets.find((b: Json) => b.code === code).answerKey.map((a: Json) => a.accepted.join(''));
  eq('booklet B key equals the independently printed booklet', keyOf('B'), bookletQuestions(PLAN_B).map((q) => L[q.answer]));
  eq('booklet C key equals the independently printed booklet', keyOf('C'), bookletQuestions(PLAN_C).map((q) => L[q.answer]));
  check('same question, different correct letters across booklets (real option shuffling)', QUESTIONS.some((_, i) => keyOf('B')[PLAN_B.order.indexOf(i + 1)] !== keyA[i].accepted[0]));
  r = await call('PUT', `/exams/${exam3}/canonical-map`, ayse.token, { mappings: [{ ...mappings[0], options: ['AABCD', ...PLAN_B.options.slice(1)] }, mappings[1]], deriveKeys: true, reason: 'hatalı' });
  check('option order with a repeated letter refused -> 400', r.status === 400);

  {
    // Adding a booklet to an exam that has only booklet A: mapping, booklet count and key in one step.
    const one = (await call('POST', `/courses/${bil301._id}/exams`, ayse.token, { examType: 'PRACTICE', evaluationType: 'MULTIPLE_CHOICE' })).json.data.exam._id as string;
    await upload(`/exams/${one}/files/class-list`, ayse.token, [{ name: 'liste.xlsx', data: await classListSpreadsheet(students) }]);
    await upload(`/exams/${one}/files/optical`, ayse.token, [{ name: 'optik.txt', data: opt(sheets.filter((x) => x.booklet !== 'C')) }]);
    await upload(`/exams/${one}/files/question`, ayse.token, [{ name: 'A.docx', data: await docx(QUESTIONS.map((q) => ({ ...q, mark: 'bold' }))) }]);
    await call('POST', `/exams/${one}/steps/upload/complete`, ayse.token);
    r = await call('PUT', `/exams/${one}/canonical-map`, ayse.token, { mappings: [mappings[0]], deriveKeys: true, bookletCount: 2 });
    check('a booklet cannot be added before booklet A has a key -> 400', r.status === 400, r.json?.message);
    const ext = (await call('POST', `/exams/${one}/question-extractions`, ayse.token, { useAi: false })).json.data.extraction;
    await call('POST', `/exams/${one}/question-extractions/${ext._id}/approve`, ayse.token, { items: ext.items.map((i: Json) => ({ question: i.question, text: i.text, format: i.format, options: i.options, answer: i.answer, points: i.points, confirmed: true })) });
    const s1 = (await upload(`/exams/${one}/booklets/B/suggest-mapping`, ayse.token, [{ name: 'B.docx', data: await docx(bookletQuestions(PLAN_B)) }])).json.data?.suggestion;
    const m1 = { booklet: 'B', positions: s1.rows.map((x: Json) => x.position), options: s1.rows.map((x: Json) => x.options) };
    r = await call('PUT', `/exams/${one}/canonical-map`, ayse.token, { mappings: [{ ...m1, options: null }], bookletCount: 2 });
    check('adding a booklet without its option order is refused -> 400', r.status === 400, r.json?.message);
    r = await call('PUT', `/exams/${one}/canonical-map`, ayse.token, { mappings: [m1], deriveKeys: true, bookletCount: 2 });
    const added = r.json.data?.exam;
    eq('booklet B added from its document: count, mapping and key saved together', [r.status, added?.bookletCount, added?.booklets[1].answerKey.map((k: Json) => k.accepted.join(''))], [200, 2, bookletQuestions(PLAN_B).map((q) => L[q.answer])]);
    const two = (await call('GET', `/exams/${one}`, ayse.token)).json.data.exam;
    const right = sheets.filter((x) => x.booklet !== 'C').every((x) => two.studentResults.find((y: Json) => y.studentNumber === x.studentNumber).finalScore === x.canonical.filter((c, i) => c === L[QUESTIONS[i].answer]).length * 10);
    check('scores of both booklets are right after the booklet is added', right);
    await call('DELETE', `/exams/${one}`, ayse.token);
    // Options that differ only by an exponent or a mathematical sign.
    const math: Q[] = [
      { text: 'Aşağıdakilerden hangisi karesel karmaşıklıktır?', options: ['O(n)', 'O(n²)', 'O(n³)', 'O(2ⁿ)', 'O(1)'], answer: 1 },
      { text: 'x değişkeni için doğru koşul hangisidir?', options: ['x < 5', 'x > 5', 'x ≤ 5', 'x ≥ 5', 'x = 5'], answer: 2 },
    ];
    const me = (await call('POST', `/courses/${bil301._id}/exams`, ayse.token, { examType: 'PRACTICE', evaluationType: 'MULTIPLE_CHOICE' })).json.data.exam._id as string;
    await upload(`/exams/${me}/files/class-list`, ayse.token, [{ name: 'liste.xlsx', data: await classListSpreadsheet(students) }]);
    await upload(`/exams/${me}/files/optical`, ayse.token, [{ name: 'optik.txt', data: opt(sheets) }]);
    await upload(`/exams/${me}/files/question`, ayse.token, [{ name: 'A.docx', data: await docx(math.map((q) => ({ ...q, mark: 'bold' }))) }]);
    await call('POST', `/exams/${me}/steps/upload/complete`, ayse.token);
    const mx = (await call('POST', `/exams/${me}/question-extractions`, ayse.token, { useAi: false })).json.data.extraction;
    await call('POST', `/exams/${me}/question-extractions/${mx._id}/approve`, ayse.token, { items: mx.items.map((i: Json) => ({ question: i.question, text: i.text, format: i.format, options: i.options, answer: i.answer, points: i.points, confirmed: true })) });
    const turn = (q: Q): Q => ({ ...q, options: [4, 3, 2, 1, 0].map((i) => q.options[i]), answer: 4 - q.answer });
    const ms = (await upload(`/exams/${me}/booklets/B/suggest-mapping`, ayse.token, [{ name: 'B.docx', data: await docx([turn(math[1]), turn(math[0])]) }])).json.data?.suggestion;
    eq('options differing only by an exponent or a sign are told apart', ms?.rows.map((x: Json) => [x.position, x.options, x.status]), [[2, 'EDCBA', 'KESIN'], [1, 'EDCBA', 'KESIN']]);
    await call('DELETE', `/exams/${me}`, ayse.token);
  }

  console.log('# unknown booklet stays unresolved until a person decides');
  let m = (await call('GET', `/exams/${exam3}/matching`, ayse.token)).json.data;
  const unknown = m.students.find((s: Json) => s.studentNumber === sheets[27].studentNumber);
  check('record with an undefined booklet code needs review and blocks completion', unknown.status === 'NEEDS_REVIEW' && m.summary.canComplete === false && (await call('POST', `/exams/${exam3}/steps/matching/complete`, ayse.token)).status === 400);
  r = await call('PUT', `/exams/${exam3}/matching/students/${unknown.studentId}/booklet`, ayse.token, { bookletType: sheets[27].booklet });
  m = r.json.data.matching;
  check('after the instructor chooses the booklet the step completes', m.summary.canComplete === true && (await call('POST', `/exams/${exam3}/steps/matching/complete`, ayse.token)).status === 200);
  check('students without an optical record are reported as missing, not as zero', m.students.filter((s: Json) => s.status === 'UNMATCHED').length === 2);
  exam = (await call('GET', `/exams/${exam3}`, ayse.token)).json.data.exam;
  const expected = new Map(sheets.map((s) => [s.studentNumber, s.canonical.filter((a, i) => a === L[QUESTIONS[i].answer]).length * 10]));
  const bad = exam.studentResults.filter((s: Json) => s.attended && s.finalScore !== expected.get(s.studentNumber));
  check('every score equals the independent calculation on canonical answers (28 students, 3 booklets)', bad.length === 0 && exam.studentResults.filter((s: Json) => s.attended).length === 28, bad.map((s: Json) => [s.studentNumber, s.finalScore, expected.get(s.studentNumber)]));

  const stats = async () => (await call('GET', `/exams/${exam3}/statistics`, ayse.token)).json.data.analysis;
  let a = await stats();
  const dist = QUESTIONS.map((_, i) => [...L].map((l) => sheets.filter((s) => s.canonical[i] === l).length));
  eq('option distribution is counted on booklet A’s options for all booklets', a.questions.map((q: Json) => [...L].map((l) => q.optionDistribution[l])), dist);
  eq('correct percentages use the same question across booklets', a.questions.map((q: Json) => q.correctPct), QUESTIONS.map((q, i) => Math.round((sheets.filter((s) => s.canonical[i] === L[q.answer]).length / 28) * 10000) / 100));

  r = await call('PUT', `/exams/${exam3}/answer-key`, ayse.token, { ...keyBody(exam.booklets.filter((b: Json) => b.code !== 'A'), 'Soru 4 hatalı'), cancelledQuestions: [4], cancelPolicy: 'TAM_PUAN' });
  exam = r.json.data.exam;
  const cancelledRight = exam.studentResults.filter((s: Json) => s.attended).every((s: Json) => {
    const pos = PLANS[s.bookletType].order.indexOf(4) + 1;
    return s.questionResults.filter((q: Json) => q.status === 'CANCELLED').map((q: Json) => q.question).join() === String(pos);
  });
  check('cancelling question 4 of A hits the same question at its own position in B and C', r.status === 200 && cancelledRight, r.json?.message);
  await call('PUT', `/exams/${exam3}/answer-key`, ayse.token, { ...keyBody(exam.booklets.filter((b: Json) => b.code !== 'A'), 'İptal geri alındı'), cancelledQuestions: [] });
  await call('POST', `/exams/${exam3}/steps/grades/complete`, ayse.token);
  r = await call('PUT', `/exams/${exam3}/learning-outcomes`, ayse.token, { outcomes: [{ code: 'ÖÇ1', description: 'Temel kavramları açıklar.', questions: [1, 2, 3, 4, 5] }, { code: 'ÖÇ2', description: 'Yöntemleri uygular.', questions: [6, 7, 8, 9, 10] }], complete: true });
  check('exam completed', r.status === 200 && r.json.data.exam.status === 'COMPLETED', r.json?.message);

  // ================================================================ automatic booklets
  console.log('# automatic booklet generation');
  r = await call('POST', `/courses/${bil301._id}/exams`, ayse.token, { examType: 'QUIZ', evaluationType: 'MULTIPLE_CHOICE', title: 'Üretilen kitapçıklar' });
  const examG = r.json.data.exam._id as string;
  const special: DocQ[] = QUESTIONS.map((q, i) => (i === 4 ? { ...q, options: ['birinci', 'ikinci', 'üçüncü', 'A ve B', 'Hepsi'] } : i === 6 ? { ...q, text: 'Yukarıdaki soruya göre hangisi doğrudur?' } : q));
  await upload(`/exams/${examG}/files/class-list`, ayse.token, [{ name: 'liste.xlsx', data: await classListSpreadsheet(students) }]);
  await upload(`/exams/${examG}/files/optical`, ayse.token, [{ name: 'optik.txt', data: opt(sheets.map((s) => ({ ...s, booklet: 'A' }))) }]);
  await upload(`/exams/${examG}/files/question`, ayse.token, [{ name: 'A.docx', data: await docx(special.map((q) => ({ ...q, mark: 'bold' }))) }]);
  await call('POST', `/exams/${examG}/steps/upload/complete`, ayse.token);
  r = await call('POST', `/exams/${examG}/booklets/preview`, ayse.token, { bookletCount: 4, shuffleQuestions: true, shuffleOptions: true });
  check('generation refused before the questions are approved -> 400', r.status === 400);
  const exG = (await call('POST', `/exams/${examG}/question-extractions`, ayse.token, { useAi: false })).json.data.extraction;
  await call('POST', `/exams/${examG}/question-extractions/${exG._id}/approve`, ayse.token, { items: exG.items.map((i: Json) => ({ question: i.question, text: i.text, format: i.format, options: i.options, answer: i.answer, points: i.points, confirmed: true })) });
  r = await call('POST', `/exams/${examG}/booklets/preview`, ayse.token, { bookletCount: 4, shuffleQuestions: true, shuffleOptions: true });
  const gen = r.json.data.generated;
  check('preview: three further booklets, each a permutation of the ten questions', gen.booklets.length === 3 && gen.booklets.every((b: Json) => [...b.positions].sort((x: number, y: number) => x - y).join() === '1,2,3,4,5,6,7,8,9,10'));
  check('"Hepsi / A ve B" options and "yukarıdaki soruya göre" questions keep their place', gen.booklets.every((b: Json) => b.options[4] === 'ABCDE' && b.positions[6] === 7) && gen.warnings.length === 2, gen.warnings);
  r = await call('POST', `/exams/${examG}/booklets/preview`, ayse.token, { bookletCount: 4, shuffleQuestions: true, shuffleOptions: true, seed: gen.seed });
  eq('same code gives exactly the same booklets', r.json.data.generated.booklets, gen.booklets);
  r = await call('POST', `/exams/${examG}/booklets/generate`, ayse.token, { bookletCount: 4, shuffleQuestions: true, shuffleOptions: true, seed: gen.seed, reason: 'Dört kitapçıklı uygulama' });
  check('generated booklets saved with keys and mapping', r.status === 201 && r.json.data.exam.bookletCount === 4 && r.json.data.exam.missingBookletMappings.length === 0, r.json?.message);
  const gExam = r.json.data.exam;
  {
    const doc = await binary(`/exams/${examG}/booklets/C/document`, ayse.token);
    const printed = await parseQuestionDocument(doc.buf, 'C.docx');
    const map = gExam.canonicalMap.find((x: Json) => x.booklet === 'C');
    const key = gExam.booklets.find((x: Json) => x.code === 'C').answerKey;
    const ok = special.every((q, i) => {
      const item = printed.items.find((x) => x.question === map.positions[i])!;
      const letter = key.find((x: Json) => x.question === map.positions[i]).accepted[0];
      return item.options.find((o) => o.label === letter)?.text === q.options[q.answer];
    });
    check('the Word file of booklet C matches its key: the printed correct option is the right text', doc.status === 200 && printed.items.length === 10 && ok);
    const xml = await (await JSZip.loadAsync(doc.buf)).file('word/document.xml')!.async('string');
    check('the printed booklet does not reveal the answers', printed.items.every((i) => i.answer.length === 0) && !/Cevap:/i.test(xml));
    check('booklet document of an unassigned instructor -> 403', (await binary(`/exams/${examG}/booklets/C/document`, can.token)).status === 403);
  }

  // ================================================================ papers
  console.log('# best / middle / weakest papers');
  a = await stats();
  exam = (await call('GET', `/exams/${exam3}`, ayse.token)).json.data.exam;
  r = await call('GET', `/exams/${exam3}/papers?high=3&middle=2&low=4`, ayse.token);
  const papers = r.json.data.papers as (PaperModel & { svg: string })[];
  eq('the instructor chooses the number per group (3 / 2 / 4)', ['EN_IYI', 'ORTA', 'EN_ZAYIF'].map((g) => papers.filter((p) => p.group === g).length), [3, 2, 4]);
  const ranked = exam.studentResults.filter((s: Json) => s.attended).sort((x: Json, y: Json) => y.finalScore - x.finalScore || x.studentNumber.localeCompare(y.studentNumber));
  eq('best group = highest scores', papers.filter((p) => p.group === 'EN_IYI').map((p) => p.studentNumber), ranked.slice(0, 3).map((s: Json) => s.studentNumber));
  check('weakest group = lowest scores; middle group = closest to the median', papers.filter((p) => p.group === 'EN_ZAYIF').every((p) => p.score! <= ranked[ranked.length - 4].finalScore) && papers.filter((p) => p.group === 'ORTA').every((p) => Math.abs(p.score! - a.classLevel.median) <= Math.min(...ranked.filter((s: Json) => !papers.some((q) => q.studentNumber === s.studentNumber)).map((s: Json) => Math.abs(s.finalScore - a.classLevel.median)))));
  let bubbles = 0;
  const wrongColours: unknown[] = [];
  for (const p of papers) {
    const sheet = sheets.find((s) => s.studentNumber === p.studentNumber)!;
    const key = bookletQuestions(PLANS[sheet.booklet]).map((q) => L[q.answer]);
    for (const c of p.svg.matchAll(/<circle cx="[^"]+" cy="[^"]+" r="[^"]+" fill="([^"]+)" stroke="([^"]+)" stroke-width="\d+" data-q="(\d+)" data-l="([A-E])" data-s="(\w+)"\/>/g)) {
      const [, fill, stroke, q, l, state] = c;
      const given = sheet.printed[Number(q) - 1];
      const right = key[Number(q) - 1];
      const want = given === l ? (l === right ? 'dogru' : 'yanlis') : l === right ? 'anahtar' : 'bos';
      const colour = { dogru: ['#15803D', '#15803D'], yanlis: ['#B91C1C', '#B91C1C'], anahtar: ['#FFFFFF', '#15803D'], bos: ['#FFFFFF', '#6B7280'] }[want]!;
      bubbles++;
      if (state !== want || fill !== colour[0] || stroke !== colour[1]) wrongColours.push({ no: p.studentNumber, q, l, given, right, state, fill });
    }
  }
  check(`every bubble verified against the student's answer and the booklet's key (${bubbles} bubbles on ${papers.length} sheets)`, bubbles === papers.length * 50 && wrongColours.length === 0, wrongColours.slice(0, 3));
  check('sheet shows name, number, score in the upper right corner and the "reconstructed" note', papers.every((p) => p.svg.includes(p.fullName) && p.svg.includes(p.studentNumber) && new RegExp(`<text x="1055" y="126"[^>]*>${p.score}</text>`).test(p.svg) && p.svg.includes('taranmış özgün kâğıt değildir') && p.source === 'YENIDEN_OLUSTURULDU'));
  {
    const f = await binary(`/exams/${exam3}/papers/pdf?high=3&middle=2&low=4`, ayse.token);
    const t = await pdfText(f.buf);
    check('PDF: one page per paper, selectable names and numbers', f.status === 200 && f.type === 'application/pdf' && t.pages === 9 && papers.every((p) => t.text.includes(p.studentNumber) && t.text.includes(p.fullName)));
    const an = await binary(`/exams/${exam3}/papers/pdf?high=2&middle=0&low=0&anonymize=true`, ayse.token);
    const at = await pdfText(an.buf);
    check('anonymous PDF contains neither name nor number', at.pages === 2 && students.every((s) => !at.text.includes(s.studentNumber) && !at.text.includes(s.fullName)));
    r = await call('GET', `/exams/${exam3}/papers?students=${exam.studentResults.find((s: Json) => s.attended)._id}`, ayse.token);
    check('a single chosen student can be shown', r.json.data.papers.length === 1 && r.json.data.papers[0].group === 'SECILEN');
    check('too many papers per group refused -> 400', (await call('GET', `/exams/${exam3}/papers?high=50`, ayse.token)).status === 400);
    check('papers of an unassigned course -> 403 (head, dean, other instructor)', (await Promise.all([head, dean, can].map((u) => call('GET', `/exams/${exam3}/papers`, u.token)))).every((x) => x.status === 403));
  }
  {
    const blank = { ...papers[0], answers: [{ question: 1, answer: '', accepted: ['B'], status: 'BLANK', earned: 0, points: 10 }, { question: 2, answer: 'C', accepted: ['C'], status: 'CANCELLED', earned: 10, points: 10 }, { question: 3, answer: '*', accepted: ['D'], status: 'INVALID', earned: 0, points: 10 }] } as PaperModel;
    const svg = shapesToSvg(paperShapes(blank));
    check('blank stays neutral, cancelled is labelled, several marks are shown as "çoklu"', !/data-q="1" data-l="[A-E]" data-s="(dogru|yanlis)"/.test(svg) && svg.includes('İPTAL') && svg.includes('çoklu'));
  }

  console.log('# papers of scanned forms are drawn on the real scan');
  r = await call('POST', `/courses/${bil301._id}/exams`, ayse.token, { examType: 'QUIZ', evaluationType: 'MULTIPLE_CHOICE', title: 'Taranmış' });
  const examS = r.json.data.exam._id as string;
  const few = sheets.filter((s) => s.booklet === 'A' && !s.printed.includes('*')).slice(0, 3);
  await upload(`/exams/${examS}/files/class-list`, ayse.token, [{ name: 'liste.xlsx', data: await classListSpreadsheet(few) }]);
  const forms = await Promise.all(few.map(async (s, i) => ({ name: `form${i}.jpg`, data: await renderForm(DEFAULT_OMR_LAYOUT, { studentNumber: s.studentNumber, booklet: 'A', answers: s.printed, questions: 10 }, 'jpeg') })));
  await upload(`/exams/${examS}/omr/scans`, ayse.token, forms, 'files');
  await call('POST', `/exams/${examS}/omr/import`, ayse.token);
  await call('POST', `/exams/${examS}/steps/upload/complete`, ayse.token);
  await call('PUT', `/exams/${examS}/answer-key`, ayse.token, { maxScore: 100, questionCount: 10, bookletCount: 1, distributeEvenly: true, allowMultipleAnswers: false, booklets: [{ code: 'A', answerKey: keyA }] });
  r = await call('POST', `/exams/${examS}/steps/matching/complete`, ayse.token);
  check('scanned forms graded (stored in GridFS)', r.status === 200, r.json?.message);
  r = await call('GET', `/exams/${examS}/papers?high=1&middle=1&low=1`, ayse.token);
  check('the paper is the scanned image with marks on it, labelled as such', r.json.data.papers.length === 3 && r.json.data.papers.every((p: Json) => p.source === 'TARAMA' && p.svg.includes('data:image/jpeg;base64,') && p.svg.includes('taranmış formu üzerine')));
  r = await call('GET', `/exams/${examS}/papers?high=1&middle=0&low=0&anonymize=true`, ayse.token);
  check('anonymous view never uses the scan (number and handwriting are on it)', r.json.data.papers[0].source === 'YENIDEN_OLUSTURULDU' && !r.json.data.papers[0].svg.includes('base64'));

  // ================================================================ nested grading
  console.log('# nested weights, bonus and historical integrity');
  const plan = (g1: number, inner: number[], g2 = 100 - g1) => ({
    groups: [
      { label: 'Dönem içi', weight: g1, components: [{ examType: 'MIDTERM', weight: inner[0] }, { examType: 'PROJECT', weight: inner[1] }, { examType: 'QUIZ', weight: inner[2] }] },
      { label: 'Dönem sonu', weight: g2, components: [{ examType: 'FINAL', weight: 100 }] },
    ],
    makeupReplacesFinal: true,
  });
  const course = bil203._id as string;
  const te = async () => (await call('GET', `/courses/${course}/term-evaluation`, ayse.token)).json.data;
  const flat = await te();
  r = await call('PUT', `/courses/${course}/assessment-policy`, ayse.token, plan(40, [70, 20, 5]));
  check('inner weights that do not total 100 are refused with the current total', r.status === 400 && r.json.message.includes('95'), r.json?.message);
  r = await call('PUT', `/courses/${course}/assessment-policy`, ayse.token, plan(40, [70, 20, 10], 50));
  check('group weights that do not total 100 are refused', r.status === 400 && r.json.message.includes('90'), r.json?.message);
  r = await call('PUT', `/courses/${course}/assessment-policy`, ayse.token, { ...plan(40, [70, 20, 10]), groups: [...plan(40, [70, 20, 10]).groups.slice(0, 1), { label: 'Dönem sonu', weight: 60, components: [{ examType: 'PROJECT', weight: 100 }] }] });
  check('one component in two groups is refused', r.status === 400);
  for (const badWeight of ['40', null, -5, Number.NaN]) {
    const p = plan(40, [70, 20, 10]);
    (p.groups[0] as Json).weight = badWeight;
    check(`invalid weight ${JSON.stringify(badWeight)} refused -> 400`, (await call('PUT', `/courses/${course}/assessment-policy`, ayse.token, p)).status === 400);
  }
  r = await call('PUT', `/courses/${course}/assessment-policy`, zeynep.token, plan(40, [70, 20, 10]));
  check('a person who is not responsible for the course cannot change the plan -> 403', r.status === 403);
  // Make every component present: one project (out of 50) and two quizzes (out of 20 and 40).
  const list = flat.preview.results.map((x: Json) => ({ studentNumber: x.studentNumber, fullName: x.fullName }));
  const openExam = async (examType: string, max: number, score: (i: number) => number | null) => {
    const id = (await call('POST', `/courses/${course}/exams`, ayse.token, { examType, evaluationType: 'OPEN_ENDED' })).json.data.exam._id;
    const up = await upload(`/exams/${id}/files/class-list`, ayse.token, [{ name: 'liste.xlsx', data: await classListSpreadsheet(list) }]);
    await call('POST', `/exams/${id}/steps/class-list/complete`, ayse.token);
    await call('PUT', `/exams/${id}/open-questions`, ayse.token, { questions: [{ maxScore: max }], complete: true });
    const entries = up.json.data.exam.studentResults.map((s: Json) => {
      const v = score(list.findIndex((x: Json) => x.studentNumber === s.studentNumber));
      return { studentId: s._id, attended: v !== null, scores: [v] };
    });
    const sc2 = await call('PUT', `/exams/${id}/open-scores`, ayse.token, { entries, complete: true });
    const lo = await call('PUT', `/exams/${id}/learning-outcomes`, ayse.token, { outcomes: [{ code: 'ÖÇ1', description: 'Proje çıktısı', questions: [1] }], complete: true });
    if (lo.status !== 200) throw new Error(JSON.stringify([sc2.json?.message, lo.json?.message]));
    return id as string;
  };
  const project = (i: number) => (i === 1 ? null : 20 + (i % 31));
  const quiz1 = (i: number) => (i * 3) % 21;
  const quiz2 = (i: number) => (i === 2 ? null : (i * 7) % 41);
  await openExam('PROJECT', 50, project);
  await openExam('QUIZ', 20, quiz1);
  await openExam('QUIZ', 40, quiz2);
  r = await call('PUT', `/courses/${course}/assessment-policy`, ayse.token, plan(40, [70, 20, 10]));
  check('nested plan saved: Dönem içi 40 (70/20/10) + Dönem sonu 60', r.status === 200 && r.json.data.policy.groups.length === 2, r.json?.message);
  eq('effective weights derived: 28 + 8 + 4 + 60', r.json.data.policy.components.map((c: Json) => [c.examType, c.weight]), [['MIDTERM', 28], ['PROJECT', 8], ['QUIZ', 4], ['FINAL', 60]]);
  const nested = await te();
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const independent = nested.preview.results.map((x: Json) => {
    const i = list.findIndex((l: Json) => l.studentNumber === x.studentNumber);
    const old = flat.preview.results[i];
    const mid = old.components.find((c: Json) => c.examType === 'MIDTERM').score ?? 0;
    const fin = old.components.find((c: Json) => c.examType === 'FINAL').score ?? 0;
    const prj = ((project(i) ?? 0) / 50) * 100;
    const qz = ((quiz1(i) / 20) * 100 + ((quiz2(i) ?? 0) / 40) * 100) / 2;
    const midtermGroup = mid * 0.7 + prj * 0.2 + r2(qz) * 0.1;
    return [r2(midtermGroup), r2(midtermGroup * 0.4 + fin * 0.6)];
  });
  const gotN = nested.preview.results.map((x: Json) => [x.groups[0].score, x.termScore]);
  check(`nested term scores equal the independent formula for ${gotN.length} students`, gotN.every((g: number[], i: number) => Math.abs(g[0] - independent[i][0]) <= 0.011 && Math.abs(g[1] - independent[i][1]) <= 0.011), { gotN: gotN.slice(0, 3), independent: independent.slice(0, 3) });
  check('contributions add up to the term score', nested.preview.results.every((x: Json) => Math.abs(x.groups.reduce((s: number, g: Json) => s + g.contribution, 0) - x.weightedScore) <= 0.02));

  const target = nested.preview.results.find((x: Json) => x.termScore < 80 && x.termScore > 40);
  r = await call('PUT', `/courses/${course}/term-bonus`, ayse.token, { studentNumber: target.studentNumber, points: 3, reason: 'Derse katkı' });
  check('bonus refused while the plan has no bonus rule -> 400', r.status === 400);
  r = await call('PUT', `/courses/${course}/assessment-policy`, ayse.token, { ...plan(40, [70, 20, 10]), bonusRule: { enabled: true, maxPoints: 5, description: 'Derse katkı' } });
  check('bonus rule with a cap of 5 saved', r.status === 200 && r.json.data.policy.bonusRule.maxPoints === 5);
  r = await call('PUT', `/courses/${course}/term-bonus`, ayse.token, { studentNumber: target.studentNumber, points: 6, reason: 'Derse katkı' });
  check('bonus above the cap refused -> 400', r.status === 400);
  for (const v of [-1, '3', 101]) check(`invalid bonus ${JSON.stringify(v)} refused -> 400`, (await call('PUT', `/courses/${course}/term-bonus`, ayse.token, { studentNumber: target.studentNumber, points: v, reason: 'Derse katkı' })).status === 400);
  r = await call('PUT', `/courses/${course}/term-bonus`, ayse.token, { studentNumber: target.studentNumber, points: 4.5, reason: 'Derse katkı' });
  let row = r.json.data.preview.results.find((x: Json) => x.studentNumber === target.studentNumber);
  check('bonus added after the weighting, weights unchanged', row.bonus === 4.5 && row.weightedScore === target.weightedScore && Math.abs(row.termScore - (target.weightedScore + 4.5)) < 0.011);
  r = await call('PUT', `/courses/${course}/term-bonus`, ayse.token, { studentNumber: target.studentNumber, points: 4.5, reason: 'Yanlışlıkla tekrar' });
  check('saving the same bonus twice does not add it twice -> 400', r.status === 400);
  r = await call('POST', `/courses/${course}/term-evaluation/finalize`, ayse.token, {});
  check('term results finalized', r.status === 200, r.json?.message);
  const frozen = JSON.stringify(r.json.data.finalized.results);
  await call('PUT', `/courses/${course}/assessment-policy`, ayse.token, { ...plan(50, [70, 20, 10]), bonusRule: null });
  await call('PUT', `/courses/${course}/assessment-policy`, ayse.token, { ...plan(50, [70, 20, 10]), bonusRule: { enabled: true, maxPoints: 5 } });
  await call('PUT', `/courses/${course}/term-bonus`, ayse.token, { studentNumber: target.studentNumber, points: 0, reason: 'Bonus kaldırıldı' });
  const after = await te();
  row = after.preview.results.find((x: Json) => x.studentNumber === target.studentNumber);
  check('a later plan or bonus change never alters finalized results; the difference is reported', JSON.stringify(after.finalized.results) === frozen && after.stale === true && row.termScore !== JSON.parse(frozen).find((x: Json) => x.studentNumber === target.studentNumber).termScore);
  check('every plan version is kept', (await call('GET', `/courses/${course}/assessment-policy`, ayse.token)).json.data.history.length === 4);
  r = await call('POST', '/admin/assessment-policies', dean.token, { effectiveTermId: null, ...plan(40, [100, 0, 0]), groups: [{ label: 'Dönem içi', weight: 40, components: [{ examType: 'MIDTERM', weight: 100 }] }, { label: 'Dönem sonu', weight: 60, components: [{ examType: 'FINAL', weight: 100 }] }], passingScore: 50, minFinalScore: 50, letterGrades: after.preview.policy.letterGrades, cancelPolicy: 'TAM_PUAN', bonusRule: { enabled: true, maxPoints: 3 } });
  check('Dekanlık saves a nested faculty rule', r.status === 201, r.json?.message);
  r = await call('PUT', `/courses/${bil301._id}/assessment-policy`, ayse.token, { ...plan(40, [70, 20, 10]), bonusRule: { enabled: true, maxPoints: 10 } });
  check('course bonus cap cannot exceed the faculty cap -> 400', r.status === 400 && r.json.message.includes('3'), r.json?.message);
  const makPolicy = (await call('GET', '/admin/assessment-policies', dean2.token)).json.data.policies;
  check('the faculty rule is not visible to another faculty', makPolicy.every((p: Json) => p.faculty === null), makPolicy.map((p: Json) => p.faculty));

  // ================================================================ optical template
  console.log('# optical form template: drawing, checks, versions');
  const fields = { studentNumber: { startIndex: 1, endIndex: 9 }, studentName: { startIndex: 10, endIndex: 29 }, bookletType: { startIndex: 30, endIndex: 30 }, examType: { startIndex: 31, endIndex: 32 }, answers: { startIndex: 33, endIndex: 72 } };
  r = await call('POST', '/admin/optical-templates/illustration', dean.token, { name: 'Deneme', fields, form: { optionCount: 4, bookletCount: 3 } });
  const svg = r.json.data.svg as string;
  const countBubbles = (f: string) => [...svg.matchAll(new RegExp(`<circle data-f="${f}"`, 'g'))].length;
  eq('drawing follows the columns: 9×10 number, 20×29 name, 3 booklets, 2×10 exam code, 40×4 answers', ['studentNumber', 'studentName', 'bookletType', 'examType', 'answers'].map(countBubbles), [90, 580, 3, 20, 160]);
  check('valid layout: no errors; drawing says it is not a scan', r.json.data.errors.length === 0 && svg.includes('taranmış form değildir'));
  r = await call('POST', '/admin/optical-templates/illustration', dean.token, { name: 'Deneme', fields: { ...fields, bookletType: { startIndex: 29, endIndex: 30 } }, form: { optionCount: 4, bookletCount: 3 } });
  check('overlap reported with the columns, still drawn', r.json.data.errors.some((e: string) => e.includes('çakışıyor') && e.includes('29')) && r.json.data.svg.length > 1000, r.json.data.errors);
  r = await call('POST', '/admin/optical-templates', dean.token, { name: 'Çakışan', encoding: 'windows-1254', fields: { ...fields, bookletType: { startIndex: 29, endIndex: 30 } }, answerKeyRule: { enabled: true, studentNumberPattern: '^0+$' } });
  check('an overlapping template cannot be saved -> 400', r.status === 400);
  r = await call('POST', '/admin/optical-templates', dean.token, { name: 'Önizlemeli şablon', encoding: 'windows-1254', fields, answerKeyRule: { enabled: true, studentNumberPattern: '^0+$' }, form: { optionCount: 4, bookletCount: 3 } });
  const tpl = r.json.data.template;
  r = await call('PUT', `/admin/optical-templates/${tpl._id}`, dean.token, { name: 'Önizlemeli şablon', encoding: 'windows-1254', fields: { ...fields, answers: { startIndex: 33, endIndex: 82 } }, answerKeyRule: { enabled: true, studentNumberPattern: '^0+$' }, form: { optionCount: 5, bookletCount: 3 } });
  check('changed layout becomes version 2', r.json.data.template.currentVersion === 2);
  const v1 = (await call('GET', `/admin/optical-templates/${tpl._id}/form?format=svg&version=1`, dean.token)).json.data;
  const v2 = (await call('GET', `/admin/optical-templates/${tpl._id}/form?format=svg`, dean.token)).json.data;
  check('old version keeps its drawing (40 questions), new one has 50', v1.counts.questions === 40 && v2.counts.questions === 50);
  const formPdf = await binary(`/admin/optical-templates/${tpl._id}/form`, dean.token);
  check('printable PDF of the form', formPdf.status === 200 && formPdf.buf.subarray(0, 4).toString() === '%PDF' && (await pdfText(formPdf.buf)).text.includes('CEVAPLAR'));
  check('cross-faculty: template invisible and not editable for another dean', (await call('GET', '/admin/optical-templates', dean2.token)).json.data.templates.every((t: Json) => t._id !== tpl._id) && (await call('PUT', `/admin/optical-templates/${tpl._id}`, dean2.token, { name: 'Önizlemeli şablon', encoding: 'utf-8', fields, answerKeyRule: { enabled: false, studentNumberPattern: '^0+$' } })).status === 403 && (await call('GET', `/admin/optical-templates/${tpl._id}/form`, dean2.token)).status === 404);

  // ================================================================ Technology Faculty optical form
  console.log('# Teknoloji Fakültesi Optik Formu: Dekanlık hazır şablonu, A4 form, görüntüden okuma');
  {
    const before = (await call('GET', '/admin/optical-templates', dean.token)).json.data.templates as Json[];
    check('teacher, head and Bilgi İşlem cannot add the official form -> 403', (await Promise.all([ayse, head, it].map((u) => call('POST', '/admin/optical-templates/presets/teknoloji-fakultesi', u.token, { isDefault: true })))).every((x) => x.status === 403));
    r = await call('POST', '/admin/optical-templates/presets/teknoloji-fakultesi', dean.token, { isDefault: true });
    const tf = r.json.data?.template;
    const tfv = tf?.versions?.[0];
    check('Dekanlık adds "Teknoloji Fakültesi Optik Formu" as version 1, default, active', r.status === 201 && tf.name === 'Teknoloji Fakültesi Optik Formu' && tf.currentVersion === 1 && tf.isDefault === true && tf.isActive === true, r.json);
    check('reader layout: number 1–10, name 11–35, booklet 36, exam code 37–38, answers 39–138', JSON.stringify(tfv.fields) === JSON.stringify({ studentNumber: { startIndex: 1, endIndex: 10 }, studentName: { startIndex: 11, endIndex: 35 }, bookletType: { startIndex: 36, endIndex: 36 }, examType: { startIndex: 37, endIndex: 38 }, answers: { startIndex: 39, endIndex: 138 } }), tfv.fields);
    const tl = tfv.omrLayout as typeof DEFAULT_OMR_LAYOUT;
    check('version carries its scannable A4 form: 10 digits, A–D, 2-digit exam code, name box, 100 questions, A–E, header', tl && tl.studentNumber.digits === 10 && tl.booklet?.codes.join('') === 'ABCD' && tl.examCode?.digits === 2 && !!tl.nameBox && tl.answers.questions === 100 && tl.answers.options.join('') === 'ABCDE' && tl.title === 'Selçuk Üniversitesi Teknoloji Fakültesi' && !!tl.subtitle, tl);
    check('same official form cannot be added twice -> 409', (await call('POST', '/admin/optical-templates/presets/teknoloji-fakultesi', dean.token, {})).status === 409);
    const after = (await call('GET', '/admin/optical-templates', dean.token)).json.data.templates as Json[];
    check('existing templates keep every version; only the default flag moved to the new form', before.every((b) => { const a = after.find((x) => x._id === b._id); return a && JSON.stringify(a.versions) === JSON.stringify(b.versions) && a.currentVersion === b.currentVersion && a.isActive === b.isActive && a.isDefault === false; }));
    const png = await binary(`/admin/optical-templates/${tf._id}/scan-form?format=png`, dean.token);
    check('A4 preview image of the scannable form (1240×1754 = A4 at 150 dpi)', png.status === 200 && png.type === 'image/png' && png.buf.readUInt32BE(16) === 1240 && png.buf.readUInt32BE(20) === 1754);
    const a4 = await binary(`/admin/optical-templates/${tf._id}/scan-form`, dean.token);
    check('print-ready A4 PDF of the form', a4.status === 200 && a4.buf.subarray(0, 4).toString() === '%PDF' && /\/MediaBox \[0 0 595\.28 841\.89\]/.test(a4.buf.toString('latin1')));
    const svgForm = formSvg(tl, { title: 'x' });
    check('printed form shows corner marks, orientation bar, name box, exam code and the faculty header', (svgForm.match(/width="40" height="40" fill="#000"/g) ?? []).length === 4 && svgForm.includes('width="120" height="28"') && svgForm.includes('ADI SOYADI') && svgForm.includes('İMZA') && svgForm.includes('SINAV KODU') && svgForm.includes('TEKNOLOJİ FAKÜLTESİ'));
    check('teacher, head and another dean cannot open the Dekanlık preview -> 403', (await Promise.all([ayse, head].map((u) => binary(`/admin/optical-templates/${tf._id}/scan-form?format=png`, u.token)))).every((x) => x.status === 403) && (await binary(`/admin/optical-templates/${tf._id}/scan-form?format=png`, dean2.token)).status === 404);
    r = await call('GET', '/org/optical-templates', ayse.token);
    check('instructor sees the official form among the usable templates', r.status === 200 && r.json.data.templates.some((t: Json) => t._id === tf._id && t.isDefault));
    r = await call('POST', `/courses/${bil301._id}/exams`, ayse.token, { examType: 'QUIZ', evaluationType: 'MULTIPLE_CHOICE', title: 'Teknoloji formu' });
    const examT = r.json.data.exam._id as string;
    r = await call('GET', `/exams/${examT}/omr/scans`, ayse.token);
    check('exam uses the faculty default form for scanning (name, version, fields)', r.json.data.form?.name === 'Teknoloji Fakültesi Optik Formu' && r.json.data.form.version === 1 && r.json.data.form.source === 'VARSAYILAN' && r.json.data.form.examCodeDigits === 2 && r.json.data.form.nameBox === true, r.json.data.form);
    const blankPdf = await binary(`/exams/${examT}/omr/form`, ayse.token);
    const blankPng = await binary(`/exams/${examT}/omr/form?format=png`, ayse.token);
    check('instructor downloads the blank exam form in this template (A4 PDF and PNG)', blankPdf.status === 200 && blankPdf.buf.subarray(0, 4).toString() === '%PDF' && blankPng.status === 200 && blankPng.buf.readUInt32BE(16) === 1240);
    const fill3 = sheets.filter((x) => x.booklet === 'A' && !x.printed.includes('*')).slice(0, 3);
    await upload(`/exams/${examT}/files/class-list`, ayse.token, [{ name: 'liste.xlsx', data: await classListSpreadsheet(fill3) }]);
    const tfForms = await Promise.all(fill3.map(async (x, i) => ({ name: `tf${i}.jpg`, data: await renderForm(tl, { studentNumber: x.studentNumber, booklet: 'A', examCode: `0${i + 1}`, answers: x.printed, questions: 10 }, 'jpeg') })));
    r = await upload(`/exams/${examT}/omr/scans`, ayse.token, tfForms, 'files');
    const read = (r.json.data?.scans ?? []) as Json[];
    check('filled Technology Faculty forms are read from the image: number, booklet, exam code and all answers', read.length === 3 && read.every((x, i) => x.studentNumber === fill3[i].studentNumber.padEnd(10, ' ').trim() && x.bookletType === 'A' && x.examCode === `0${i + 1}` && x.examCodeStatus === 'OKUNDU' && x.answers.slice(0, 10).join('') === fill3[i].printed.slice(0, 10).join('')), read.map((x) => [x.studentNumber, x.bookletType, x.examCode, x.answers?.slice(0, 10).join('')]));
    check('each reading records the template and version it was read with', read.every((x) => x.form?.name === 'Teknoloji Fakültesi Optik Formu' && x.form.version === 1));
    r = await call('POST', `/exams/${examT}/omr/import`, ayse.token);
    check('readings enter the normal grading pipeline (import)', r.status === 200, r.json?.message);
  }

  // ================================================================ report submission
  console.log('# report to the department head: draft, sent, revision');
  const body = { type: 'SINAV_DEGERLENDIRME', examId: exam3, papers: { high: 2, middle: 1, low: 2 } };
  r = await call('POST', '/reports/submissions/draft', ayse.token, { ...body, note: 'Henüz kontrol ediyorum' });
  check('draft saved', r.status === 200 && r.json.data.submission.status === 'TASLAK', r.json?.message);
  const sid = r.json.data.submission._id;
  r = await call('GET', '/reports/submissions', head.token);
  check('department head does not see drafts', r.status === 200 && r.json.data.items.length === 0);
  for (const [n, p] of [['detail', `/reports/submissions/${sid}`], ['content', `/reports/submissions/${sid}/report`]] as const) check(`draft ${n} refused to the head -> 403`, (await call('GET', p, head.token)).status === 403);
  check('live reports refused to head and Dekanlık -> 403', (await Promise.all([head, dean].flatMap((u) => [`type=SINAV_DEGERLENDIRME&examId=${exam3}`, `type=DONEM_DEGERLENDIRME&courseId=${bil301._id}`, `type=MUDEK&courseId=${bil301._id}`].map((q) => call('GET', `/reports/model?${q}`, u.token))))).every((x) => x.status === 403));
  r = await call('GET', `/reports/model?type=BOLUM&departmentId=${BM._id}&termId=${guz._id}`, head.token);
  const depRow = () => r.json.data.report.sections[0].table.rows.find((x: Json) => x[0] === 'BIL203');
  check('department overview shows no result of an unsubmitted course', depRow()[4] === 'Gönderilmedi' && depRow()[7] === null, depRow());
  r = await call('POST', '/reports/submissions', zeynep.token, body);
  check('assistant cannot send the report -> 403', r.status === 403);
  r = await call('POST', '/reports/submissions', can.token, body);
  check('unassigned instructor cannot send it -> 403', r.status === 403);
  r = await call('POST', '/reports/submissions', ayse.token, { ...body, includeIdentities: false });
  check('responsible instructor sends version 1', r.status === 201 && r.json.data.submission.status === 'GONDERILDI' && r.json.data.submission.currentVersion === 1, r.json?.message);
  r = await call('GET', '/reports/submissions', head.token);
  check('now the head sees it, without draft data', r.json.data.items.length === 1 && r.json.data.items[0]._id === sid && r.json.data.items[0].draft === undefined);
  check('other department head, dean and other instructors still do not', (await call('GET', `/reports/submissions/${sid}/report`, eemHead.token)).status === 403 && (await call('GET', `/reports/submissions/${sid}/report`, dean.token)).status === 403 && (await call('GET', `/reports/submissions/${sid}/report`, can.token)).status === 403);
  r = await call('GET', `/reports/submissions/${sid}/report`, head.token);
  const sent = r.json.data.report;
  const sentText = JSON.stringify(sent);
  check('content: participation, distributions, questions, outcomes, records, papers', ['Katılım ve Başarı Özeti', 'Harf Notu Dağılımı (sınav puanına göre)', 'Soru Bazlı Analiz', 'Öğrenme Çıktısı Başarısı', 'Onay ve Kayıt Bilgileri', 'Temsili Sınav Kâğıtları'].every((h) => sent.sections.some((s: Json) => s.heading === h)), sent.sections.map((s: Json) => s.heading));
  check('sent anonymously by default: no student name or number', students.every((s) => !sentText.includes(s.studentNumber) && !sentText.includes(s.fullName)));
  check('representative papers included (2 + 1 + 2)', sent.sections.find((s: Json) => s.papers).papers.length === 5);
  const values: Record<string, string> = {};
  for (const f of ['pdf', 'docx', 'xlsx'] as const) {
    const d = await binary(`/reports/submissions/${sid}/report?format=${f}`, head.token);
    if (f === 'pdf') values.pdf = (await pdfText(d.buf)).text;
    if (f === 'docx') values.docx = (await (await JSZip.loadAsync(d.buf)).file('word/document.xml')!.async('string')).replace(/<[^>]+>/g, '|');
    if (f === 'xlsx') {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(d.buf as never);
      const cells: string[] = [];
      wb.eachSheet((ws) => ws.eachRow((x) => x.eachCell((c) => cells.push(String(c.value)))));
      values.xlsx = cells.join('|');
      check('XLSX contains the coloured answer sheet', !!wb.getWorksheet('Sınav Kâğıtları'));
    }
  }
  const mean = sent.sections[0].kv.find((x: Json) => x[0] === 'Ortalama')[1] as number;
  const tr = mean.toLocaleString('tr-TR', { maximumFractionDigits: 2 });
  check('mean identical in PDF, DOCX, XLSX and web', mean === a.classLevel.mean && values.pdf.includes(tr) && values.docx.includes(tr) && values.xlsx.includes(String(mean)), { mean, tr });
  r = await call('POST', `/reports/submissions/${sid}/revision`, head.token, { reason: 'x' });
  check('revision needs a real reason -> 400', r.status === 400);
  r = await call('POST', `/reports/submissions/${sid}/revision`, ayse.token, { reason: 'Kendi raporuma revizyon' });
  check('only the head may request a revision -> 403', r.status === 403);
  r = await call('POST', `/reports/submissions/${sid}/revision`, head.token, { reason: 'Zor sorular için açıklama ekleyin.' });
  check('head requests a revision with a reason', r.status === 200 && r.json.data.submission.status === 'REVIZYON_ISTENDI');
  r = await call('GET', `/reports/submissions?courseId=${bil301._id}`, ayse.token);
  check('the instructor sees the reason', r.json.data.items[0].revision.reason.includes('Zor sorular'));
  const someone = exam.studentResults.find((s: Json) => s.attended && s.finalScore >= 20);
  await call('PUT', `/exams/${exam3}/results/${someone._id}/score`, ayse.token, { newValue: 0, reason: 'Kâğıt yeniden incelendi' });
  r = await call('POST', '/reports/submissions', ayse.token, { ...body, includeIdentities: true, note: 'Açıklamalar eklendi' });
  check('corrected report sent as version 2 (with identities, chosen explicitly)', r.json.data.submission.currentVersion === 2 && r.json.data.submission.status === 'GONDERILDI');
  const one = (await call('GET', `/reports/submissions/${sid}/report?version=1`, head.token)).json.data.report;
  const two = (await call('GET', `/reports/submissions/${sid}/report`, head.token)).json.data.report;
  check('version 1 is frozen; version 2 shows the new values', JSON.stringify(one.sections[0]) === JSON.stringify(sent.sections[0]) && JSON.stringify(two.sections[0]) !== JSON.stringify(sent.sections[0]) && JSON.stringify(two).includes(students[0].studentNumber.slice(0, 6)));
  r = await call('POST', '/reports/submissions', ayse.token, body);
  check('sending again without an explanation refused -> 400', r.status === 400);
  r = await call('POST', '/reports/submissions', ayse.token, { type: 'DONEM_DEGERLENDIRME', courseId: bil301._id });
  check('term report with a missing final exam refused -> 400', r.status === 400 && /hazır değil|tamamlanmış sınav yok/.test(r.json.message), r.json?.message);
  r = await call('POST', '/reports/submissions', ayse.token, { type: 'DONEM_DEGERLENDIRME', courseId: course });
  check('finalized term report sent', r.status === 201, r.json?.message);
  r = await call('GET', `/reports/model?type=BOLUM&departmentId=${BM._id}&termId=${guz._id}`, head.token);
  check('department overview now contains the submitted course only', depRow()[7] !== null && depRow()[6] === list.length && r.json.data.report.sections[0].table.rows.filter((x: Json) => x[7] !== null).length === 1, depRow());
  r = await call('GET', `/reports/model?type=FAKULTE`, dean.token);
  check('faculty report: department totals of submitted reports', r.status === 200 && r.json.data.report.sections[0].table.rows.find((x: Json) => x[0] === 'BM')[4] === 1 && !JSON.stringify(r.json).includes('BIL203'));

  // ================================================================ assistant
  console.log('# assistant: same exam work, only in the assigned course, revoked at once');
  r = await call('POST', `/courses/${bil301._id}/exams`, zeynep.token, { examType: 'HOMEWORK', evaluationType: 'OPEN_ENDED' });
  check('assistant creates an exam', r.status === 201);
  r = await call('PUT', `/exams/${exam3}/results/${someone._id}/score`, zeynep.token, { newValue: 10, reason: 'Asistan düzeltmesi' });
  check('assistant corrects a grade in the assigned course', r.status === 200);
  check('assistant cannot open another course of the same instructor -> 403', (await call('GET', `/courses/${bil203._id}`, zeynep.token)).status === 403);
  check('assistant cannot appoint assistants -> 403', (await call('POST', `/courses/${bil301._id}/assistants`, zeynep.token, { userId: can.user._id })).status === 403);
  check('assistant cannot raise the own role -> 403', (await call('PATCH', `/admin/users/${zeynep.user._id}/role`, zeynep.token, { role: 'DEKANLIK' })).status === 403);
  const logsOf = async (token: string, q = '') => (await call('GET', `/audit/logs${q}`, token)).json.data;
  let log = await logsOf(ayse.token, '?q=Zeynep');
  check('the instructor sees the assistant’s actions under the assistant’s name', log.logs.some((l: Json) => l.action === 'GRADE_CHANGED' && l.actorName === 'Zeynep Arslan' && l.reason === 'Asistan düzeltmesi'));
  await call('DELETE', `/courses/${bil301._id}/assistants/${zeynep.user._id}`, ayse.token, { reason: 'Görev bitti' });
  const gone = await Promise.all([`/courses/${bil301._id}`, `/exams/${exam3}`, `/exams/${exam3}/papers`, `/reports/submissions/${sid}`].map((u) => call('GET', u, zeynep.token)));
  check('revoked assistant loses everything with the same session', gone.every((x) => x.status === 403), gone.map((x) => x.status));

  // ================================================================ audit trail
  console.log('# audit trail: sessions, scopes, filters, export');
  await call('POST', '/auth/login', undefined, { email: 'ayse.yilmaz@selcuk.edu.tr', password: 'YanlisSifre1' });
  await call('POST', '/auth/login', undefined, { email: 'olmayan.kisi@selcuk.edu.tr', password: 'YanlisSifre1' });
  log = await logsOf(dean.token, '?category=OTURUM');
  const actions = new Set(log.logs.map((l: Json) => l.action));
  check('login, failed login, logout and password change recorded', ['LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED'].every((x) => actions.has(x)), [...actions]);
  const failed = log.logs.find((l: Json) => l.action === 'LOGIN_FAILED' && l.actorName === 'Ayşe Yılmaz');
  check('failed login carries the person, the result and the time', failed?.result === 'BASARISIZ' && !!failed.createdAt);
  const everything = JSON.stringify(await Promise.all([1, 2, 3, 4].map((p) => logsOf(dean.token, `?page=${p}`))));
  check('no password, token or full unknown address in the records', !/YanlisSifre1|Yardimci2026|Bearer|eyJ|olmayan\.kisi/.test(everything) && temps.every((t) => !everything.includes(t)));
  check('Dekanlık sees only its own faculty', !everything.includes('Derya Dekan') && !everything.includes('MAK'));
  const d2 = JSON.stringify(await logsOf(dean2.token));
  check('second dean sees only the second faculty', d2.includes('Derya Dekan') && !d2.includes('Ayşe Yılmaz') && !d2.includes('BIL301'));
  log = await logsOf(head.token);
  check('head: own department only', log.view === 'BOLUM' && log.logs.every((l: Json) => l.department === BM._id));
  const grade = (await logsOf(head.token, '?category=NOT')).logs;
  check('head sees that a grade changed, but neither the student nor the score', grade.length > 0 && grade.every((l: Json) => l.detailHidden && l.before === undefined && l.reason === undefined) && students.every((s) => !JSON.stringify(grade).includes(s.studentNumber)));
  log = await logsOf(head.token, '?view=ders');
  check('in the teaching view the head sees the own courses', log.view === 'DERS' && log.logs.every((l: Json) => l.actor === head.user._id || l.courseCode !== 'BIL301'));
  log = await logsOf(can.token);
  check('instructor: nothing of foreign courses', log.logs.every((l: Json) => l.actor === can.user._id || l.courseCode === 'EEM201'));
  log = await logsOf(zeynep.token);
  check('assistant: own actions only', log.view === 'KENDI' && log.logs.length > 0 && log.logs.every((l: Json) => l.actor === zeynep.user._id));
  log = await logsOf(it.token);
  check('Bilgi İşlem: accounts and sessions, no academic records', log.logs.every((l: Json) => !/GRADE|EXAM|ANSWER|REPORT|AI_/.test(l.action)));
  const before = { createdAt: (await logsOf(ayse.token, '?action=GRADE_CHANGED')).logs.find((l: Json) => l.before) };
  check('before and after values stored for the course team', before.createdAt?.before?.finalScore !== undefined && before.createdAt?.after?.finalScore !== undefined);
  const today = new Date().toISOString().slice(0, 10);
  check('date, result and text filters work', (await logsOf(dean.token, '?from=2020-01-01&to=2020-12-31')).total === 0 && (await logsOf(dean.token, `?from=${today}&result=BASARISIZ`)).logs.every((l: Json) => l.result === 'BASARISIZ') && (await logsOf(dean.token, '?q=Ba%C5%9Far%C4%B1s%C4%B1z')).total > 0);
  check('invalid filter refused -> 400', (await call('GET', '/audit/logs?from=dun', dean.token)).status === 400);
  const csv = await binary('/audit/export?format=csv&category=OTURUM', dean.token);
  const xlsx = await binary('/audit/export?format=xlsx', head.token);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsx.buf as never);
  check('CSV (UTF-8, Turkish) and XLSX downloads', csv.status === 200 && csv.buf.subarray(0, 3).toString('hex') === 'efbbbf' && csv.buf.toString('utf8').includes('Başarısız giriş denemesi') && wb.worksheets[0].rowCount > 5);
  check('the export itself is recorded', (await logsOf(dean.token, '?action=AUDIT_EXPORTED')).total >= 1);
  const recorded = new Set((await Promise.all([1, 2, 3, 4, 5, 6].map((p) => logsOf(ayse.token, `?page=${p}`)))).flatMap((x: Json) => x.logs.map((l: Json) => l.action)));
  check('exam, file, key, mapping, booklet, grade, bonus, plan and report events are all recorded', ['EXAM_CREATED', 'EXAM_FILE_UPLOADED', 'ANSWER_KEY_SAVED', 'CANONICAL_MAP_SAVED', 'BOOKLETS_GENERATED', 'MATCHING_SAVED', 'EXAM_COMPLETED', 'GRADE_CHANGED', 'TERM_BONUS_SAVED', 'POLICY_SAVED', 'TERM_EVALUATION_FINALIZED', 'REPORT_SUBMITTED', 'REPORT_VIEWED', 'REPORT_REVISION_REQUESTED', 'REPORT_DOWNLOADED', 'ASSISTANT_REVOKED'].every((x) => recorded.has(x)), [...recorded]);

  // ================================================================ production setup
  console.log('# first installation on an empty database');
  await dropDatabase(PROD_DB);
  const run = (db: string) => spawnSync(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), 'src/scripts/setupProduction.ts', path.join(ROOT, '../docs/kurulum-ornegi.json')], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, MONGODB_URI: `mongodb://127.0.0.1:27017/${db}`, AI_API_KEY: '', GEMINI_API_KEY: '' } });
  const first = run(PROD_DB);
  const handover = path.join(ROOT, `../ILK-GIRIS-BILGILERI-${PROD_DB}.txt`);
  const conn = await mongoose.createConnection(`mongodb://127.0.0.1:27017/${PROD_DB}`).asPromise();
  const count = async (n: string) => conn.db!.collection(n).countDocuments();
  const users = await conn.db!.collection('users').find().toArray();
  check('creates accounts, faculty and term but no course, exam or student', first.status === 0 && users.length === 3 && (await count('courses')) === 0 && (await count('exams')) === 0 && (await count('faculties')) === 1 && (await count('academicterms')) === 1, first.stderr);
  const file = fs.existsSync(handover) ? fs.readFileSync(handover, 'utf8') : '';
  const passwords = [...file.matchAll(/@\S+\s+(\S{14})/g)].map((x) => x[1]);
  check('three different random passwords, only hashes stored, change forced', new Set(passwords).size === 3 && users.every((u) => u.mustChangePassword === true && /^\$2[aby]\$/.test(u.passwordHash)) && passwords.every((p) => !JSON.stringify(users).includes(p)));
  check('passwords are not printed to the console', passwords.every((p) => !first.stdout.includes(p)));
  check('refuses a non-empty database', run(PROD_DB).status !== 0 && (await conn.db!.collection('users').countDocuments()) === 3);
  check('refuses the protected databases by name', ['sds', 'sds_dev', 'sds_demo', 'sds_ai_demo'].every((n) => {
    const x = run(n);
    return x.status !== 0 && x.stderr.includes('kurulum yapılmaz');
  }));
  await conn.close();
  fs.rmSync(handover, { force: true });
}

main()
  .catch((e) => {
    fail++;
    failures.push(`aborted: ${e instanceof Error ? e.message : e}`);
    console.error(e);
  })
  .finally(async () => {
    await cleanup();
    console.log(`\n${pass} passed, ${fail} failed`);
    if (failures.length) console.log(failures.map((f) => `  - ${f}`).join('\n'));
    process.exit(fail ? 1 : 0);
  });
