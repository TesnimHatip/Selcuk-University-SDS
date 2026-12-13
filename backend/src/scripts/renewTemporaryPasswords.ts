/**
 * Renews the temporary passwords of accounts that have not completed their first login (for example the accounts
 * of the initial setup, when the first-login file may have been seen by someone else).
 *
 *   npm run passwords:renew -- [--cikti <dosya>] [--eposta a@x,b@y]
 *
 * Same rule as an administrator reset (userService.assignTemporaryPassword): a different cryptographically random
 * password per account, change forced at the next login, existing sessions ended. Accounts already in use (first
 * login done) are refused; nothing else in the database changes. Passwords go only to the protected first-login
 * file, whose previous version is kept as an invalid, protected copy; they are never printed or written to the log.
 */
import path from 'path';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { env } from '../config/env';
import { AuditLog, User } from '../models';
import type { UserDocument } from '../models/User';
import { assignTemporaryPassword } from '../services/userService';
import { writeCredentialsFile } from './credentialsFile';
import { databaseNameOf } from './seedGuard';

const PROTECTED = ['sds', 'sds_dev', 'sds_demo', 'sds_ai_demo'];

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI tanımlı değil.');
  const dbName = databaseNameOf(env.mongodbUri);
  if (!dbName || PROTECTED.includes(dbName.toLowerCase())) throw new Error(`"${dbName || '(adsız)'}" veritabanında şifre yenilenmez.`);
  const out = path.resolve(arg('--cikti') ?? path.resolve(__dirname, `../../../ILK-GIRIS-BILGILERI-${dbName}.txt`));
  const wanted = arg('--eposta')?.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

  await connectDatabase();
  const firstLoginPending = { isActive: true, mustChangePassword: true, lastLoginAt: { $exists: false } };
  let users: UserDocument[];
  if (wanted?.length) {
    users = await User.find({ email: { $in: wanted } });
    const missing = wanted.filter((e) => !users.some((u) => u.email === e));
    if (missing.length) throw new Error(`Bulunamayan hesap: ${missing.join(', ')}. Hiçbir şifre değiştirilmedi.`);
    const inUse = users.filter((u) => !u.isActive || !u.mustChangePassword || u.lastLoginAt);
    if (inUse.length) throw new Error(`İlk girişini yapmış veya pasif hesap: ${inUse.map((u) => u.email).join(', ')}. Bu hesapların şifresi "Kullanıcılar" ekranından sıfırlanır. Hiçbir şifre değiştirilmedi.`);
  } else {
    users = await User.find(firstLoginPending).sort({ createdAt: 1 });
  }
  if (!users.length) throw new Error('İlk girişini bekleyen hesap yok; hiçbir şifre değiştirilmedi.');

  const lines: string[] = [];
  for (const u of users) {
    const { temporaryPassword } = await assignTemporaryPassword(String(u._id));
    lines.push(`${u.email.padEnd(36)} ${temporaryPassword}`);
    await AuditLog.create({
      actor: null,
      actorName: 'Sistem (şifre yenileme)',
      action: 'USER_PASSWORD_RESET',
      entityType: 'User',
      entityId: u._id,
      department: u.department ?? null,
      faculty: u.faculty ?? null,
      summary: `${u.name} ${u.surname} için geçici şifre yenilendi; ilk girişte değiştirilmesi zorunlu (şifre kayda yazılmaz).`,
    });
  }
  const written = writeCredentialsFile(out, [
    `SDS ilk giriş bilgileri (${dbName}) — ${new Date().toLocaleString('tr-TR')} tarihinde yenilendi`,
    'Şifreler yalnızca bu dosyada yazılıdır ve ilk girişte değiştirilmesi zorunludur. Önceki şifreler artık çalışmaz.',
    'Her kişiye yalnızca kendi bilgisini, yüz yüze veya kurumsal bir kanaldan ayrı ayrı iletin; sonra bu dosyayı silin.',
  ], lines);
  console.log(`[şifre] "${dbName}": ${users.length} hesabın geçici şifresi yenilendi; ilk girişte değiştirilmesi zorunlu. Roller, dersler ve diğer kayıtlar değişmedi.`);
  console.log(`[şifre] Yeni ilk giriş bilgileri: ${written.file}${written.protectedFile ? ' (yalnızca bu kullanıcı erişebilir)' : ' (erişim kısıtlanamadı; dosyayı güvenli bir yere taşıyın)'}`);
  if (written.previous) console.log(`[şifre] Önceki dosya geçersiz olarak işaretlenip korundu: ${written.previous}`);
}

main()
  .catch((error) => {
    console.error('[şifre] Durdu:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectDatabase());
