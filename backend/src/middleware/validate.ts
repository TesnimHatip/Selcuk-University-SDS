import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';
import { AppError, type FieldError } from '../utils/AppError';

interface ValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

/** Validates and normalises request input; replaces it with the parsed value. */
export const validate =
  (schemas: ValidationSchemas): RequestHandler =>
  (req, _res, next) => {
    const errors: FieldError[] = [];

    for (const key of ['params', 'query', 'body'] as const) {
      const schema = schemas[key];
      if (!schema) continue;
      const result = schema.safeParse(req[key] ?? {});
      if (result.success) {
        (req as unknown as Record<string, unknown>)[key] = result.data;
      } else {
        for (const issue of result.error.issues) {
          errors.push({ field: issue.path.join('.') || key, message: issue.message });
        }
      }
    }

    if (errors.length > 0) {
      return next(AppError.badRequest(errors[0].message, errors));
    }
    next();
  };
