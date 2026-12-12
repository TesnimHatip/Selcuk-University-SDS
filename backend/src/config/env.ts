import path from 'path';
import dotenv from 'dotenv';
import { DEFAULT_MONGODB_URI } from './defaults';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const nodeEnv = process.env.NODE_ENV ?? 'development';
const jwtSecret = required('JWT_SECRET');

if (nodeEnv === 'production' && (jwtSecret === 'change_this_secret' || jwtSecret.length < 32)) {
  throw new Error('JWT_SECRET must be a strong secret (at least 32 characters) in production.');
}

const aiProvider = (process.env.AI_PROVIDER ?? '').trim().toLowerCase();

export const env = {
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: Number(process.env.PORT ?? 5000),
  mongodbUri: required('MONGODB_URI', DEFAULT_MONGODB_URI),
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '1d',
  /** Allowed browser origin(s), comma separated. */
  clientUrls: (process.env.CLIENT_URL ?? 'http://localhost:5173').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean),
  /** Private directory for temporary upload processing (not served to clients). */
  uploadDir: path.resolve(process.env.UPLOAD_DIR || path.resolve(__dirname, '../../uploads')),
  /** "disk" (default) or "gridfs" (files inside MongoDB, for hosts without a persistent disk). */
  fileStorage: (process.env.FILE_STORAGE ?? 'disk').trim().toLowerCase() === 'gridfs' ? ('gridfs' as const) : ('disk' as const),
  /** When set, the API also serves the built web application from this directory (single-service deployment). */
  webDir: process.env.WEB_DIR ? path.resolve(process.env.WEB_DIR) : '',
  // AI settings stay server-side only. They are read here so that a later phase
  // can use them; they are never sent to the client.
  ai: {
    /** "anthropic" (official @anthropic-ai/sdk) or "gemini" (official @google/genai). */
    provider: aiProvider,
    /** Anthropic key (AI_PROVIDER=anthropic). */
    apiKey: process.env.AI_API_KEY ?? '',
    /** Google Gemini key (AI_PROVIDER=gemini). Never falls back to AI_API_KEY. */
    geminiApiKey: (process.env.GEMINI_API_KEY ?? '').trim(),
    /** Anthropic keeps its default; Gemini needs an explicit AI_MODEL (checked against the key before use). */
    model: (process.env.AI_MODEL ?? '').trim() || (aiProvider === 'gemini' ? '' : 'claude-opus-5-5'),
    /** Gemini: total attempts for transient errors (503 etc.), 1–5, default 3. */
    geminiRetryAttempts: Math.min(5, Math.max(1, Math.trunc(Number(process.env.GEMINI_RETRY_ATTEMPTS ?? 3)) || 3)),
    /** Gemini: first backoff wait in ms (then ×2), 200–10000, default 2000. */
    geminiRetryBaseMs: Math.min(10000, Math.max(200, Number(process.env.GEMINI_RETRY_BASE_MS ?? 2000) || 2000)),
    enabled: (process.env.AI_ENABLED ?? 'true').toLowerCase() !== 'false',
    timeoutMs: Number(process.env.AI_TIMEOUT_MS ?? 120000),
    /** Test-only override of the API host (automated tests run a local fixture server). Never set in production. */
    baseUrl: process.env.AI_BASE_URL ?? '',
    /**
     * Provider-side model fallback (Anthropic "server-side fallback"): when the
     * requested model declines a request, the provider may answer with another
     * model, which can change cost and behaviour. OFF unless explicitly enabled.
     */
    fallbackEnabled: (process.env.AI_FALLBACK_ENABLED ?? 'false').trim().toLowerCase() === 'true',
    /**
     * Databases whose data must never reach an external AI service (copies of
     * real student data). Default: the original "sds" and its development copy
     * "sds_dev". Set explicitly (e.g. empty) only after institutional approval.
     */
    blockedDatabases: (process.env.AI_BLOCKED_DATABASES ?? 'sds,sds_dev')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  },
} as const;
