import type { Connection } from 'mongoose';
import { offeringKeyOf } from '../models/Course';
import { DEFAULT_OPTICAL_FORM } from '../models/SystemSettings';
import { LEGACY_ROLE_MAP, isValidAcademicYear, type LegacyRole } from '../utils/constants';
import type { Migration, MigrationContext } from './types';

/**
 * Phase 2 -> Phase 3 data structure.
 *
 * Non-destructive and idempotent: only missing fields are filled, legacy role
 * values are mapped, and two obsolete unique indexes are replaced. Nothing is
 * deleted and no grade is recalculated. Legacy courses are NOT assigned to a
 * semester or department — Dekanlık maps them explicitly ("Eski Kayıt
 * Eşleştirme"), because the semester of an old record cannot be known.
 */
async function dropIndexIfExists(db: Connection['db'], collection: string, name: string, ctx: MigrationContext) {
  const exists = await db!.listCollections({ name: collection }).hasNext();
  if (!exists) return;
  const indexes = await db!.collection(collection).indexes();
  if (!indexes.some((i) => i.name === name)) return;
  ctx.log(`${collection}: eski "${name}" index'i kaldırılacak (yerine yeni benzersizlik kuralı gelir).`);
  if (!ctx.dryRun) await db!.collection(collection).dropIndex(name);
}

export const migration001: Migration = {
  id: '001-phase3-structure',
  description: 'Faz 3: dört rol, ders açılışları, sınav bileşenleri, optik şablon ve sürümlü değerlendirme kuralı',
  async run(conn, ctx) {
    const db = conn.db!;
    const now = new Date();
    const users = db.collection('users');
    const deanForAuthor = await users.findOne({ role: { $in: ['DEKANLIK', 'ADMIN', 'ADMIN_OGRETIM_UYESI'] } }, { sort: { createdAt: 1 } });

    // 1. Faculty of the first installation (given by the institution, not inferred from data).
    if ((await db.collection('faculties').countDocuments()) === 0) {
      ctx.log('Fakülte oluşturulacak: TF - Teknoloji Fakültesi.');
      if (!ctx.dryRun) await db.collection('faculties').insertOne({ code: 'TF', name: 'Teknoloji Fakültesi', isActive: true, createdAt: now, updatedAt: now });
    }

    // 2. Roles. ADMIN_OGRETIM_UYESI -> DEKANLIK keeps the former admin rights and course assignments; no department head rights are granted.
    for (const [legacy, next] of Object.entries(LEGACY_ROLE_MAP) as [LegacyRole, string][]) {
      const affected = await users.find({ role: legacy }).project({ email: 1 }).toArray();
      if (affected.length === 0) continue;
      ctx.log(`Rol ${legacy} -> ${next}: ${affected.length} kullanıcı (${affected.map((u) => u.email).join(', ')}).`);
      if (legacy === 'ADMIN_OGRETIM_UYESI') {
        ctx.log('  Not: Bu kullanıcılar bölüm başkanı YAPILMADI. Gerekirse Dekanlık "Bölüm Başkanı Atama" ekranından bölüm başkanı atamalıdır.');
      }
      if (!ctx.dryRun) await users.updateMany({ role: legacy }, { $set: { role: next, updatedAt: now } });
    }
    const noDept = await users.countDocuments({ department: { $exists: false } });
    if (noDept) {
      ctx.log(`${noDept} kullanıcıya "department: null" alanı eklenecek (bölüm Dekanlık tarafından atanır).`);
      if (!ctx.dryRun) await users.updateMany({ department: { $exists: false } }, { $set: { department: null } });
    }

    // 3. Assignments: every Phase 1/2 assignment was a responsible instructor.
    const ci = db.collection('courseinstructors');
    const ciMissing = await ci.countDocuments({ assignmentRole: { $exists: false } });
    if (ciMissing) {
      ctx.log(`${ciMissing} ders ataması SORUMLU / AKTIF olarak işaretlenecek.`);
      if (!ctx.dryRun) {
        const docs = await ci.find({ assignmentRole: { $exists: false } }).project({ createdAt: 1 }).toArray();
        for (const d of docs) {
          await ci.updateOne({ _id: d._id }, { $set: { assignmentRole: 'SORUMLU', status: 'AKTIF', term: null, assignedAt: d.createdAt ?? now } });
        }
      }
    }

    // 4. Courses become offerings; legacy ones stay unmapped (term/department null).
    const courses = db.collection('courses');
    const legacyCourses = await courses.find({ offeringKey: { $exists: false } }).toArray();
    if (legacyCourses.length) {
      ctx.log(`${legacyCourses.length} eski ders kaydı "dönemi belirlenmemiş" açılış olarak işaretlenecek (dönem tahmin EDİLMEZ).`);
      if (!ctx.dryRun) {
        for (const c of legacyCourses) {
          await courses.updateOne(
            { _id: c._id },
            {
              $set: {
                term: c.term ?? null,
                department: c.department ?? null,
                courseDefinition: c.courseDefinition ?? null,
                definitionVersion: c.definitionVersion ?? null,
                offeringStatus: c.offeringStatus ?? 'AKTIF',
                offeringKey: offeringKeyOf({ courseCode: c.courseCode, term: c.term ?? null, academicYear: c.academicYear }),
              },
            },
          );
        }
      }
    }
    await dropIndexIfExists(db, 'courses', 'courseCode_1_academicYear_1', ctx);

    // 5. Exams: component sequence and Phase 3 defaults; grades are not touched.
    const exams = db.collection('exams');
    const examMissing = await exams.countDocuments({ sequence: { $exists: false } });
    if (examMissing) {
      ctx.log(`${examMissing} sınava Faz 3 alanları eklenecek (sıra=1, iptal soru yok, kitapçık eşlemesi yok). Puanlar yeniden hesaplanmaz.`);
      if (!ctx.dryRun) {
        await exams.updateMany(
          { sequence: { $exists: false } },
          {
            $set: {
              sequence: 1,
              term: null,
              mcMaxScore: null,
              cancelledQuestions: [],
              cancelPolicy: 'TAM_PUAN',
              canonicalMap: [],
              answerKeyCandidates: [],
              opticalTemplate: null,
              outcomeSource: null,
            },
          },
        );
      }
    }
    await dropIndexIfExists(db, 'exams', 'course_1_examType_1', ctx);

    // 6. The global optical settings become the first named template.
    const settings = await db.collection('systemsettings').findOne({ key: 'global' });
    if ((await db.collection('opticaltemplates').countDocuments()) === 0) {
      if (!deanForAuthor) {
        ctx.log('Optik şablon oluşturulamadı: yazar olarak kullanılacak Dekanlık hesabı yok (ilk şablonu Dekanlık oluşturmalı).');
      } else {
        const form = settings?.opticalForm ?? DEFAULT_OPTICAL_FORM;
        ctx.log('Mevcut optik form ayarları "Varsayılan şablon (Faz 2 ayarları)" adlı şablonun 1. sürümü olarak kaydedilecek.');
        if (!ctx.dryRun) {
          await db.collection('opticaltemplates').insertOne({
            name: 'Varsayılan şablon (Faz 2 ayarları)',
            description: 'Faz 2 sistem ayarlarındaki optik form düzeninden aktarıldı.',
            isDefault: true,
            isActive: true,
            currentVersion: 1,
            versions: [
              {
                version: 1,
                encoding: form.encoding ?? 'windows-1254',
                fields: form.fields,
                answerKeyRule: { enabled: false, studentNumberPattern: '^0+$' },
                note: 'Migration 001',
                createdBy: deanForAuthor._id,
                createdAt: now,
              },
            ],
            createdBy: deanForAuthor._id,
            createdAt: now,
            updatedAt: now,
            __v: 0,
          });
        }
      }
    }

    // 7. Grading settings become institution policy version 1 (valid from the beginning).
    if ((await db.collection('assessmentpolicies').countDocuments({ scope: 'KURUM' })) === 0 && settings?.grading && deanForAuthor) {
      const g = settings.grading;
      ctx.log(`Not kuralları kurum değerlendirme kuralı sürüm 1 olarak kaydedilecek (Ara Sınav %${g.midtermWeight}, Final %${g.finalWeight}).`);
      if (!ctx.dryRun) {
        await db.collection('assessmentpolicies').insertOne({
          scope: 'KURUM',
          offering: null,
          effectiveTerm: null,
          effectiveOrder: 0,
          version: 1,
          components: [
            { examType: 'MIDTERM', weight: g.midtermWeight },
            { examType: 'FINAL', weight: g.finalWeight },
          ],
          makeupReplacesFinal: true,
          passingScore: g.passingScore,
          minFinalScore: g.minFinalScore,
          letterGrades: g.letterGrades,
          cancelPolicy: 'TAM_PUAN',
          note: 'Faz 1 sistem ayarlarından aktarıldı (migration 001).',
          createdBy: deanForAuthor._id,
          createdAt: now,
        });
      }
    }

    // 8. Academic years that already exist in settings or course data.
    const years = new Set<string>([...(settings?.academicYears ?? []), ...(await courses.distinct('academicYear'))].filter(isValidAcademicYear));
    for (const code of years) {
      if (await db.collection('academicyears').findOne({ code })) continue;
      ctx.log(`Akademik yıl kaydı eklenecek: ${code} (dönemler Dekanlık tarafından açılır).`);
      if (!ctx.dryRun) await db.collection('academicyears').insertOne({ code, startYear: Number(code.slice(0, 4)), createdAt: now, updatedAt: now });
    }
  },
};
