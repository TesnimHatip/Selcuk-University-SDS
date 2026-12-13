// End-to-end API check for SDS Phase 1 (authentication and authorization),
// updated for the Phase 3 roles (Dekanlık, Bölüm Başkanlığı, Öğretim Elemanı,
// Yardımcı Öğretim Elemanı) and department-head course offerings.
// Needs a freshly seeded TEST database and the backend running:
//   MONGODB_URI=mongodb://127.0.0.1:27017/sds_test npm run seed -- --force
//   MONGODB_URI=... PORT=5001 npm run dev   +   API_URL=http://localhost:5001/api npm run test:smoke
// It changes data (creates a user, edits settings), so seed again afterwards.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(backend, 'package.json'));
const jwt = require('jsonwebtoken');
// The server under test signs tokens with JWT_SECRET: from the environment (as the server gets it) or backend/.env.
const envFile = path.join(backend, '.env');
const secret = process.env.JWT_SECRET?.trim() || (fs.existsSync(envFile) ? /JWT_SECRET=(.*)/.exec(fs.readFileSync(envFile, 'utf8'))?.[1]?.trim() : undefined);
if (!secret) throw new Error('JWT_SECRET bulunamadı: ortam değişkeni olarak verin veya backend/.env dosyasına yazın.');

const BASE = process.env.API_URL ?? 'http://localhost:5000/api';
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};
async function call(method, url, { token, body } = {}) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}
const login = async (email, password) => (await call('POST', '/auth/login', { body: { email, password } })).json?.data;

console.log('# health / db');
let r = await call('GET', '/health');
check('health ok + database connected', r.status === 200 && r.json.data.database === 'connected');

console.log('# authentication');
r = await call('POST', '/auth/login', { body: { email: 'ayse.yilmaz@selcuk.edu.tr', password: 'yanlis123' } });
check('wrong password -> 401 generic Turkish message', r.status === 401 && r.json.message === 'E-posta veya şifre hatalı.', JSON.stringify(r.json));
r = await call('POST', '/auth/login', { body: { email: 'yok@selcuk.edu.tr', password: 'yanlis123' } });
check('unknown e-mail -> same 401 message', r.status === 401 && r.json.message === 'E-posta veya şifre hatalı.');
r = await call('POST', '/auth/login', { body: { email: 'gecersiz', password: '' } });
check('invalid input -> 400 validation', r.status === 400 && Array.isArray(r.json.errors), JSON.stringify(r.json));
const ayse = await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!');
check('teacher login returns token, no passwordHash', !!ayse?.token && ayse.user.passwordHash === undefined && ayse.user.role === 'OGRETIM_ELEMANI');
r = await call('GET', '/auth/me', { token: ayse.token });
check('/auth/me', r.status === 200 && r.json.data.user.email === 'ayse.yilmaz@selcuk.edu.tr');
r = await call('GET', '/courses');
check('no token -> 401', r.status === 401);
r = await call('GET', '/courses', { token: ayse.token + 'x' });
check('tampered token -> 401', r.status === 401);
const forged = jwt.sign({ sub: ayse.user._id, role: 'DEKANLIK', tv: 0 }, 'wrong-secret');
r = await call('GET', '/admin/users', { token: forged });
check('token signed with wrong secret -> 401', r.status === 401);
const roleClaim = jwt.sign({ sub: ayse.user._id, role: 'DEKANLIK', tv: 0 }, secret);
r = await call('GET', '/admin/users', { token: roleClaim });
check('valid token claiming DEKANLIK for a teacher -> 403 (role read from DB)', r.status === 403);

console.log('# course authorization');
r = await call('GET', '/courses?academicYear=2026-2027', { token: ayse.token });
const ayseCourses = r.json.data.courses.map((c) => c.courseCode).sort();
check('teacher sees only own courses (BIL203, BIL301)', JSON.stringify(ayseCourses) === '["BIL203","BIL301"]', JSON.stringify(ayseCourses));
r = await call('GET', '/courses/periods', { token: ayse.token });
check('periods listed with the open term', r.status === 200 && r.json.data.terms.some((t) => t.status === 'ACIK' && t.academicYear === '2026-2027'));

const mehmet = await login('mehmet.kaya@selcuk.edu.tr', 'Ogretim2026!');
r = await call('GET', '/courses?academicYear=2026-2027', { token: mehmet.token });
const mCourses = r.json.data.courses;
const bil401 = mCourses.find((c) => c.courseCode === 'BIL401');
const bil203 = mCourses.find((c) => c.courseCode === 'BIL203');
r = await call('GET', `/courses/${bil401._id}`, { token: ayse.token });
check("teacher opening another teacher's course by ID -> 403", r.status === 403 && r.json.code === 'COURSE_ACCESS_DENIED', JSON.stringify(r.json));
r = await call('POST', `/courses/${bil401._id}/exams`, { token: ayse.token, body: { examType: 'MIDTERM', evaluationType: 'MULTIPLE_CHOICE' } });
check("teacher creating an exam in another teacher's course -> 403", r.status === 403);
r = await call('GET', '/courses/not-an-id', { token: ayse.token });
check('malformed course ID -> 400', r.status === 400);
r = await call('GET', '/courses/64b000000000000000000000', { token: ayse.token });
check('unknown course ID -> 404', r.status === 404);
r = await call('GET', `/courses/${bil203._id}`, { token: ayse.token });
check('co-instructor can open shared course; term evaluation enabled (2 completed exams)', r.status === 200 && r.json.data.termEvaluation.enabled === true && r.json.data.exams.find((e) => e.examType === 'MIDTERM')?.status === 'COMPLETED');
const ayseBil301 = (await call('GET', '/courses?academicYear=2026-2027', { token: ayse.token })).json.data.courses.find((c) => c.courseCode === 'BIL301');
r = await call('GET', `/courses/${ayseBil301._id}`, { token: ayse.token });
check('course without a completed exam: term evaluation disabled', r.json.data.termEvaluation.enabled === false);
r = await call('GET', `/courses/${ayseBil301._id}`, { token: mehmet.token });
check('department head cannot open course content without an assignment -> 403', r.status === 403);

// Phase 3: instructors can no longer create courses; offerings come from Bologna via the department head.
r = await call('POST', '/courses', { token: ayse.token, body: { courseCode: 'bil 499', courseName: 'Bitirme Projesi', academicYear: '2026-2027' } });
check('teacher cannot bypass course activation by creating a course -> 403', r.status === 403 && r.json.code === 'COURSE_CREATION_MOVED', JSON.stringify(r.json));
r = await call('GET', '/courses?scope=active', { token: ayse.token });
check('inactive offering (BIL461) is not in the active course list', r.status === 200 && !r.json.data.courses.some((c) => c.courseCode === 'BIL461'));

console.log('# role authorization');
const admin = await login('admin@selcuk.edu.tr', 'Admin2026!');
r = await call('GET', '/courses', { token: admin.token });
check('Dekanlık without assignments sees no courses', r.status === 200 && r.json.data.courses.length === 0);
r = await call('GET', `/courses/${ayseBil301._id}`, { token: admin.token });
check('Dekanlık cannot open course content without an assignment -> 403', r.status === 403);
r = await call('GET', '/admin/users', { token: admin.token });
check('Dekanlık lists all users', r.status === 200 && r.json.data.users.length === 7 && r.json.data.users.every((u) => u.passwordHash === undefined));
r = await call('GET', '/admin/overview', { token: mehmet.token });
check('Bölüm Başkanı opens the management panel', r.status === 200);
r = await call('GET', '/admin/overview', { token: ayse.token });
check('Öğretim Elemanı blocked from management panel -> 403', r.status === 403);
r = await call('PATCH', `/admin/users/${admin.user._id}/status`, { token: admin.token, body: { isActive: false } });
check('admin cannot deactivate self', r.status === 400);
r = await call('PATCH', `/admin/users/${admin.user._id}/role`, { token: admin.token, body: { role: 'OGRETIM_ELEMANI' } });
check('admin cannot change own role', r.status === 400);

console.log('# user management');
r = await call('POST', '/admin/users', { token: admin.token, body: { name: 'Elif', surname: 'Şahin', email: 'elif.sahin@selcuk.edu.tr', personnelNumber: 'P1004' } });
check('admin creates teacher with temporary password', r.status === 201 && r.json.data.temporaryPassword?.length >= 8 && r.json.data.user.mustChangePassword === true);
const zeynepId = r.json.data.user._id;
const zeynepTemp = r.json.data.temporaryPassword;
r = await call('POST', '/admin/users', { token: admin.token, body: { name: 'Elif', surname: 'Şahin', email: 'ELIF.sahin@selcuk.edu.tr', personnelNumber: 'P9999' } });
check('duplicate e-mail -> 409 Turkish', r.status === 409 && r.json.message.includes('e-posta'), JSON.stringify(r.json));
r = await call('PATCH', `/admin/users/${zeynepId}/role`, { token: admin.token, body: { role: 'DEKANLIK' } });
check('grant Dekanlık role', r.status === 200 && r.json.data.user.role === 'DEKANLIK');
r = await call('PATCH', `/admin/users/${zeynepId}/role`, { token: admin.token, body: { role: 'OGRETIM_ELEMANI' } });
check('revoke Dekanlık role', r.status === 200 && r.json.data.user.role === 'OGRETIM_ELEMANI');

console.log('# first login password change');
const zeynep = await login('elif.sahin@selcuk.edu.tr', zeynepTemp);
check('new user logs in with mustChangePassword=true', zeynep.user.mustChangePassword === true);
r = await call('GET', '/courses', { token: zeynep.token });
check('blocked until password changed -> 403 PASSWORD_CHANGE_REQUIRED', r.status === 403 && r.json.code === 'PASSWORD_CHANGE_REQUIRED');
r = await call('POST', '/auth/change-password', { token: zeynep.token, body: { currentPassword: zeynepTemp, newPassword: 'kisa', confirmPassword: 'kisa' } });
check('weak new password rejected', r.status === 400);
r = await call('POST', '/auth/change-password', { token: zeynep.token, body: { currentPassword: zeynepTemp, newPassword: 'YeniSifre2026', confirmPassword: 'YeniSifre2026' } });
check('password changed, new token issued', r.status === 200 && r.json.data.user.mustChangePassword === false);
const zeynepNew = r.json.data.token;
r = await call('GET', '/courses', { token: zeynep.token });
check('old token invalid after password change -> 401', r.status === 401);
r = await call('GET', '/courses', { token: zeynepNew });
check('new token works', r.status === 200);

console.log('# deactivation');
r = await call('PATCH', `/admin/users/${zeynepId}/status`, { token: admin.token, body: { isActive: false } });
check('admin deactivates user', r.status === 200 && r.json.data.user.isActive === false);
r = await call('GET', '/courses', { token: zeynepNew });
check('deactivated user token rejected -> 401 ACCOUNT_DISABLED', r.status === 401 && r.json.code === 'ACCOUNT_DISABLED');
r = await call('POST', '/auth/login', { body: { email: 'elif.sahin@selcuk.edu.tr', password: 'YeniSifre2026' } });
check('deactivated user cannot log in -> 403', r.status === 403);

console.log('# password reset requests');
r = await call('POST', '/auth/forgot-password', { body: { email: 'yok@selcuk.edu.tr' } });
const genericMsg = r.json.message;
check('forgot-password unknown e-mail -> 202', r.status === 202);
r = await call('POST', '/auth/forgot-password', { body: { email: 'mehmet.kaya@selcuk.edu.tr' } });
check('forgot-password known e-mail -> same response', r.status === 202 && r.json.message === genericMsg);
r = await call('GET', '/admin/password-reset-requests?status=BEKLEYEN', { token: admin.token });
const pending = r.json.data.requests;
check('admin sees 2 pending requests', pending.length === 2, pending.length);
const aliReq = pending.find((p) => p.email === 'ali.demir@selcuk.edu.tr');
const mehmetReq = pending.find((p) => p.email === 'mehmet.kaya@selcuk.edu.tr');
r = await call('POST', `/admin/password-reset-requests/${aliReq._id}/approve`, { token: admin.token });
check('approve -> temporary password', r.status === 200 && r.json.data.request.status === 'ONAYLANAN' && !!r.json.data.temporaryPassword);
const aliTemp = r.json.data.temporaryPassword;
r = await call('POST', `/admin/password-reset-requests/${aliReq._id}/approve`, { token: admin.token });
check('approving twice -> 400', r.status === 400);
const ali = await login('ali.demir@selcuk.edu.tr', aliTemp);
check('user logs in with temp password and must change it', ali?.user.mustChangePassword === true);
r = await call('POST', `/admin/password-reset-requests/${mehmetReq._id}/reject`, { token: admin.token, body: { note: 'Doğrulanamadı' } });
check('reject request', r.status === 200 && r.json.data.request.status === 'REDDEDILEN');
r = await call('GET', '/admin/password-reset-requests?status=REDDEDILEN', { token: admin.token });
check('filter by REDDEDILEN', r.json.data.requests.length === 1);

console.log('# settings');
r = await call('GET', '/admin/settings', { token: admin.token });
const settings = r.json.data.settings;
check('settings readable', r.status === 200 && settings.grading.letterGrades.length === 9);
r = await call('PUT', '/admin/settings', { token: admin.token, body: { grading: { ...settings.grading, midtermWeight: 30 } } });
check('weights must sum to 100 -> 400', r.status === 400, JSON.stringify(r.json));
r = await call('PUT', '/admin/settings', { token: admin.token, body: { grading: { ...settings.grading, midtermWeight: 30, finalWeight: 70 } } });
check('valid grading update', r.status === 200 && r.json.data.settings.grading.midtermWeight === 30);
r = await call('PUT', '/admin/settings', { token: ayse.token, body: { institutionName: 'X' } });
check('teacher cannot change settings -> 403', r.status === 403);

console.log('# course assignment (department head)');
const bmDept = (await call('GET', '/org/departments', { token: mehmet.token })).json.data.departments.find((d) => d.code === 'BM');
const instrUrl = `/department/${bmDept._id}/offerings/${bil401._id}/instructors`;
r = await call('PUT', instrUrl, { token: mehmet.token, body: { instructorIds: [mehmet.user._id, ayse.user._id] } });
check('department head assigns ayse to BIL401', r.status === 200 && r.json.data.course.instructors.length === 2, JSON.stringify(r.json));
r = await call('GET', `/courses/${bil401._id}`, { token: ayse.token });
check('ayse can now open BIL401', r.status === 200);
r = await call('PUT', instrUrl, { token: mehmet.token, body: { instructorIds: [mehmet.user._id] } });
r = await call('GET', `/courses/${bil401._id}`, { token: ayse.token });
check('after unassignment ayse is blocked again -> 403', r.status === 403);
const zeynepAssistant = (await call('GET', '/admin/users?search=zeynep', { token: admin.token })).json.data.users[0];
r = await call('PUT', instrUrl, { token: mehmet.token, body: { instructorIds: [zeynepAssistant._id] } });
check('a Yardımcı Öğretim Elemanı cannot be the responsible instructor -> 400', r.status === 400);
r = await call('PUT', instrUrl, { token: admin.token, body: { instructorIds: [admin.user._id] } });
check('Dekanlık without a head assignment cannot assign instructors -> 403', r.status === 403);

console.log('# misc');
r = await call('GET', '/nope', { token: admin.token });
check('unknown route -> 404 JSON', r.status === 404 && r.json.success === false);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
