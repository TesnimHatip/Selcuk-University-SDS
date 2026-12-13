import type { ReactNode } from 'react';
import { PublicFooter, PublicHeader } from './PublicLayout';

/** Login, forgotten password and password change: one form in the middle of a plain page. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-page">
      <PublicHeader login={false} />
      <main id="icerik" className="flex flex-1 items-start justify-center px-4 py-8 sm:items-center sm:py-12">
        <div className="w-full max-w-md rounded-xl border border-line bg-white p-6 shadow-card sm:p-8">{children}</div>
      </main>
      <PublicFooter />
    </div>
  );
}
