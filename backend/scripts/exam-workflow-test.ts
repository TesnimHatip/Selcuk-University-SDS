/**
 * End-to-end API test of the Phase 2 exam workflow.
 * Needs a freshly seeded TEST database, generated samples and a running backend:
 *   MONGODB_URI=mongodb://127.0.0.1:27017/sds_test npm run seed -- --force && npm run samples
 *   MONGODB_URI=... PORT=5001 npm run dev   +   API_URL=http://localhost:5001/api npm run test:exams
 * It creates exams, so run `npm run seed` again afterwards.
 */
import fs from 'fs';
import path from 'path';
import { generateAnswerKeys, generateStudents } from '../src/scripts/sampleData';

const BASE = process.env.API_URL ?? 'http://localhost:5000/api';
const SAMPLES = path.resolve(__dirname, '../../samples');
let pass = 0;
let fail = 0;

function check(name: string, cond: unknown, extra: unknown = '') {
  if (cond) {
    pass++;
    console.log(`  PASS ${name}`);
  } else {
    fail++;
    console.log(`  FAIL ${name} ${typeof extra === 'string' ? extra : JSON.stringify(extra).slice(0, 600)}`);
  }
}

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(method: string, url: string, token?: string, body?: unknown): Promise<{ status: number; json: Json }> {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function upload(url: string, token: string, fileName: string, data?: Buffer): Promise<{ status: number; json: Json }> {
  const form = new FormData();
  const buffer = data ?? fs.readFileSync(path.join(SAMPLES, fileName));
  form.append('file', new Blob([buffer]), fileName);
  const res = await fetch(BASE + url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function login(email: string, password: string): Promise<string> {
  const r = await call('POST', '/auth/login', undefined, { email, password });
  return r.json.data.token;
}

function keyPayload(keys: Record<string, string[]>, maxScore = 100, extra: Partial<Json> = {}) {
  const codes = Object.keys(keys);
  const questionCount = keys.A.length;
  return {
    maxScore,
    questionCount,
    bookletCount: codes.length,
    distributeEvenly: true,
    allowMultipleAnswers: false,
    booklets: codes.map((code) => ({
      code,
      answerKey: keys[code].map((a, i) => ({ question: i + 1, accepted: [a], points: 0 })),
    })),
    // Phase 4 (E3): a reason is required once an approved key exists; harmless before that.
    reason: 'Test: cevap anahtarı kaydı',
    ...extra,
  };
}

/** Independent score calculation used to verify the server's grading. */
function expectedCorrect(answers: string[], key: string[][]) {
  let correct = 0;
  key.forEach((accepted, i) => {
    if (accepted.includes(answers[i] ?? '')) correct++;
  });
  return correct;
}

function verifyGrades(name: string, exam: Json, keys: Record<string, string[][]>) {
  const records = new Map<string, Json>(exam.opticalRecords.map((r: Json) => [r._id, r]));
  let checked = 0;
  let mismatches = 0;
  for (const s of exam.studentResults) {
    if (!s.opticalRecordId) continue;
    const record = records.get(s.opticalRecordId);
    const booklet = exam.bookletCount === 1 ? 'A' : s.bookletOverride || record.bookletType;
    if (s.bookletType !== booklet) mismatches++;
    const correct = expectedCorrect(record.answers, keys[booklet]);
    if (s.correctCount !== correct) mismatches++;
    if (s.correctCount + s.wrongCount + s.blankCount !== exam.questionCount) mismatches++;
    checked++;
  }
  check(`${name}: ${checked} students graded against their own booklet`, checked > 0 && mismatches === 0, { mismatches });
}

const asAccepted = (keys: Record<string, string[]>) =>
  Object.fromEntries(Object.entries(keys).map(([c, k]) => [c, k.map((a) => [a])]));

async function main() {
  const ayse = await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!');
  const mehmet = await login('mehmet.kaya@selcuk.edu.tr', 'Ogretim2026!');

  const courses: Json[] = (await call('GET', '/courses?academicYear=2026-2027', ayse)).json.data.courses;
  const bil301 = courses.find((c) => c.courseCode === 'BIL301');
  const bil203 = courses.find((c) => c.courseCode === 'BIL203');
  const mehmetCourses: Json[] = (await call('GET', '/courses?academicYear=2026-2027', mehmet)).json.data.courses;
  const bil401 = mehmetCourses.find((c) => c.courseCode === 'BIL401');

  console.log('# exam creation and authorization');
  let r = await call('GET', `/courses/${bil301._id}`, ayse);
  check('course detail returns exam summaries (seeded Vize in progress)', r.json.data.exams.find((e: Json) => e.examType === 'MIDTERM')?.status === 'IN_PROGRESS' && !r.json.data.exams.some((e: Json) => e.examType === 'FINAL'), r.json);
  r = await call('POST', `/courses/${bil301._id}/exams`, ayse, { examType: 'FINAL', evaluationType: 'MULTIPLE_CHOICE' });
  check('create Final (çoktan seçmeli)', r.status === 201 && r.json.data.exam.evaluationType === 'MULTIPLE_CHOICE' && r.json.data.exam.academicYear === '2026-2027', r.json);
  const finalId = r.json.data.exam._id;
  r = await call('POST', `/courses/${bil301._id}/exams`, ayse, { examType: 'FINAL', evaluationType: 'OPEN_ENDED' });
  check('duplicate exam type for course -> 409 EXAM_EXISTS', r.status === 409 && r.json.code === 'EXAM_EXISTS');
  r = await call('POST', `/courses/${bil301._id}/exams`, ayse, { examType: 'QUIZ', evaluationType: 'X' });
  check('invalid exam/evaluation type -> 400', r.status === 400);
  r = await call('GET', `/exams/${finalId}`, mehmet);
  check('teacher not assigned to the course cannot open the exam -> 403', r.status === 403);
  r = await call('PUT', `/exams/${finalId}/answer-key`, mehmet, keyPayload(generateAnswerKeys(1, 5)));
  check('...nor modify it -> 403', r.status === 403);
  r = await upload(`/exams/${finalId}/files/optical`, mehmet, 'optik-tek-kitapcik.txt');
  check('...nor upload files to it -> 403', r.status === 403);
  r = await call('GET', `/exams/${finalId}`);
  check('no token -> 401', r.status === 401);

  console.log('# step 1: file validation');
  r = await upload(`/exams/${finalId}/files/optical`, ayse, 'sinif-listesi.xlsx');
  check('wrong extension for optical file -> 400 Turkish', r.status === 400 && r.json.message.includes('.txt'), r.json);
  r = await upload(`/exams/${finalId}/files/optical`, ayse, 'bos.txt', Buffer.alloc(0));
  check('empty optical file -> 400', r.status === 400 && r.json.message.includes('boş'), r.json);
  r = await upload(`/exams/${finalId}/files/optical`, ayse, 'bozuk.txt', Buffer.from([0, 1, 2, 3, 0, 255]));
  check('binary/malformed optical file -> 400', r.status === 400, r.json);
  r = await upload(`/exams/${finalId}/files/optical`, ayse, 'kisa.txt', Buffer.from('123\n45\n'));
  check('optical file without valid records -> 400', r.status === 400, r.json);
  r = await upload(`/exams/${finalId}/files/class-list`, ayse, 'liste.xlsx', Buffer.from('not a zip'));
  check('malformed .xlsx -> 400', r.status === 400 && r.json.message.includes('.xlsx'), r.json);
  r = await upload(`/exams/${finalId}/files/class-list`, ayse, 'sinif-listesi-tekrarli.xlsx');
  check('class list with duplicate student numbers -> 400 listing them', r.status === 400 && r.json.message.includes('tekrar eden'), r.json);
  r = await upload(`/exams/${finalId}/files/optical`, ayse, 'buyuk.txt', Buffer.alloc(3 * 1024 * 1024, 65));
  check('optical file over 2 MB -> 400', r.status === 400 && r.json.message.includes('boyutu'), r.json);
  r = await call('POST', `/exams/${finalId}/steps/upload/complete`, ayse);
  check('cannot complete step 1 without files', r.status === 400);
  r = await call('PUT', `/exams/${finalId}/answer-key`, ayse, keyPayload(generateAnswerKeys(1, 20, 101)));
  check('cannot skip to step 2 before step 1 -> 400', r.status === 400);

  console.log('# one booklet');
  r = await upload(`/exams/${finalId}/files/class-list`, ayse, 'sinif-listesi.xlsx');
  check('class list uploaded (40 students, Turkish names intact)', r.status === 200 && r.json.data.exam.studentResults.length === 40 && r.json.data.exam.studentResults.some((s: Json) => /[ğüşıöçİŞĞÜÖÇ]/.test(s.fullName)), r.json);
  r = await upload(`/exams/${finalId}/files/optical`, ayse, 'optik-tek-kitapcik.txt');
  check('optical file uploaded (Windows-1254 decoded)', r.status === 200 && r.json.data.exam.opticalRecords.length === 40 && r.json.data.exam.files.optical.encoding === 'windows-1254' && r.json.data.exam.opticalRecords.some((x: Json) => /[ĞÜŞİÖÇ]/.test(x.studentName)), r.json?.data?.exam?.files);
  check('upload stores file metadata only (sha256, size, uploader)', !!r.json.data.exam.files.optical.sha256 && r.json.data.exam.files.optical.size > 0);
  check('detected question count = 20 (or less if trailing blanks)', r.json.data.exam.detectedQuestionCount <= 20 && r.json.data.exam.detectedQuestionCount >= 18);
  r = await call('POST', `/exams/${finalId}/steps/upload/complete`, ayse);
  check('step 1 completed', r.status === 200 && r.json.data.exam.completedStep === 1);
  const tmpDir = path.resolve(__dirname, '../uploads/tmp');
  check('temporary upload files deleted after processing', !fs.existsSync(tmpDir) || fs.readdirSync(tmpDir).length === 0, fs.existsSync(tmpDir) ? fs.readdirSync(tmpDir) : []);

  const keys1 = generateAnswerKeys(1, 20, 101);
  r = await call('PUT', `/exams/${finalId}/answer-key`, ayse, keyPayload(keys1, 100, { distributeEvenly: false }));
  check('per-question points must add up to max score', r.status === 400 && r.json.message.includes('toplamı'), r.json);
  const missing = keyPayload(keys1);
  missing.booklets[0].answerKey[3].accepted = [];
  r = await call('PUT', `/exams/${finalId}/answer-key`, ayse, missing);
  check('missing correct answer -> 400', r.status === 400 && r.json.message.includes('4'), r.json);
  r = await call('PUT', `/exams/${finalId}/answer-key`, ayse, { ...missing, draft: true });
  check('incomplete key can be saved as draft (resume later)', r.status === 200 && r.json.data.exam.completedStep === 1);
  const multi = keyPayload(keys1);
  multi.booklets[0].answerKey[6].accepted = ['B', 'C'];
  r = await call('PUT', `/exams/${finalId}/answer-key`, ayse, multi);
  check('two accepted answers without the option -> 400', r.status === 400, r.json);
  const custom = keyPayload(keys1, 100, { distributeEvenly: false });
  custom.booklets[0].answerKey.forEach((a: Json, i: number) => (a.points = i < 10 ? 6 : 4));
  r = await call('PUT', `/exams/${finalId}/answer-key`, ayse, custom);
  check('custom per-question points (6 x 10 + 4 x 10 = 100) accepted', r.status === 200 && r.json.data.exam.booklets[0].answerKey[0].points === 6 && r.json.data.exam.completedStep === 2, r.json);
  r = await call('PUT', `/exams/${finalId}/answer-key`, ayse, keyPayload(keys1));
  check('dynamic distribution: 20 x 5 points', r.status === 200 && r.json.data.exam.booklets[0].answerKey.every((a: Json) => a.points === 5));
  r = await call('GET', `/exams/${finalId}/matching`, ayse);
  check('all 40 students matched automatically by student number', r.json.data.summary.matched === 40 && r.json.data.summary.canComplete, r.json.data.summary);
  r = await call('POST', `/exams/${finalId}/steps/matching/complete`, ayse);
  check('matching completed and graded', r.status === 200 && r.json.data.exam.completedStep === 3);
  verifyGrades('1 booklet', r.json.data.exam, asAccepted(keys1));
  const s0 = r.json.data.exam.studentResults[0];
  check('raw score = correct x 5', s0.rawScore === s0.correctCount * 5 && s0.finalScore === s0.rawScore, s0);

  console.log('# interrupted workflow and resume');
  const ayse2 = await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!');
  r = await call('GET', `/exams/${finalId}`, ayse2);
  check('new session: exam resumes at step 4 with key, matches and results', r.json.data.exam.completedStep === 3 && r.json.data.exam.booklets.length === 1 && r.json.data.exam.studentResults.filter((s: Json) => s.opticalRecordId).length === 40);

  console.log('# two booklets');
  r = await call('POST', `/courses/${bil301._id}/exams`, ayse, { examType: 'MAKEUP', evaluationType: 'MULTIPLE_CHOICE' });
  const makeupId = r.json.data.exam._id;
  await upload(`/exams/${makeupId}/files/class-list`, ayse, 'sinif-listesi.xlsx');
  await upload(`/exams/${makeupId}/files/optical`, ayse, 'optik-iki-kitapcik.txt');
  await call('POST', `/exams/${makeupId}/steps/upload/complete`, ayse);
  const keys2 = generateAnswerKeys(2, 20, 202);
  r = await call('PUT', `/exams/${makeupId}/answer-key`, ayse, keyPayload(keys2));
  check('2 independent booklet keys saved', r.status === 200 && r.json.data.exam.booklets.map((b: Json) => b.code).join('') === 'AB', r.json);
  r = await call('POST', `/exams/${makeupId}/steps/matching/complete`, ayse);
  verifyGrades('2 booklets', r.json.data.exam, asAccepted(keys2));
  const bookletsUsed = new Set(r.json.data.exam.studentResults.map((s: Json) => s.bookletType));
  check('students spread over booklets A and B', bookletsUsed.has('A') && bookletsUsed.has('B'));

  console.log('# multiple accepted answers');
  const multiKeys = keyPayload(keys2, 100, { allowMultipleAnswers: true });
  const exam2 = r.json.data.exam;
  const recordsById = new Map<string, Json>(exam2.opticalRecords.map((x: Json) => [x._id, x]));
  const target = exam2.studentResults.find((s: Json) => {
    const rec = recordsById.get(s.opticalRecordId);
    return s.bookletType === 'A' && rec.answers[6] && rec.answers[6] !== '*' && rec.answers[6] !== keys2.A[6];
  });
  multiKeys.booklets[0].answerKey[6].accepted = [keys2.A[6], recordsById.get(target.opticalRecordId).answers[6]];
  r = await call('PUT', `/exams/${makeupId}/answer-key`, ayse, multiKeys);
  const updated = r.json.data.exam.studentResults.find((s: Json) => s._id === target._id);
  check('question 7 accepts two options; stored as array', r.json.data.exam.booklets[0].answerKey[6].accepted.length === 2);
  check('student with the second option now gets question 7 right', updated.questionResults[6].status === 'CORRECT' && updated.correctCount === target.correctCount + 1, { before: target.correctCount, after: updated.correctCount });
  const acceptedKeys = asAccepted(keys2);
  acceptedKeys.A[6] = multiKeys.booklets[0].answerKey[6].accepted;
  verifyGrades('multiple accepted', r.json.data.exam, acceptedKeys);

  console.log('# four booklets');
  r = await call('POST', `/courses/${bil203._id}/exams`, ayse, { examType: 'MAKEUP', evaluationType: 'MULTIPLE_CHOICE' });
  const fourId = r.json.data.exam._id;
  await upload(`/exams/${fourId}/files/class-list`, ayse, 'sinif-listesi.xlsx');
  await upload(`/exams/${fourId}/files/optical`, ayse, 'optik-dort-kitapcik.txt');
  await call('POST', `/exams/${fourId}/steps/upload/complete`, ayse);
  const keys4 = generateAnswerKeys(4, 25, 404);
  r = await call('PUT', `/exams/${fourId}/answer-key`, ayse, keyPayload(keys4, 50));
  check('4 booklet keys (A-D), 25 questions, max 50', r.status === 200 && r.json.data.exam.booklets.length === 4 && r.json.data.exam.booklets[3].code === 'D', r.json);
  r = await call('POST', `/exams/${fourId}/steps/matching/complete`, ayse);
  verifyGrades('4 booklets', r.json.data.exam, asAccepted(keys4));
  check('scores never exceed max (50)', r.json.data.exam.studentResults.every((s: Json) => s.finalScore === null || s.finalScore <= 50));

  console.log('# matching problems (unmatched, conflict, review)');
  const vize = (await call('GET', `/courses/${bil301._id}`, ayse)).json.data.exams.find((e: Json) => e.examType === 'MIDTERM');
  r = await upload(`/exams/${vize._id}/files/optical`, ayse, 'optik-sorunlu.txt');
  check('re-upload over existing data needs confirmation -> 409', r.status === 409 && r.json.code === 'REPLACE_CONFIRMATION_REQUIRED', r.json);
  r = await upload(`/exams/${vize._id}/files/class-list?replace=true`, ayse, 'sinif-listesi.xlsx');
  r = await upload(`/exams/${vize._id}/files/optical?replace=true`, ayse, 'optik-sorunlu.txt');
  check('problem file accepted with line warnings', r.status === 200 && r.json.data.warnings.length >= 1 && r.json.data.exam.completedStep === 0, r.json?.data?.warnings);
  await call('POST', `/exams/${vize._id}/steps/upload/complete`, ayse);
  await call('PUT', `/exams/${vize._id}/answer-key`, ayse, keyPayload(keys2));
  r = await call('GET', `/exams/${vize._id}/matching`, ayse);
  let m = r.json.data;
  const students = generateStudents(40);
  const byNo = (n: string) => m.students.find((s: Json) => s.studentNumber === n);
  check('absent students listed as Eşleşmeyen', byNo(students[38].studentNumber).status === 'UNMATCHED' && byNo(students[39].studentNumber).status === 'UNMATCHED');
  check('two sheets with the same number -> Çakışan (not auto-assigned)', byNo(students[10].studentNumber).status === 'CONFLICT' && byNo(students[10].studentNumber).candidates.length === 2);
  check('extra leading zero -> Manuel Kontrol (suggestion only)', byNo(students[4].studentNumber).status === 'NEEDS_REVIEW' && byNo(students[4].studentNumber).candidates[0].reason === 'LEADING_ZEROS');
  check('one-digit typo -> Manuel Kontrol (suggestion only)', byNo(students[6].studentNumber).status === 'NEEDS_REVIEW' && byNo(students[6].studentNumber).candidates[0].reason === 'NUMBER_TYPO');
  check('missing booklet letter -> Manuel Kontrol (booklet)', byNo(students[8].studentNumber).reviewReason === 'BOOKLET');
  check('record not in class list shown as unassigned', m.unassignedRecords.some((x: Json) => x.studentNumber === '999999999' && x.issue === 'NOT_IN_CLASS_LIST'));
  check(`summary ${m.summary.matched} / ${m.summary.total}`, m.summary.matched === 34 && m.summary.total === 40 && !m.summary.canComplete, m.summary);
  r = await call('POST', `/exams/${vize._id}/steps/matching/complete`, ayse);
  check('cannot continue with unresolved conflicts -> 400', r.status === 400 && r.json.message.includes('çakışan'), r.json);

  const s5 = byNo(students[4].studentNumber);
  r = await call('PUT', `/exams/${vize._id}/matching/students/${s5.studentId}`, ayse, { opticalRecordId: s5.candidates[0].opticalRecordId, confirmSuggestion: true });
  check('teacher confirms suggested match', r.status === 200 && r.json.data.matching.students.find((s: Json) => s.studentId === s5.studentId).status === 'MATCHED');
  const s7 = byNo(students[6].studentNumber);
  r = await call('POST', `/exams/${vize._id}/matching/students/${s7.studentId}/dismiss`, ayse, { opticalRecordIds: [s7.candidates[0].opticalRecordId] });
  check('teacher rejects suggestion -> student becomes Eşleşmeyen', r.json.data.matching.students.find((s: Json) => s.studentId === s7.studentId).status === 'UNMATCHED');
  r = await call('PUT', `/exams/${vize._id}/matching/students/${s7.studentId}`, ayse, { opticalRecordId: s7.candidates[0].opticalRecordId });
  check('...then assigns the record manually', r.json.data.matching.students.find((s: Json) => s.studentId === s7.studentId).status === 'MATCHED');
  const s9 = byNo(students[8].studentNumber);
  r = await call('PUT', `/exams/${vize._id}/matching/students/${s9.studentId}/booklet`, ayse, { bookletType: 'E' });
  check('booklet outside the exam rejected', r.status === 400);
  r = await call('PUT', `/exams/${vize._id}/matching/students/${s9.studentId}/booklet`, ayse, { bookletType: 'A' });
  check('teacher sets missing booklet', r.json.data.matching.students.find((s: Json) => s.studentId === s9.studentId).status === 'MATCHED');
  const s11 = byNo(students[10].studentNumber);
  r = await call('PUT', `/exams/${vize._id}/matching/students/${s11.studentId}`, ayse, { opticalRecordId: s11.candidates[0].opticalRecordId });
  check('conflict resolved by choosing one sheet', r.json.data.matching.students.find((s: Json) => s.studentId === s11.studentId).status === 'MATCHED');
  const other = byNo(students[0].studentNumber);
  r = await call('PUT', `/exams/${vize._id}/matching/students/${other.studentId}`, ayse, { opticalRecordId: s11.candidates[0].opticalRecordId });
  check('same optical record cannot be assigned to two students -> 409', r.status === 409, r.json);
  m = (await call('GET', `/exams/${vize._id}/matching`, ayse)).json.data;
  check(`after resolution: ${m.summary.matched} / ${m.summary.total} matched, can continue`, m.summary.matched === 38 && m.summary.canComplete, m.summary);
  r = await call('POST', `/exams/${vize._id}/steps/matching/complete`, ayse);
  check('matching step completed', r.status === 200 && r.json.data.exam.completedStep === 3);
  const absent = r.json.data.exam.studentResults.find((s: Json) => s.studentNumber === students[39].studentNumber);
  check('absent student has no score', absent.attended === false && absent.finalScore === null);

  console.log('# step 4: manual adjustment, bonus, project scores');
  const exam4 = r.json.data.exam;
  const st = exam4.studentResults.find((s: Json) => s.attended && s.rawScore < 90);
  r = await call('PUT', `/exams/${vize._id}/results/${st._id}/score`, ayse, { newValue: st.rawScore + 7 });
  check('manual change without reason -> 400', r.status === 400);
  r = await call('PUT', `/exams/${vize._id}/results/${st._id}/score`, ayse, { newValue: 150, reason: 'Deneme' });
  check('manual score above max -> 400', r.status === 400);
  r = await call('PUT', `/exams/${vize._id}/results/${st._id}/score`, ayse, { newValue: st.rawScore + 7, reason: 'Soru 3 itirazı kabul edildi' });
  let after = r.json.data.exam.studentResults.find((s: Json) => s._id === st._id);
  const h = after.history[after.history.length - 1];
  check('manual score saved; raw score untouched', after.finalScore === st.rawScore + 7 && after.rawScore === st.rawScore && after.manualScore === st.rawScore + 7);
  check('audit entry: reason, oldValue, newValue, changedBy, changedAt', h.type === 'MANUAL_SCORE' && h.oldValue === st.finalScore && h.newValue === st.rawScore + 7 && h.reason.includes('itiraz') && !!h.changedBy && !!h.changedAt, h);
  r = await call('POST', `/exams/${vize._id}/results/bonus`, ayse, { studentIds: 'all', points: 5, reason: 'Ek soru bonusu' });
  const sample = r.json.data.exam.studentResults.find((s: Json) => s.attended && s.manualScore === null && s.rawScore <= 90);
  check('bonus added to all attending students', r.status === 200 && sample.bonus === 5 && sample.finalScore === sample.rawScore + 5, r.json.message);
  after = r.json.data.exam.studentResults.find((s: Json) => s._id === st._id);
  check('manual score still wins over bonus', after.finalScore === st.rawScore + 7 && after.bonus === 5);
  r = await call('PUT', `/exams/${vize._id}/results/${st._id}/score`, ayse, { newValue: null, reason: 'İtiraz geri çekildi' });
  after = r.json.data.exam.studentResults.find((s: Json) => s._id === st._id);
  check('restore automatic score (raw + bonus), audited', after.finalScore === st.rawScore + 5 && after.history.at(-1).type === 'MANUAL_SCORE_CLEARED');
  r = await upload(`/exams/${vize._id}/files/project-scores`, ayse, 'proje-notlari.xlsx');
  check('project scores: 30 matched, unknown number and invalid score reported', r.status === 200 && r.json.data.updated === 30 && r.json.data.errors.length === 2, r.json);
  r = await upload(`/exams/${vize._id}/files/project-scores`, ayse, 'sinif-listesi.xlsx');
  check('project file without "Proje Notu" column -> 400', r.status === 400, r.json);
  r = await call('POST', `/exams/${vize._id}/steps/grades/complete`, ayse);
  check('step 4 completed', r.status === 200 && r.json.data.exam.completedStep === 4);

  console.log('# step 5: learning outcomes');
  r = await call('PUT', `/exams/${vize._id}/learning-outcomes`, ayse, { outcomes: [], complete: true });
  check('cannot finish without learning outcomes', r.status === 400);
  r = await call('PUT', `/exams/${vize._id}/learning-outcomes`, ayse, { outcomes: [{ code: 'ÖÇ1', description: 'Temel kavramlar', questions: [1, 25] }] });
  check('question outside the exam rejected', r.status === 400);
  r = await call('PUT', `/exams/${vize._id}/learning-outcomes`, ayse, {
    outcomes: [
      { code: 'ÖÇ1', description: 'Programlama temel kavramlarını anlama ve uygulama', questions: [1, 2, 3, 4, 5, 6] },
      { code: 'ÖÇ2', description: 'Veri yapılarını seçme ve kullanma', questions: [] },
    ],
  });
  check('draft outcomes saved (incomplete allowed before finishing)', r.status === 200 && r.json.data.exam.learningOutcomes.length === 2);
  r = await call('PUT', `/exams/${vize._id}/learning-outcomes`, ayse, {
    outcomes: [
      { _id: r.json.data.exam.learningOutcomes[0]._id, code: 'ÖÇ1', description: 'Programlama temel kavramlarını anlama ve uygulama', questions: [1, 2, 3, 4, 5, 6] },
      { code: 'ÖÇ2', description: 'Veri yapılarını seçme ve kullanma', questions: [] },
    ],
    complete: true,
  });
  check('every outcome needs at least one question to finish', r.status === 400, r.json);
  r = await call('PUT', `/exams/${vize._id}/learning-outcomes`, ayse, {
    outcomes: [
      { code: 'ÖÇ1', description: 'Programlama temel kavramlarını anlama ve uygulama', questions: [1, 2, 3, 4, 5, 6] },
      { code: 'ÖÇ2', description: 'Veri yapılarını seçme ve kullanma', questions: [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] },
    ],
    complete: true,
  });
  check('exam completed', r.status === 200 && r.json.data.exam.status === 'COMPLETED' && r.json.data.exam.completedStep === 5);
  r = await call('GET', `/exams/${vize._id}/learning-outcomes/external`, ayse);
  // Phase 3: the offering is linked to its Bologna definition, so outcomes come from the approved version.
  check('"Öğrenme Çıktılarını Getir": outcomes of the approved Bologna version', r.status === 200 && r.json.data.available === true && r.json.data.definitionVersion === 1 && r.json.data.outcomes.length === 3, r.json);
  r = await call('GET', `/exams/${vize._id}/analysis`, ayse);
  check('basic analysis available', r.status === 200 && r.json.data.analysis.attendedCount === 38 && r.json.data.analysis.distribution.length === 10, r.json?.data?.analysis);
  r = await call('GET', `/courses/${bil301._id}`, ayse);
  // Phase 3: term evaluation opens with the first completed exam; missing plan components are reported there.
  check('course: 1 completed exam -> term evaluation available', r.json.data.termEvaluation.examCount === 1 && r.json.data.termEvaluation.enabled === true);
  r = await call('GET', `/courses/${bil203._id}`, ayse);
  check('BIL203: 2 completed seeded exams -> term evaluation enabled', r.json.data.termEvaluation.enabled === true);

  console.log('# changing the key after completion re-grades and keeps adjustments');
  const changedKey = keyPayload(keys2);
  changedKey.booklets[0].answerKey[0].accepted = ['A', 'B', 'C', 'D', 'E'];
  changedKey.allowMultipleAnswers = true;
  r = await call('PUT', `/exams/${vize._id}/answer-key`, ayse, changedKey);
  after = r.json.data.exam.studentResults.find((s: Json) => s._id === st._id);
  check('regraded, bonus and history kept, still completed', r.status === 200 && after.bonus === 5 && after.history.length >= 3 && r.json.data.exam.status === 'COMPLETED');

  console.log('# open-ended exam');
  r = await call('POST', `/courses/${bil401._id}/exams`, mehmet, { examType: 'MIDTERM', evaluationType: 'OPEN_ENDED' });
  const oe = r.json.data.exam;
  check('open-ended exam created with 4-step workflow', r.status === 201 && oe.steps.length === 4);
  r = await call('GET', `/exams/${oe._id}`, ayse);
  check('teacher of another course cannot open it -> 403', r.status === 403);
  r = await upload(`/exams/${oe._id}/files/optical`, mehmet, 'optik-tek-kitapcik.txt');
  check('optical upload not available for open-ended -> 400', r.status === 400);
  await upload(`/exams/${oe._id}/files/class-list`, mehmet, 'sinif-listesi.xlsx');
  r = await call('POST', `/exams/${oe._id}/steps/class-list/complete`, mehmet);
  check('class list step completed', r.json.data.exam.completedStep === 1);
  r = await call('PUT', `/exams/${oe._id}/open-questions`, mehmet, { questions: [{ maxScore: 10 }, { maxScore: 20 }, { maxScore: 30 }, { maxScore: 40 }], complete: true });
  check('4 questions, max score = 100', r.json.data.exam.maxScore === 100 && r.json.data.exam.completedStep === 2);
  const oeStudents = r.json.data.exam.studentResults;
  r = await call('PUT', `/exams/${oe._id}/open-scores`, mehmet, { entries: [{ studentId: oeStudents[0]._id, attended: true, scores: [11, 0, 0, 0] }] });
  check('score above question max rejected', r.status === 400);
  const entries = oeStudents.map((s: Json, i: number) => ({
    studentId: s._id,
    attended: i !== 3,
    scores: i === 3 ? [] : [10 - (i % 3), 15, 20 + (i % 10), 30],
  }));
  r = await call('PUT', `/exams/${oe._id}/open-scores`, mehmet, { entries: entries.slice(0, 10), complete: true });
  check('cannot finish while scores are missing', r.status === 400 && r.json.message.includes('eksik'), r.json);
  r = await call('PUT', `/exams/${oe._id}/open-scores`, mehmet, { entries, complete: true });
  const oeExam = r.json.data.exam;
  check('totals calculated (10+15+20+30 = 75 for first student), absent student has no score', oeExam.studentResults[0].finalScore === 75 && oeExam.studentResults[3].finalScore === null && oeExam.completedStep === 3, oeExam.studentResults[0]);
  r = await call('PUT', `/exams/${oe._id}/learning-outcomes`, mehmet, { outcomes: [{ code: 'ÖÇ1', description: 'Problem çözme', questions: [1, 2, 3, 4] }], complete: true });
  check('open-ended exam completed', r.json.data.exam.status === 'COMPLETED');

  console.log('# delete');
  r = await call('DELETE', `/exams/${finalId}`, mehmet);
  check('other teacher cannot delete -> 403', r.status === 403);
  r = await call('DELETE', `/exams/${finalId}`, ayse);
  check('assigned teacher deletes exam', r.status === 200 && (await call('GET', `/exams/${finalId}`, ayse)).status === 404);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
