/**
 * First installation on an EMPTY database (canlı ortam kurulumu). Creates only what the system needs
 * before people can work: faculty, departments, one open term, the faculty's assessment rule and
 * optical template, and the first accounts. No student, exam or grade is ever created.
 *
 * Optional sections of the file (see docs/kurulum-ornegi.json):
 *  - ogretimElemanlari: instructor and assistant accounts of a department,
 *  - bologna: a copy of an official Bologna import (JSON) that becomes the department's catalogue,
 *  - dersler: courses of the open term, opened from that catalogue by code, with their responsible
 *    instructors (Dekanlık, department head or instructor accounts of the file),
 *  - yapayZeka: the initial AI data permission (default: closed).
 *  - optikSablonu: "teknoloji-fakultesi" adds the official faculty form as the default optical template.
 * Course data is never invented: a course that is not in the Bologna copy stops the installation.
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
import type { DepartmentDocument } from '../models/Organization';
import { CourseDefinition, type IDefinitionData } from '../models/Bologna';
import type { UserDocument } from '../models/User';
import * as bologna from '../services/bologna/bolognaService';
import * as courseService from '../services/courseService';
import { DEFAULT_OPTICAL_FORM } from '../models/SystemSettings';
import { ROLES, termOrder, type Role } from '../utils/constants';
import { generateTemporaryPassword, hashPassword } from '../utils/password';
import { addPresetTemplate } from '../services/opticalTemplateService';
import { writeCredentialsFile } from './credentialsFile';
import { databaseNameOf } from './seedGuard';

const person = z.object({ ad: z.string().min(2), soyad: z.string().min(2), eposta: z.email(), personelNo: z.string().regex(/^[0-9A-Za-z-]{3,20}$/) });
const teacher = person.extend({ rol: z.enum(['OGRETIM_ELEMANI', 'YARDIMCI_OGRETIM_ELEMANI']), bolum: z.string().min(2) });
const config = z.object({
  fakulte: z.object({ kod: z.string().min(2).max(10), ad: z.string().min(3) }),
  bolumler: z.array(z.object({ kod: z.string().min(2).max(10), ad: z.string().min(3), baskan: person.optional() })).min(1),
  dekanlik: person,
  bilgiIslem: person.optional(),
  donem: z.object({ akademikYil: z.string().regex(/^\d{4}-\d{4}$/), donem: z.enum(['GUZ', 'BAHAR']) }),
  ogretimElemanlari: z.array(teacher).default([]),
  bologna: z.array(z.object({ bolum: z.string().min(2), dosya: z.string().min(1) })).default([]),
  dersler: z.array(z.object({ bolum: z.string().min(2), kod: z.string().min(2), sorumlular: z.array(z.email()).min(1) })).default([]),
  yapayZeka: z.object({ hariciHizmet: z.boolean(), ogrenciCevaplari: z.boolean() }).optional(),
  optikSablonu: z.enum(['teknoloji-fakultesi']).optional(),
});
const bolognaCopy = z.object({
  kaynak: z.object({ adres: z.string().url(), alinmaZamani: z.string(), protokol: z.string() }).passthrough(),
  fields: z.array(z.string()).optional(),
  courses: z.array(z.record(z.string(), z.unknown())).min(1),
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
  const started = new Date(now.getTime() - 1000);
  const handover: string[] = [];
  // Every course and account reference of the file is checked before anything is written.
  const deptCodes = new Set(c.bolumler.map((b) => b.kod));
  const emails = new Map<string, string>([[c.dekanlik.eposta, 'DEKANLIK'], ...c.bolumler.flatMap((b) => (b.baskan ? [[b.baskan.eposta, 'BOLUM_BASKANI'] as [string, string]] : [])), ...c.ogretimElemanlari.map((t) => [t.eposta, t.rol] as [string, string])]);
  for (const t of c.ogretimElemanlari) if (!deptCodes.has(t.bolum)) throw new Error(`${t.eposta}: "${t.bolum}" bölümü dosyada yok.`);
  const copies = new Map<string, z.infer<typeof bolognaCopy>>();
  for (const b of c.bologna) {
    if (!deptCodes.has(b.bolum)) throw new Error(`Bologna kopyası: "${b.bolum}" bölümü dosyada yok.`);
    const copy = bolognaCopy.safeParse(JSON.parse(fs.readFileSync(path.resolve(path.dirname(path.resolve(file)), b.dosya), 'utf8')));
    if (!copy.success) throw new Error(`Bologna kopyası (${b.dosya}) okunamadı: ${copy.error.issues[0]?.message}`);
    copies.set(b.bolum, copy.data);
  }
  for (const d of c.dersler) {
    const copy = copies.get(d.bolum);
    if (!copy?.courses.some((x) => x.code === d.kod)) throw new Error(`${d.kod}: ${d.bolum} bölümünün Bologna kopyasında yok; ders bilgisi uydurulmaz.`);
    for (const e of d.sorumlular) {
      const role = emails.get(e);
      if (!role || role === 'YARDIMCI_OGRETIM_ELEMANI') throw new Error(`${d.kod}: ${e} dosyadaki Dekanlık, bölüm başkanı veya öğretim elemanı hesaplarından biri değil.`);
    }
  }
  const account = async (p: z.infer<typeof person>, role: Role, scope: { faculty?: Types.ObjectId; department?: Types.ObjectId }) => {
    const password = generateTemporaryPassword();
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

  const users = new Map<string, UserDocument>();
  const faculty = await Faculty.create({ code: c.fakulte.kod, name: c.fakulte.ad });
  const dean = await account(c.dekanlik, ROLES.DEKANLIK, { faculty: faculty._id });
  users.set(c.dekanlik.eposta, dean);
  const departments = new Map<string, DepartmentDocument>();
  const heads = new Map<string, UserDocument>();
  if (c.bilgiIslem) await account(c.bilgiIslem, ROLES.BILGI_ISLEM, {});
  for (const b of c.bolumler) {
    const department = await Department.create({ faculty: faculty._id, code: b.kod, name: b.ad, createdBy: dean._id });
    departments.set(b.kod, department);
    if (!b.baskan) continue;
    const head = await account(b.baskan, ROLES.BOLUM_BASKANI, { department: department._id });
    users.set(b.baskan.eposta, head);
    heads.set(b.kod, head);
    await DepartmentHeadAssignment.create({ department: department._id, user: head._id, assignedBy: dean._id, assignedAt: now, note: 'İlk kurulum' });
  }
  for (const t of c.ogretimElemanlari) {
    users.set(t.eposta, await account(t, t.rol === 'YARDIMCI_OGRETIM_ELEMANI' ? ROLES.YARDIMCI_OGRETIM_ELEMANI : ROLES.OGRETIM_ELEMANI, { department: departments.get(t.bolum)!._id }));
  }
  const { akademikYil, donem } = c.donem;
  await AcademicYear.create({ code: akademikYil, startYear: Number(akademikYil.slice(0, 4)), createdBy: dean._id });
  const openTerm = await AcademicTerm.create({ academicYear: akademikYil, season: donem, status: 'ACIK', order: termOrder(akademikYil, donem), createdBy: dean._id, statusHistory: [{ from: null, to: 'ACIK', changedBy: dean._id, changedAt: now, note: 'İlk kurulum' }] });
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
  // Catalogue from the Bologna copy and the courses of the open term, done as the department head would.
  let opened = 0;
  for (const [code, copy] of copies) {
    const department = departments.get(code)!;
    const actor = heads.get(code) ?? dean;
    const label = `Selçuk Üniversitesi Bologna sitesi: ${copy.kaynak.adres} (alınma ${copy.kaynak.alinmaZamani.slice(0, 10)}, ${copy.kaynak.protokol}; ilk kurulumda aktarıldı)`;
    const batch = await bologna.createImport(actor, department, { courses: copy.courses as unknown as IDefinitionData[], warnings: [], format: 'JSON', fields: copy.fields as never }, { type: 'WEB', label });
    await bologna.applyImport(actor, department, String(batch._id), undefined, 'İlk kurulum: resmî Bologna aktarımı');
  }
  for (const d of c.dersler) {
    const department = departments.get(d.bolum)!;
    const actor = heads.get(d.bolum) ?? dean;
    const definition = await CourseDefinition.findOne({ department: department._id, code: d.kod });
    if (!definition) throw new Error(`${d.kod}: katalogda bulunamadı.`);
    const offering = await courseService.setOfferingStatus(actor, department._id, String(openTerm._id), String(definition._id), 'AKTIF', 'İlk kurulum');
    await courseService.setResponsibleInstructors(actor, offering, d.sorumlular.map((e) => String(users.get(e)!._id)));
    opened++;
  }
  // Official faculty form, through the same service as "Hazır Şablon Ekle" on the Dekanlık screen.
  if (c.optikSablonu) await addPresetTemplate(dean, c.optikSablonu, { isDefault: true, note: 'Resmî fakülte formu; ilk kurulumda eklendi.' });
  if (c.yapayZeka) {
    await SystemSettings.updateOne({ key: 'global' }, { $set: { aiPolicy: { allowExternalProcessing: c.yapayZeka.hariciHizmet, allowStudentAnswerProcessing: c.yapayZeka.hariciHizmet && c.yapayZeka.ogrenciCevaplari } } });
  }
  // What the installation did is recorded as the system's work, not as if the people had done it.
  await AuditLog.updateMany({ createdAt: { $gte: started } }, { $set: { actor: null, actorName: 'Sistem (ilk kurulum)' } });

  await MigrationRecord.insertMany(MIGRATIONS.map((m) => ({ id: m.id, appliedAt: now, summary: ['İlk kurulumda güncel yapı oluşturuldu'] })));
  await AuditLog.create({ actor: null, actorName: 'Sistem', action: 'SETTINGS_SAVED', entityType: 'Kurulum', faculty: faculty._id, summary: 'İlk kurulum tamamlandı.' });

  const { file: out } = writeCredentialsFile(path.resolve(__dirname, `../../../ILK-GIRIS-BILGILERI-${dbName}.txt`), [
    `SDS ilk giriş bilgileri (${dbName})`,
    'Şifreler yalnızca bu dosyada yazılıdır ve ilk girişte değiştirilmesi zorunludur.',
    'Her kişiye yalnızca kendi bilgisini, yüz yüze veya kurumsal bir kanaldan ayrı ayrı iletin; sonra bu dosyayı silin.',
  ], handover);
  console.log(`[kurulum] "${dbName}" hazır: 1 fakülte, ${c.bolumler.length} bölüm, ${handover.length} hesap, 1 açık dönem, ${await CourseDefinition.countDocuments()} Bologna dersi, ${opened} açılmış ders. Öğrenci, sınav ve not kaydı yok.`);
  if (c.optikSablonu) console.log('[kurulum] Optik form: "Teknoloji Fakültesi Optik Formu" (varsayılan, taranabilir A4 form).');
  if (c.yapayZeka) console.log(`[kurulum] Yapay zekâ veri izni: harici hizmet ${c.yapayZeka.hariciHizmet ? 'açık' : 'kapalı'}, öğrenci cevapları ${c.yapayZeka.hariciHizmet && c.yapayZeka.ogrenciCevaplari ? 'açık' : 'kapalı'}.`);
  console.log(`[kurulum] İlk giriş bilgileri: ${out}`);
}

main()
  .catch((error) => {
    console.error('[kurulum]', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
