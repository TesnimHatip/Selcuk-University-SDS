import { BookOpen } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { homePathFor } from '../../lib/roles';
import { AppLayout } from '../layout/AppLayout';
import { PublicLayout } from '../layout/PublicLayout';
import { WelcomePage } from '../../pages/public/WelcomePage';
import { ForbiddenPage } from '../../pages/ErrorPages';
import type { Role } from '../../types';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { PageHeader } from '../ui/PageHeader';
import { EmptyState, ErrorState, FullPageLoader } from '../ui/States';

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
          <Button variant="ghost" onClick={() => void logout()}>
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

/** "Öğretim Elemanı" workspace of a Dekanlık account that has no course assignment yet. */
function NoTeachingAssignment() {
  const { refreshUser } = useAuth();
  const [checking, setChecking] = useState(false);
  return (
    <>
      <PageHeader title="Derslerim" />
      <Card>
        <EmptyState
          icon={<BookOpen className="size-6" />}
          title="Henüz öğretim elemanı olarak atandığınız ders bulunmuyor."
          description="Bölüm başkanı size bir ders atadığında ders burada listelenir. Fakülte işleri için üstteki “Dekanlık Yönetimi” düğmesini kullanın."
          action={
            <Button variant="secondary" loading={checking} onClick={async () => { setChecking(true); await refreshUser().catch(() => undefined); setChecking(false); }}>
              Atamaları Yenile
            </Button>
          }
        />
      </Card>
    </>
  );
}

/**
 * Teaching screens. Bilgi İşlem has none; a Dekanlık account sees them only for its own course
 * assignments and otherwise an empty workspace. The backend refuses every course request without an
 * assignment, whatever the screen shows.
 */
export function TeachingRoute() {
  const { user } = useAuth();
  if (!user || user.role === 'BILGI_ISLEM') return <ForbiddenPage text="Bu ekranlar yalnızca ders ataması olan kullanıcılara açıktır." />;
  if (user.role === 'DEKANLIK' && !user.teaching) return <NoTeachingAssignment />;
  return <Outlet />;
}

/** /yonetim/ayarlar: Bilgi İşlem's system settings; the Dekanlık is taken to its rules, where the analysis thresholds are. */
export function SettingsRoute({ element }: { element: ReactNode }) {
  const { user } = useAuth();
  if (user?.role === 'DEKANLIK') return <Navigate to="/yonetim/degerlendirme-kurallari" replace />;
  if (user?.role !== 'BILGI_ISLEM') return <ForbiddenPage />;
  return <>{element}</>;
}

/** Help pages open to everyone: inside the application after signing in, otherwise on the public site. */
export function OpenLayout() {
  const { status, user } = useAuth();
  if (status === 'loading') return <FullPageLoader />;
  return status === 'authenticated' && user && !user.mustChangePassword ? <AppLayout /> : <PublicLayout />;
}

/** "/": the welcome page for visitors, the own start page for signed-in users. */
export function StartPage() {
  const { status, user } = useAuth();
  if (status === 'loading') return <FullPageLoader />;
  if (status === 'authenticated' && user) return <Navigate to={homePathFor(user)} replace />;
  return <PublicLayout><WelcomePage /></PublicLayout>;
}

/** Login / forgot-password pages: signed-in users are sent to their home page. */
export function PublicOnlyRoute() {
  const { status, user } = useAuth();
  if (status === 'loading') return <FullPageLoader />;
  if (status === 'authenticated' && user) return <Navigate to={homePathFor(user)} replace />;
  return <Outlet />;
}
