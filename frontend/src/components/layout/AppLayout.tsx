import { Archive, BookOpen, Building2, CalendarDays, ChevronDown, FileBarChart, KeyRound, Library, LogOut, Menu, Settings2, TrendingUp, X } from 'lucide-react';
import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../lib/cn';
import { ROLE_LABELS, fullName, initials, isDean, isDepartmentHead } from '../../lib/roles';
import { ErrorBoundary } from '../routing/ErrorBoundary';
import { BrandLogo, BrandTitle } from '../ui/BrandLogo';
import { LoadingState } from '../ui/States';
import { DEAN_PANEL_PAGES, ManagementSideNav } from './ManagementNav';

interface NavItem {
  to: string;
  label: string;
  icon: typeof BookOpen;
  activeWhen?: () => boolean;
}

function UserMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!user) return null;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2.5 rounded-lg py-1.5 pr-2 pl-1.5 hover:bg-ink/5"
      >
        <span className="flex size-8 items-center justify-center rounded-full bg-ink text-xs font-semibold text-gold-400">
          {initials(user)}
        </span>
        <span className="hidden text-left leading-tight md:block">
          <span className="block text-sm font-medium text-ink">{fullName(user)}</span>
          <span className="block text-xs text-muted">{ROLE_LABELS[user.role]}</span>
        </span>
        <ChevronDown className="size-4 text-muted" />
      </button>

      {open && (
        <div
          role="menu"
          className="animate-fade-in absolute right-0 z-40 mt-2 w-64 overflow-hidden rounded-xl border border-line bg-white shadow-raised"
        >
          <div className="border-b border-line px-4 py-3">
            <p className="truncate text-sm font-semibold text-ink">{fullName(user)}</p>
            <p className="truncate text-xs text-muted">{user.email}</p>
          </div>
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setOpen(false);
              navigate('/sifre-degistir');
            }}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-ink-700 hover:bg-page"
          >
            <KeyRound className="size-4" /> Şifre Değiştir
          </button>
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setOpen(false);
              logout();
              navigate('/giris', { replace: true });
            }}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-danger hover:bg-danger-soft"
          >
            <LogOut className="size-4" /> Çıkış Yap
          </button>
        </div>
      )}
    </div>
  );
}

export function AppLayout() {
  const { user } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => setMobileOpen(false), [location.pathname]);

  const path = location.pathname;
  const dean = isDean(user);
  const items: NavItem[] = [];
  if (dean) {
    // The dean works entirely inside the management panel; its side navigation lists every function.
    items.push({ to: '/yonetim', label: 'Yönetim Paneli', icon: Settings2, activeWhen: () => path !== '/sifre-degistir' });
  } else {
    if (isDepartmentHead(user)) {
      items.push({
        to: '/bolum',
        label: 'Bölüm Yönetimi',
        icon: Building2,
        activeWhen: () => path.startsWith('/bolum') || path.startsWith('/yonetim'),
      });
    }
    // Anyone may be assigned to a course (as responsible instructor or assistant).
    items.push({ to: '/akademik-yil', label: 'Dönemler', icon: CalendarDays });
    items.push({ to: '/dersler', label: 'Derslerim', icon: BookOpen });
    items.push({ to: '/raporlar', label: 'Raporlar', icon: FileBarChart });
    items.push({ to: '/iyilestirme', label: 'Sürekli İyileştirme', icon: TrendingUp });
    items.push({ to: '/soru-bankasi', label: 'Soru Bankası', icon: Library });
    items.push({ to: '/arsiv', label: 'Arşiv', icon: Archive });
  }
  const withDeanNav = dean && DEAN_PANEL_PAGES.includes(path);

  const linkClass = (item: NavItem) => ({ isActive }: { isActive: boolean }) =>
    cn(
      'relative flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
      (item.activeWhen ? item.activeWhen() : isActive) ? 'bg-gold-50 text-ink' : 'text-ink-700 hover:bg-ink/5 hover:text-ink',
    );

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
        <div className="h-1 bg-gold-500" />
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex min-w-0 items-center gap-3" aria-label="Ana sayfa">
            <BrandLogo size={40} />
            <BrandTitle compact />
          </Link>

          <nav aria-label="Ana menü" className="ml-6 hidden items-center gap-1 lg:flex">
            {items.map((item) => (
              <NavLink key={item.to} to={item.to} className={linkClass(item)}>
                <item.icon className="size-4" />
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-1">
            <UserMenu />
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              className="rounded-lg p-2 text-ink-700 hover:bg-ink/5 lg:hidden"
              aria-label={mobileOpen ? 'Menüyü kapat' : 'Menüyü aç'}
              aria-expanded={mobileOpen}
            >
              {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <nav aria-label="Mobil menü" className="border-t border-line bg-white px-4 py-3 lg:hidden">
            <div className="flex flex-col gap-1">
              {items.map((item) => (
                <NavLink key={item.to} to={item.to} className={linkClass(item)}>
                  <item.icon className="size-4" />
                  {item.label}
                </NavLink>
              ))}
            </div>
          </nav>
        )}
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        {/* Keyed by path so navigating away recovers from a failed screen. */}
        <ErrorBoundary key={location.pathname}>
          {withDeanNav ? (
            <div className="flex flex-col gap-8 lg:flex-row">
              <ManagementSideNav user={user} />
              <section className="min-w-0 flex-1">
                <Suspense fallback={<LoadingState />}>
                  <Outlet />
                </Suspense>
              </section>
            </div>
          ) : (
            <Suspense fallback={<LoadingState />}>
              <Outlet />
            </Suspense>
          )}
        </ErrorBoundary>
      </main>

      <footer className="border-t border-line bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-4 text-xs text-muted sm:flex-row sm:justify-between sm:px-6 lg:px-8">
          <span>© {new Date().getFullYear()} Selçuk Üniversitesi</span>
          <span>Sınav Değerlendirme Sistemi</span>
        </div>
      </footer>
    </div>
  );
}
