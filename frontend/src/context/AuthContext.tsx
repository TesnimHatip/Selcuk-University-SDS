import { useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AUTH_EVENTS, getErrorStatus, tokenStorage } from '../lib/api';
import { authService } from '../services/authService';
import type { User } from '../types';

/** 'unreachable': a token exists but the server could not be reached to verify it. */
type AuthStatus = 'loading' | 'authenticated' | 'anonymous' | 'unreachable';

interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  login: (email: string, password: string) => Promise<User>;
  /** Ends the session on the server (recorded in the audit trail), then locally. */
  logout: () => Promise<void>;
  /** Stores a new token/user pair (e.g. after a password change). */
  setSession: (token: string, user: User) => void;
  refreshUser: () => Promise<void>;
  /** Re-checks a stored session after a network failure. */
  retrySession: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>(() => (tokenStorage.get() ? 'loading' : 'anonymous'));

  const clearSession = useCallback(() => {
    tokenStorage.clear();
    setUser(null);
    setStatus('anonymous');
    queryClient.clear();
  }, [queryClient]);

  const refreshUser = useCallback(async () => {
    const { user: current } = await authService.me();
    setUser(current);
    setStatus('authenticated');
  }, []);

  // Restore the session from a stored token. Only an explicit 401/403 ends the
  // session; a network error (e.g. the API restarting) keeps the token.
  const restore = useCallback(() => {
    if (!tokenStorage.get()) return;
    setStatus('loading');
    refreshUser().catch((error) => {
      const status = getErrorStatus(error);
      if (status === 401 || status === 403) clearSession();
      else setStatus('unreachable');
    });
  }, [refreshUser, clearSession]);

  useEffect(restore, [restore]);

  // React to auth failures raised by the HTTP layer.
  useEffect(() => {
    const onUnauthorized = () => clearSession();
    const onPasswordChangeRequired = () => setUser((u) => (u ? { ...u, mustChangePassword: true } : u));
    window.addEventListener(AUTH_EVENTS.unauthorized, onUnauthorized);
    window.addEventListener(AUTH_EVENTS.passwordChangeRequired, onPasswordChangeRequired);
    return () => {
      window.removeEventListener(AUTH_EVENTS.unauthorized, onUnauthorized);
      window.removeEventListener(AUTH_EVENTS.passwordChangeRequired, onPasswordChangeRequired);
    };
  }, [clearSession]);

  const setSession = useCallback((token: string, next: User) => {
    tokenStorage.set(token);
    setUser(next);
    setStatus('authenticated');
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const session = await authService.login(email, password);
      queryClient.clear();
      setSession(session.token, session.user);
      return session.user;
    },
    [queryClient, setSession],
  );

  const logout = useCallback(async () => {
    // The local session ends in any case; without a connection the token expires on its own.
    await authService.logout().catch(() => undefined);
    clearSession();
  }, [clearSession]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, login, logout, setSession, refreshUser, retrySession: restore }),
    [status, user, login, logout, setSession, refreshUser, restore],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
