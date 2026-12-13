import { Suspense, type ReactNode } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { cn } from '../../lib/cn';
import { BrandLogo, BrandTitle } from '../ui/BrandLogo';
import { ButtonLink } from '../ui/Button';
import { LoadingState } from '../ui/States';

const LINKS = [
  { to: '/hizli-tur', label: 'Hızlı Tur', short: 'Hızlı Tur' },
  { to: '/kilavuz', label: 'Kullanım Kılavuzu', short: 'Kılavuz' },
  { to: '/roller', label: 'Kullanıcı Rolleri', short: 'Roller' },
];

const link = (wide: boolean) => ({ isActive }: { isActive: boolean }) =>
  cn(
    'block border-b-2 text-sm font-medium whitespace-nowrap',
    wide ? 'px-3 py-5' : 'px-2 py-2.5 text-center',
    isActive ? 'border-gold-500 text-ink' : 'border-transparent text-ink-700 hover:text-ink',
  );

/** Header of every page that is open without signing in (welcome, help, login). */
export function PublicHeader({ login = true }: { login?: boolean }) {
  return (
    <header className="border-t-4 border-b border-t-gold-500 border-b-line bg-white print:hidden">
      <a href="#icerik" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">
        İçeriğe geç
      </a>
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5 sm:px-6 md:gap-6 md:py-0">
        <Link to="/" className="flex min-w-0 items-center gap-3 rounded-lg md:py-3" aria-label="Sınav Değerlendirme Sistemi, ana sayfa">
          <BrandLogo size={40} />
          <BrandTitle compact narrow />
        </Link>
        <nav aria-label="Bilgi sayfaları" className="ml-auto hidden md:block">
          <ul className="flex">
            {LINKS.map((l) => <li key={l.to}><NavLink to={l.to} className={link(true)}>{l.label}</NavLink></li>)}
          </ul>
        </nav>
        {login && <ButtonLink to="/giris" size="sm" className="ml-auto h-9 shrink-0 px-4 md:ml-0">Giriş Yap</ButtonLink>}
      </div>
      <nav aria-label="Bilgi sayfaları" className="border-t border-line md:hidden">
        <ul className="grid grid-cols-3 px-2">
          {LINKS.map((l) => <li key={l.to}><NavLink to={l.to} className={link(false)}>{l.short}</NavLink></li>)}
        </ul>
      </nav>
    </header>
  );
}

export function PublicFooter() {
  return (
    <footer className="border-t border-line bg-white print:hidden">
      <p className="mx-auto max-w-6xl px-4 py-4 text-xs text-muted sm:px-6">© {new Date().getFullYear()} Selçuk Üniversitesi</p>
    </footer>
  );
}

/** Pages that need no account. They hold general information only and never call the academic API. */
export function PublicLayout({ children }: { children?: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-page">
      <PublicHeader />
      <main id="icerik" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        <Suspense fallback={<LoadingState />}>{children ?? <Outlet />}</Suspense>
      </main>
      <PublicFooter />
    </div>
  );
}
