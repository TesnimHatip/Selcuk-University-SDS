import { api, unwrap } from '../lib/api';
import type { User } from '../types';

export interface SessionResponse {
  token: string;
  user: User;
}

export const authService = {
  login: (email: string, password: string) =>
    unwrap<SessionResponse>(api.post('/auth/login', { email, password })),

  logout: () => unwrap<null>(api.post('/auth/logout', null, { timeout: 5000 })),

  me: () => unwrap<{ user: User }>(api.get('/auth/me')),

  changePassword: (body: { currentPassword: string; newPassword: string; confirmPassword: string }) =>
    unwrap<SessionResponse>(api.post('/auth/change-password', body)),

  forgotPassword: async (email: string) => {
    const response = await api.post<{ message: string }>('/auth/forgot-password', { email });
    return response.data.message;
  },
};
