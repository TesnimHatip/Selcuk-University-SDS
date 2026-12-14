/**
 * Adds the official "Teknoloji Fakültesi Optik Formu" to an existing installation, through the same
 * service as "Hazır Şablon Ekle" on the Dekanlık "Optik Form Şablonları" screen (validation, version 1,
 * scannable A4 form, faculty scope).
 *
 *   npm run optical:teknoloji -- [--varsayilan]
 *
 * --varsayilan makes it the faculty's default form (the previous default stays, unchanged and active).
 * Nothing else is touched: no exam, student or grade. The audit log shows the action as
 * "Sistem (kurulum güncellemesi)", not as a person.
 */
import { connectDatabase, disconnectDatabase } from '../config/db';
import { env } from '../config/env';
import { AuditLog, Faculty, User } from '../models';
import { addPresetTemplate } from '../services/opticalTemplateService';
import { ROLES } from '../utils/constants';
import { databaseNameOf } from './seedGuard';

const PROTECTED = ['sds', 'sds_dev', 'sds_demo', 'sds_ai_demo'];

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI tanımlı değil.');
  const dbName = databaseNameOf(env.mongodbUri);
  if (!dbName || PROTECTED.includes(dbName.toLowerCase())) throw new Error(`"${dbName || '(adsız)'}" veritabanında bu komut çalışmaz.`);
  await connectDatabase();
  const faculties = await Faculty.find({}).lean();
  if (faculties.length !== 1) throw new Error(`Kurulumda ${faculties.length} fakülte var; bu komut tek fakülteli kurulum içindir. Şablonu Dekanlık ekranından ekleyin.`);
  // The service checks the faculty scope of the account it acts for; the audit entry is relabelled below.
  const dean = await User.findOne({ role: ROLES.DEKANLIK, faculty: faculties[0]._id, isActive: true }).sort({ createdAt: 1 });
  if (!dean) throw new Error('Fakültenin etkin bir Dekanlık hesabı yok; şablon eklenmedi.');
  const started = new Date();
  const template = await addPresetTemplate(dean, 'teknoloji-fakultesi', {
    isDefault: process.argv.includes('--varsayilan'),
    note: 'Resmî fakülte formu; kurulum güncellemesiyle sistem tarafından eklendi.',
  });
  await AuditLog.updateMany({ createdAt: { $gte: started }, entityId: template._id }, { $set: { actor: null, actorName: 'Sistem (kurulum güncellemesi)' } });
  console.log(`[optik] "${dbName}": "${template.name}" sürüm ${template.currentVersion} eklendi${template.isDefault ? ' ve fakültenin varsayılan formu yapıldı' : ''}. Taranabilir A4 form: ${template.versions.at(-1)?.omrLayout ? 'var' : 'yok'}. Başka hiçbir kayıt değişmedi.`);
}

main()
  .catch((error) => {
    console.error('[optik] Durdu:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
