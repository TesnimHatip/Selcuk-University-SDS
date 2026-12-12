import fs from 'fs/promises';
import path from 'path';
import mongoose from 'mongoose';
import { env } from '../config/env';

/**
 * Private files (question documents, extracted images, scanned optical forms). They are never served
 * statically; every read goes through an authorised API route.
 *   disk   — backend/uploads (default, single server with a persistent disk);
 *   gridfs — inside the application's own MongoDB database, for hosts whose disk is wiped on every
 *            restart (e.g. free container plans).
 */
export type FileFolder = 'questions' | 'question-assets' | 'omr';

const filePath = (folder: FileFolder, name: string) => path.join(env.uploadDir, folder, path.basename(name));
const gridName = (folder: FileFolder, name: string) => `${folder}/${path.basename(name)}`;
const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: 'sdsfiles' });

async function gridIds(filename: string) {
  return (await bucket().find({ filename }).toArray()).map((f) => f._id);
}

export async function saveFile(folder: FileFolder, name: string, data: Buffer): Promise<void> {
  if (env.fileStorage === 'disk') {
    await fs.mkdir(path.join(env.uploadDir, folder), { recursive: true });
    await fs.writeFile(filePath(folder, name), data);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const stream = bucket().openUploadStream(gridName(folder, name));
    stream.once('finish', () => resolve());
    stream.once('error', reject);
    stream.end(data);
  });
}

/** null when the file does not exist. */
export async function readStoredFile(folder: FileFolder, name: string): Promise<Buffer | null> {
  if (env.fileStorage === 'disk') return fs.readFile(filePath(folder, name)).catch(() => null);
  const filename = gridName(folder, name);
  if (!(await gridIds(filename)).length) return null;
  const chunks: Buffer[] = [];
  for await (const chunk of bucket().openDownloadStreamByName(filename)) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

export async function removeFile(folder: FileFolder, name: string): Promise<void> {
  if (env.fileStorage === 'disk') {
    await fs.rm(filePath(folder, name), { force: true });
    return;
  }
  for (const id of await gridIds(gridName(folder, name))) await bucket().delete(id).catch(() => undefined);
}
