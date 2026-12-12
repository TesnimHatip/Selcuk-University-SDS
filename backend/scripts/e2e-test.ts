/**
 * Continuous end-to-end academic workflow (the 26 steps of the Phase 4 brief)
 * in ONE scenario over TWO academic terms, on the synthetic database
 * "sds_e2e_test" (seeded here), with a backend on :5004 and the local AI TEST
 * FIXTURE (not a real model). Never touches "sds" or "sds_dev".
 *
 *   npx tsx scripts/e2e-test.ts
 *
 * Term A: new department, head, Bologna import, active/inactive offerings,
 * instructor + assistant, project-weighted assessment plan, Final from optical
 * IMAGES with an uncertain mark and a mistyped student number, Project scores,
 * outcomes from Bologna, AI evaluation, term grades, reports, improvement
 * action, archive. Term B: Bologna update (one outcome reworded), the same
 * course again, comparison with comparability notes, improvement follow-up.
 */
import { execSync, spawn, type ChildProcess } from 'child_process';
import path from 'path';
import { Document, Packer, Paragraph } from 'docx';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import { classListSpreadsheet, generateAnswerKeys, generateStudents, simulateSheets } from '../src/scripts/sampleData';
import { DEFAULT_OMR_LAYOUT as L, formSvg } from '../src/services/omr/omrService';
import { startAiFixture, type FixtureServer } from './fixtures/aiFixtureServer';

const PORT = 5004;
const DB = 'mongodb://127.0.0.1:27017/sds_e2e_test';
const BASE = `http://localhost:${PORT}/api`;
const ROOT = path.resolve(__dirname, '..');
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
async function upload(url: string, token: string, files: { name: string; data: Buffer }[], field = 'file') {
  const form = new FormData();
  for (const f of files) form.append(field, new Blob([f.data]), f.name);
  const res = await fetch(BASE + url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  return { status: res.status, json: (await res.json().catch(() => null)) as Json };
}
async function binary(url: string, token: string) {
  const res = await fetch(BASE + url, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, size: (await res.arrayBuffer()).byteLength, type: res.headers.get('content-type') ?? '' };
}
async function login(email: string, password: string) {
  const r = await call('POST', '/auth/login', undefined, { email, password });
  if (r.status !== 200) throw new Error(`login ${email}: ${JSON.stringify(r.json)}`);
  return r.json.data as { token: string; user: Json };
}
/** New account: temporary password -> first login -> mandatory password change. */
async function activate(email: string, temp: string) {
  const first = await login(email, temp);
  const r = await call('POST', '/auth/change-password', first.token, { currentPassword: temp, newPassword: 'E2eSifre2026!', confirmPassword: 'E2eSifre2026!' });
  if (r.status !== 200) throw new Error(`password change ${email}: ${JSON.stringify(r.json)}`);
  return login(email, 'E2eSifre2026!');
}
const near = (a: number | null | undefined, b: number, eps = 0.011) => typeof a === 'number' && Math.abs(a - b) <= eps;

async function bolognaXlsx(outcome3: string) {
  const wb = new ExcelJS.Workbook();
  const cs = wb.addWorksheet('Dersler');
  cs.addRow(['Ders Kodu', 'Ders Adı', 'Yarıyıl', 'Zorunlu/Seçmeli', 'Kredi', 'AKTS', 'Teori', 'Uygulama', 'Dersin Amacı', 'Dersin İçeriği', 'Ön Koşullar', 'Dersin Koordinatörü']);
  cs.addRow(['YZM201', 'Yazılım Mühendisliği Temelleri', 3, 'Zorunlu', 3, 5, 3, 0, 'Yazılım süreçleri', 'Gereksinim, tasarım, test', '', '']);
  cs.addRow(['YZM305', 'Yazılım Test Teknikleri', 5, 'Seçmeli', 3, 5, 2, 2, 'Test teknikleri', 'Birim ve entegrasyon testi', '', '']);
  const os = wb.addWorksheet('Öğrenme Çıktıları');
  os.addRow(['Ders Kodu', 'Çıktı Kodu', 'Açıklama']);
  os.addRow(['YZM201', 'ÖÇ1', 'Yazılım yaşam döngüsü modellerini açıklar.']);
  os.addRow(['YZM201', 'ÖÇ2', 'Gereksinimleri analiz eder ve modeller.']);
  os.addRow(['YZM201', 'ÖÇ3', outcome3]);
  os.addRow(['YZM305', 'ÖÇ1', 'Test durumları tasarlar.']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

async function questionDocx(key: string[]) {
  const paras: Paragraph[] = [new Paragraph('YZM201 Final Sınavı (A kitapçığı)')];
  key.forEach((a, i) => {
    paras.push(new Paragraph(`${i + 1}. Yazılım mühendisliği ${i + 1}. soru. (10 puan)`));
    for (const o of ['A', 'B', 'C', 'D']) paras.push(new Paragraph(`${o}) ${o} seçeneği`));
    paras.push(new Paragraph(`Cevap: ${a}`));
  });
  return Packer.toBuffer(new Document({ sections: [{ children: paras }] }));
}

/** Final exam in one term: images (one uncertain mark, one mistyped number) -> review -> grading. Returns exam id. */
async function runFinal(t: { course: string; instr: string; asst: string; students: { studentNumber: string; fullName: string }[]; key: string[]; seed: number; label: string }) {
  let r = await call('POST', `/courses/${t.course}/exams`, t.instr, { examType: 'FINAL', evaluationType: 'MULTIPLE_CHOICE' });
  const exam = r.json?.data?.exam?._id as string;
  check(`${t.label}: Final created (çoktan seçmeli)`, r.status === 201, r.json);
  r = await upload(`/exams/${exam}/files/class-list`, t.instr, [{ name: 'liste.xlsx', data: await classListSpreadsheet(t.students) }]);
  check(`${t.label}: class list (.xlsx) uploaded`, r.status === 200);
  r = await upload(`/exams/${exam}/files/question`, t.instr, [{ name: 'final.docx', data: await questionDocx(t.key) }]);
  check(`${t.label}: question file (.docx) uploaded`, r.status === 200);
  const sheets = simulateSheets(t.students, { A: t.key }, t.seed);
  const files: { name: string; data: Buffer }[] = [];
  // A one-digit typo that is NOT another student's number (otherwise it is a genuine conflict).
  const numbers = new Set(t.students.map((x) => x.studentNumber));
  let typo = sheets[2].studentNumber;
  for (let d = 1; d < 10 && (typo === sheets[2].studentNumber || numbers.has(typo)); d++) typo = sheets[2].studentNumber.slice(0, 4) + ((Number(sheets[2].studentNumber[4]) + d) % 10) + sheets[2].studentNumber.slice(5);
  for (let i = 0; i < sheets.length; i++) {
    const s = sheets[i];
    let svg = formSvg(L, { studentNumber: i === 2 ? typo : s.studentNumber, booklet: 'A', answers: [...s.answers].map((c) => (c === ' ' ? '' : c === '*' ? 'AB' : c)), questions: t.key.length });
    if (i === 1) svg = svg.replace('</svg>', `<circle cx="${L.answers.x + 4 * L.answers.dx}" cy="${L.answers.y + 2 * L.answers.dy}" r="13" fill="#9a9a9a"/></svg>`);
    files.push({ name: `form-${i + 1}.jpg`, data: await sharp(Buffer.from(svg)).rotate(i % 2 ? 2 : 0, { background: '#fff' }).jpeg({ quality: 82 }).toBuffer() });
  }
  r = await upload(`/exams/${exam}/omr/scans`, t.asst, files, 'files');
  check(`${t.label}: assistant uploads ${files.length} form images ("AI ile Optik Tara")`, r.status === 201 && r.json.data.scans.length === files.length, r.json?.message);
  const scans = r.json.data.scans as Json[];
  const unsure = scans.filter((s) => s.needsReview);
  check(`${t.label}: the half-dark mark is held for review`, unsure.length >= 1);
  for (const s of unsure) {
    const sheet = sheets.find((x) => x.studentNumber === s.studentNumber);
    const fixes = s.flags.map((f: string, i: number) => (f === 'BELIRSIZ' ? { question: i + 1, value: sheet ? (sheet.answers[i] === ' ' ? '' : sheet.answers[i]) : '' } : null)).filter(Boolean);
    await call('PUT', `/exams/${exam}/omr/scans/${s._id}`, t.asst, { answers: fixes });
  }
  r = await call('POST', `/exams/${exam}/omr/import`, t.asst);
  check(`${t.label}: reviewed forms imported into the shared grading pipeline`, r.status === 200 && r.json.data.exam.opticalSource === 'AI_SCAN', r.json?.message);
  r = await call('POST', `/exams/${exam}/steps/upload/complete`, t.asst);
  check(`${t.label}: upload step completed`, r.status === 200, r.json?.message);
  r = await call('POST', `/exams/${exam}/question-extractions`, t.asst, { useAi: false });
  const ex = r.json.data.extraction;
  r = await call('POST', `/exams/${exam}/question-extractions/${ex._id}/approve`, t.instr, { items: ex.items.map((i: Json) => ({ question: i.question, text: i.text, format: i.format, options: i.options, answer: i.answer, points: i.points, confirmed: true })) });
  check(`${t.label}: answer key read from the document and approved by the instructor`, r.status === 200 && r.json.data.keyVersion === 1, r.json?.message);
  const m = (await call('GET', `/exams/${exam}/matching`, t.asst)).json.data;
  const target = m.students.find((s: Json) => s.studentNumber === sheets[2].studentNumber);
  check(`${t.label}: mistyped student number is only a suggestion, not merged`, target.status !== 'MATCHED' && target.candidates.some((c: Json) => c.studentNumber === typo), target);
  r = await call('PUT', `/exams/${exam}/matching/students/${target.studentId}`, t.asst, { opticalRecordId: target.candidates[0].opticalRecordId, confirmSuggestion: true });
  check(`${t.label}: assistant confirms the suggested match`, r.status === 200, r.json?.message);
  r = await call('POST', `/exams/${exam}/steps/matching/complete`, t.asst);
  check(`${t.label}: matching completed`, r.status === 200, r.json?.message);
  r = await call('POST', `/exams/${exam}/steps/grades/complete`, t.asst);
  check(`${t.label}: grades step completed`, r.status === 200, r.json?.message);
  const done = (await call('GET', `/exams/${exam}`, t.instr)).json.data.exam;
  const wrong = sheets.filter((sh) => {
    const exp = [...sh.answers].reduce((s, c, i) => s + (c === t.key[i] ? 10 : 0), 0);
    return done.studentResults.find((s: Json) => s.studentNumber === sh.studentNumber)?.finalScore !== exp;
  });
  check(`${t.label}: every student graded correctly from the images`, wrong.length === 0, wrong.map((w) => w.studentNumber));
  // Outcomes from the course's Bologna version; question 3 shared by ÖÇ1 (primary) and ÖÇ2 (secondary).
  r = await call('GET', `/exams/${exam}/learning-outcomes/external`, t.instr);
  const ext = r.json.data;
  r = await call('PUT', `/exams/${exam}/learning-outcomes`, t.instr, {
    outcomes: ext.outcomes.map((o: Json) => ({ ...o, questions: o.code === 'ÖÇ1' ? [1, 2, 3] : o.code === 'ÖÇ2' ? [3, 4, 5, 6] : [7, 8, 9, 10] })),
    definitionVersion: ext.definitionVersion,
    complete: true,
  });
  check(`${t.label}: Bologna outcomes (v${ext.definitionVersion}) linked to questions; exam completed`, r.status === 200 && r.json.data.exam.status === 'COMPLETED', r.json?.message);
  const alloc = [1, 2].map((q) => ({ question: q, outcome: 'ÖÇ1', relation: 'BIRINCIL', weight: 1 }));
  alloc.push({ question: 3, outcome: 'ÖÇ1', relation: 'BIRINCIL', weight: 0.5 }, { question: 3, outcome: 'ÖÇ2', relation: 'IKINCIL', weight: 0.5 });
  for (const q of [4, 5, 6]) alloc.push({ question: q, outcome: 'ÖÇ2', relation: 'BIRINCIL', weight: 1 });
  for (const q of [7, 8, 9, 10]) alloc.push({ question: q, outcome: 'ÖÇ3', relation: 'BIRINCIL', weight: 1 });
  r = await call('PUT', `/exams/${exam}/outcome-allocations`, t.instr, { allocations: alloc });
  check(`${t.label}: question 3 shared 50/50 between ÖÇ1 and ÖÇ2 (no double counting)`, r.status === 200, r.json?.message);
  return exam;
}

async function runProject(t: { course: string; instr: string; students: { studentNumber: string }[]; label: string; base: number }) {
  let r = await call('POST', `/courses/${t.course}/exams`, t.instr, { examType: 'PROJECT', evaluationType: 'OPEN_ENDED', title: 'Dönem projesi' });
  const exam = r.json.data.exam._id as string;
  await upload(`/exams/${exam}/files/class-list`, t.instr, [{ name: 'liste.xlsx', data: await classListSpreadsheet(t.students as never) }]);
  await call('POST', `/exams/${exam}/steps/class-list/complete`, t.instr);
  await call('PUT', `/exams/${exam}/open-questions`, t.instr, { questions: [{ maxScore: 100 }], complete: true });
  const e = (await call('GET', `/exams/${exam}`, t.instr)).json.data.exam;
  r = await call('PUT', `/exams/${exam}/open-scores`, t.instr, { entries: e.studentResults.map((s: Json, i: number) => ({ studentId: s._id, attended: true, scores: [Math.min(100, t.base + ((i * 7) % 30))] })), complete: true });
  check(`${t.label}: Project scores entered (açık uçlu)`, r.status === 200, r.json?.message);
  r = await call('PUT', `/exams/${exam}/learning-outcomes`, t.instr, { outcomes: [{ code: 'ÖÇ3', description: 'Proje çıktısı', questions: [1] }], complete: true });
  check(`${t.label}: Project completed`, r.status === 200 && r.json.data.exam.status === 'COMPLETED', r.json?.message);
  return exam;
}

let backend: ChildProcess | null = null;
let fixture: FixtureServer | null = null;

async function main() {
  console.log('# setup: synthetic DB sds_e2e_test, AI test fixture, backend :5004');
  execSync('npx tsx src/scripts/seed.ts --force', { cwd: ROOT, env: { ...process.env, MONGODB_URI: DB }, stdio: 'ignore' });
  fixture = await startAiFixture(5096);
  backend = spawn(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'), 'src/server.ts'], {
    cwd: ROOT,
    env: { ...process.env, MONGODB_URI: DB, PORT: String(PORT), AI_PROVIDER: 'anthropic', AI_API_KEY: 'sk-ant-test-fixture-e2e', AI_BASE_URL: fixture.url, AI_BLOCKED_DATABASES: 'sds,sds_dev', NODE_ENV: 'test' },
    stdio: 'ignore',
  });
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (await fetch(`${BASE}/health`).then((x) => x.ok).catch(() => false)) break;
  }

  // 1. Dean
  const dean = await login('admin@selcuk.edu.tr', 'Admin2026!');
  check('1. Dekanlık signs in', dean.user.role === 'DEKANLIK');
  // 2. Faculty + department
  const faculty = (await call('GET', '/org/faculties', dean.token)).json.data.faculties[0];
  let r = await call('POST', '/admin/departments', dean.token, { faculty: faculty._id, code: 'YZM', name: 'Yazılım Mühendisliği' });
  check('2. Dekanlık creates the Yazılım Mühendisliği department', r.status === 201, r.json);
  const YZM = r.json.data.department;
  await call('PUT', '/admin/settings', dean.token, { aiPolicy: { allowExternalProcessing: true, allowStudentAnswerProcessing: false } });
  // 3. New term A
  r = await call('POST', '/admin/terms', dean.token, { academicYear: '2027-2028', season: 'GUZ' });
  const termA = r.json.data.term;
  r = await call('POST', `/admin/terms/${termA._id}/status`, dean.token, { status: 'ACIK' });
  check('3. Dekanlık opens term 2027-2028 Güz', r.status === 200 && r.json.data.term.status === 'ACIK', r.json);
  // 4. Department head
  r = await call('POST', '/admin/users', dean.token, { name: 'Selin', surname: 'Aydın', email: 'selin.aydin@selcuk.edu.tr', personnelNumber: 'E2E-001', role: 'OGRETIM_ELEMANI', department: YZM._id });
  let head = await activate('selin.aydin@selcuk.edu.tr', r.json.data.temporaryPassword);
  r = await call('POST', `/admin/departments/${YZM._id}/head`, dean.token, { userId: head.user._id });
  head = await login('selin.aydin@selcuk.edu.tr', 'E2eSifre2026!');
  check('4. department head assigned (temporary password changed at first login)', r.status === 200 && head.user.role === 'BOLUM_BASKANI');
  // 5–6. Bologna import + review
  r = await upload(`/department/${YZM._id}/bologna/import-file`, head.token, [{ name: 'bologna.xlsx', data: await bolognaXlsx('Yazılım test süreçlerini uygular.') }]);
  const imp1 = r.json.data.import;
  check('5. head imports Bologna courses (pending comparison, 2 new courses)', r.status === 201 && imp1.items.filter((i: Json) => i.changeType === 'YENI').length === 2, r.json);
  r = await call('POST', `/department/${YZM._id}/bologna/imports/${imp1._id}/apply`, head.token, { selectedCodes: ['YZM201', 'YZM305'], note: 'Bölüm kurulu' });
  check('6. imported changes reviewed and approved (version 1)', r.status === 200, r.json);
  let rows = (await call('GET', `/department/${YZM._id}/offerings?termId=${termA._id}`, head.token)).json.data.rows as Json[];
  const def201 = rows.find((x) => x.definition.code === 'YZM201').definition;
  const def305 = rows.find((x) => x.definition.code === 'YZM305').definition;
  // 7. Active / inactive offerings
  await call('POST', `/department/${YZM._id}/offerings/status`, head.token, { termId: termA._id, definitionId: def201._id, status: 'AKTIF' });
  rows = (await call('GET', `/department/${YZM._id}/offerings?termId=${termA._id}`, head.token)).json.data.rows;
  check('7. a course that is not opened has no offering in the term', rows.find((x: Json) => x.definition.code === 'YZM305').offering === null);
  await call('POST', `/department/${YZM._id}/offerings/status`, head.token, { termId: termA._id, definitionId: def305._id, status: 'AKTIF' });
  r = await call('POST', `/department/${YZM._id}/offerings/status`, head.token, { termId: termA._id, definitionId: def305._id, status: 'PASIF' });
  rows = (await call('GET', `/department/${YZM._id}/offerings?termId=${termA._id}`, head.token)).json.data.rows;
  const offA = rows.find((x) => x.definition.code === 'YZM201').offering;
  check('7. YZM201 active; YZM305 opened then closed (PASIF, kept in history)', offA?.offeringStatus === 'AKTIF' && rows.find((x) => x.definition.code === 'YZM305').offering?.offeringStatus === 'PASIF', { r: r.json, rows: rows.map((x) => [x.definition.code, x.offering?.offeringStatus ?? null]) });
  // 8. Instructor (and assistant account)
  r = await call('POST', '/admin/users', head.token, { name: 'Kerem', surname: 'Yıldız', email: 'kerem.yildiz@selcuk.edu.tr', personnelNumber: 'E2E-002', role: 'OGRETIM_ELEMANI', department: YZM._id });
  const instr = await activate('kerem.yildiz@selcuk.edu.tr', r.json.data.temporaryPassword);
  r = await call('POST', '/admin/users', head.token, { name: 'Ece', surname: 'Kaplan', email: 'ece.kaplan@selcuk.edu.tr', personnelNumber: 'E2E-003', role: 'YARDIMCI_OGRETIM_ELEMANI', department: YZM._id });
  const asst = await activate('ece.kaplan@selcuk.edu.tr', r.json.data.temporaryPassword);
  r = await call('PUT', `/department/${YZM._id}/offerings/${offA._id}/instructors`, head.token, { instructorIds: [instr.user._id] });
  check('8. head assigns the instructor to the active course', r.status === 200, r.json);
  // 9. Instructor accesses the course; other courses are closed
  r = await call('GET', `/courses/${offA._id}`, instr.token);
  check('9. instructor opens the assigned course (SORUMLU)', r.status === 200 && r.json.data.access.assignmentRole === 'SORUMLU');
  const bil301 = ((await call('GET', '/courses?scope=all', (await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!')).token)).json.data.courses as Json[]).find((c) => c.courseCode === 'BIL301');
  check('9. …but not another instructor’s course -> 403', (await call('GET', `/courses/${bil301._id}`, instr.token)).status === 403);
  check('9. other department head cannot see the YZM catalogue -> 403', (await call('GET', `/department/${YZM._id}/definitions`, (await login('fatma.celik@selcuk.edu.tr', 'Ogretim2026!')).token)).status === 403);
  // 10. Assistant
  r = await call('POST', `/courses/${offA._id}/assistants`, instr.token, { userId: asst.user._id });
  check('10. instructor assigns the assistant', r.status === 200 || r.status === 201, r.json);
  check('10. assistant now reaches the course as YARDIMCI', (await call('GET', `/courses/${offA._id}`, asst.token)).json.data.access.assignmentRole === 'YARDIMCI');
  // Course plan: project-weighted (Proje 60 + Final 40) instead of the institution default
  r = await call('PUT', `/courses/${offA._id}/assessment-policy`, instr.token, { components: [{ examType: 'PROJECT', weight: 60 }, { examType: 'FINAL', weight: 40 }], makeupReplacesFinal: true, note: 'Proje ağırlıklı ders' });
  check('course assessment plan: Proje %60 + Final %40 (not hard-coded)', r.status === 200, r.json);
  check('assistant cannot change the assessment plan -> 403', (await call('PUT', `/courses/${offA._id}/assessment-policy`, asst.token, { components: [{ examType: 'FINAL', weight: 100 }], makeupReplacesFinal: true })).status === 403);

  // 11–19 Term A exams
  const studentsA = generateStudents(14, 71, '2333160');
  const key = generateAnswerKeys(1, 10, 88).A;
  const finalA = await runFinal({ course: offA._id, instr: instr.token, asst: asst.token, students: studentsA, key, seed: 4, label: '11–19 term A' });
  const projA = await runProject({ course: offA._id, instr: instr.token, students: studentsA, label: 'term A', base: 55 });
  const statsA = (await call('GET', `/exams/${finalA}/statistics`, instr.token)).json.data.analysis;
  check('19. question and outcome analyses calculated (Ölçülmedi/Yetersiz Veri rules applied)', statsA.questions.length === 10 && statsA.outcomes.length === 3 && statsA.outcomes.every((o: Json) => o.achievementPct !== null));
  check('19. allocated points equal mapped points (no double counting)', near(statsA.allocationCheck.allocatedPoints, statsA.allocationCheck.mappedQuestionPoints));
  // 20–21 AI evaluation (fixture) and review
  r = await call('POST', `/exams/${finalA}/evaluations`, instr.token);
  const ev = r.json?.data?.evaluation;
  check('20. AI evaluation generated from verified statistics (TEST FIXTURE, not a real model)', r.status === 201 && ev.evidence.testFixture === true);
  check('20. unsupported number flagged, supported numbers verified', ev.items.some((i: Json) => !i.verified) && ev.items.some((i: Json) => i.verified && i.claims.length));
  r = await call('POST', `/exams/${finalA}/evaluations/${ev._id}/decide`, instr.token, { action: 'DUZENLE', texts: { genelDegerlendirme: ev.items.find((i: Json) => i.section === 'genelDegerlendirme').text, iyilestirmeOnerileri: 'ÖÇ1 için ek örnek çözümü yapılacak.' } });
  check('21. instructor edits and approves the evaluation', r.status === 200 && r.json.data.evaluation.status === 'DUZENLENDI');
  // 22 Term grades with the project-weighted plan
  let te = (await call('GET', `/courses/${offA._id}/term-evaluation`, instr.token)).json.data;
  const fin = (await call('GET', `/exams/${finalA}`, instr.token)).json.data.exam;
  const prj = (await call('GET', `/exams/${projA}`, instr.token)).json.data.exam;
  const s0 = studentsA[0].studentNumber;
  const exp = Math.round((0.6 * prj.studentResults.find((s: Json) => s.studentNumber === s0).finalScore + 0.4 * fin.studentResults.find((s: Json) => s.studentNumber === s0).finalScore) * 100) / 100;
  check('22. term score = 60% Proje + 40% Final (course plan) with letter grade', near(te.preview.results.find((x: Json) => x.studentNumber === s0).termScore, exp) && !!te.preview.results[0].letter, { got: te.preview.results.find((x: Json) => x.studentNumber === s0), exp });
  r = await call('POST', `/courses/${offA._id}/term-evaluation/finalize`, instr.token, {});
  check('22. term grades finalized', r.status === 200, r.json?.message);
  // 23 Reports
  for (const [type, q] of [['SINAV_BASARI', `examId=${finalA}`], ['OGRENME_CIKTISI', `examId=${finalA}`], ['DONEM_DEGERLENDIRME', `courseId=${offA._id}`], ['MUDEK', `courseId=${offA._id}`], ['BOLUM', `departmentId=${YZM._id}&termId=${termA._id}`]] as const) {
    const token = type === 'BOLUM' ? head.token : instr.token;
    const sizes = await Promise.all((['pdf', 'xlsx', 'docx'] as const).map((f) => binary(`/reports/download?type=${type}&${q}&format=${f}`, token)));
    check(`23. ${type}: PDF, Excel and Word generated`, sizes.every((s) => s.status === 200 && s.size > 1000), sizes);
  }
  const model = (await call('GET', `/reports/model?type=SINAV_BASARI&examId=${finalA}`, instr.token)).json.data.report;
  const kv = Object.fromEntries(model.sections[0].kv);
  check('23. report values equal the analysis screen', kv['Ortalama'] === statsA.classLevel.mean && kv['Geçme oranı (%)'] === statsA.classLevel.passingRate);
  // 24 Improvement action
  const o1 = statsA.outcomes.find((o: Json) => o.code === 'ÖÇ1');
  // 25 needs term B to exist as the target
  r = await call('POST', '/admin/terms', dean.token, { academicYear: '2027-2028', season: 'BAHAR' });
  const termB = r.json.data.term;
  r = await call('POST', '/improvements', instr.token, { courseId: offA._id, outcomeCode: 'ÖÇ1', issue: 'ÖÇ1 başarısı hedefin altında kaldı.', evidence: { text: 'Final sınavı ÖÇ1 başarısı', metric: 'ÖÇ1 başarı %', value: o1.achievementPct }, plannedAction: 'Yaşam döngüsü modelleri için ek örnek ve uygulama yapılacak.', responsible: 'Kerem Yıldız', targetTermId: termB._id });
  const action = r.json?.data?.item;
  check('24. improvement action recorded for ÖÇ1 with evidence and target term', r.status === 201, r.json);
  // 25 Archive term A
  for (const s of ['KAPALI', 'ARSIV']) r = await call('POST', `/admin/terms/${termA._id}/status`, dean.token, { status: s });
  check('25. term A archived; results frozen', r.status === 200 && r.json.data.term.status === 'ARSIV');
  check('25. archived term is read-only', (await call('POST', `/courses/${offA._id}/exams`, instr.token, { examType: 'QUIZ', evaluationType: 'OPEN_ENDED' })).json?.code === 'COURSE_READ_ONLY');

  // Term B: Bologna update (ÖÇ3 reworded) -> version 2, same course again
  r = await upload(`/department/${YZM._id}/bologna/import-file`, head.token, [{ name: 'bologna-2.xlsx', data: await bolognaXlsx('Yazılım test ve doğrulama süreçlerini planlar ve uygular.') }]);
  await call('POST', `/department/${YZM._id}/bologna/imports/${r.json.data.import._id}/apply`, head.token, { selectedCodes: ['YZM201'], note: 'ÖÇ3 güncellendi' });
  r = await call('POST', `/admin/terms/${termB._id}/status`, dean.token, { status: 'ACIK' });
  await call('POST', `/department/${YZM._id}/offerings/status`, head.token, { termId: termB._id, definitionId: def201._id, status: 'AKTIF' });
  rows = (await call('GET', `/department/${YZM._id}/offerings?termId=${termB._id}`, head.token)).json.data.rows;
  const offB = rows.find((x) => x.definition.code === 'YZM201').offering;
  await call('PUT', `/department/${YZM._id}/offerings/${offB._id}/instructors`, head.token, { instructorIds: [instr.user._id] });
  await call('POST', `/courses/${offB._id}/assistants`, instr.token, { userId: asst.user._id });
  await call('PUT', `/courses/${offB._id}/assessment-policy`, instr.token, { components: [{ examType: 'PROJECT', weight: 60 }, { examType: 'FINAL', weight: 40 }], makeupReplacesFinal: true });
  const archivedA = (await call('GET', `/history/offerings/${offA._id}`, instr.token)).json.data.archive;
  check('Bologna v2 does not change the archived term-A offering (still v1 outcomes)', archivedA.course.definitionVersion === 1 && archivedA.bologna.outcomes.find((o: Json) => o.code === 'ÖÇ3').description === 'Yazılım test süreçlerini uygular.');
  const studentsB = generateStudents(16, 93, '2333170');
  const finalB = await runFinal({ course: offB._id, instr: instr.token, asst: asst.token, students: studentsB, key, seed: 9, label: 'term B' });
  await runProject({ course: offB._id, instr: instr.token, students: studentsB, label: 'term B', base: 60 });
  const statsB = (await call('GET', `/exams/${finalB}/statistics`, instr.token)).json.data.analysis;
  // 26 Comparison
  r = await call('GET', `/history/comparison/${offB._id}`, instr.token);
  const cmp = r.json?.data;
  check('26. comparison lists both terms of YZM201', r.status === 200 && cmp.rows.length === 2, cmp?.rows?.map((x: Json) => x.term));
  const rowA = cmp.rows.find((x: Json) => x.courseId === offA._id);
  const rowB = cmp.rows.find((x: Json) => x.courseId === offB._id);
  check('26. term A shown from its finalized snapshot, term B as preview', rowA.finalized === true && rowB.finalized === false);
  check('26. different Bologna versions explained', rowA.notes.some((n: string) => n.includes('Bologna ders tanımı sürümü farklı')));
  check('26. reworded ÖÇ3 marked "karşılaştırılamaz"; unchanged ÖÇ1 comparable', rowA.outcomeComparability.find((x: Json) => x.code === 'ÖÇ3')?.comparable === false && rowA.outcomeComparability.find((x: Json) => x.code === 'ÖÇ1')?.comparable === true, rowA.outcomeComparability);
  check('26. comparison values equal each term’s own statistics', near(rowB.outcomes.find((o: Json) => o.code === 'ÖÇ1').achievementPct, statsB.outcomes.find((o: Json) => o.code === 'ÖÇ1').achievementPct, 0.02));
  r = await call('POST', `/improvements/${action._id}/follow-up`, instr.token, { result: 'Ek uygulamalar yapıldı.' });
  const fu = r.json?.data?.item?.followUp;
  check('improvement follow-up compares ÖÇ1 of term A and term B (comparable)', r.status === 200 && fu.comparable === true && near(fu.previousValue, o1.achievementPct, 0.02) && near(fu.currentValue, statsB.outcomes.find((o: Json) => o.code === 'ÖÇ1').achievementPct, 0.02), fu);
  const mudek = (await call('GET', `/reports/model?type=MUDEK&courseId=${offA._id}`, instr.token)).json.data.report;
  check('MÜDEK report of term A includes the action and its follow-up', mudek.sections.some((s: Json) => s.heading === 'Sürekli İyileştirme Kayıtları' && s.table.rows.some((row: Json) => row[1] === 'ÖÇ1' && String(row[8]).includes('Ek uygulamalar'))));

  // Single-final course plan (Final %100) on the term-B offering
  r = await call('PUT', `/courses/${offB._id}/assessment-policy`, instr.token, { components: [{ examType: 'FINAL', weight: 100 }], makeupReplacesFinal: true, note: 'Tek final' });
  const teB = (await call('GET', `/courses/${offB._id}/term-evaluation`, instr.token)).json.data;
  const finB = (await call('GET', `/exams/${finalB}`, instr.token)).json.data.exam;
  const sb = studentsB[0].studentNumber;
  check('single-final plan: term score = Final score (100%)', r.status === 200 && near(teB.preview.results.find((x: Json) => x.studentNumber === sb).termScore, finB.studentResults.find((x: Json) => x.studentNumber === sb).finalScore) && teB.preview.policy.components.length === 1);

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
    await fixture?.close();
    process.exit(fail ? 1 : 0);
  });
