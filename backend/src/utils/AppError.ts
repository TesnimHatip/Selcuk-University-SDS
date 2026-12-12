export interface FieldError {
  field: string;
  message: string;
}

/** Operational error whose message is safe to show to the user (Turkish). */
export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 400,
    public readonly errors?: FieldError[],
    /** Machine-readable code the frontend can react to (e.g. PASSWORD_CHANGE_REQUIRED). */
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'AppError';
  }

  static badRequest(message: string, errors?: FieldError[]) {
    return new AppError(message, 400, errors);
  }
  static unauthorized(message = 'Oturum açmanız gerekiyor.', code = 'UNAUTHORIZED') {
    return new AppError(message, 401, undefined, code);
  }
  static forbidden(message = 'Bu işlem için yetkiniz bulunmuyor.', code = 'FORBIDDEN') {
    return new AppError(message, 403, undefined, code);
  }
  static notFound(message = 'Kayıt bulunamadı.') {
    return new AppError(message, 404, undefined, 'NOT_FOUND');
  }
  static conflict(message: string) {
    return new AppError(message, 409, undefined, 'CONFLICT');
  }
}
