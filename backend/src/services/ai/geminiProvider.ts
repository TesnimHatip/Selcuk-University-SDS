import { ApiError, GoogleGenAI, type GenerateContentResponse, type Part } from '@google/genai';
import { z } from 'zod';
import { env } from '../../config/env';
import { AppError } from '../../utils/AppError';

/**
 * Google Gemini provider (official SDK `@google/genai`), selected with
 * AI_PROVIDER=gemini. The key is read only from GEMINI_API_KEY on the server;
 * it is sent to Google in the `x-goog-api-key` header by the SDK and never
 * appears in responses, logs, error messages or request records.
 *
 * The provider returns the same normalised result as the Anthropic path, so
 * every SDS workflow (schema validation, evidence checks, human approval,
 * privacy filtering) stays identical whichever provider answers.
 */

/** Structured-output keywords accepted by Gemini `responseJsonSchema` (see SDK docs). */
const ALLOWED_SCHEMA_KEYS = new Set([
  '$id', '$defs', '$ref', '$anchor', 'type', 'format', 'title', 'description', 'enum', 'items', 'prefixItems',
  'minItems', 'maxItems', 'minimum', 'maximum', 'anyOf', 'oneOf', 'properties', 'additionalProperties', 'required', 'propertyOrdering',
]);

/**
 * JSON Schema for Gemini built from the zod schema. Unsupported keywords
 * (pattern, string lengths, exclusive bounds …) are dropped: they only guide
 * the model, while the full zod schema still validates every answer afterwards.
 */
export function geminiJsonSchema(schema: z.ZodType): unknown {
  const clean = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(clean);
    if (!node || typeof node !== 'object') return node;
    const src = node as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(src)) {
      if (key === 'const') {
        out.enum = [value];
        continue;
      }
      if (!ALLOWED_SCHEMA_KEYS.has(key)) continue;
      if (key === 'properties' || key === '$defs') {
        out[key] = Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, clean(v)]));
      } else if (key === 'additionalProperties' && typeof value === 'boolean') {
        out[key] = value;
      } else {
        out[key] = clean(value);
      }
    }
    return out;
  };
  return clean(z.toJSONSchema(schema, { unrepresentable: 'any' }));
}

let client: GoogleGenAI | null = null;
function getClient() {
  client ??= new GoogleGenAI({
    apiKey: env.ai.geminiApiKey,
    // No SDK-level retries: withGeminiRetry() below decides (bounded, honours Retry-After).
    httpOptions: {
      timeout: env.ai.timeoutMs,
      ...(env.ai.baseUrl && { baseUrl: env.ai.baseUrl }),
    },
  });
  return client;
}

// ------------------------------------------------------------------ errors

const statusOf = (error: unknown) => (error instanceof ApiError ? error.status : undefined);

/** Sanitised provider error details (Google status, message, retry hint). Never contains the key. */
export interface GeminiErrorDetails {
  httpStatus?: number;
  googleStatus?: string;
  reason?: string;
  message?: string;
  /** Server-suggested wait (Retry-After header or google.rpc.RetryInfo), in ms. */
  retryAfterMs?: number;
}

const scrubKey = (text: string) => {
  const key = env.ai.geminiApiKey;
  const out = key ? text.split(key).join('[ANAHTAR]') : text;
  return out.replace(/([?&]key=)[^&\s"]+/gi, '$1[ANAHTAR]');
};

/** "13s" / "1.5s" (RetryInfo) or "7" / HTTP date (Retry-After) -> ms. */
export function parseRetryDelay(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const v = value.trim();
  const seconds = /^(\d+(?:\.\d+)?)s?$/.exec(v);
  if (seconds) return Math.round(Number(seconds[1]) * 1000);
  const date = Date.parse(v);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

export function geminiErrorDetails(error: unknown, retryAfterHeader?: string | null): GeminiErrorDetails {
  const details: GeminiErrorDetails = { httpStatus: statusOf(error) };
  const raw = error instanceof Error ? error.message : String(error);
  const start = raw.indexOf('{');
  if (start >= 0) {
    try {
      const body = JSON.parse(raw.slice(start));
      const err = body.error ?? body;
      details.googleStatus = typeof err.status === 'string' ? err.status : undefined;
      details.message = typeof err.message === 'string' ? scrubKey(err.message).slice(0, 300) : undefined;
      const list: Record<string, unknown>[] = Array.isArray(err.details) ? err.details : [];
      const info = list.find((d) => String(d['@type']).includes('ErrorInfo'));
      if (info && typeof info.reason === 'string') details.reason = info.reason;
      const retry = list.find((d) => String(d['@type']).includes('RetryInfo'));
      if (retry) details.retryAfterMs = parseRetryDelay(String(retry.retryDelay ?? ''));
    } catch {
      details.message = scrubKey(raw).slice(0, 300);
    }
  } else if (raw) {
    details.message = scrubKey(raw).slice(0, 300);
  }
  const header = parseRetryDelay(retryAfterHeader);
  if (header !== undefined) details.retryAfterMs = header;
  return details;
}

/** Safe Turkish message: never includes the key, the request or the raw provider text. */
export function safeGeminiError(error: unknown): string {
  const status = statusOf(error);
  const raw = error instanceof Error ? error.message : '';
  if (error instanceof ApiError) {
    if (status === 401 || (status === 400 && /API[_ ]?key|API_KEY_INVALID/i.test(raw))) return 'Yapay zekâ hizmeti kimlik doğrulamayı reddetti (GEMINI_API_KEY anahtarını kontrol edin).';
    if (status === 403) return 'Yapay zekâ hizmeti bu isteğe izin vermedi (anahtarın bu modele veya API’ye erişimi yok).';
    if (status === 429) return 'Yapay zekâ hizmeti istek sınırına veya kotaya ulaştı; daha sonra tekrar deneyin.';
    if (status === 503) return 'Yapay zekâ modeli şu anda aşırı yoğun (Google 503); birkaç deneme yapıldı. Biraz sonra tekrar deneyin veya yöneticiniz başka bir Gemini modeli seçsin.';
    if (status === 404) return 'Yapay zekâ modeli bulunamadı (AI_MODEL ayarını kontrol edin).';
    if (status === 400) return 'Yapay zekâ hizmeti isteği geçersiz buldu.';
    if (status === 408 || status === 504) return 'Yapay zekâ hizmeti zaman aşımına uğradı.';
    return `Yapay zekâ hizmeti hata döndürdü (${status ?? 'bilinmiyor'}).`;
  }
  const name = error instanceof Error ? error.name : '';
  if (name === 'AbortError' || name === 'TimeoutError') return 'Yapay zekâ hizmeti zaman aşımına uğradı.';
  if (error instanceof TypeError) return 'Yapay zekâ hizmetine bağlanılamadı.';
  return 'Yapay zekâ yanıtı işlenemedi.';
}

// ------------------------------------------------------------------ bounded retry

export interface RetryNotice {
  attempt: number;
  maxAttempts: number;
  waitMs: number;
  details: GeminiErrorDetails;
}

const MAX_SINGLE_WAIT_MS = 20000;
const MAX_TOTAL_WAIT_MS = 45000;
const TRANSIENT_STATUSES = new Set([500, 502, 503, 504]);

/**
 * Runs one Gemini call with bounded retries for transient failures only:
 * 500/502/503/504 and network errors, and 429 only when Google says how long
 * to wait. The wait is exponential (base, 2×base, … with ±20 % jitter) or the
 * server's Retry-After / RetryInfo when given. Never more than
 * GEMINI_RETRY_ATTEMPTS calls in total (default 3), never a single wait above
 * 20 s or more than 45 s of waiting overall. Timeouts are not retried (each
 * attempt already waited AI_TIMEOUT_MS). No other model is ever tried.
 */
export async function withGeminiRetry<T>(
  run: (httpOptions: { fetch: typeof fetch; timeout: number }) => Promise<T>,
  onRetry?: (notice: RetryNotice) => void,
): Promise<T> {
  const maxAttempts = env.ai.geminiRetryAttempts;
  let waited = 0;
  for (let attempt = 1; ; attempt++) {
    let retryAfterHeader: string | null = null;
    const trackingFetch: typeof fetch = async (input, init) => {
      const response = await fetch(input, init);
      retryAfterHeader = response.headers.get('retry-after');
      return response;
    };
    try {
      return await run({ fetch: trackingFetch, timeout: env.ai.timeoutMs });
    } catch (error) {
      const status = statusOf(error);
      const details = geminiErrorDetails(error, retryAfterHeader);
      const network = !(error instanceof ApiError) && error instanceof TypeError;
      const retryable = (status !== undefined && TRANSIENT_STATUSES.has(status)) || (status === 429 && details.retryAfterMs !== undefined) || network;
      if (!retryable || attempt >= maxAttempts) throw error;
      const backoff = env.ai.geminiRetryBaseMs * 2 ** (attempt - 1) * (0.8 + Math.random() * 0.4);
      const waitMs = Math.round(details.retryAfterMs ?? backoff);
      if (waitMs > MAX_SINGLE_WAIT_MS || waited + waitMs > MAX_TOTAL_WAIT_MS) throw error;
      const notice = { attempt, maxAttempts, waitMs, details };
      onRetry?.(notice);
      console.warn(`[ai] Gemini geçici hata (${status ?? 'ağ'}${details.googleStatus ? ` ${details.googleStatus}` : ''}); deneme ${attempt + 1}/${maxAttempts}, ${waitMs} ms sonra.`);
      await new Promise((r) => setTimeout(r, waitMs));
      waited += waitMs;
    }
  }
}

// ------------------------------------------------------------------ model availability

export interface GeminiModelInfo {
  name: string;
  displayName?: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
}

const POSITIVE_TTL = 10 * 60 * 1000;
const NEGATIVE_TTL = 60 * 1000;
let modelCache: { model: string; ok: boolean; info?: GeminiModelInfo; message?: string; at: number } | null = null;

/**
 * Checks that AI_MODEL exists for this key and supports generateContent
 * (models.get). Results are cached (10 min when available, 1 min when not).
 * Throws AppError 503 AI_MODEL_UNAVAILABLE or 502 AI_FAILED.
 */
export async function verifyGeminiModel(opts: { force?: boolean; onRetry?: (n: RetryNotice) => void } = {}): Promise<GeminiModelInfo> {
  const model = env.ai.model;
  const fresh = modelCache && modelCache.model === model && Date.now() - modelCache.at < (modelCache.ok ? POSITIVE_TTL : NEGATIVE_TTL);
  if (fresh && !opts.force) {
    if (modelCache!.ok) return modelCache!.info!;
    throw new AppError(modelCache!.message!, 503, undefined, 'AI_MODEL_UNAVAILABLE');
  }
  const unavailable = (message: string) => {
    modelCache = { model, ok: false, message, at: Date.now() };
    return new AppError(message, 503, undefined, 'AI_MODEL_UNAVAILABLE');
  };
  let info;
  try {
    info = await withGeminiRetry((httpOptions) => getClient().models.get({ model, config: { httpOptions: { ...httpOptions, timeout: Math.min(env.ai.timeoutMs, 30000) } } }), opts.onRetry);
  } catch (error) {
    if (statusOf(error) === 404) throw unavailable(`"${model}" modeli bu API anahtarıyla bulunamadı. AI_MODEL ayarını kontrol edin; yapay zekâ olmadan çalışmaya devam edebilirsiniz.`);
    throw new AppError(`${safeGeminiError(error)} Hiçbir kayıt değiştirilmedi.`, 502, undefined, 'AI_FAILED');
  }
  if (info.supportedActions && !info.supportedActions.includes('generateContent')) {
    throw unavailable(`"${model}" modeli metin üretimini (generateContent) desteklemiyor. AI_MODEL için bir Gemini metin modeli seçin.`);
  }
  const result: GeminiModelInfo = { name: info.name ?? model, displayName: info.displayName, inputTokenLimit: info.inputTokenLimit, outputTokenLimit: info.outputTokenLimit };
  modelCache = { model, ok: true, info: result, at: Date.now() };
  return result;
}

/** Test/maintenance helper: forget the cached model check. */
export const resetGeminiModelCache = () => {
  modelCache = null;
};

// ------------------------------------------------------------------ structured call

export type ProviderContent = { type: 'text'; text: string } | { type: 'pdf'; base64: string };

export interface ProviderResult {
  /** OK: parsed JSON in `parsed`; REFUSED: blocked for safety; INCOMPLETE: cut off, empty or not JSON. */
  outcome: 'OK' | 'REFUSED' | 'INCOMPLETE';
  parsed: unknown;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
}

const REFUSAL_REASONS = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT']);

function interpret(response: GenerateContentResponse): ProviderResult {
  const model = response.modelVersion || env.ai.model;
  const usage = response.usageMetadata;
  const base = {
    model,
    inputTokens: usage?.promptTokenCount,
    outputTokens: usage ? (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0) : undefined,
  };
  if (response.promptFeedback?.blockReason) return { ...base, outcome: 'REFUSED', parsed: null };
  const candidate = response.candidates?.[0];
  const reason = String(candidate?.finishReason ?? '');
  if (REFUSAL_REASONS.has(reason)) return { ...base, outcome: 'REFUSED', parsed: null };
  if (!candidate || reason === 'MAX_TOKENS') return { ...base, outcome: 'INCOMPLETE', parsed: null };
  const text = (candidate.content?.parts ?? [])
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('')
    .trim();
  if (!text) return { ...base, outcome: 'INCOMPLETE', parsed: null };
  try {
    return { ...base, outcome: 'OK', parsed: JSON.parse(text) };
  } catch {
    return { ...base, outcome: 'INCOMPLETE', parsed: null };
  }
}

/** One structured-output call. Provider errors are thrown as-is (mapped by the caller with safeGeminiError). */
export async function geminiStructured(opts: { system: string; content: ProviderContent[]; schema: z.ZodType; maxTokens: number; onRetry?: (n: RetryNotice) => void }): Promise<ProviderResult> {
  const parts: Part[] = opts.content.map((c) => (c.type === 'pdf' ? { inlineData: { mimeType: 'application/pdf', data: c.base64 } } : { text: c.text }));
  const responseJsonSchema = geminiJsonSchema(opts.schema);
  const response = await generationGuard(() => withGeminiRetry(
    (httpOptions) =>
      getClient().models.generateContent({
        model: env.ai.model,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: opts.system,
          maxOutputTokens: opts.maxTokens,
          responseMimeType: 'application/json',
          responseJsonSchema,
          // Per-attempt timeout (AI_TIMEOUT_MS) and Retry-After tracking.
          httpOptions,
        },
      }),
    opts.onRetry,
  ));
  return interpret(response);
}

/**
 * A model can be listed by models.get yet refuse generation (404, e.g. "no longer
 * available to new users"). That is remembered like a failed model check, so
 * further calls fail fast instead of sending more requests.
 */
async function generationGuard<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (statusOf(error) === 404) {
      const message = `"${env.ai.model}" modeli bu API anahtarıyla metin üretimi için kullanılamıyor (Google: kaldırılmış veya yeni kullanıcılara kapalı). AI_MODEL ayarını değiştirin.`;
      modelCache = { model: env.ai.model, ok: false, message, at: Date.now() };
      throw new AppError(message, 503, undefined, 'AI_MODEL_UNAVAILABLE');
    }
    throw error;
  }
}

/** Plain text generation (connection diagnostics only; synthetic prompts). */
export async function geminiPlainText(prompt: string, onRetry?: (n: RetryNotice) => void): Promise<{ text: string; model: string; finishReason: string }> {
  const response = await generationGuard(() =>
    withGeminiRetry((httpOptions) => getClient().models.generateContent({ model: env.ai.model, contents: prompt, config: { maxOutputTokens: 512, httpOptions } }), onRetry),
  );
  const candidate = response.candidates?.[0];
  const text = (candidate?.content?.parts ?? []).filter((p) => typeof p.text === 'string' && !p.thought).map((p) => p.text).join('').trim();
  return { text, model: response.modelVersion || env.ai.model, finishReason: String(candidate?.finishReason ?? '') };
}

/** Text-generation models visible to the key (models.list). Diagnostics only. */
export async function listGeminiTextModels(): Promise<string[]> {
  const pager = await withGeminiRetry((httpOptions) => getClient().models.list({ config: { pageSize: 200, httpOptions } }));
  const names: string[] = [];
  for await (const m of pager) {
    if ((m.supportedActions ?? []).includes('generateContent') && m.name) names.push(m.name.replace(/^models\//, ''));
  }
  return names;
}
