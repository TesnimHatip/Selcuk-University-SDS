/**
 * First installation on an EMPTY database (canlı ortam kurulumu). Creates only what the system needs
 * before people can work: faculty, departments, one open term, the faculty's assessment rule and
 * optical template, and the first accounts. No course, student, exam or grade is created — courses
 * come from the Bologna import of the department head.
 *
 *   MONGODB_URI="<bağlantı adresi>" npm run setup:production -- kurulum.json
 *
 * The JSON file follows docs/kurulum-ornegi.json. Every account gets its own random password that
 * has to be changed at the first login; the passwords are written once to a local file that git
 * ignores, and only their hashes are stored.
 */
import fs from 'fs';
import path from 'path';
import mongoose, { type Types } from 'mongoose';
import { z } from 'zod';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { env } from '../config/env';
import { MIGRATIONS } from '../migrations';
import { AcademicTerm, AcademicYear, AssessmentPolicy, AuditLog, DEFAULT_LETTER_GRADES, Department, DepartmentHeadAssignment, Faculty, MigrationRecord, OpticalTemplate, SystemSettings, User } from '../models';
import { DEFAULT_OPTICAL_FORM } from '../models/SystemSettings';
import { ROLES, termOrder, type Role } from '../utils/constants';
import { generateTemporaryPassword, hashPassword } from '../utils/password';
import { databaseNameOf } from './seedGuard';

const person = z.object({ ad: z.string().min(2), soyad: z.string().min(2), eposta: z.email(), personelNo: z.string().regex(/^[0-9A-Za-z-]{3,20}$/) });
const config = z.object({
  fakulte: z.object({ kod: z.string().min(2).max(10), ad: z.string().min(3) }),
  bolumler: z.array(z.object({ kod: z.string().min(2).max(10), ad: z.string().min(3), baskan: person.optional() })).min(1),
  dekanlik: person,
  bilgiIslem: person.optional(),
  donem: z.object({ akademikYil: z.string().regex(/^\d{4}-\d{4}$/), donem: z.enum(['GUZ', 'BAHAR']) }),
});

/** Databases that hold existing work on the development machine; a fresh installation never targets them. */
const PROTECTED = ['sds', 'sds_dev', 'sds_demo', 'sds_ai_demo'];

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Kurulum dosyasını belirtin: npm run setup:production -- kurulum.json (örnek: docs/kurulum-ornegi.json)');
  const parsed = config.safeParse(JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')));
  if (!parsed.success) throw new Error(`Kurulum dosyası geçersiz:\n${parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  const c = parsed.data;
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI tanımlı değil.');
  const dbName = databaseNameOf(env.mongodbUri);
  if (!dbName || PROTECTED.includes(dbName.toLowerCase())) throw new Error(`"${dbName || '(adsız)'}" veritabanına kurulum yapılmaz. Ayrı, boş bir veritabanı adı verin (ör. .../sds_canli).`);

  await connectDatabase();
  if ((await User.estimatedDocumentCount()) > 0 || (await Faculty.estimatedDocumentCount()) > 0) {
    throw new Error(`"${dbName}" boş değil. Kurulum yalnızca boş veritabanında çalışır; mevcut veriye dokunulmadı.`);
  }
  await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()));

  const now = new Date();
  const handover: string[] = [];
  const account = async (p: z.infer<typeof person>, role: Role, scope: { faculty?: Types.ObjectId; department?: Types.ObjectId }) => {
    const password = generateTemporaryPassword(14);
    const user = await User.create({
      name: p.ad,
      surname: p.soyad,
      email: p.eposta,
      personnelNumber: p.personelNo,
      role,
      faculty: scope.faculty ?? null,
      department: scope.department ?? null,
      passwordHash: await hashPassword(password),
      mustChangePassword: true,
      isActive: true,
    });
    handover.push(`${p.eposta.padEnd(36)} ${password}`);
    return user;
  };

  const faculty = await Faculty.create({ code: c.fakulte.kod, name: c.fakulte.ad });
  const dean = await account(c.dekanlik, ROLES.DEKANLIK, { faculty: faculty._id });
  if (c.bilgiIslem) await account(c.bilgiIslem, ROLES.BILGI_ISLEM, {});
  for (const b of c.bolumler) {
    const department = await Department.create({ faculty: faculty._id, code: b.kod, name: b.ad, createdBy: dean._id });
    if (!b.baskan) continue;
    const head = await account(b.baskan, ROLES.BOLUM_BASKANI, { department: department._id });
    await DepartmentHeadAssignment.create({ department: department._id, user: head._id, assignedBy: dean._id, assignedAt: now, note: 'İlk kurulum' });
  }
  const { akademikYil, donem } = c.donem;
  await AcademicYear.create({ code: akademikYil, startYear: Number(akademikYil.slice(0, 4)), createdBy: dean._id });
  await AcademicTerm.create({ academicYear: akademikYil, season: donem, status: 'ACIK', order: termOrder(akademikYil, donem), createdBy: dean._id, statusHistory: [{ from: null, to: 'ACIK', changedBy: dean._id, changedAt: now, note: 'İlk kurulum' }] });
  await SystemSettings.create({ key: 'global', activeAcademicYear: akademikYil, academicYears: [akademikYil], updatedBy: dean._id });
  await AssessmentPolicy.create({
    scope: 'KURUM',
    faculty: faculty._id,
    offering: null,
    effectiveTerm: null,
    effectiveOrder: 0,
    version: 1,
    groups: [
      { code: 'DONEM_ICI', label: 'Dönem içi', weight: 40, components: [{ examType: 'MIDTERM', weight: 100 }] },
      { code: 'DONEM_SONU', label: 'Dönem sonu', weight: 60, components: [{ examType: 'FINAL', weight: 100 }] },
    ],
    components: [
      { examType: 'MIDTERM', weight: 40 },
      { examType: 'FINAL', weight: 60 },
    ],
    bonusRule: null,
    makeupReplacesFinal: true,
    passingScore: 50,
    minFinalScore: 50,
    letterGrades: DEFAULT_LETTER_GRADES,
    cancelPolicy: 'TAM_PUAN',
    note: 'İlk kurulum varsayılanı; Dekanlık değiştirebilir',
    createdBy: dean._id,
  });
  await OpticalTemplate.create({
    faculty: faculty._id,
    name: 'Standart optik form (100 soru)',
    description: 'İlk kurulum şablonu. Kullanılan optik okuyucunun sütunlarına göre düzenleyin.',
    isDefault: true,
    currentVersion: 1,
    createdBy: dean._id,
    versions: [{ version: 1, encoding: 'windows-1254', fields: DEFAULT_OPTICAL_FORM.fields, answerKeyRule: { enabled: true, studentNumberPattern: '^0+$' }, form: { optionCount: 5, bookletCount: 4 }, createdBy: dean._id, createdAt: now }],
  });
  await MigrationRecord.insertMany(MIGRATIONS.map((m) => ({ id: m.id, appliedAt: now, summary: ['İlk kurulumda güncel yapı oluşturuldu'] })));
  await AuditLog.create({ actor: null, actorName: 'Sistem', action: 'SETTINGS_SAVED', entityType: 'Kurulum', faculty: faculty._id, summary: 'İlk kurulum tamamlandı.' });

  const out = path.resolve(__dirname, `../../../ILK-GIRIS-BILGILERI-${dbName}.txt`);
  fs.writeFileSync(out, `SDS ilk giriş bilgileri (${dbName})\r\nŞifreler yalnızca bu dosyada yazılıdır ve ilk girişte değiştirilmesi zorunludur.\r\nHer kişiye yalnızca kendi bilgisini, yüz yüze veya kurumsal bir kanaldan ayrı ayrı iletin; sonra bu dosyayı silin.\r\n\r\n${handover.join('\r\n')}\r\n`, { mode: 0o600 });
  console.log(`[kurulum] "${dbName}" hazır: 1 fakülte, ${c.bolumler.length} bölüm, ${handover.length} hesap, 1 açık dönem. Ders ve öğrenci kaydı yok.`);
  console.log(`[kurulum] İlk giriş bilgileri: ${out}`);
}

main()
  .catch((error) => {
    console.error('[kurulum]', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
