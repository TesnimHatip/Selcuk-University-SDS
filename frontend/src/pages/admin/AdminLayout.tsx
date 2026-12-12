import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { ManagementSideNav } from '../../components/layout/ManagementNav';
import { LoadingState } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';

export function AdminLayout() {
  const { user } = useAuth();
  return (
    <div className="flex flex-col gap-8 lg:flex-row">
      <ManagementSideNav user={user} />
      <section className="min-w-0 flex-1">
        <Suspense fallback={<LoadingState />}>
          <Outlet />
        </Suspense>
      </section>
    </div>
  );
}

export const adminCrumbs = (label: string) => [{ label: 'Yönetim Paneli', to: '/yonetim' }, { label }];
