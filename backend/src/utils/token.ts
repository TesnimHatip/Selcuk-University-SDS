import crypto from 'crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';
import type { Role } from './constants';

export interface TokenPayload {
  sub: string;
  role: Role;
  /** Incremented on password change/reset so older tokens stop working. */
  tv: number;
}

export function signToken(payload: TokenPayload): string {
  // jwtid keeps two sessions opened within the same second distinct (needed to end only one of them).
  return jwt.sign(payload, env.jwtSecret, { jwtid: crypto.randomUUID(), expiresIn: env.jwtExpiresIn as SignOptions['expiresIn'] });
}

export function verifyToken(token: string): TokenPayload & { exp: number } {
  return jwt.verify(token, env.jwtSecret) as TokenPayload & { exp: number };
}

export const tokenHash = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
