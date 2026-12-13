import bcrypt from 'bcrypt';
import crypto from 'crypto';

const SALT_ROUNDS = 12;

export const hashPassword = (plain: string) => bcrypt.hash(plain, SALT_ROUNDS);
export const comparePassword = (plain: string, hash: string) => bcrypt.compare(plain, hash);

/** One length for every temporary password: initial setup, accounts created in the app and administrator resets. */
export const TEMPORARY_PASSWORD_LENGTH = 14;

/**
 * Readable temporary password (no ambiguous characters) from the operating system's cryptographic random source
 * (crypto.randomInt), at least one letter and one digit; about 80 bits at the standard length. Never derived from
 * a name, an e-mail address or a year.
 */
export function generateTemporaryPassword(length = TEMPORARY_PASSWORD_LENGTH): string {
  if (length < 12) throw new Error('Geçici şifre en az 12 karakter olmalıdır.');
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const all = letters + digits;
  const chars = [letters[crypto.randomInt(letters.length)], digits[crypto.randomInt(digits.length)]];
  while (chars.length < length) chars.push(all[crypto.randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
