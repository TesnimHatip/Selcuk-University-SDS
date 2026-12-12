/**
 * Read-only comparison of the original database and a migrated development copy.
 *   npx tsx scripts/verify-dev-migration.ts [sourceDb=sds] [targetDb=sds_dev]
 * Opens the source database read-only (no writes are issued to it).
 */
import mongoose from 'mongoose';

const [source = 'sds', target = 'sds_dev'] = process.argv.slice(2);
let pass = 0;
let fail = 0;
const check = (name: string, cond: unknown, extra: unknown = '') => {
  if (cond) pass++;
  else fail++;
  console.log(`  ${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : ` ${JSON.stringify(extra).slice(0, 400)}`}`);
};

async function main() {
  const a = await mongoose.createConnection(`mongodb://127.0.0.1:27017/${source}`).asPromise();
  const b = await mongoose.createConnection(`mongodb://127.0.0.1:27017/${target}`).asPromise();
  const all = async (c: mongoose.Connection, col: string) => c.db!.collection(col).find().sort({ _id: 1 }).toArray();

  const [ua, ub] = [await all(a, 'users'), await all(b, 'users')];
  check('same users (id, e-mail, password hash, active, mustChangePassword)', JSON.stringify(ua.map((u) => [u._id, u.email, u.passwordHash, u.isActive, u.mustChangePassword])) === JSON.stringify(ub.map((u) => [u._id, u.email, u.passwordHash, u.isActive, u.mustChangePassword])));
  const map: Record<string, string> = { ADMIN: 'DEKANLIK', ADMIN_OGRETIM_UYESI: 'DEKANLIK', OGRETIM_UYESI: 'OGRETIM_ELEMANI' };
  check('roles mapped exactly as documented', ua.every((u, i) => map[u.role] === ub[i].role), ub.map((u) => u.role));

  const [ca, cb] = [await all(a, 'courses'), await all(b, 'courses')];
  check('same courses (id, code, name, year, instructors)', JSON.stringify(ca.map((c) => [c._id, c.courseCode, c.courseName, c.academicYear, c.instructors])) === JSON.stringify(cb.map((c) => [c._id, c.courseCode, c.courseName, c.academicYear, c.instructors])));
  check('legacy courses unmapped (term/department null, AKTIF, offeringKey set)', cb.every((c) => c.term === null && c.department === null && c.offeringStatus === 'AKTIF' && typeof c.offeringKey === 'string'));

  const [ia, ib] = [await all(a, 'courseinstructors'), await all(b, 'courseinstructors')];
  check('same assignments, all SORUMLU/AKTIF', JSON.stringify(ia.map((x) => [x._id, x.course, x.instructor])) === JSON.stringify(ib.map((x) => [x._id, x.course, x.instructor])) && ib.every((x) => x.assignmentRole === 'SORUMLU' && x.status === 'AKTIF'));
  check('every assignment points to an existing course and user', ib.every((x) => cb.some((c) => c._id.equals(x.course)) && ub.some((u) => u._id.equals(x.instructor))));

  const [ea, eb] = [await all(a, 'exams'), await all(b, 'exams')];
  const grades = (e: mongoose.mongo.Document[]) =>
    JSON.stringify(e.map((x) => [x._id, x.course, x.examType, x.status, x.completedStep, x.maxScore, x.booklets, x.learningOutcomes, x.studentResults.map((s: mongoose.mongo.Document) => [s.studentNumber, s.attended, s.rawScore, s.bonus, s.manualScore, s.finalScore, s.questionResults, s.history])]));
  check('same exams, answer keys, outcomes, results and histories', grades(ea) === grades(eb));
  check('exam Phase 3 defaults added (sequence 1, no cancelled questions)', eb.every((x) => x.sequence === 1 && Array.isArray(x.cancelledQuestions) && x.cancelledQuestions.length === 0));
  check('exams point to existing courses', eb.every((x) => cb.some((c) => c._id.equals(x.course))));
  check('password reset requests preserved', (await a.db!.collection('passwordresetrequests').countDocuments()) === (await b.db!.collection('passwordresetrequests').countDocuments()));

  const idx = async (col: string) => (await b.db!.collection(col).indexes()).map((i) => i.name);
  check('courses: offeringKey unique index, old index removed', (await idx('courses')).includes('offeringKey_1') && !(await idx('courses')).includes('courseCode_1_academicYear_1'));
  check('exams: course+type+sequence unique index, old index removed', (await idx('exams')).includes('course_1_examType_1_sequence_1') && !(await idx('exams')).includes('course_1_examType_1'));
  check('migration recorded', (await b.db!.collection('migrations').countDocuments({ id: '001-phase3-structure' })) === 1);
  check('first optical template and institution policy v1 created', (await b.db!.collection('opticaltemplates').countDocuments()) === 1 && (await b.db!.collection('assessmentpolicies').countDocuments({ scope: 'KURUM', version: 1 })) === 1);
  check('source database still has the Phase 2 structure (untouched)', !(await a.db!.listCollections({ name: 'migrations' }).hasNext()) && ua.some((u) => u.role === 'ADMIN'));

  console.log(`\n${pass} passed, ${fail} failed`);
  await a.close();
  await b.close();
  process.exit(fail ? 1 : 0);
}
main();
