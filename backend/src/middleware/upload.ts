import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import multer from 'multer';
import { env } from '../config/env';
import { AppError } from '../utils/AppError';

/**
 * Uploads are written to a private temporary directory (never served
 * statically), parsed, and deleted right after the request. Only metadata and
 * the parsed records are kept in MongoDB.
 */
export const UPLOAD_TMP_DIR = path.join(env.uploadDir, 'tmp');

export async function ensureUploadDirs() {
  await fs.mkdir(UPLOAD_TMP_DIR, { recursive: true });
}

/** Removes temporary files left behind by crashed requests. */
export async function sweepTemporaryUploads(maxAgeMs = 60 * 60 * 1000) {
  const now = Date.now();
  const entries = await fs.readdir(UPLOAD_TMP_DIR).catch(() => [] as string[]);
  await Promise.all(
    entries.map(async (name) => {
      const file = path.join(UPLOAD_TMP_DIR, name);
      const stat = await fs.stat(file).catch(() => null);
      if (stat && now - stat.mtimeMs > maxAgeMs) await fs.rm(file, { force: true });
    }),
  );
}

export function createUploader(allowedExtensions: string[], maxSizeMb: number, maxFiles = 1) {
  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, UPLOAD_TMP_DIR),
      filename: (_req, file, cb) =>
        cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
    }),
    limits: { fileSize: maxSizeMb * 1024 * 1024, files: maxFiles },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      if (!allowedExtensions.includes(ext)) {
        return cb(AppError.badRequest(`Desteklenmeyen dosya türü. Yalnızca ${allowedExtensions.join(', ')} uzantılı dosyalar yüklenebilir.`));
      }
      cb(null, true);
    },
  });
}

export interface ProcessedUpload {
  buffer: Buffer;
  originalName: string;
  size: number;
  sha256: string;
}

/** Reads the temporary file into memory and deletes it, whatever happens next. */
export async function consumeUploads(files: Express.Multer.File[] | undefined): Promise<ProcessedUpload[]> {
  if (!files?.length) throw AppError.badRequest('Lütfen en az bir dosya seçin.');
  const out: ProcessedUpload[] = [];
  try {
    for (const f of files) out.push(await consumeUpload(f));
  } finally {
    await Promise.all(files.map((f) => fs.rm(f.path, { force: true })));
  }
  return out;
}

export async function consumeUpload(file: Express.Multer.File | undefined): Promise<ProcessedUpload> {
  if (!file) throw AppError.badRequest('Lütfen bir dosya seçin.');
  try {
    const buffer = await fs.readFile(file.path);
    return {
      buffer,
      // Multer decodes the original name as latin1; restore UTF-8 Turkish names.
      originalName: Buffer.from(file.originalname, 'latin1').toString('utf8'),
      size: file.size,
      sha256: crypto.createHash('sha256').update(buffer).digest('hex'),
    };
  } finally {
    await fs.rm(file.path, { force: true });
  }
}

export const uploadOptical = createUploader(['.txt'], 2);
export const uploadSpreadsheet = createUploader(['.xlsx'], 5);
/** Question file of an exam (PDF/Word); stored privately after validation. */
export const uploadQuestion = createUploader(['.pdf', '.docx', '.doc'], 15);
/** Phase 4: photographed/scanned optical forms (up to 50 files per request). */
export const uploadOmr = createUploader(['.jpg', '.jpeg', '.png', '.pdf'], 15, 50);
/** Bologna catalogue import. */
export const uploadBologna = createUploader(['.xlsx', '.csv', '.json'], 5);
