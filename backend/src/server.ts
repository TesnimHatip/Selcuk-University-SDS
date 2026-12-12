import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/db';
import { env } from './config/env';
import mongoose from 'mongoose';
import { ensureUploadDirs, sweepTemporaryUploads } from './middleware/upload';
import { pendingMigrations } from './migrations';

async function main() {
  await connectDatabase();
  await ensureUploadDirs();
  const pending = await pendingMigrations(mongoose.connection);
  if (pending.length > 0) {
    // Not applied automatically: the user decides after a dry run (npm run migrate).
    console.warn(`[db] UYARI: Bekleyen veritabanı migration'ları var: ${pending.join(', ')}. Önce "npm run migrate" (dry-run) çalıştırın.`);
  }
  await sweepTemporaryUploads();
  const sweeper = setInterval(() => void sweepTemporaryUploads(), 30 * 60 * 1000);
  sweeper.unref();
  const server = createApp().listen(env.port, () => {
    console.log(`[api] SDS API listening on http://localhost:${env.port}/api (veritabanı: ${mongoose.connection.name})`);
  });
  // A busy port is a configuration problem, not a crash: report it clearly and stop.
  server.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`[api] Port ${env.port} zaten kullanımda. Aynı porta ikinci bir sunucu başlatılmış olabilir; önce onu durdurun veya PORT değerini değiştirin.`);
    } else {
      console.error('[api] Sunucu başlatılamadı:', error.message);
    }
    void disconnectDatabase().finally(() => process.exit(1));
  });

  const shutdown = (signal: string) => {
    console.log(`[api] ${signal} received, shutting down`);
    server.close(() => {
      disconnectDatabase().finally(() => process.exit(0));
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('[api] Failed to start:', error);
  process.exit(1);
});
