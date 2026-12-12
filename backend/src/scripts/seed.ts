/**
 * Development seed (Phase 3 structure). Clears the SDS collections and inserts
 * a demo faculty with two departments, terms, synthetic Bologna courses,
 * offerings, users of all four roles, optical templates and sample exams.
 * Every account gets its own random password that must be changed at the first
 * login. They are written once to ILK-GIRIS-BILGILERI-<veritabanı>.txt (ignored
 * by git). Fixed passwords exist only in disposable "..._test" databases, because
 * the automated tests have to sign in.
 *
 *   npm run seed
 *
 * SAFETY: the seed refuses to wipe a database that already contains users
 * unless --force is given, so real data in "sds" is never deleted by accident.
 * Use a separate database for tests, e.g.
 *   MONGODB_URI=mongodb://127.0.0.1:27017/sds_test npm run seed
 */
import fs from 'fs';
import path from 'path';
import type { Types } from 'mongoose';
import mongoose from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { env } from '../config/env';
import {
  AcademicTerm,
  AcademicYear,
  AssessmentPolicy,
  AuditLog,
  BolognaImport,
  Course,
  CourseDefinition,
  CourseDefinitionVersion,
  CourseInstructor,
  DEFAULT_LETTER_GRADES,
  Department,
  DepartmentHeadAssignment,
  Exam,
  Faculty,
  MigrationRecord,
  OpticalTemplate,
  PasswordResetRequest,
  SystemSettings,
  TermEvaluation,
  User,
  type CourseDocument,
  type IDefinitionData,
} from '../models';
import { DEFAULT_OPTICAL_FORM } from '../models/SystemSettings';
import { MIGRATIONS } from '../migrations';
import { migration002 } from '../migrations/002-answer-key-history';
import { autoMatch } from '../services/exams/matching';
import { distributePoints, regrade } from '../services/exams/grading';
import { parseOpticalText } from '../services/files/opticalTextParser';
import { ROLES, termOrder, type ExamType, type Role, type TermSeason, type TermStatus } from '../utils/constants';
import { generateTemporaryPassword, hashPassword } from '../utils/password';
import { encodeOpticalFile, formatOpticalLine, generateAnswerKeys, generateStudents, simulateSheets } from './sampleData';
import { checkSeedTarget } from './seedGuard';

interface SeedUser {
  key: string;
  name: string;
  surname: string;
  email: string;
  personnelNumber: string;
  role: Role;
  department: 'BM' | 'EEM' | null;
  /** Used only in "..._test" databases. */
  password: string;
  mustChangePassword: boolean;
}

const USERS: SeedUser[] = [
  { key: 'admin', name: 'Dekanlık', surname: 'Yönetimi', email: 'admin@selcuk.edu.tr', personnelNumber: 'P0001', role: ROLES.DEKANLIK, department: null, password: 'Admin2026!', mustChangePassword: false },
  { key: 'bilgi', name: 'Bilgi İşlem', surname: 'Yöneticisi', email: 'bilgiislem@selcuk.edu.tr', personnelNumber: 'P0002', role: ROLES.BILGI_ISLEM, department: null, password: 'Bilgi2026!', mustChangePassword: false },
  // Department head of Bilgisayar Mühendisliği; also teaches.
  { key: 'mehmet', name: 'Mehmet', surname: 'Kaya', email: 'mehmet.kaya@selcuk.edu.tr', personnelNumber: 'P1001', role: ROLES.OGRETIM_ELEMANI, department: 'BM', password: 'Ogretim2026!', mustChangePassword: false },
  { key: 'ayse', name: 'Ayşe', surname: 'Yılmaz', email: 'ayse.yilmaz@selcuk.edu.tr', personnelNumber: 'P1002', role: ROLES.OGRETIM_ELEMANI, department: 'BM', password: 'Ogretim2026!', mustChangePassword: false },
  // Demonstrates the forced password change on first login.
  { key: 'ali', name: 'Ali', surname: 'Demir', email: 'ali.demir@selcuk.edu.tr', personnelNumber: 'P1003', role: ROLES.OGRETIM_ELEMANI, department: 'BM', password: 'Gecici2026!', mustChangePassword: true },
  { key: 'zeynep', name: 'Zeynep', surname: 'Arslan', email: 'zeynep.arslan@selcuk.edu.tr', personnelNumber: 'P2001', role: ROLES.YARDIMCI_OGRETIM_ELEMANI, department: 'BM', password: 'Yardimci2026!', mustChangePassword: false },
  // Second department, used to demonstrate departmental isolation.
  { key: 'fatma', name: 'Fatma', surname: 'Çelik', email: 'fatma.celik@selcuk.edu.tr', personnelNumber: 'P3001', role: ROLES.OGRETIM_ELEMANI, department: 'EEM', password: 'Ogretim2026!', mustChangePassword: false },
  { key: 'can', name: 'Can', surname: 'Öztürk', email: 'can.ozturk@selcuk.edu.tr', personnelNumber: 'P3002', role: ROLES.OGRETIM_ELEMANI, department: 'EEM', password: 'Ogretim2026!', mustChangePassword: false },
];

const def = (code: string, name: string, semester: number, category: 'ZORUNLU' | 'SECMELI', ects: number, outcomes: string[]): IDefinitionData => ({
  code, name, semester, category, credits: 3, ects, theoryHours: 3, practiceHours: category === 'ZORUNLU' ? 2 : 0, language: 'Türkçe',
  objectives: `${name} dersinin amacı (örnek veri).`, content: 'Örnek ders içeriği — sentetik geliştirme verisi.', prerequisites: null,
  outcomes: outcomes.map((d, i) => ({ code: `ÖÇ${i + 1}`, description: d })), extra: {},
});

const BM_DEFINITIONS: IDefinitionData[] = [
  def('BIL203', 'Nesne Yönelimli Programlama', 3, 'ZORUNLU', 6, ['Nesne yönelimli programlamanın temel kavramlarını açıklar.', 'Sınıf, kalıtım ve çok biçimlilik kullanarak program tasarlar.', 'Hata yönetimi ve koleksiyon yapılarını uygular.']),
  def('BIL207', 'Bilgisayar Organizasyonu', 4, 'ZORUNLU', 5, ['Bilgisayar bileşenlerini açıklar.', 'Komut kümesi mimarisini çözümler.']),
  def('BIL211', 'Ayrık Matematik', 3, 'ZORUNLU', 5, ['Mantık ve ispat yöntemlerini kullanır.', 'Kombinatorik problemleri çözer.']),
  def('BIL301', 'Veri Yapıları ve Algoritmalar', 5, 'ZORUNLU', 6, ['Temel veri yapılarını açıklar.', 'Algoritma karmaşıklığını analiz eder.', 'Uygun veri yapısını seçerek problem çözer.']),
  def('BIL305', 'Veritabanı Yönetim Sistemleri', 5, 'ZORUNLU', 6, ['İlişkisel modeli açıklar.', 'SQL sorguları yazar.']),
  def('BIL401', 'Yapay Zekâ', 7, 'ZORUNLU', 6, ['Arama algoritmalarını uygular.', 'Bilgi gösterimini açıklar.']),
  def('BIL461', 'Mobil Uygulama Geliştirme', 7, 'SECMELI', 5, ['Mobil arayüz tasarlar.', 'Mobil uygulama geliştirir.']),
  def('BIL463', 'Bulut Bilişim', 7, 'SECMELI', 5, ['Bulut hizmet modellerini açıklar.']),
];
const EEM_DEFINITIONS: IDefinitionData[] = [
  def('EEM201', 'Devre Analizi', 3, 'ZORUNLU', 6, ['Temel devre yasalarını uygular.', 'Devre çözüm yöntemlerini kullanır.']),
];

/**
 * Builds a multiple-choice exam with the real parser, matching and grading
 * services, so seeded results are exactly what the wizard would produce.
 */
// Safety: runs before any connection. Checks the URI actually used (env.mongodbUri) and the raw
// variable, so neither a protected name nor a missing MONGODB_URI can reach the destructive part.
{
  const raw = checkSeedTarget(process.env.MONGODB_URI, { force: process.argv.includes('--force') });
  const effective = checkSeedTarget(env.mongodbUri, { force: process.argv.includes('--force') });
  const refused = !raw.allowed ? raw : !effective.allowed ? effective : null;
  if (refused) {
    console.error(`[seed] ${refused.reason}`);
    process.exit(1);
  }
}

async function seedExam(
  course: CourseDocument,
  teacherId: Types.ObjectId,
  teacherName: string,
  opts: { examType: ExamType; bookletCount: number; questionCount: number; seed: number; complete: boolean; classSeed?: number },
) {
  // classSeed: the same class list as another exam of the course (Ara Sınav and Final share students).
  const classSeed = opts.classSeed ?? opts.seed;
  const students = generateStudents(32, classSeed, `23${classSeed}110`);
  const keys = generateAnswerKeys(opts.bookletCount, opts.questionCount, opts.seed * 3);
  // Two students did not take the exam.
  const sheets = simulateSheets(students, keys, opts.seed).slice(0, students.length - 2);
  const parsed = parseOpticalText(encodeOpticalFile(sheets.map((sh) => formatOpticalLine(sh))), DEFAULT_OPTICAL_FORM);
  const now = new Date();
  const meta = (name: string, count: number) => ({
    originalName: name, size: 0, sha256: 'seed', uploadedAt: now, uploadedBy: teacherId, recordCount: count, warnings: [],
  });

  const exam = new Exam({
    course: course._id,
    academicYear: course.academicYear,
    term: course.term,
    examType: opts.examType,
    sequence: 1,
    evaluationType: 'MULTIPLE_CHOICE',
    opticalSource: 'TXT_FILE',
    opticalTemplate: { template: null, name: 'Varsayılan şablon', version: 1, layout: DEFAULT_OPTICAL_FORM },
    opticalRecords: parsed.records,
    files: { optical: meta('ornek-optik.txt', parsed.records.length), classList: meta('ornek-sinif-listesi.xlsx', students.length) },
    studentResults: students.map((st) => ({ studentNumber: st.studentNumber, fullName: st.fullName })),
    createdBy: teacherId,
    updatedBy: teacherId,
    completedStep: 1,
  });
  autoMatch(exam);

  if (opts.complete) {
    const points = distributePoints(100, opts.questionCount);
    Object.assign(exam, { maxScore: 100, questionCount: opts.questionCount, bookletCount: opts.bookletCount, distributeEvenly: true });
    exam.booklets = Object.entries(keys).map(([code, answers]) => ({
      code,
      answerKey: answers.map((a, i) => ({ question: i + 1, accepted: [a], points: points[i] })),
    }));
    if (opts.bookletCount > 1) {
      // The simulated booklets share the question order and swap two options where the key letters differ.
      const swap = (a: string, b: string) => 'ABCDE'.split('').map((l) => (l === a ? b : l === b ? a : l)).join('');
      exam.canonicalMap = Object.entries(keys)
        .filter(([c]) => c !== 'A')
        .map(([booklet, answers]) => ({ booklet, positions: answers.map((_, i) => i + 1), options: answers.map((l, i) => swap(keys.A[i], l)) }));
    }
    exam.learningOutcomes = [
      { code: 'ÖÇ1', description: 'Nesne yönelimli programlamanın temel kavramlarını açıklar.', questions: [1, 2, 3, 4, 5, 6, 7] },
      { code: 'ÖÇ2', description: 'Sınıf, kalıtım ve çok biçimlilik kullanarak program tasarlar.', questions: [8, 9, 10, 11, 12, 13, 14] },
      { code: 'ÖÇ3', description: 'Hata yönetimi ve koleksiyon yapılarını uygular.', questions: [15, 16, 17, 18, 19, 20] },
    ] as never;
    exam.completedStep = 5;
    exam.status = 'COMPLETED';
    exam.completedAt = now;
  }
  regrade(exam);
  void teacherName;
  await exam.save();
}

async function seed() {
  if (env.isProduction) {
    throw new Error('The seed script must not be run in production.');
  }
  await connectDatabase();
  const dbName = mongoose.connection.db!.databaseName;
  if (!process.argv.includes('--force') && (await User.countDocuments()) > 0) {
    throw new Error(
      `"${dbName}" veritabanında kullanıcılar var. Seed tüm verileri siler; gerçek verinizi korumak için çalıştırılmadı. ` +
        'Test için ayrı bir veritabanı kullanın (MONGODB_URI=.../sds_test) veya bilerek silmek istiyorsanız --force ekleyin.',
    );
  }

  const models = [User, Course, CourseInstructor, PasswordResetRequest, SystemSettings, Exam, Faculty, Department, DepartmentHeadAssignment,
    AcademicYear, AcademicTerm, CourseDefinition, CourseDefinitionVersion, BolognaImport, AuditLog, OpticalTemplate, AssessmentPolicy, TermEvaluation, MigrationRecord] as unknown as mongoose.Model<unknown>[];
  await Promise.all(models.map((m) => m.deleteMany({})));
  // Make sure unique indexes exist before inserting (also drops Phase 2 indexes no longer in the schema).
  await Promise.all(models.map((m) => m.syncIndexes()));

  const now = new Date();
  const faculty = await Faculty.create({ code: 'TF', name: 'Teknoloji Fakültesi' });
  const departments = {
    BM: await Department.create({ faculty: faculty._id, code: 'BM', name: 'Bilgisayar Mühendisliği' }),
    EEM: await Department.create({ faculty: faculty._id, code: 'EEM', name: 'Elektrik-Elektronik Mühendisliği' }),
  };

  const users: Record<string, InstanceType<typeof User>> = {};
  const isTestDatabase = /_test$/i.test(dbName ?? '');
  const handover: string[] = [];
  for (const { key, password: testPassword, department, ...data } of USERS) {
    const password = isTestDatabase ? testPassword : generateTemporaryPassword(12);
    if (!isTestDatabase) handover.push(`${data.email.padEnd(32)} ${password}`);
    users[key] = await User.create({
      ...data,
      mustChangePassword: isTestDatabase ? data.mustChangePassword : true,
      department: department ? departments[department]._id : null,
      faculty: data.role === ROLES.DEKANLIK ? faculty._id : null,
      passwordHash: await hashPassword(password),
      isActive: true,
    });
  }
  const admin = users.admin;

  // Department heads (the role follows the assignment).
  for (const [key, dep] of [['mehmet', 'BM'], ['fatma', 'EEM']] as const) {
    await DepartmentHeadAssignment.create({ department: departments[dep]._id, user: users[key]._id, assignedBy: admin._id, assignedAt: now });
    users[key].role = ROLES.BOLUM_BASKANI;
    await users[key].save();
  }

  await SystemSettings.create({
    key: 'global',
    activeAcademicYear: '2026-2027',
    academicYears: ['2024-2025', '2025-2026', '2026-2027'],
    grading: { midtermWeight: 40, finalWeight: 60, passingScore: 50, minFinalScore: 50, letterGrades: DEFAULT_LETTER_GRADES },
    updatedBy: admin._id,
  });

  // Academic calendar.
  for (const code of ['2024-2025', '2025-2026', '2026-2027']) await AcademicYear.create({ code, startYear: Number(code.slice(0, 4)), createdBy: admin._id });
  const term = async (academicYear: string, season: TermSeason, status: TermStatus) =>
    AcademicTerm.create({
      academicYear, season, status, order: termOrder(academicYear, season), createdBy: admin._id,
      statusHistory: [{ from: null, to: status, changedBy: admin._id, changedAt: now, note: 'Örnek veri' }],
    });
  const terms = {
    bahar2526: await term('2025-2026', 'BAHAR', 'KAPALI'),
    guz2627: await term('2026-2027', 'GUZ', 'ACIK'),
    bahar2627: await term('2026-2027', 'BAHAR', 'TASLAK'),
  };

  // Optical templates: the Phase 2 layout and the Teknoloji Fakültesi sample form (25 questions, key lines 000000000).
  await OpticalTemplate.create({
    name: 'Varsayılan şablon', description: 'Faz 2 örnek dosyalarının düzeni (100 soruya kadar).', isDefault: true, currentVersion: 1, createdBy: admin._id,
    versions: [{ version: 1, encoding: 'windows-1254', fields: DEFAULT_OPTICAL_FORM.fields, answerKeyRule: { enabled: false, studentNumberPattern: '^0+$' }, createdBy: admin._id, createdAt: now }],
  });
  await OpticalTemplate.create({
    name: 'Teknoloji Fakültesi optik formu (25 soru)',
    description: 'Hocanın örnek optik çıktısındaki düzen. 19. sütundaki kodun anlamı belgede tanımlı değildir; yalnızca okunur.',
    currentVersion: 1,
    createdBy: admin._id,
    versions: [{
      version: 1, encoding: 'windows-1254',
      fields: { studentNumber: { startIndex: 1, endIndex: 9 }, examType: { startIndex: 19, endIndex: 19 }, bookletType: { startIndex: 21, endIndex: 21 }, studentName: { startIndex: 22, endIndex: 42 }, answers: { startIndex: 43, endIndex: 67 } },
      answerKeyRule: { enabled: true, studentNumberPattern: '^0+$' }, note: 'Örnek dosyadan ölçüldü', createdBy: admin._id, createdAt: now,
    }],
  });

  await AssessmentPolicy.create({
    scope: 'KURUM', offering: null, effectiveTerm: null, effectiveOrder: 0, version: 1,
    components: [{ examType: 'MIDTERM', weight: 40 }, { examType: 'FINAL', weight: 60 }],
    makeupReplacesFinal: true, passingScore: 50, minFinalScore: 50, letterGrades: DEFAULT_LETTER_GRADES, cancelPolicy: 'TAM_PUAN',
    note: 'Örnek kurum kuralı', createdBy: admin._id,
  });

  // Synthetic Bologna catalogue (clearly labelled; not university data).
  const source = { type: 'SYNTHETIC' as const, label: 'Örnek (sentetik) Bologna verisi', importedAt: now };
  const definitions: Record<string, InstanceType<typeof CourseDefinition>> = {};
  for (const [depKey, list] of [['BM', BM_DEFINITIONS], ['EEM', EEM_DEFINITIONS]] as const) {
    for (const d of list) {
      const doc = await CourseDefinition.create({ ...d, department: departments[depKey]._id, version: 1, source, createdBy: admin._id });
      await CourseDefinitionVersion.create({ definition: doc._id, department: departments[depKey]._id, version: 1, snapshot: d, changeType: 'OLUSTURULDU', fieldChanges: [], source, approvedBy: admin._id, approvedAt: now });
      definitions[d.code] = doc;
    }
  }

  const offer = async (code: string, termDoc: InstanceType<typeof AcademicTerm>, status: 'AKTIF' | 'PASIF', responsible: string[], assistants: string[] = []) => {
    const d = definitions[code];
    const course = await Course.create({
      courseCode: d.code, courseName: d.name, academicYear: termDoc.academicYear, term: termDoc._id, department: d.department,
      courseDefinition: d._id, definitionVersion: d.version, offeringStatus: status, statusChangedBy: admin._id, statusChangedAt: now,
      instructors: [...responsible, ...assistants].map((k) => users[k]._id), createdBy: users.mehmet._id,
    });
    await CourseInstructor.insertMany([
      ...responsible.map((k) => ({ course: course._id, instructor: users[k]._id, assignmentRole: 'SORUMLU', term: termDoc._id, assignedBy: users.mehmet._id, assignedAt: now })),
      ...assistants.map((k) => ({ course: course._id, instructor: users[k]._id, assignmentRole: 'YARDIMCI', term: termDoc._id, assignedBy: users[responsible[0]]._id, assignedAt: now })),
    ]);
    return course;
  };

  const bil301 = await offer('BIL301', terms.guz2627, 'AKTIF', ['ayse'], ['zeynep']);
  const bil203 = await offer('BIL203', terms.guz2627, 'AKTIF', ['ayse', 'mehmet']);
  await offer('BIL401', terms.guz2627, 'AKTIF', ['mehmet']);
  await offer('BIL305', terms.guz2627, 'AKTIF', ['ali']);
  await offer('BIL211', terms.guz2627, 'AKTIF', ['ali']);
  await offer('BIL461', terms.guz2627, 'PASIF', ['ayse']);
  await offer('BIL301', terms.bahar2526, 'AKTIF', ['ayse']);
  await offer('BIL207', terms.bahar2526, 'AKTIF', ['mehmet']);
  await offer('EEM201', terms.guz2627, 'AKTIF', ['can']);

  // One Phase 2 style record without term/department, for the "Eski Kayıt Eşleştirme" screen.
  const legacy = await Course.create({ courseCode: 'BIL207', courseName: 'Bilgisayar Organizasyonu', academicYear: '2024-2025', instructors: [users.mehmet._id], createdBy: admin._id });
  await CourseInstructor.create({ course: legacy._id, instructor: users.mehmet._id, assignmentRole: 'SORUMLU', term: null, assignedBy: admin._id, assignedAt: now });

  // Two completed exams so "Dönem Değerlendirme" can be calculated; a Vize left after step 1 to demonstrate resuming.
  await seedExam(bil203, users.ayse._id, 'Ayşe Yılmaz', { examType: 'MIDTERM', bookletCount: 2, questionCount: 20, seed: 31, complete: true });
  await seedExam(bil203, users.ayse._id, 'Ayşe Yılmaz', { examType: 'FINAL', bookletCount: 1, questionCount: 20, seed: 32, complete: true, classSeed: 31 });
  await seedExam(bil301, users.ayse._id, 'Ayşe Yılmaz', { examType: 'MIDTERM', bookletCount: 2, questionCount: 20, seed: 41, complete: false });

  await PasswordResetRequest.create({ user: users.ali._id, email: users.ali.email });

  // Answer-key history (E3) for the seeded exams, exactly as migration 002 creates it.
  await migration002.run(mongoose.connection, { dryRun: false, log: () => undefined });

  // A freshly seeded database already has the current structure.
  await MigrationRecord.insertMany(MIGRATIONS.map((m) => ({ id: m.id, appliedAt: now, summary: ['Seed ile oluşturuldu'] })));

  console.log(`[seed] Done (${dbName}):`);
  console.log(`  users:   ${await User.countDocuments()}`);
  console.log(`  courses: ${await Course.countDocuments()}`);
  console.log(`  exams:   ${await Exam.countDocuments()}`);
  if (handover.length) {
    const file = path.resolve(__dirname, `../../../ILK-GIRIS-BILGILERI-${dbName}.txt`);
    fs.writeFileSync(file, `SDS örnek ortamı (${dbName}) — ilk giriş bilgileri. Şifreler ilk girişte değiştirilir; kullandıktan sonra bu dosyayı silin.\r\n\r\n${handover.join('\r\n')}\r\n`, { mode: 0o600 });
    console.log(`  İlk giriş bilgileri: ${file}`);
  } else console.log('  Test veritabanı: sabit test şifreleri kullanıldı.');
}

seed()
  .catch((error) => {
    console.error('[seed] Failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
