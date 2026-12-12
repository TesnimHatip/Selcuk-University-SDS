import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { homePathFor } from '../../lib/roles';
import { ForbiddenPage } from '../../pages/ErrorPages';
import type { Role } from '../../types';
import { Button } from '../ui/Button';
import { ErrorState, FullPageLoader } from '../ui/States';

/** Shown when a stored session cannot be verified because the API is unreachable. */
function UnreachableScreen() {
  const { retrySession, logout } = useAuth();
  return (
    <div className="flex min-h-screen items-center justify-center bg-page px-4">
      <ErrorState
        title="Sunucuya ulaşılamıyor"
        message="Oturumunuz doğrulanamadı. İnternet bağlantınızı veya sunucunun çalıştığını kontrol edip tekrar deneyin."
        onRetry={retrySession}
        action={
          <Button variant="ghost" onClick={logout}>
            Çıkış Yap
          </Button>
        }
      />
    </div>
  );
}

/** Requires a signed-in user; forces the password change before anything else. */
export function ProtectedRoute() {
  const { status, user } = useAuth();
  const location = useLocation();

  if (status === 'loading') return <FullPageLoader />;
  if (status === 'unreachable') return <UnreachableScreen />;
  if (status === 'anonymous' || !user) {
    return <Navigate to="/giris" replace state={{ from: location.pathname + location.search }} />;
  }
  if (user.mustChangePassword && location.pathname !== '/sifre-degistir') {
    return <Navigate to="/sifre-degistir" replace />;
  }
  return <Outlet />;
}

/**
 * UI-level role gate. The backend enforces the same rules independently;
 * this only keeps users away from screens they cannot use.
 */
export function RoleRoute({ roles }: { roles: Role[] }) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) return <ForbiddenPage />;
  return <Outlet />;
}

/** Login / forgot-password pages: signed-in users are sent to their home page. */
export function PublicOnlyRoute() {
  const { status, user } = useAuth();
  if (status === 'loading') return <FullPageLoader />;
  if (status === 'authenticated' && user) return <Navigate to={homePathFor(user)} replace />;
  return <Outlet />;
}

export function HomeRedirect() {
  const { user } = useAuth();
  return <Navigate to={user ? homePathFor(user) : '/giris'} replace />;
}
