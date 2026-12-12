import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import { env } from '../config/env';
import { ErrorLog } from '../models/History';
import { AppError, type FieldError } from '../utils/AppError';

const DUPLICATE_MESSAGES: Record<string, string> = {
  email: 'Bu e-posta adresi ile kayıtlı bir kullanıcı zaten var.',
  personnelNumber: 'Bu personel numarası ile kayıtlı bir kullanıcı zaten var.',
  courseCode: 'Bu ders kodu seçilen akademik yıl için zaten kayıtlı.',
  user: 'Bu kullanıcı için bekleyen bir şifre sıfırlama talebi zaten var.',
};

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(AppError.notFound(`İstenen adres bulunamadı: ${req.method} ${req.originalUrl}`));
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let status = 500;
  let message = 'Beklenmeyen bir hata oluştu. Lütfen daha sonra tekrar deneyin.';
  let errors: FieldError[] | undefined;
  let code: string | undefined;

  if (err instanceof AppError) {
    status = err.statusCode;
    message = err.message;
    errors = err.errors;
    code = err.code;
  } else if (err instanceof mongoose.Error.ValidationError) {
    status = 400;
    errors = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    message = errors[0]?.message ?? 'Gönderilen bilgiler geçersiz.';
  } else if (err instanceof mongoose.Error.VersionError) {
    status = 409;
    message = 'Bu kayıt başka bir oturumda değiştirildi. Lütfen sayfayı yenileyip tekrar deneyin.';
    code = 'STALE_DATA';
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400;
    message = 'Geçersiz kimlik değeri.';
  } else if (err?.code === 11000) {
    status = 409;
    const field = Object.keys(err.keyPattern ?? {})[0] ?? '';
    message = DUPLICATE_MESSAGES[field] ?? 'Bu kayıt zaten mevcut.';
    code = 'CONFLICT';
  } else if (err instanceof multer.MulterError) {
    status = 400;
    message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Dosya boyutu izin verilen sınırı aşıyor (optik dosyası en fazla 2 MB, Excel dosyası en fazla 5 MB).'
        : err.code === 'LIMIT_UNEXPECTED_FILE'
          ? 'Dosya "file" alanında gönderilmelidir.'
          : 'Dosya yüklenemedi.';
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    message = 'İstek gövdesi geçerli bir JSON değil.';
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    message = 'İstek gövdesi çok büyük.';
  }

  if (status >= 500) {
    console.error('[error]', err);
  }
  // E1: server errors and refused access attempts are kept for Dekanlık ("Hata Kayıtları").
  // Only the path (without query string) is stored: no request body, token or student data.
  if (status >= 500 || status === 401 || status === 403) {
    const path = (req.originalUrl ?? '').split('?')[0].slice(0, 300);
    if (!(status === 401 && path === '/api/auth/me')) {
      void ErrorLog.create({
        level: status >= 500 ? 'HATA' : 'GUVENLIK',
        statusCode: status,
        code,
        message: status >= 500 ? String(err?.message ?? err).slice(0, 1000) : message,
        method: req.method,
        path,
        user: req.user?._id ?? null,
        ...(status >= 500 && { stack: String(err?.stack ?? '').slice(0, 4000) }),
      }).catch((e) => console.error('[error-log] could not store error', e));
    }
  }

  res.status(status).json({
    success: false,
    message,
    ...(code && { code }),
    ...(errors && { errors }),
    ...(!env.isProduction && status >= 500 && { debug: String(err?.message ?? err) }),
  });
};
