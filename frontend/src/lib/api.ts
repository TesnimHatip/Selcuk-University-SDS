import axios, { AxiosError } from 'axios';
import type { ApiEnvelope } from '../types';

const TOKEN_KEY = 'sds_token';

export const tokenStorage = {
  get: () => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (token: string) => {
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch {
      /* storage unavailable: session lasts until reload */
    }
  },
  clear: () => {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

/** Events the auth layer listens to, raised from the HTTP layer. */
export const AUTH_EVENTS = {
  unauthorized: 'sds:unauthorized',
  passwordChangeRequired: 'sds:password-change-required',
} as const;

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  timeout: 20000,
});

api.interceptors.request.use((config) => {
  const token = tokenStorage.get();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error: AxiosError<{ code?: string }>) => {
    const status = error.response?.status;
    const code = error.response?.data?.code;
    const isLoginCall = error.config?.url?.includes('/auth/login');

    if (status === 401 && !isLoginCall) {
      tokenStorage.clear();
      window.dispatchEvent(new Event(AUTH_EVENTS.unauthorized));
    } else if (status === 403 && code === 'PASSWORD_CHANGE_REQUIRED') {
      window.dispatchEvent(new Event(AUTH_EVENTS.passwordChangeRequired));
    }
    return Promise.reject(error);
  },
);

/** Unwraps the { success, message, data } envelope. */
export async function unwrap<T>(request: Promise<{ data: ApiEnvelope<T> }>): Promise<T> {
  const response = await request;
  return response.data.data;
}

export interface FieldError {
  field: string;
  message: string;
}

/** Turkish, user-facing message for any request error. */
export function getErrorMessage(error: unknown, fallback = 'Bir hata oluştu. Lütfen tekrar deneyin.'): string {
  if (axios.isAxiosError(error)) {
    const message = (error.response?.data as { message?: string } | undefined)?.message;
    if (message) return message;
    if (error.code === 'ECONNABORTED') return 'Sunucu yanıt vermedi. Lütfen tekrar deneyin.';
    if (!error.response) return 'Sunucuya ulaşılamıyor. İnternet bağlantınızı veya sunucunun çalıştığını kontrol edin.';
  }
  return fallback;
}

export function getFieldErrors(error: unknown): Record<string, string> {
  if (!axios.isAxiosError(error)) return {};
  const errors = (error.response?.data as { errors?: FieldError[] } | undefined)?.errors ?? [];
  return Object.fromEntries(errors.map((e) => [e.field, e.message]));
}

export function getErrorStatus(error: unknown): number | undefined {
  return axios.isAxiosError(error) ? error.response?.status : undefined;
}
