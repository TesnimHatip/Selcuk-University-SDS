/**
 * Final QA regression test for the corrections made before submission.
 *
 * Self-contained and disposable: seeds the SYNTHETIC database "sds_final_qa_test",
 * starts a backend on :5007 with its own temporary upload directory, runs the
 * checks, then stops the backend, drops "sds_final_qa_test" and removes the upload
 * directory. It never touches "sds", "sds_dev" or "sds_demo" and makes no network
 * request outside localhost (the live Bologna site is NOT contacted here).
 *
 *   npx tsx scripts/final-qa-test.ts      (npm run test:final-qa)
 *
 * Covers: strict numeric validation (UI-independent, API and imports), A/B booklet
 * mapping and partial analysis ("Kısmi Analiz", coverage, no fake 0 %), grades
 * unchanged by mapping, mapping change reason/audit, optical template versioning,
 * absent labels, instructor eligibility (no non-teaching dean), assistant undo
 * security, question bank validation/editing/completed-exam protection, preliminary
 * term evaluation, continuous-improvement justification, report rendering and
 * authorization bypass attempts.
 */
import { execSync, spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import ExcelJS from 'exceljs';
import mongoose from 'mongoose';
import { DEFAULT_OPTICAL_FORM } from '../src/models/SystemSettings';
import { buildSpreadsheet, classListSpreadsheet, encodeOpticalFile, formatOpticalLine, generateAnswerKeys, generateStudents, simulateSheets } from '../src/scripts/sampleData';
import { parseProjectScores } from '../src/services/files/spreadsheetParser';
import { parseStrictDecimal } from '../src/utils/number';

const DB_NAME = 'sds_final_qa_test';
const DB = `mongodb://127.0.0.1:27017/${DB_NAME}`;
const PORT = 5007;
const BASE = `http://localhost:${PORT}/api`;
const ROOT = path.resolve(__dirname, '..');
const UPLOADS = fs.mkdtempSync(path.join(os.tmpdir(), 'sds-final-qa-'));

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
  return { status: res.status, json: await res.json().catch(() => null) };
}
async function upload(url: string, token: string, name: string, data: Buffer) {
  const form = new FormData();
  form.append('file', new Blob([data]), name);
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

let backend: ChildProcess | null = null;
async function startBackend() {
  backend = spawn(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), 'src/server.ts'], {
    cwd: ROOT,
    // AI is explicitly disabled: no live model is called by this test.
    env: { ...process.env, MONGODB_URI: DB, PORT: String(PORT), UPLOAD_DIR: UPLOADS, NODE_ENV: 'test', AI_ENABLED: 'false', AI_API_KEY: '', BOLOGNA_WEB_ENABLED: 'true' },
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

async function cleanup() {
  if (backend && backend.exitCode === null) {
    backend.kill();
    await new Promise((r) => setTimeout(r, 800));
  }
  try {
    const conn = await mongoose.createConnection(DB).asPromise();
    if (conn.db!.databaseName !== DB_NAME) throw new Error('unexpected database');
    await conn.dropDatabase();
    await conn.close();
    console.log(`# cleanup: ${DB_NAME} dropped`);
  } catch (e) {
    console.log('# cleanup: could not drop test DB', e instanceof Error ? e.message : e);
  }
  fs.rmSync(UPLOADS, { recursive: true, force: true });
}

async function main() {
  console.log(`# setup: synthetic DB ${DB_NAME}, backend :${PORT}, uploads ${UPLOADS}`);
  execSync('npx tsx src/scripts/seed.ts --force', { cwd: ROOT, env: { ...process.env, MONGODB_URI: DB }, stdio: 'ignore' });
  await startBackend();

  const dean = await login('admin@selcuk.edu.tr', 'Admin2026!');
  const head = await login('mehmet.kaya@selcuk.edu.tr', 'Ogretim2026!');
  const ayse = await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!');
  const zeynep = await login('zeynep.arslan@selcuk.edu.tr', 'Yardimci2026!');
  const courses = (await call('GET', '/courses?scope=all', ayse.token)).json.data.courses as Json[];
  const bil301 = courses.find((c) => c.courseCode === 'BIL301' && c.academicYear === '2026-2027');
  const bil203 = courses.find((c) => c.courseCode === 'BIL203');

  // ================================================================ 1. strict numbers (shared parser)
  console.log('# 1. strict numeric parsing');
  check('"jjjjjj" rejected by the strict parser', parseStrictDecimal('jjjjjj') === undefined);
  check('"4" accepted as 4', parseStrictDecimal('4') === 4);
  check('decimals accepted with dot and Turkish comma ("2.5", "2,5")', parseStrictDecimal('2.5') === 2.5 && parseStrictDecimal('2,5') === 2.5);
  check('"NaN", "Infinity", "1e3", "12abc", "4 5" rejected', ['NaN', 'Infinity', '1e3', '12abc', '4 5'].every((s) => parseStrictDecimal(s) === undefined));
  check('empty value is "missing" (null), not 0', parseStrictDecimal('') === null && parseStrictDecimal('   ') === null);

  // ================================================================ 2. API cannot be bypassed
  console.log('# 2. backend validation (direct API calls, frontend bypassed)');
  let r = await call('POST', '/question-bank', ayse.token, { courseId: bil301._id, type: 'ACIK_UCLU', text: 'Yığın nedir?', options: [], answer: [], points: 'jjjjjj', outcomeCodes: [], visibility: 'KISISEL' });
  check('bank item with points "jjjjjj" -> 400 with Turkish message', r.status === 400 && /sayısal/.test(JSON.stringify(r.json)), r.json);
  r = await call('POST', '/question-bank', ayse.token, { courseId: bil301._id, type: 'ACIK_UCLU', text: 'Yığın nedir?', options: [], answer: [], points: null, outcomeCodes: [], visibility: 'KISISEL' });
  check('bank item with points null (what NaN becomes in JSON) -> 400 "Puan zorunludur"', r.status === 400 && /Puan zorunludur/.test(JSON.stringify(r.json)), r.json);
  r = await call('POST', '/question-bank', ayse.token, { courseId: bil301._id, type: 'ACIK_UCLU', text: 'Yığın nedir?', options: [], answer: [], points: 4, outcomeCodes: [], visibility: 'KISISEL' });
  check('bank item with points 4 accepted (open-ended, no rubric required)', r.status === 201 && r.json.data.item.points === 4, r.json);
  const bankId = r.json?.data?.item?._id as string;
  r = await call('PUT', `/question-bank/${bankId}`, ayse.token, { points: 2.5, text: 'Yığın (stack) nedir?' });
  check('bank item edited: decimal points 2.5 and new text stored', r.status === 200 && r.json.data.item.points === 2.5 && r.json.data.item.text === 'Yığın (stack) nedir?', r.json);
  r = await call('PUT', `/question-bank/${bankId}`, ayse.token, { points: 'abc' });
  check('bank edit with non-numeric points -> 400', r.status === 400);
  r = await call('PUT', `/question-bank/${bankId}`, ayse.token, { points: -3 });
  check('bank edit with negative points -> 400', r.status === 400);
  r = await call('PUT', `/department/${(await call('GET', '/org/departments', head.token)).json.data.departments[0]._id}/offerings/${bil301._id}/assessment-policy`, head.token, { components: [{ examType: 'MIDTERM', weight: 150 }, { examType: 'FINAL', weight: -50 }], makeupReplacesFinal: true });
  check('assessment weights outside 0–100 rejected -> 400', r.status === 400, r.json);
  r = await call('PUT', '/admin/settings', dean.token, { analysis: { outcomeThreshold: 'yüzde elli', minStudentsForOutcome: 5, minStudentsForDiscrimination: 20 } });
  check('non-numeric percentage threshold rejected -> 400', r.status === 400);
  r = await call('POST', '/improvements', ayse.token, { courseId: bil301._id, issue: 'Başarı düşük kaldı.', evidence: { text: 'İstatistik', value: 'jjj' }, plannedAction: 'Ek uygulama yapılacak.', responsible: 'Ayşe Yılmaz' });
  check('improvement evidence value "jjj" rejected -> 400', r.status === 400);

  // Imports: project scores spreadsheet with a non-numeric score is reported, not stored as 0.
  const projectXlsx = await buildSpreadsheet(['Öğrenci No', 'Ad Soyad', 'Proje Notu'], [['2333110001', 'Ali Veli', 'jjjjjj'], ['2333110002', 'Ayşe Kaya', '85,5'], ['2333110003', 'Can Er', 120]]);
  const parsedProject = await parseProjectScores(projectXlsx);
  check('imported project score "jjjjjj" reported as error and not stored', parsedProject.errors.some((e) => /sayısal değil/.test(e)) && !parsedProject.scores.some((s) => s.studentNumber === '2333110001'), parsedProject);
  check('imported "85,5" kept as 85.5; out-of-range 120 rejected', parsedProject.scores.find((s) => s.studentNumber === '2333110002')?.score === 85.5 && parsedProject.errors.some((e) => /0 ile 100/.test(e)), parsedProject);

  // ================================================================ 3. optical template versioning
  console.log('# 3. optical templates');
  const tpl = { name: 'QA Şablonu', description: 'İlk sürüm', encoding: 'windows-1254', fields: DEFAULT_OPTICAL_FORM.fields, answerKeyRule: { enabled: false, studentNumberPattern: '' } };
  r = await call('POST', '/admin/optical-templates', dean.token, tpl);
  check('template created as version 1', r.status === 201 && r.json.data.template.currentVersion === 1, r.json);
  const tplId = r.json?.data?.template?._id as string;
  r = await call('PUT', `/admin/optical-templates/${tplId}`, dean.token, tpl);
  check('saving an unchanged template creates no version -> 400 "Değişiklik yok"', r.status === 400 && /Değişiklik yok/.test(r.json?.message ?? ''), r.json);
  r = await call('PUT', `/admin/optical-templates/${tplId}`, dean.token, { ...tpl, description: 'Açıklama düzeltildi' });
  check('description-only change keeps the version (versionCreated=false, still v1)', r.status === 200 && r.json.data.versionCreated === false && r.json.data.template.currentVersion === 1, r.json);
  r = await call('PUT', `/admin/optical-templates/${tplId}`, ayse.token, tpl);
  check('instructor cannot edit optical templates -> 403', r.status === 403);

  // ================================================================ 4. A/B exam without mapping
  console.log('# 4. A/B booklets: grading, partial analysis, mapping');
  const keyA = generateAnswerKeys(1, 10, 501).A;
  const perm = [3, 1, 4, 2, 5, 7, 6, 9, 10, 8]; // B position i holds canonical question perm[i]
  const keyB = perm.map((q) => keyA[q - 1]);
  const students = generateStudents(20, 77, '2333150');
  const sheets = simulateSheets(students, { A: keyA, B: keyB }, 13).slice(0, 18); // two students have no optical record
  let created = await call('POST', `/courses/${bil301._id}/exams`, ayse.token, { examType: 'QUIZ', evaluationType: 'MULTIPLE_CHOICE', title: 'QA A/B' });
  const abExam = created.json.data.exam._id as string;
  await upload(`/exams/${abExam}/files/class-list`, ayse.token, 'liste.xlsx', await classListSpreadsheet(students));
  r = await upload(`/exams/${abExam}/files/optical?templateId=${tplId}`, ayse.token, 'optik.txt', encodeOpticalFile(sheets.map((s) => formatOpticalLine(s))));
  check('optical TXT read with the QA template', r.status === 200, r.json);
  await call('POST', `/exams/${abExam}/steps/upload/complete`, ayse.token);
  r = await call('PUT', `/exams/${abExam}/answer-key`, ayse.token, { maxScore: 100, questionCount: 10, bookletCount: 2, distributeEvenly: true, allowMultipleAnswers: false, booklets: [{ code: 'A', answerKey: keyA.map((a, i) => ({ question: i + 1, accepted: [a], points: 0 })) }, { code: 'B', answerKey: keyB.map((a, i) => ({ question: i + 1, accepted: [a], points: 0 })) }] });
  check('A and B answer keys saved', r.status === 200, r.json?.message);
  await call('POST', `/exams/${abExam}/steps/matching/complete`, ayse.token);
  await call('POST', `/exams/${abExam}/steps/grades/complete`, ayse.token);
  r = await call('PUT', `/exams/${abExam}/learning-outcomes`, ayse.token, { outcomes: [{ code: 'ÖÇ1', description: 'Temel kavramları açıklar', questions: [1, 2, 3, 4, 5] }, { code: 'ÖÇ2', description: 'Problemleri çözer', questions: [6, 7, 8, 9, 10] }], complete: true });
  check('exam completed without a booklet mapping', r.status === 200 && r.json.data.exam.status === 'COMPLETED', r.json?.message);
  let exam = (await call('GET', `/exams/${abExam}`, ayse.token)).json.data.exam;
  const scoresBefore = JSON.stringify(exam.studentResults.map((s: Json) => [s.studentNumber, s.finalScore]));
  const expected = (sh: Json) => [...sh.answers].reduce((s: number, c: string, i: number) => s + (c === (sh.bookletType === 'A' ? keyA : keyB)[i] ? 10 : 0), 0);
  const wrong = sheets.filter((sh) => exam.studentResults.find((s: Json) => s.studentNumber === sh.studentNumber)?.finalScore !== expected(sh));
  check('every A and B student graded with the own booklet key (no mapping needed)', wrong.length === 0, wrong.slice(0, 3));
  check('optical template version stored on the exam', exam.opticalTemplate?.version === 1 && exam.opticalTemplate?.name === 'QA Şablonu', exam.opticalTemplate);

  let an = (await call('GET', `/exams/${abExam}/statistics`, ayse.token)).json.data.analysis;
  const bCount = sheets.filter((s) => s.bookletType === 'B').length;
  check('coverage reported as partial with the right counts', an.coverage?.partial === true && an.coverage.attended === 18 && an.coverage.analyzed === 18 - bCount && an.coverage.label === `${18 - bCount}/18 öğrenci`, an.coverage);
  check('outcomes labelled KISMI_ANALIZ with a coverage label (e.g. "9/18 öğrenci")', an.outcomes.every((o: Json) => o.status === 'KISMI_ANALIZ' && o.partial && o.coverageLabel === `${18 - bCount}/18 öğrenci`), an.outcomes.map((o: Json) => [o.status, o.coverageLabel]));
  const bStudent = an.students.find((s: Json) => s.bookletType === 'B' && s.attended);
  check('B student sees own booklet details (key, answer, points) without a mapping', !!bStudent && bStudent.mappingMissing === true && bStudent.items.length === 10 && bStudent.items.every((it: Json) => it.question === null && it.position >= 1 && it.correct?.length === 1), bStudent?.items?.[0]);
  check('B student outcome % not shown as a fake 0 (null = not calculable)', !!bStudent && bStudent.outcomes.every((o: Json) => o.achievementPct === null), bStudent?.outcomes);
  check('students without an optical record labelled "Optik kaydı yok" (not "Sınava girmedi")', an.classLevel.absentLabel === 'Optik kaydı yok' && an.students.filter((s: Json) => !s.attended).every((s: Json) => s.attendanceLabel === 'Optik kaydı yok'), { label: an.classLevel.absentLabel });

  r = await call('GET', `/reports/model?type=OGRENME_CIKTISI&examId=${abExam}`, ayse.token);
  check('outcome report states the partial coverage', r.status === 200 && JSON.stringify(r.json.data.report).includes('KISMİ'), r.json?.data?.report?.notes);
  const xlsx = await binary(`/reports/download?type=SORU_ANALIZ&examId=${abExam}&format=xlsx`, ayse.token);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsx.buf as never);
  let numericCells = 0;
  wb.worksheets[0].eachRow((row) => row.eachCell((c) => typeof c.value === 'number' && numericCells++));
  check('XLSX report keeps numbers as numeric cells', xlsx.status === 200 && numericCells > 20, { numericCells });
  for (const f of ['pdf', 'docx'] as const) {
    const b = await binary(`/reports/download?type=OGRENME_CIKTISI&examId=${abExam}&format=${f}`, ayse.token);
    check(`${f.toUpperCase()} report rendered`, b.status === 200 && b.buf.length > 2000 && (f === 'pdf' ? b.buf.subarray(0, 4).toString() === '%PDF' : b.buf.subarray(0, 2).toString() === 'PK'));
  }

  // Mapping: bad input, save, change needs reason, grades unchanged.
  const positions = Array.from({ length: 10 }, (_, k) => perm.indexOf(k + 1) + 1);
  r = await call('PUT', `/exams/${abExam}/canonical-map`, ayse.token, { mappings: [{ booklet: 'B', positions: [1, 1, 2, 3, 4, 5, 6, 7, 8, 9] }] });
  check('invalid mapping (duplicate position) rejected -> 400', r.status === 400);
  r = await call('PUT', `/exams/${abExam}/canonical-map`, ayse.token, { mappings: [{ booklet: 'B', positions }] });
  check('first mapping saved without a reason', r.status === 200, r.json?.message);
  exam = (await call('GET', `/exams/${abExam}`, ayse.token)).json.data.exam;
  check('grades unchanged by the mapping', JSON.stringify(exam.studentResults.map((s: Json) => [s.studentNumber, s.finalScore])) === scoresBefore);
  an = (await call('GET', `/exams/${abExam}/statistics`, ayse.token)).json.data.analysis;
  check('after mapping: full coverage, no partial outcome', an.coverage.partial === false && an.coverage.analyzed === 18 && an.outcomes.every((o: Json) => !o.partial && o.status !== 'KISMI_ANALIZ'), an.coverage);
  const swapped = [...positions];
  [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
  r = await call('PUT', `/exams/${abExam}/canonical-map`, ayse.token, { mappings: [{ booklet: 'B', positions: swapped }] });
  check('changing a saved mapping without a reason -> 400', r.status === 400 && /gerekçe/i.test(r.json?.message ?? ''), r.json);
  r = await call('PUT', `/exams/${abExam}/canonical-map`, ayse.token, { mappings: [{ booklet: 'B', positions }], reason: 'Eşleme kontrol edildi' });
  check('re-saving the same mapping needs no reason', r.status === 200);
  r = await call('GET', `/admin/audit-logs?action=CANONICAL_MAP_SAVED`, dean.token);
  check('mapping saves are audited', r.status === 200 && r.json.data.logs.length >= 1 && r.json.data.logs.every((l: Json) => l.action === 'CANONICAL_MAP_SAVED' && l.actorName), r.json?.data?.logs?.length);
  const teamLog = (await call('GET', '/audit/logs?action=CANONICAL_MAP_SAVED', ayse.token)).json;
  check('the course team sees which booklets were mapped', JSON.stringify(teamLog).includes('kitapçık eşlemesi kaydedildi (B'), teamLog?.data?.logs?.[0]);

  // Historical exam keeps its template version after a layout change.
  r = await call('PUT', `/admin/optical-templates/${tplId}`, dean.token, { ...tpl, description: 'Açıklama düzeltildi', encoding: 'utf-8', note: 'UTF-8 dosyalar için' });
  check('layout change creates version 2', r.status === 200 && r.json.data.versionCreated === true && r.json.data.template.currentVersion === 2, r.json);
  exam = (await call('GET', `/exams/${abExam}`, ayse.token)).json.data.exam;
  check('completed exam still references template version 1', exam.opticalTemplate.version === 1 && exam.opticalTemplate.layout.encoding === 'windows-1254');

  // ================================================================ 5. question bank vs. completed exam
  console.log('# 5. question bank and completed exams');
  const examBefore = JSON.stringify({ b: exam.booklets, q: exam.questionCount, s: exam.studentResults.map((s: Json) => s.finalScore) });
  r = await call('POST', `/question-bank/${bankId}/use`, ayse.token, { examId: abExam, question: 99 });
  check('bank use with a question number outside the exam -> 400', r.status === 400);
  r = await call('POST', `/question-bank/${bankId}/use`, ayse.token, { examId: abExam, question: 3 });
  check('bank use on a completed exam only records the usage', r.status === 200);
  exam = (await call('GET', `/exams/${abExam}`, ayse.token)).json.data.exam;
  check('completed exam content and grades unchanged by the bank', JSON.stringify({ b: exam.booklets, q: exam.questionCount, s: exam.studentResults.map((s: Json) => s.finalScore) }) === examBefore);

  // ================================================================ 6. instructor eligibility, undo security
  console.log('# 6. assignment and "Geri Al"');
  const BM = (await call('GET', '/org/departments', head.token)).json.data.departments.find((d: Json) => d.code === 'BM') ?? (await call('GET', '/org/departments', head.token)).json.data.departments[0];
  r = await call('GET', `/department/${BM._id}/instructors`, head.token);
  const eligible = (r.json?.data?.instructors ?? r.json?.data?.users ?? []) as Json[];
  check('eligible instructors include the Dekanlık account of the same faculty (it may also teach)', r.status === 200 && eligible.some((u) => u.email === 'admin@selcuk.edu.tr'), eligible.map((u) => u.email));
  const course301 = (await call('GET', `/courses/${bil301._id}`, ayse.token)).json.data.course;
  const termOf301 = String(course301.term?._id ?? course301.term);
  const row301 = ((await call('GET', `/department/${BM._id}/offerings?termId=${termOf301}`, head.token)).json.data.rows as Json[]).find((x) => x.offering && String(x.offering._id) === String(bil301._id));
  // The course's people include its assistant; only the responsible instructors are set here.
  const eligibleIds = new Set(eligible.map((u) => String(u._id)));
  const old301 = (row301?.offering?.instructors as Json[] ?? []).map((i) => String(i._id ?? i)).filter((id) => eligibleIds.has(id));
  check('before the assignment the dean cannot open the course -> 403', (await call('GET', `/courses/${bil301._id}`, dean.token)).status === 403);
  r = await call('PUT', `/department/${BM._id}/offerings/${bil301._id}/instructors`, head.token, { instructorIds: [...old301, dean.user._id] });
  check('the department head assigns the course to the Dekanlık account', r.status === 200, r.json?.message);
  const deanMe = (await call('GET', '/auth/me', dean.token)).json.data.user;
  check('the dean is now reported as teaching and lists the course, the role stays Dekanlık', deanMe.teaching === true && deanMe.role === 'DEKANLIK' && ((await call('GET', '/courses', dean.token)).json.data.courses as Json[]).some((c) => c.courseCode === 'BIL301'));
  r = await call('PUT', `/department/${BM._id}/offerings/${bil301._id}/instructors`, head.token, { instructorIds: old301 });
  check('when the assignment is withdrawn the dean loses the course at once -> 403', r.status === 200 && (await call('GET', `/courses/${bil301._id}`, dean.token)).status === 403);
  r = await call('DELETE', `/courses/${bil301._id}/assistants/${zeynep.user._id}`, ayse.token, { reason: 'QA geri alma testi' });
  check('responsible instructor revokes the assistant', r.status === 200, r.json?.message);
  r = await call('POST', `/courses/${bil301._id}/assistants`, ayse.token, { userId: zeynep.user._id });
  check('responsible instructor re-assigns the assistant', r.status === 200 || r.status === 201, r.json?.message);
  const histA = (await call('GET', `/courses/${bil301._id}/history`, ayse.token)).json.data;
  const histZ = (await call('GET', `/courses/${bil301._id}/history`, zeynep.token)).json.data;
  const entries = (h: Json) => (Array.isArray(h) ? h : (h.history ?? h.logs ?? h.entries ?? [])) as Json[];
  const assistantEntry = (h: Json) => entries(h).find((l) => l.undo?.kind === 'ASSISTANT_ASSIGNED' && !l.undoneAt);
  check('responsible instructor sees "Geri Al" on the assistant assignment', assistantEntry(histA)?.undoable === true, entries(histA).slice(0, 2));
  check('assistant does NOT see "Geri Al" on assistant assignments', !!assistantEntry(histZ) && assistantEntry(histZ).undoable === false);
  r = await call('POST', `/audit/${assistantEntry(histZ)?._id}/undo`, zeynep.token, { reason: 'Yetkisiz deneme' });
  check('assistant cannot undo an assistant assignment through the API -> 403', r.status === 403, r.json);

  // ================================================================ 7. term evaluation and improvement
  console.log('# 7. preliminary term evaluation, improvement justification');
  r = await call('GET', `/courses/${bil301._id}/term-evaluation`, ayse.token);
  check('term evaluation without a final is marked preliminary ("Ön değerlendirme")', r.status === 200 && r.json.data.preview.preliminary === true && /Ön değerlendirme/.test(r.json.data.preview.statusLabel) && r.json.data.preview.ready === false, r.json?.data?.preview?.issues);
  r = await call('GET', `/reports/model?type=DONEM_DEGERLENDIRME&courseId=${bil301._id}`, ayse.token);
  check('term report labels the values as preliminary', r.status === 200 && r.json.data.report.notes.some((n: string) => n.includes('ÖN DEĞERLENDİRME')));
  r = await call('GET', `/courses/${bil203._id}/term-evaluation`, ayse.token);
  check('preliminary flag consistent with readiness on a course with midterm and final', r.status === 200 && r.json.data.preview.preliminary === !r.json.data.preview.ready);
  r = await call('POST', '/improvements', ayse.token, { courseId: bil301._id, outcomeCode: 'ÖÇ1', issue: 'ÖÇ1 başarısı düşük kaldı.', evidence: { text: 'Sınav istatistikleri', metric: 'ÖÇ1 %', value: 41.5 }, plannedAction: 'Ek uygulama dersleri yapılacak.', responsible: 'Ayşe Yılmaz' });
  check('improvement action created (decimal evidence value)', r.status === 201 && r.json.data.item.evidence.value === 41.5, r.json);
  const actionId = r.json?.data?.item?._id as string;
  r = await call('PUT', `/improvements/${actionId}/status`, ayse.token, { status: 'TAMAMLANDI' });
  check('completing without a justification -> 400', r.status === 400 && /gerekçe/i.test(JSON.stringify(r.json)), r.json);
  r = await call('PUT', `/improvements/${actionId}/status`, ayse.token, { status: 'IPTAL', note: 'yok' });
  check('cancelling with a too-short justification -> 400', r.status === 400);
  r = await call('PUT', `/improvements/${actionId}/status`, ayse.token, { status: 'TAMAMLANDI', note: 'Ek uygulamalar yapıldı, izleme planlandı.' });
  check('completing with a justification -> 200 and the note kept in history', r.status === 200 && r.json.data.item.history.at(-1).note === 'Ek uygulamalar yapıldı, izleme planlandı.', r.json);

  // ================================================================ 8. Bologna and security
  console.log('# 8. Bologna provider and authorization');
  r = await call('GET', `/department/${BM._id}/bologna/providers`, head.token);
  const web = (r.json?.data?.providers ?? []).find((p: Json) => p.id === 'SELCUK_WEB');
  check('official Selçuk Bologna site offered as a provider with its program URL', !!web && /bolognayeni\.selcuk\.edu\.tr/.test(web.defaultUrl ?? ''), r.json?.data);
  r = await call('POST', `/department/${BM._id}/bologna/fetch`, head.token, { provider: 'SELCUK_WEB', programUrl: 'https://example.com/program/dersler' });
  check('Bologna fetch from a foreign host refused -> 400 (no request is made)', r.status === 400, r.json);
  r = await call('POST', `/department/${BM._id}/bologna/fetch`, ayse.token, { provider: 'SYNTHETIC' });
  check('instructor cannot start a Bologna import -> 403', r.status === 403);
  r = await call('GET', `/exams/${abExam}/statistics`);
  check('no token -> 401', r.status === 401);
  r = await call('PUT', '/admin/settings', ayse.token, { analysis: { outcomeThreshold: 50, minStudentsForOutcome: 5, minStudentsForDiscrimination: 20 } });
  check('instructor cannot change system settings -> 403', r.status === 403);
  r = await call('GET', '/question-bank?search[$ne]=x', ayse.token);
  check('query operator injection rejected -> 400', r.status === 400);
}

main()
  .catch((e) => {
    fail++;
    failures.push(`crash: ${e instanceof Error ? e.message : e}`);
    console.error(e);
  })
  .finally(async () => {
    await cleanup();
    console.log(`\n# final QA: ${pass} passed, ${fail} failed`);
    if (failures.length) console.log('# failures:\n' + failures.map((f) => `  - ${f}`).join('\n'));
    process.exit(fail ? 1 : 0);
  });
