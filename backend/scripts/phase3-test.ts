/**
 * End-to-end API test of Phase 3 (roles, departments, terms, Bologna, course
 * offerings, assistants, optical templates, mixed/cancelled/canonical exams,
 * term evaluation, archive) plus a migration check on a COPY of a backup.
 *
 * Needs a freshly seeded TEST database, generated samples and a running backend:
 *   MONGODB_URI=mongodb://127.0.0.1:27017/sds_test npm run seed -- --force && npm run samples
 *   MONGODB_URI=mongodb://127.0.0.1:27017/sds_test PORT=5001 npm run dev
 *   API_URL=http://localhost:5001/api npm run test:phase3
 *
 * The professor's sample files are read from SDS_FIXTURES (default: the
 * Downloads folder). They are not copied into the repository.
 * The migration check restores SDS_MIGRATION_BACKUP (a db:backup folder) into a
 * throw-away database; it never touches "sds".
 */
import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import ExcelJS from 'exceljs';
import mongoose from 'mongoose';
import { classListSpreadsheet, encodeOpticalFile, formatOpticalLine, generateAnswerKeys, generateStudents, simulateSheets } from '../src/scripts/sampleData';

const BASE = process.env.API_URL ?? 'http://localhost:5001/api';
const SAMPLES = path.resolve(__dirname, '../../samples');
const FIXTURES = process.env.SDS_FIXTURES ?? path.join(os.homedir(), 'Downloads/sds bitirme projesi');
let pass = 0;
let fail = 0;
let skipped = 0;

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function check(name: string, cond: unknown, extra: unknown = '') {
  if (cond) {
    pass++;
    console.log(`  PASS ${name}`);
  } else {
    fail++;
    console.log(`  FAIL ${name} ${typeof extra === 'string' ? extra : JSON.stringify(extra).slice(0, 700)}`);
  }
}
const skip = (name: string, why: string) => {
  skipped++;
  console.log(`  SKIP ${name} — ${why}`);
};

async function call(method: string, url: string, token?: string, body?: unknown): Promise<{ status: number; json: Json }> {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function upload(url: string, token: string, fileName: string, data: Buffer, fields: Record<string, string> = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', new Blob([data]), fileName);
  const res = await fetch(BASE + url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  return { status: res.status, json: (await res.json().catch(() => null)) as Json };
}

async function login(email: string, password: string) {
  const r = await call('POST', '/auth/login', undefined, { email, password });
  return r.json.data as { token: string; user: Json };
}

const keyPayload = (keys: Record<string, string[]>, maxScore = 100, extra: Json = {}) => ({
  maxScore,
  questionCount: keys.A.length,
  bookletCount: Object.keys(keys).length,
  distributeEvenly: true,
  allowMultipleAnswers: false,
  booklets: Object.entries(keys).map(([code, k]) => ({ code, answerKey: k.map((a, i) => ({ question: i + 1, accepted: a ? [a] : [], points: 0 })) })),
  // Phase 4 (E3): a reason is required once an approved key exists; harmless before that.
  reason: 'Test: cevap anahtarı kaydı',
  ...extra,
});

const findCourse = async (token: string, code: string, scope = 'all') =>
  ((await call('GET', `/courses?scope=${scope}`, token)).json.data.courses as Json[]).find((c) => c.courseCode === code);

/** Runs a multiple-choice (or mixed) exam through every stage. Returns the final exam JSON. */
async function runExam(
  token: string,
  courseId: string,
  examType: string,
  students: { studentNumber: string; fullName: string }[],
  keys: Record<string, string[]>,
  seed: number,
  evaluationType: 'MULTIPLE_CHOICE' | 'MIXED' = 'MULTIPLE_CHOICE',
) {
  const created = await call('POST', `/courses/${courseId}/exams`, token, { examType, evaluationType });
  const id = created.json?.data?.exam?._id;
  if (!id) throw new Error(`exam not created: ${JSON.stringify(created.json)}`);
  await upload(`/exams/${id}/files/class-list`, token, 'liste.xlsx', await classListSpreadsheet(students));
  const sheets = simulateSheets(students, keys, seed);
  await upload(`/exams/${id}/files/optical`, token, 'optik.txt', encodeOpticalFile(sheets.map((s) => formatOpticalLine(s))));
  await call('POST', `/exams/${id}/steps/upload/complete`, token);
  if (evaluationType === 'MIXED') await call('PUT', `/exams/${id}/open-questions`, token, { questions: [{ maxScore: 10 }, { maxScore: 10 }] });
  const key = await call('PUT', `/exams/${id}/answer-key`, token, keyPayload(keys, evaluationType === 'MIXED' ? 80 : 100));
  if (key.status !== 200) throw new Error(`answer key: ${JSON.stringify(key.json)}`);
  const m = await call('POST', `/exams/${id}/steps/matching/complete`, token);
  if (m.status !== 200) throw new Error(`matching: ${JSON.stringify(m.json)}`);
  let exam = m.json.data.exam;
  if (evaluationType === 'MIXED') {
    const entries = exam.studentResults.map((s: Json) => ({ studentId: s._id, attended: s.attended, scores: s.attended ? [5, 7.5] : [] }));
    const o = await call('PUT', `/exams/${id}/open-scores`, token, { entries, complete: true });
    if (o.status !== 200) throw new Error(`open scores: ${JSON.stringify(o.json)}`);
  }
  await call('POST', `/exams/${id}/steps/grades/complete`, token);
  const total = (await call('GET', `/exams/${id}`, token)).json.data.exam.totalQuestionCount;
  const lo = await call('PUT', `/exams/${id}/learning-outcomes`, token, {
    outcomes: [{ code: 'ÖÇ1', description: 'Test öğrenme çıktısı', questions: Array.from({ length: total }, (_, i) => i + 1) }],
    complete: true,
  });
  if (lo.status !== 200) throw new Error(`outcomes: ${JSON.stringify(lo.json)}`);
  exam = lo.json.data.exam;
  return exam;
}

async function main() {
  console.log('# 1. four functional roles');
  const dean = await login('admin@selcuk.edu.tr', 'Admin2026!');
  const mehmet = await login('mehmet.kaya@selcuk.edu.tr', 'Ogretim2026!');
  const fatma = await login('fatma.celik@selcuk.edu.tr', 'Ogretim2026!');
  const ayse = await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!');
  const zeynep = await login('zeynep.arslan@selcuk.edu.tr', 'Yardimci2026!');
  const can = await login('can.ozturk@selcuk.edu.tr', 'Ogretim2026!');
  check('roles: Dekanlık, Bölüm Başkanlığı, Öğretim Elemanı, Yardımcı', dean.user.role === 'DEKANLIK' && mehmet.user.role === 'BOLUM_BASKANI' && ayse.user.role === 'OGRETIM_ELEMANI' && zeynep.user.role === 'YARDIMCI_OGRETIM_ELEMANI');
  let r = await call('GET', '/admin/overview', zeynep.token);
  check('assistant cannot open the management panel -> 403', r.status === 403);
  r = await call('GET', '/admin/optical-templates', mehmet.token);
  check('department head cannot manage optical templates (Dekanlık only) -> 403', r.status === 403);
  r = await call('POST', '/admin/assessment-policies', ayse.token, {});
  check('instructor cannot change institution grading rules -> 403', r.status === 403);

  const deps = (await call('GET', '/org/departments', dean.token)).json.data.departments as Json[];
  const BM = deps.find((d) => d.code === 'BM');
  const EEM = deps.find((d) => d.code === 'EEM');
  const terms = (await call('GET', '/org/terms', dean.token)).json.data.terms as Json[];
  const guz = terms.find((t) => t.academicYear === '2026-2027' && t.season === 'GUZ');
  const bahar2526 = terms.find((t) => t.academicYear === '2025-2026' && t.season === 'BAHAR');

  console.log('# 2. department-level access restrictions');
  r = await call('GET', `/department/${BM._id}/definitions`, mehmet.token);
  check('BM head reads BM catalogue', r.status === 200 && r.json.data.definitions.length >= 8);
  r = await call('GET', `/department/${BM._id}/definitions`, fatma.token);
  check('EEM head cannot read BM catalogue -> 403 DEPARTMENT_ACCESS_DENIED', r.status === 403 && r.json.code === 'DEPARTMENT_ACCESS_DENIED');
  r = await call('POST', `/department/${BM._id}/offerings/status`, fatma.token, { termId: guz._id, definitionId: r.json?.data?.definitions?.[0]?._id ?? BM._id, status: 'AKTIF' });
  check('EEM head cannot open BM courses -> 403', r.status === 403);
  r = await call('GET', '/admin/users', fatma.token);
  check('EEM head sees only EEM users', r.status === 200 && r.json.data.users.every((u: Json) => u.department?.code === 'EEM'), r.json.data.users.map((u: Json) => u.email));
  r = await call('POST', `/admin/users/${ayse.user._id}/reset-password`, fatma.token);
  check('EEM head cannot reset a BM user password -> 403', r.status === 403);
  r = await call('POST', '/admin/users', mehmet.token, { name: 'Deneme', surname: 'Kişi', email: 'deneme.kisi@selcuk.edu.tr', personnelNumber: 'P7001', role: 'OGRETIM_ELEMANI', department: EEM._id });
  check('BM head cannot create a user in EEM -> 403', r.status === 403);
  r = await call('POST', '/admin/users', mehmet.token, { name: 'Deneme', surname: 'Kişi', email: 'deneme.kisi@selcuk.edu.tr', personnelNumber: 'P7001', role: 'DEKANLIK', department: BM._id });
  check('BM head cannot create a Dekanlık account -> 403', r.status === 403);
  r = await call('POST', '/admin/users', mehmet.token, { name: 'Deneme', surname: 'Kişi', email: 'deneme.kisi@selcuk.edu.tr', personnelNumber: 'P7001', role: 'YARDIMCI_OGRETIM_ELEMANI', department: BM._id });
  check('BM head creates an assistant account in BM', r.status === 201 && !!r.json.data.temporaryPassword);
  const eem201 = await findCourse(can.token, 'EEM201');
  r = await call('GET', `/courses/${eem201._id}`, ayse.token);
  check('BM instructor cannot open an EEM course -> 403', r.status === 403);

  console.log('# 3. Dekanlık permissions');
  r = await call('POST', '/admin/faculties', mehmet.token, { code: 'MF', name: 'Mühendislik Fakültesi' });
  check('department head cannot create a faculty -> 403', r.status === 403);
  // Since 12.12.2026 a dean works inside one faculty; faculties are opened by Bilgi İşlem.
  r = await call('POST', '/admin/faculties', dean.token, { code: 'MF', name: 'Mühendislik Fakültesi' });
  check('Dekanlık cannot create another faculty -> 403', r.status === 403);
  const it = await login('bilgiislem@selcuk.edu.tr', 'Bilgi2026!');
  r = await call('POST', '/admin/faculties', it.token, { code: 'MF', name: 'Mühendislik Fakültesi' });
  check('Bilgi İşlem creates a second faculty (multi-faculty structure)', r.status === 201);
  const mf = r.json.data.faculty;
  r = await call('POST', '/admin/departments', dean.token, { faculty: mf._id, code: 'MAK', name: 'Makine Mühendisliği' });
  check('Dekanlık cannot create a department in another faculty -> 403', r.status === 403 && r.json.code === 'FACULTY_ACCESS_DENIED');
  const tf = (await call('GET', '/org/faculties', dean.token)).json.data.faculties;
  check('Dekanlık sees only its own faculty', tf.length === 1 && tf[0].code === 'TF');
  r = await call('POST', '/admin/departments', dean.token, { faculty: tf[0]._id, code: 'MAK', name: 'Makine Mühendisliği' });
  check('Dekanlık creates a department in its own faculty', r.status === 201);
  const mak = r.json.data.department;
  r = await call('POST', `/admin/departments/${mak._id}/head`, dean.token, { userId: can.user._id });
  check('Dekanlık assigns a department head', r.status === 200);
  const canAgain = await login('can.ozturk@selcuk.edu.tr', 'Ogretim2026!');
  check('assigned user becomes Bölüm Başkanı', canAgain.user.role === 'BOLUM_BASKANI');
  r = await call('GET', `/department/${mak._id}/definitions`, canAgain.token);
  check('new head reaches only the new department', r.status === 200 && (await call('GET', `/department/${BM._id}/definitions`, canAgain.token)).status === 403);
  r = await call('POST', `/admin/departments/${mak._id}/head/end`, dean.token, {});
  const canEnded = await login('can.ozturk@selcuk.edu.tr', 'Ogretim2026!');
  check('ending the headship removes the role and the access', r.status === 200 && canEnded.user.role === 'OGRETIM_ELEMANI' && (await call('GET', `/department/${mak._id}/definitions`, canEnded.token)).status === 403);
  r = await call('PATCH', `/admin/users/${ayse.user._id}/role`, dean.token, { role: 'BOLUM_BASKANI' });
  check('Bölüm Başkanı role cannot be given without a department assignment -> 400', r.status === 400);
  r = await call('POST', `/department/${BM._id}/offerings/status`, dean.token, { termId: guz._id, definitionId: BM._id, status: 'AKTIF' });
  check('Dekanlık without a head assignment cannot open/close courses -> 403', r.status === 403);
  r = await call('GET', '/admin/audit-logs?action=DEPARTMENT_HEAD_ASSIGNED', dean.token);
  check('audit log records department head assignment with actor name', r.status === 200 && r.json.data.logs.some((l: Json) => l.actorName === 'Dekanlık Yönetimi'));
  r = await call('GET', '/admin/audit-logs', fatma.token);
  check('EEM head sees only EEM audit entries', r.status === 200 && r.json.data.logs.every((l: Json) => l.department === EEM._id));

  console.log('# 4. assistant assignment and immediate revocation');
  const bil301 = await findCourse(ayse.token, 'BIL301', 'active');
  r = await call('GET', `/courses/${bil301._id}`, zeynep.token);
  check('seeded assistant opens BIL301 as YARDIMCI', r.status === 200 && r.json.data.access.assignmentRole === 'YARDIMCI');
  r = await call('POST', `/courses/${bil301._id}/assistants`, zeynep.token, { userId: can.user._id });
  check('assistant cannot assign other assistants -> 403 RESPONSIBLE_ONLY', r.status === 403 && r.json.code === 'RESPONSIBLE_ONLY');
  r = await call('POST', `/courses/${bil301._id}/exams`, zeynep.token, { examType: 'QUIZ', evaluationType: 'OPEN_ENDED' });
  check('assistant can create an exam in the assigned course', r.status === 201);
  const zeynepQuiz = r.json.data.exam._id;
  r = await call('DELETE', `/exams/${zeynepQuiz}`, zeynep.token);
  check('assistant cannot delete exams -> 403', r.status === 403);
  const bil203 = await findCourse(ayse.token, 'BIL203', 'active');
  r = await call('GET', `/courses/${bil203._id}`, zeynep.token);
  check('assistant has no access to a course it is not assigned to -> 403', r.status === 403);
  r = await call('DELETE', `/courses/${bil301._id}/assistants/${zeynep.user._id}`, ayse.token, { reason: 'Dönem görevi bitti' });
  check('responsible instructor revokes the assistant', r.status === 200);
  r = await call('GET', `/courses/${bil301._id}`, zeynep.token);
  check('revoked assistant loses access immediately (same token) -> 403', r.status === 403);
  r = await call('GET', `/exams/${zeynepQuiz}`, zeynep.token);
  check('...including the exam it created -> 403', r.status === 403);
  r = await call('POST', `/courses/${bil301._id}/assistants`, ayse.token, { userId: zeynep.user._id });
  check('responsible instructor re-assigns the assistant', r.status === 201 && (await call('GET', `/courses/${bil301._id}`, zeynep.token)).status === 200);
  r = await call('POST', `/courses/${bil301._id}/assistants`, ayse.token, { userId: mehmet.user._id });
  check('a Bölüm Başkanı is not eligible as assistant -> 400', r.status === 400);
  r = await call('GET', '/admin/audit-logs?action=ASSISTANT_REVOKED', mehmet.token);
  check('assignment and revocation are in the audit log', r.json.data.logs.some((l: Json) => l.reason === 'Dönem görevi bitti'));
  await call('DELETE', `/exams/${zeynepQuiz}`, ayse.token);

  console.log('# 5-6. Bologna import, change review and version history');
  const wb = new ExcelJS.Workbook();
  const cs = wb.addWorksheet('Dersler');
  cs.addRow(['Ders Kodu', 'Ders Adı', 'Yarıyıl', 'Zorunlu/Seçmeli', 'Kredi', 'AKTS', 'Teori', 'Uygulama', 'Dersin Amacı', 'Dersin İçeriği', 'Ön Koşullar', 'Dersin Koordinatörü']);
  const sameText = (n: string) => [`${n} dersinin amacı (örnek veri).`, 'Örnek ders içeriği — sentetik geliştirme verisi.'];
  cs.addRow(['BIL301', 'Veri Yapıları ve Algoritmalar', 5, 'Zorunlu', 4, 7, 3, 2, 'Güncel amaç', 'Güncel içerik', 'BIL203', 'Dr. Örnek']);
  cs.addRow(['BIL203', 'Nesne Yönelimli Programlama', 3, 'Zorunlu', 3, 7, 3, 2, ...sameText('Nesne Yönelimli Programlama'), '', '']);
  cs.addRow(['BIL305', 'Veritabanı Yönetim Sistemleri', 5, 'Zorunlu', 3, 6, 3, 2, ...sameText('Veritabanı Yönetim Sistemleri'), '', '']);
  cs.addRow(['BIL499', 'Bitirme Projesi', 8, 'Zorunlu', 4, 10, 1, 6, 'Proje geliştirme', 'Proje', '', '']);
  const os = wb.addWorksheet('Öğrenme Çıktıları');
  os.addRow(['Ders Kodu', 'Çıktı Kodu', 'Açıklama']);
  ['Temel veri yapılarını açıklar.', 'Algoritma karmaşıklığını analiz eder.', 'Grafik algoritmalarını uygular.'].forEach((d, i) => os.addRow(['BIL301', `ÖÇ${i + 1}`, d]));
  ['Nesne yönelimli programlamanın temel kavramlarını açıklar.', 'Sınıf, kalıtım ve çok biçimlilik kullanarak program tasarlar.', 'Hata yönetimi, koleksiyonlar ve dosya işlemlerini uygular.'].forEach((d, i) => os.addRow(['BIL203', `ÖÇ${i + 1}`, d]));
  ['İlişkisel modeli açıklar.', 'SQL sorguları yazar.'].forEach((d, i) => os.addRow(['BIL305', `ÖÇ${i + 1}`, d]));
  os.addRow(['BIL499', 'ÖÇ1', 'Bir mühendislik problemini çözer.']);
  const bolognaXlsx = Buffer.from(await wb.xlsx.writeBuffer());

  // The completed BIL203 Ara Sınav takes its outcomes from Bologna version 1 before the update.
  const mid203 = ((await call('GET', `/courses/${bil203._id}`, ayse.token)).json.data.exams as Json[]).find((e) => e.examType === 'MIDTERM');
  r = await call('GET', `/exams/${mid203._id}/learning-outcomes/external`, ayse.token);
  check('Bologna outcomes offered to the exam (definition version 1)', r.json.data.available && r.json.data.definitionVersion === 1, r.json);
  r = await call('PUT', `/exams/${mid203._id}/learning-outcomes`, ayse.token, {
    outcomes: r.json.data.outcomes.map((o: Json, i: number) => ({ ...o, questions: [i * 6 + 1, i * 6 + 2] })),
    definitionVersion: 1,
  });
  check('exam stores the Bologna version of its outcomes (v1)', r.status === 200 && r.json.data.exam.outcomeSource?.version === 1 && r.json.data.exam.learningOutcomes.every((o: Json) => o.source === 'EXTERNAL'), r.json);

  r = await upload(`/department/${BM._id}/bologna/import-file`, mehmet.token, 'bologna.xlsx', bolognaXlsx);
  check('XLSX import creates a pending comparison', r.status === 201 && r.json.data.import.status === 'BEKLIYOR', r.json);
  const imp = r.json.data.import;
  const group = (t: string) => imp.items.filter((i: Json) => i.changeType === t).map((i: Json) => i.code);
  check('Yeni Dersler: BIL499', JSON.stringify(group('YENI')) === '["BIL499"]', group('YENI'));
  check('Güncellenen Dersler: BIL203, BIL301', JSON.stringify(group('GUNCELLENEN')) === '["BIL203","BIL301"]', group('GUNCELLENEN'));
  check('Değişmeyen Dersler: BIL305 (column "language" absent in source is not treated as a change)', JSON.stringify(group('DEGISMEYEN')) === '["BIL305"]', group('DEGISMEYEN'));
  check('Kaynakta Bulunamayan Dersler: the other 5 BM courses', group('KAYNAKTA_YOK').length === 5, group('KAYNAKTA_YOK'));
  const upd = imp.items.find((i: Json) => i.code === 'BIL301');
  const fields = upd.fieldChanges.map((f: Json) => f.field);
  check('field-level comparison (AKTS, credits, outcomes, extra source column)', ['ects', 'credits', 'outcomes', 'extra'].every((f) => fields.includes(f)) && !fields.includes('language'), fields);
  const ectsChange = upd.fieldChanges.find((f: Json) => f.field === 'ects');
  check('old/new values shown (AKTS 6 -> 7)', ectsChange.oldValue === 6 && ectsChange.newValue === 7);
  const beforeApply = (await call('GET', `/department/${BM._id}/definitions`, mehmet.token)).json.data.definitions.find((d: Json) => d.code === 'BIL301');
  check('nothing changes before approval', beforeApply.ects === 6 && beforeApply.version === 1);
  r = await call('POST', `/department/${BM._id}/bologna/imports/${imp._id}/apply`, fatma.token, { selectedCodes: ['BIL301'] });
  check('another department head cannot approve -> 403', r.status === 403);
  r = await call('POST', `/department/${BM._id}/bologna/imports/${imp._id}/apply`, mehmet.token, { selectedCodes: ['BIL203', 'BIL301', 'BIL499'], note: 'Bölüm kurulu kararı' });
  check('department head approves selected changes', r.status === 200 && r.json.data.import.appliedCount === 3, r.json);
  const defs = (await call('GET', `/department/${BM._id}/definitions`, mehmet.token)).json.data.definitions as Json[];
  const d301 = defs.find((d) => d.code === 'BIL301');
  check('BIL301 updated to version 2 (AKTS 7, extra kept, absent "language" field kept)', d301.version === 2 && d301.ects === 7 && d301.extra['Dersin Koordinatörü'] === 'Dr. Örnek' && d301.language === 'Türkçe');
  check('BIL499 created; missing courses were NOT deleted', defs.some((d) => d.code === 'BIL499') && defs.some((d) => d.code === 'BIL461' && d.sourceStatus === 'KAYNAKTA_VAR'));
  r = await call('GET', `/department/${BM._id}/definitions/${d301._id}/history`, mehmet.token);
  check('version history v2 + v1 with approver and field changes', r.json.data.versions.map((v: Json) => v.version).join() === '2,1' && r.json.data.versions[0].fieldChanges.length > 0 && !!r.json.data.versions[0].approvedBy);
  const mid203After = (await call('GET', `/exams/${mid203._id}`, ayse.token)).json.data.exam;
  check('finalized exam keeps the exact outcome version it used (v1 text)', mid203After.outcomeSource.version === 1 && mid203After.learningOutcomes[2].description === 'Hata yönetimi ve koleksiyon yapılarını uygular.');
  r = await call('GET', `/exams/${mid203._id}/learning-outcomes/external`, ayse.token);
  check('the approved new version (v2) is offered for new mappings', r.json.data.definitionVersion === 2 && r.json.data.outcomes[2].description === 'Hata yönetimi, koleksiyonlar ve dosya işlemlerini uygular.');

  const csv = 'Ders Kodu;Ders Adı;Yarıyıl;Tür;AKTS;Öğrenme Çıktıları\nBIL301;Veri Yapıları ve Algoritmalar;5;Zorunlu;8;ÖÇ1: Temel veri yapılarını açıklar. | ÖÇ2: Karmaşıklık analizi yapar.\n';
  r = await upload(`/department/${BM._id}/bologna/import-file`, mehmet.token, 'bologna.csv', Buffer.from(csv, 'utf8'));
  check('CSV import works (semicolon, outcomes column)', r.status === 201 && r.json.data.import.items.find((i: Json) => i.code === 'BIL301')?.incoming?.outcomes.length === 2, r.json);
  const csvImport = r.json.data.import._id;
  r = await upload(`/department/${BM._id}/bologna/import-file`, mehmet.token, 'bologna.json', Buffer.from(JSON.stringify({ courses: [{ code: 'BIL301', name: 'Veri Yapıları', ects: 9, outcomes: [{ code: 'ÖÇ1', description: 'X' }] }] })));
  check('JSON import works', r.status === 201);
  const jsonImport = r.json.data.import._id;
  r = await call('POST', `/department/${BM._id}/bologna/imports/${csvImport}/apply`, mehmet.token, { selectedCodes: ['BIL301'] });
  check('applying one pending import', r.status === 200);
  r = await call('POST', `/department/${BM._id}/bologna/imports/${jsonImport}/apply`, mehmet.token, { selectedCodes: ['BIL301'] });
  check('a comparison made against an older version is refused -> 409', r.status === 409, r.json);
  r = await call('POST', `/department/${BM._id}/bologna/imports/${jsonImport}/reject`, mehmet.token, { note: 'Eski karşılaştırma' });
  check('pending import can be rejected', r.status === 200);
  r = await call('POST', `/department/${BM._id}/bologna/fetch`, mehmet.token, { provider: 'API' });
  check('official Bologna API not configured -> clear Turkish message, no fake endpoint', r.status === 400 && r.json.message.includes('yapılandırılmamış'));
  r = await upload(`/department/${BM._id}/bologna/import-file`, mehmet.token, 'bologna.pdf', Buffer.from('%PDF-1.4'));
  check('unsupported file type rejected', r.status === 400);

  console.log('# 7. active / inactive course offerings (10 electives, 6 opened)');
  r = await call('POST', `/department/${EEM._id}/bologna/fetch`, fatma.token, { provider: 'SYNTHETIC' });
  check('synthetic development data is clearly labelled', r.status === 201 && r.json.data.import.source.type === 'SYNTHETIC' && r.json.data.import.warnings.some((w: string) => w.includes('SENTETİK')));
  await call('POST', `/department/${EEM._id}/bologna/imports/${r.json.data.import._id}/apply`, fatma.token, { selectedCodes: r.json.data.import.items.filter((i: Json) => i.changeType === 'YENI').map((i: Json) => i.code) });
  let rows = (await call('GET', `/department/${EEM._id}/offerings?termId=${guz._id}`, fatma.token)).json.data.rows as Json[];
  const electives = rows.filter((x) => x.definition.category === 'SECMELI');
  check('10 elective Bologna courses in EEM', electives.length === 10, electives.length);
  for (const e of electives.slice(0, 6)) await call('POST', `/department/${EEM._id}/offerings/status`, fatma.token, { termId: guz._id, definitionId: e.definition._id, status: 'AKTIF' });
  rows = (await call('GET', `/department/${EEM._id}/offerings?termId=${guz._id}`, fatma.token)).json.data.rows;
  const active = rows.filter((x) => x.definition.category === 'SECMELI' && x.offering?.offeringStatus === 'AKTIF');
  check('6 electives active, 4 not opened', active.length === 6 && rows.filter((x) => x.definition.category === 'SECMELI' && !x.offering).length === 4);
  const elective = active[0];
  await call('PUT', `/department/${EEM._id}/offerings/${elective.offering._id}/instructors`, fatma.token, { instructorIds: [fatma.user._id] });
  check('opened elective appears in the instructor workflow', !!(await findCourse(fatma.token, elective.definition.code, 'active')));
  r = await call('POST', `/department/${EEM._id}/offerings/status`, fatma.token, { termId: guz._id, definitionId: elective.definition._id, status: 'PASIF' });
  check('closing an offering does not delete it', r.status === 200 && r.json.data.offering._id === elective.offering._id);
  check('inactive offering disappears from the active list but stays in history', !(await findCourse(fatma.token, elective.definition.code, 'active')) && !!(await findCourse(fatma.token, elective.definition.code, 'all')));
  r = await call('POST', `/courses/${elective.offering._id}/exams`, fatma.token, { examType: 'MIDTERM', evaluationType: 'OPEN_ENDED' });
  check('no exam can be created in an inactive offering -> 403 COURSE_READ_ONLY', r.status === 403 && r.json.code === 'COURSE_READ_ONLY');
  r = await call('GET', `/courses/${elective.offering._id}`, fatma.token);
  check('inactive offering stays readable for assigned staff', r.status === 200 && r.json.data.access.writable === false);
  r = await call('GET', `/department/${EEM._id}/completion?termId=${guz._id}`, fatma.token);
  check('department completion monitoring lists offerings', r.status === 200 && r.json.data.offerings.length >= 7);

  console.log('# 8. academic term lifecycle');
  r = await call('POST', '/admin/terms', dean.token, { academicYear: '2027-2028', season: 'GUZ' });
  check('Dekanlık creates a term as TASLAK', r.status === 201 && r.json.data.term.status === 'TASLAK');
  const t2728 = r.json.data.term;
  r = await call('POST', `/admin/terms/${t2728._id}/status`, dean.token, { status: 'ARSIV' });
  check('invalid transition TASLAK -> ARSIV -> 400', r.status === 400);
  r = await call('POST', `/admin/terms/${t2728._id}/status`, mehmet.token, { status: 'ACIK' });
  check('department head cannot open terms -> 403', r.status === 403);
  for (const s of ['ACIK', 'KAPALI']) r = await call('POST', `/admin/terms/${t2728._id}/status`, dean.token, { status: s });
  check('TASLAK -> ACIK -> KAPALI', r.status === 200 && r.json.data.term.status === 'KAPALI' && r.json.data.term.statusHistory.length === 3);
  const old301 = ((await call('GET', '/courses?scope=all', ayse.token)).json.data.courses as Json[]).find((c) => c.courseCode === 'BIL301' && c.term?._id === bahar2526._id);
  r = await call('POST', `/courses/${old301._id}/exams`, ayse.token, { examType: 'MIDTERM', evaluationType: 'MULTIPLE_CHOICE' });
  check('closed term is read-only -> 403 COURSE_READ_ONLY', r.status === 403 && r.json.code === 'COURSE_READ_ONLY');

  console.log('# 9-10. mixed exams, repeatable components');
  const mixedStudents = generateStudents(12, 501, '2399010');
  const mixedKeys = generateAnswerKeys(1, 16, 77);
  const mixed = await runExam(ayse.token, bil203._id, 'QUIZ', mixedStudents, mixedKeys, 5, 'MIXED');
  const ms = mixed.studentResults.find((s: Json) => s.attended);
  const mcRaw = ms.questionResults.filter((q: Json) => q.status !== 'SCORED').reduce((a: number, q: Json) => a + q.earned, 0);
  check('mixed exam: total = automatic MC part + manual open part (no double counting)', mixed.status === 'COMPLETED' && mixed.maxScore === 100 && Math.abs(ms.rawScore - (Math.round(mcRaw * 100) / 100 + 12.5)) < 0.011, { raw: ms.rawScore, mcRaw });
  check('mixed exam: open questions numbered after MC questions (17, 18)', mixed.openQuestions.map((q: Json) => q.question).join() === '17,18' && mixed.totalQuestionCount === 18);
  r = await call('PUT', `/exams/${mixed._id}/learning-outcomes`, ayse.token, {
    outcomes: [
      { code: 'ÖÇ1', description: 'Birinci çıktı', questions: [1, 2, 17] },
      { code: 'ÖÇ2', description: 'İkinci çıktı', questions: [1, 3, 18] },
    ],
    complete: true,
  });
  check('one question linked to several learning outcomes (question 1 -> ÖÇ1 and ÖÇ2, incl. open questions)', r.status === 200 && r.json.data.exam.learningOutcomes.every((o: Json) => o.questions.includes(1)), r.json);
  r = await call('POST', `/courses/${bil203._id}/exams`, ayse.token, { examType: 'QUIZ', evaluationType: 'OPEN_ENDED' });
  check('second quiz gets sequence 2', r.status === 201 && r.json.data.exam.sequence === 2 && r.json.data.exam.label === 'Kısa Sınav 2');
  r = await call('POST', `/courses/${bil203._id}/exams`, ayse.token, { examType: 'HOMEWORK', evaluationType: 'OPEN_ENDED', title: 'Bağlı listeler' });
  const hw = r.json.data.exam;
  check('homework with title', r.status === 201 && hw.label === 'Ödev 1: Bağlı listeler');
  r = await call('POST', `/courses/${bil203._id}/exams`, ayse.token, { examType: 'MIDTERM', evaluationType: 'MULTIPLE_CHOICE' });
  check('non-repeatable component (Ara Sınav) still unique -> 409', r.status === 409 && r.json.code === 'EXAM_EXISTS');

  console.log('# 11. cancelled questions');
  const cStudents = generateStudents(10, 601, '2398010');
  const cKeys = generateAnswerKeys(1, 20, 88);
  const cExamCreate = await call('POST', `/courses/${bil203._id}/exams`, ayse.token, { examType: 'PRACTICE', evaluationType: 'MULTIPLE_CHOICE' });
  const cId = cExamCreate.json.data.exam._id;
  await upload(`/exams/${cId}/files/class-list`, ayse.token, 'l.xlsx', await classListSpreadsheet(cStudents));
  await upload(`/exams/${cId}/files/optical`, ayse.token, 'o.txt', encodeOpticalFile(simulateSheets(cStudents, cKeys, 9).map((s) => formatOpticalLine(s))));
  await call('POST', `/exams/${cId}/steps/upload/complete`, ayse.token);
  r = await call('PUT', `/exams/${cId}/answer-key`, ayse.token, keyPayload(cKeys, 100, { cancelledQuestions: [3], cancelPolicy: 'TAM_PUAN' }));
  let s0 = r.json.data.exam.studentResults.find((s: Json) => s.attended);
  const q3 = s0.questionResults.find((q: Json) => q.question === 3);
  const correctOthers = s0.questionResults.filter((q: Json) => q.status === 'CORRECT').length;
  check('TAM_PUAN: cancelled question gives everybody its points', q3.status === 'CANCELLED' && q3.earned === 5 && s0.rawScore === (correctOthers + 1) * 5, { q3, raw: s0.rawScore, correctOthers });
  r = await call('PUT', `/exams/${cId}/answer-key`, ayse.token, keyPayload(cKeys, 100, { cancelledQuestions: [3], cancelPolicy: 'PUANI_DAGIT' }));
  s0 = r.json.data.exam.studentResults.find((s: Json) => s.attended);
  check('PUANI_DAGIT: score rescaled over the remaining 19 questions', Math.abs(s0.rawScore - Math.round(((correctOthers * 5 * 100) / 95) * 100) / 100) < 0.011, { raw: s0.rawScore });
  r = await call('PUT', `/exams/${cId}/answer-key`, ayse.token, keyPayload(cKeys, 100, { cancelledQuestions: [21] }));
  check('cancelling a non-existent question -> 400', r.status === 400);
  r = await call('GET', '/audit/logs?action=ANSWER_KEY_SAVED', ayse.token);
  check('answer-key changes are audited for the course team', r.status === 200 && r.json.data.logs.some((l: Json) => l.summary.includes('iptal: 3')), r.json.data?.logs?.[0]);
  r = await call('GET', '/admin/audit-logs?action=ANSWER_KEY_SAVED', mehmet.token);
  check('the head sees the action but not the key details', r.status === 200 && r.json.data.logs.length > 0 && !r.json.data.logs.some((l: Json) => l.summary.includes('iptal: 3')), r.json.data?.logs?.[0]);

  console.log('# 12-14, 16. professor sample files, uncertain numbers, answer-key candidates, booklet mapping');
  const opticalPath = path.join(FIXTURES, 'ornek_optik_cikti.txt');
  const listPath = path.join(FIXTURES, 'Sinif_Listesi.xlsx');
  const templates = (await call('GET', '/org/optical-templates', ayse.token)).json.data.templates as Json[];
  const tfTemplate = templates.find((t) => t.name.startsWith('Teknoloji Fakültesi'));
  if (!fs.existsSync(opticalPath) || !fs.existsSync(listPath)) {
    skip('professor sample files', `not found in ${FIXTURES}`);
  } else {
    const pId = (await call('POST', `/courses/${bil203._id}/exams`, ayse.token, { examType: 'PROJECT', evaluationType: 'MULTIPLE_CHOICE' })).json.data.exam._id;
    r = await upload(`/exams/${pId}/files/class-list`, ayse.token, 'Sinif_Listesi.xlsx', fs.readFileSync(listPath));
    check('Sinif_Listesi.xlsx: 17 students, empty SINAVNOTU column ignored', r.status === 200 && r.json.data.exam.studentResults.length === 17, r.json);
    r = await upload(`/exams/${pId}/files/optical?templateId=${tfTemplate._id}`, ayse.token, 'ornek_optik_cikti.txt', fs.readFileSync(opticalPath));
    const pe = r.json.data.exam;
    check('optical sample: 15 student records with 25 answers', r.status === 200 && pe.opticalRecords.length === 15 && pe.detectedQuestionCount === 25, r.json);
    check('two 000000000 lines are answer-key candidates (A and B), not students', pe.answerKeyCandidates.length === 2 && pe.answerKeyCandidates.map((c: Json) => c.bookletType).join() === 'A,B' && !pe.opticalRecords.some((x: Json) => /^0+$/.test(x.studentNumber)));
    // No names from the sample files are written into the code or the test output.
    const turkishNames = (pe.opticalRecords as Json[]).map((x) => x.studentName as string).filter((n) => /[ĞÜŞİÖÇ]/.test(n));
    check('Turkish characters preserved in optical names (Windows-1254 decoded, ≥2 names with Ğ/Ü/Ş/İ/Ö/Ç, no "?" replacements)', turkishNames.length >= 2 && !(pe.opticalRecords as Json[]).some((x) => /[?�]/.test(x.studentName)), turkishNames.length);
    check('exam stores the template version it was parsed with', pe.opticalTemplate?.name === tfTemplate.name && pe.opticalTemplate.version === tfTemplate.currentVersion);
    check('code at column 19 is read as-is, not interpreted', pe.opticalRecords.every((x: Json) => x.examTypeCode === '1'));
    r = await call('POST', `/exams/${pId}/steps/upload/complete`, ayse.token);
    const keysFromCandidates = Object.fromEntries(pe.answerKeyCandidates.map((c: Json) => [c.bookletType, c.answers]));
    r = await call('PUT', `/exams/${pId}/answer-key`, ayse.token, keyPayload(keysFromCandidates, 100, { source: 'optik dosyadaki cevap anahtarı adayı satırı' }));
    check('teacher approves the candidate keys by saving them', r.status === 200 && r.json.data.exam.booklets.length === 2, r.json);
    let mv = (await call('GET', `/exams/${pId}/matching`, ayse.token)).json.data;
    check('matching: 13 exact, 2 uncertain (needs review), 2 without optical', mv.summary.matched === 13 && mv.summary.needsReview === 2 && mv.summary.unmatched === 2, mv.summary);
    const review = mv.students.filter((x: Json) => x.status === 'NEEDS_REVIEW');
    check('uncertain numbers are suggestions only (NUMBER_TYPO), never auto-assigned', review.every((x: Json) => x.candidates[0]?.reason === 'NUMBER_TYPO' && !x.record), review.map((x: Json) => [x.studentNumber, x.candidates[0]?.studentNumber]));
    r = await call('POST', `/exams/${pId}/steps/matching/complete`, ayse.token);
    check('cannot complete matching before the teacher decides -> 400', r.status === 400);
    for (const st of review) {
      r = await call('PUT', `/exams/${pId}/matching/students/${st.studentId}`, ayse.token, { opticalRecordId: st.candidates[0].opticalRecordId, confirmSuggestion: true });
    }
    mv = r.json.data.matching;
    check('after explicit confirmation: 15 matched, 2 absent', mv.summary.matched === 15 && mv.summary.canComplete === true, mv.summary);
    r = await call('PUT', `/exams/${pId}/canonical-map`, ayse.token, { mappings: [{ booklet: 'B', positions: [1, 1, ...Array.from({ length: 23 }, (_, i) => i + 3)] }] });
    check('booklet mapping: duplicate reference -> 400', r.status === 400 && r.json.message.includes('birden fazla'), r.json);
    r = await call('PUT', `/exams/${pId}/canonical-map`, ayse.token, { mappings: [{ booklet: 'B', positions: [1, 2, 3] }] });
    check('booklet mapping: missing questions -> 400', r.status === 400);
    r = await call('PUT', `/exams/${pId}/canonical-map`, ayse.token, { mappings: [{ booklet: 'C', positions: Array.from({ length: 25 }, (_, i) => i + 1) }] });
    check('booklet mapping: unknown booklet -> 400', r.status === 400);
    r = await call('PUT', `/exams/${pId}/answer-key`, ayse.token, keyPayload(keysFromCandidates, 100, { cancelledQuestions: [1] }));
    check('cancelling in a 2-booklet exam requires the mapping first -> 400', r.status === 400 && r.json.message.includes('Eşlemesi'));
    // Test permutation (the teacher's input): B question k+... = A question k, reversed order.
    const reversed = Array.from({ length: 25 }, (_, i) => 25 - i);
    r = await call('PUT', `/exams/${pId}/canonical-map`, ayse.token, { mappings: [{ booklet: 'B', positions: reversed }] });
    check('valid booklet mapping saved', r.status === 200 && r.json.data.exam.missingBookletMappings.length === 0);
    r = await call('PUT', `/exams/${pId}/answer-key`, ayse.token, keyPayload(keysFromCandidates, 100, { cancelledQuestions: [1] }));
    const graded = r.json.data.exam.studentResults.filter((x: Json) => x.attended);
    const okA = graded.filter((x: Json) => x.bookletType === 'A').every((x: Json) => x.questionResults.find((q: Json) => q.question === 1).status === 'CANCELLED');
    const okB = graded.filter((x: Json) => x.bookletType === 'B').every((x: Json) => x.questionResults.find((q: Json) => q.question === 25).status === 'CANCELLED' && x.questionResults.find((q: Json) => q.question === 1).status !== 'CANCELLED');
    check('cancelled canonical question 1 = A-1 and B-25 (via mapping)', r.status === 200 && okA && okB, r.json?.message);
  }

  console.log('# 15. multiple optical templates and versions');
  const tpl = {
    name: 'Test şablonu',
    encoding: 'windows-1254',
    fields: { studentNumber: { startIndex: 1, endIndex: 9 }, studentName: { startIndex: 22, endIndex: 42 }, bookletType: { startIndex: 21, endIndex: 21 }, examType: null, answers: { startIndex: 43, endIndex: 67 } },
    answerKeyRule: { enabled: true, studentNumberPattern: '^0+$' },
  };
  r = await call('POST', '/admin/optical-templates', dean.token, { ...tpl, fields: { ...tpl.fields, studentName: { startIndex: 5, endIndex: 30 } } });
  check('overlapping fields rejected -> 400', r.status === 400 && r.json.message.includes('çakışıyor'));
  r = await call('POST', '/admin/optical-templates', dean.token, tpl);
  check('Dekanlık creates a named template (v1)', r.status === 201 && r.json.data.template.currentVersion === 1);
  const tId = r.json.data.template._id;
  r = await call('PUT', `/admin/optical-templates/${tId}`, dean.token, { ...tpl, note: 'cevaplar 30 soru', fields: { ...tpl.fields, answers: { startIndex: 43, endIndex: 72 } } });
  check('editing creates version 2, v1 kept', r.status === 200 && r.json.data.template.currentVersion === 2 && r.json.data.template.versions.length === 2);
  if (fs.existsSync(opticalPath)) {
    r = await upload('/admin/optical-templates/preview', dean.token, 'ornek.txt', fs.readFileSync(opticalPath), { layout: JSON.stringify(tpl) });
    check('parsing preview: 15 records, 2 key candidates, nothing stored', r.status === 200 && r.json.data.preview.recordCount === 15 && r.json.data.preview.answerKeyCandidates.length === 2, r.json);
    const projectExam = ((await call('GET', `/courses/${bil203._id}`, ayse.token)).json.data.exams as Json[]).find((e) => e.examType === 'PROJECT');
    await call('PUT', `/admin/optical-templates/${tfTemplate._id}`, dean.token, { ...tpl, name: tfTemplate.name, note: 'yeni sürüm' });
    const pe2 = (await call('GET', `/exams/${projectExam._id}`, ayse.token)).json.data.exam;
    check('changing a template does not alter an exam parsed with the old version', pe2.opticalTemplate.version === 1 && pe2.opticalRecords.length === 15);
  }

  console.log('# 17-18, 20. weighted term grade, Bütünleme replacing Final, historical preservation');
  const examsOf203 = (await call('GET', `/courses/${bil203._id}`, ayse.token)).json.data.exams as Json[];
  const mid = (await call('GET', `/exams/${examsOf203.find((e) => e.examType === 'MIDTERM')._id}`, ayse.token)).json.data.exam;
  const fin = (await call('GET', `/exams/${examsOf203.find((e) => e.examType === 'FINAL')._id}`, ayse.token)).json.data.exam;
  // Bütünleme for the first 10 Final students.
  const finStudents = fin.studentResults.slice(0, 10).map((s: Json) => ({ studentNumber: s.studentNumber, fullName: s.fullName }));
  await runExam(ayse.token, bil203._id, 'MAKEUP', finStudents, generateAnswerKeys(1, 20, 999), 21);
  let te = (await call('GET', `/courses/${bil203._id}/term-evaluation`, ayse.token)).json.data;
  // Independent calculation: component % = exam score / max * 100 (absent = 0); weights from the policy (40/60).
  const pctOf = (exam: Json, no: string) => {
    const r0 = exam.studentResults.find((x: Json) => x.studentNumber === no);
    return r0 && r0.attended && r0.finalScore !== null ? (r0.finalScore / exam.maxScore) * 100 : 0;
  };
  const target = fin.studentResults.find((s: Json) => s.attended && !finStudents.some((x: Json) => x.studentNumber === s.studentNumber) && mid.studentResults.find((m: Json) => m.studentNumber === s.studentNumber)?.attended);
  const tr = te.preview.results.find((x: Json) => x.studentNumber === target.studentNumber);
  const expected = Math.round((0.4 * pctOf(mid, target.studentNumber) + 0.6 * pctOf(fin, target.studentNumber)) * 100) / 100;
  check('weighted term score = 40% Ara Sınav + 60% Final (configured, not hard-coded)', Math.abs(tr.termScore - expected) < 0.011, { got: tr.termScore, expected });
  const absent = fin.studentResults.find((s: Json) => !s.attended);
  const ar = te.preview.results.find((x: Json) => x.studentNumber === absent.studentNumber);
  check('absent student: Final marked "Sınava girmedi"', ar.components.find((c: Json) => c.examType === 'FINAL').note === 'Sınava girmedi', ar);
  const letters = te.preview.policy.letterGrades as Json[];
  const expLetter = pctOf(fin, target.studentNumber) < 50 ? 'FF' : letters.find((l) => tr.termScore >= l.minScore).letter;
  check('letter grade from the configured table (incl. Final minimum 50)', tr.letter === expLetter, { letter: tr.letter, expLetter, final: target.finalScore });
  const mk = te.preview.results.find((x: Json) => x.studentNumber === finStudents[0].studentNumber);
  check('Bütünleme replaces Final for students who took it', mk.components.find((c: Json) => c.examType === 'FINAL').note === 'Bütünleme notu finalin yerine kullanıldı');
  check('letter distribution reported', te.preview.letterDistribution.reduce((a: number, l: Json) => a + l.count, 0) === te.preview.results.length);
  r = await call('POST', `/courses/${bil203._id}/term-evaluation/finalize`, zeynep.token, {});
  check('assistant cannot finalize term grades -> 403', r.status === 403);
  r = await call('POST', `/courses/${bil203._id}/term-evaluation/finalize`, ayse.token, {});
  check('responsible instructor finalizes term grades', r.status === 200 && r.json.data.finalized && !r.json.data.stale);
  const frozen = JSON.stringify(r.json.data.finalized.results);
  r = await call('POST', '/admin/assessment-policies', dean.token, {
    effectiveTermId: guz._id,
    components: [{ examType: 'MIDTERM', weight: 50 }, { examType: 'FINAL', weight: 50 }],
    makeupReplacesFinal: true,
    passingScore: 60,
    minFinalScore: null,
    letterGrades: letters,
    cancelPolicy: 'TAM_PUAN',
    note: 'Yeni yönetmelik',
  });
  check('Dekanlık saves institution policy version 2 (effective 2026-2027 Güz)', r.status === 201 && r.json.data.policy.version === 2);
  te = (await call('GET', `/courses/${bil203._id}/term-evaluation`, ayse.token)).json.data;
  check('new rule applies to the live preview', te.preview.policy.kurum.version === 2 && te.preview.policy.components[0].weight === 50);
  check('finalized results are NOT recalculated by the new rule', JSON.stringify(te.finalized.results) === frozen && te.finalized.policy.kurumVersion === 1);
  r = await call('POST', `/courses/${bil203._id}/term-evaluation/finalize`, ayse.token, {});
  check('re-finalizing requires a reason -> 400', r.status === 400);
  const s1 = mid.studentResults.find((s: Json) => s.attended);
  await call('PUT', `/exams/${mid._id}/results/${s1._id}/score`, ayse.token, { newValue: 1, reason: 'Kontrol hatası düzeltildi' });
  te = (await call('GET', `/courses/${bil203._id}/term-evaluation`, ayse.token)).json.data;
  check('grade change after finalization is flagged (stale), snapshot unchanged', te.stale === true && JSON.stringify(te.finalized.results) === frozen);
  const midAfter = (await call('GET', `/exams/${mid._id}`, ayse.token)).json.data.exam;
  const hist = midAfter.studentResults.find((s: Json) => s._id === s1._id).history.at(-1);
  check('grade history shows old/new value, reason, user id and name', hist.oldValue !== undefined && hist.newValue === 1 && hist.reason === 'Kontrol hatası düzeltildi' && hist.changedBy === ayse.user._id && hist.changedByName === 'Ayşe Yılmaz');
  r = await call('GET', `/exams/${mid._id}/analysis`, ayse.token);
  check('grade correction is reflected in statistics', r.json.data.analysis.lowest === 1);

  console.log('# archive: archived terms are not affected by new settings');
  for (const s of ['KAPALI', 'ARSIV']) r = await call('POST', `/admin/terms/${guz._id}/status`, dean.token, { status: s });
  check('archiving freezes term-end results of offerings', r.status === 200 && r.json.data.snapshot.finalized >= 1, r.json);
  r = await call('POST', `/admin/terms/${guz._id}/status`, dean.token, { status: 'ACIK' });
  check('archive is final -> 400', r.status === 400);
  r = await call('POST', `/courses/${bil301._id}/exams`, ayse.token, { examType: 'FINAL', evaluationType: 'MULTIPLE_CHOICE' });
  check('archived term is read-only -> 403', r.status === 403 && r.json.code === 'COURSE_READ_ONLY');
  const t301 = (await call('GET', `/courses/${bil301._id}/term-evaluation`, ayse.token)).json.data;
  check('archived offering has a DONEM_ARSIVI snapshot', t301.finalized?.origin === 'DONEM_ARSIVI');

  console.log('# 19. safe migration on a copy of a backup');
  const backup = process.env.SDS_MIGRATION_BACKUP;
  if (!backup || !fs.existsSync(path.join(backup, 'manifest.json'))) {
    skip('migration on backup copy', 'SDS_MIGRATION_BACKUP not set');
  } else {
    const target = 'sds_p3_migration_check';
    const env = { ...process.env, MONGODB_URI: `mongodb://127.0.0.1:27017/${target}` };
    const run = (args: string) => execSync(`npx tsx ${args}`, { cwd: path.resolve(__dirname, '..'), env, encoding: 'utf8' });
    run(`src/scripts/dbBackup.ts restore --from "${backup}" --to ${target} --replace`);
    const conn = await mongoose.createConnection(env.MONGODB_URI).asPromise();
    const snapshot = async () => JSON.stringify((await conn.db!.collection('exams').find().sort({ _id: 1 }).toArray()).map((e) => e.studentResults.map((s: Json) => [s.studentNumber, s.rawScore, s.finalScore, s.manualScore])));
    const gradesBefore = await snapshot();
    const rolesBefore = await conn.db!.collection('users').distinct('role');
    const dry = run('src/migrations/run.ts');
    check('dry run reports and changes nothing', dry.includes('Dry-run') && JSON.stringify(await conn.db!.collection('users').distinct('role')) === JSON.stringify(rolesBefore));
    const applied = run('src/migrations/run.ts --apply');
    check('apply takes a verified backup first', applied.includes('Yedek alındı ve doğrulandı'));
    const roles = (await conn.db!.collection('users').distinct('role')).sort();
    check('legacy roles mapped (no Bölüm Başkanı granted automatically)', roles.every((x: string) => ['DEKANLIK', 'OGRETIM_ELEMANI'].includes(x)), roles);
    const idx = (await conn.db!.collection('courses').indexes()).map((i) => i.name);
    check('obsolete unique index replaced by offeringKey', !idx.includes('courseCode_1_academicYear_1') && idx.includes('offeringKey_1'), idx);
    check('grades identical after migration', (await snapshot()) === gradesBefore);
    check('legacy courses left unmapped (semester not guessed)', (await conn.db!.collection('courses').countDocuments({ term: null })) === (await conn.db!.collection('courses').countDocuments()));
    const again = run('src/migrations/run.ts --apply');
    check('migration is idempotent (nothing pending on second run)', again.includes('bekleyen migration yok'));
    await conn.db!.dropDatabase();
    await conn.close();
  }

  console.log(`\n${pass} passed, ${fail} failed${skipped ? `, ${skipped} skipped` : ''}`);
  process.exit(fail ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
