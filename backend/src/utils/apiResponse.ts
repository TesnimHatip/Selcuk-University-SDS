import type { Response } from 'express';

/**
 * Every endpoint answers with the same envelope:
 *   { success: true, message?, data }
 *   { success: false, message, errors? }
 */
export function sendSuccess<T>(res: Response, data: T, message?: string, statusCode = 200) {
  return res.status(statusCode).json({ success: true, message, data });
}
