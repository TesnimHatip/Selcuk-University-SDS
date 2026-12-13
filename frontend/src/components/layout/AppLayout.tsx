import { BookOpenText, ChevronDown, CircleHelp, KeyRound, LogOut, Menu, Route as RouteIcon, X } from 'lucide-react';
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../lib/cn';
import { ROLE_LABELS, fullName, initials } from '../../lib/roles';
import type { User } from '../../types';
import { ErrorBoundary } from '../routing/ErrorBoundary';
import { QuickTour } from '../tour/QuickTour';
import { BrandLogo, BrandTitle } from '../ui/BrandLogo';
import { LoadingState } from '../ui/States';
import { isActive, modeFor, modeHome, navigationFor, storedMode, type WorkMode } from './navigation';

/** Small accessible dropdown used in the header. */
function HeaderMenu({ label, trigger, children }: { label: string; trigger: ReactNode; children: (close: () => void) => ReactNode }) {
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
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex h-10 items-center gap-2 rounded-lg px-2 text-ink-700 hover:bg-ink/5">
        {trigger}
        <ChevronDown className="hidden size-4 text-muted sm:block" />
      </button>
      {open && (
        <div role="menu" className="animate-fade-in absolute right-0 z-40 mt-1 w-64 overflow-hidden rounded-xl border border-line bg-white py-1 shadow-raised">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}
const menuItem = 'flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-sm text-ink-700 hover:bg-page';

/** "Dekanlık Yönetimi | Öğretim Elemanı" or "Bölüm Yönetimi | Öğretim Elemanı": one workspace at a time. */
function ModeSwitch({ user, mode }: { user: User; mode: WorkMode }) {
  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const labels: [WorkMode, string][] = [
    ['yonetim', user.role === 'BOLUM_BASKANI' ? 'Bölüm Yönetimi' : 'Dekanlık Yönetimi'],
    ['ders', 'Öğretim Elemanı'],
  ];
  return (
    <div role="group" aria-label="Çalışma modu" data-tour="mod" className="flex rounded-lg border border-line bg-page p-1">
      {labels.map(([m, label]) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          onClick={async () => {
            storedMode.set(m);
            // A course may have been assigned since signing in.
            if (m === 'ders' && user.role === 'DEKANLIK') await refreshUser().catch(() => undefined);
            if (m === 'ders') await queryClient.invalidateQueries({ queryKey: ['courses'] });
            if (mode !== m) navigate(modeHome(user, m));
          }}
          className={cn('rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap', mode === m ? 'bg-gold-500 text-ink shadow-card' : 'text-ink-700 hover:text-ink')}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function SideNavigation({ user, mode, path }: { user: User; mode: WorkMode; path: string }) {
  return (
    <nav aria-label="Ana menü" className="flex-1 overflow-y-auto px-3 py-4">
      {navigationFor(user, mode).map((group, i) => (
        <div key={group.title ?? i} className={i ? 'mt-6' : undefined}>
          {group.title && <p className="mb-1.5 px-3 text-xs font-medium text-muted">{group.title}</p>}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = isActive(item, path);
              return (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    data-tour={item.tour}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-3 rounded-lg border-l-4 px-3 py-2.5 text-sm transition-colors',
                      active ? 'border-gold-500 bg-gold-100/70 font-semibold text-ink' : 'border-transparent font-medium text-ink-700 hover:bg-page hover:text-ink',
                    )}
                  >
                    <item.icon className="size-4.5 shrink-0" aria-hidden />
                    <span>{item.label}</span>
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [tour, setTour] = useState<'auto' | 'replay' | null>('auto');
  useEffect(() => setMenuOpen(false), [pathname]);

  if (!user) return null;
  const mode = modeFor(user, pathname);
  // Two workspaces for department heads and Dekanlık accounts. Without a course assignment the
  // teaching workspace of a Dekanlık account stays empty; the switch itself grants nothing.
  const teaches = user.role === 'BOLUM_BASKANI' || user.role === 'DEKANLIK';
  const scope = user.role === 'DEKANLIK' && mode === 'yonetim' ? 'Dekanlık Yönetimi' : user.role === 'BILGI_ISLEM' ? 'Bilgi İşlem' : mode === 'yonetim' ? 'Bölüm Yönetimi' : user.role === 'YARDIMCI_OGRETIM_ELEMANI' ? 'Yardımcı Öğretim Elemanı' : 'Öğretim Elemanı';

  const sidebar = (
    <>
      <Link to={modeHome(user, mode)} className="flex min-h-16 items-center gap-3 border-b border-line px-5 py-2.5" aria-label="Ana sayfa">
        <BrandLogo size={38} />
        <BrandTitle compact />
      </Link>
      <p className="px-6 pt-4 text-xs font-semibold text-gold-700">{scope}</p>
      <SideNavigation user={user} mode={mode} path={pathname} />
    </>
  );

  return (
    <div className="min-h-screen lg:pl-64">
      <a href="#icerik" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">
        İçeriğe geç
      </a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-line bg-white lg:flex print:hidden">{sidebar}</aside>
      {menuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="animate-fade-in absolute inset-0 bg-ink/60" onClick={() => setMenuOpen(false)} aria-hidden />
          <aside className="relative flex h-full w-72 max-w-[85vw] flex-col bg-white" aria-label="Menü">
            <button type="button" aria-label="Menüyü kapat" onClick={() => setMenuOpen(false)} className="absolute top-3 right-2 rounded-lg p-2 text-ink-700 hover:bg-page">
              <X className="size-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <header className="sticky top-0 z-20 border-b border-line bg-white print:hidden">
        <div className="flex h-16 items-center gap-2 px-3 sm:px-6 lg:px-8">
          <button type="button" aria-label="Menüyü aç" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)} className="rounded-lg p-2 text-ink-700 hover:bg-ink/5 lg:hidden">
            <Menu className="size-5" />
          </button>
          <div className="hidden sm:block">{teaches && <ModeSwitch user={user} mode={mode} />}</div>
          <div className="ml-auto flex items-center gap-1">
            <HeaderMenu label="Yardım" trigger={<><CircleHelp className="size-5" /><span data-tour="yardim" className="hidden text-sm font-medium md:block">Yardım</span></>}>
              {(close) => (
                <>
                  <button role="menuitem" type="button" className={menuItem} onClick={() => { close(); setTour('replay'); }}><RouteIcon className="size-4" /> Hızlı Tur</button>
                  <button role="menuitem" type="button" className={menuItem} onClick={() => { close(); navigate('/kilavuz'); }}><BookOpenText className="size-4" /> Kullanım Kılavuzu</button>
                </>
              )}
            </HeaderMenu>
            <HeaderMenu
              label="Hesap menüsü"
              trigger={
                <>
                  <span className="flex size-8 items-center justify-center rounded-full border border-gold-300 bg-gold-100 text-xs font-semibold text-ink">{initials(user)}</span>
                  <span className="hidden text-left leading-tight md:block">
                    <span className="block text-sm font-medium text-ink">{fullName(user)}</span>
                    <span className="block text-xs text-muted">{ROLE_LABELS[user.role]}</span>
                  </span>
                </>
              }
            >
              {(close) => (
                <>
                  <div className="border-b border-line px-4 pt-2 pb-3">
                    <p className="truncate text-sm font-semibold text-ink">{fullName(user)}</p>
                    <p className="truncate text-xs text-muted">{user.email}</p>
                  </div>
                  <button role="menuitem" type="button" className={menuItem} onClick={() => { close(); navigate('/sifre-degistir'); }}><KeyRound className="size-4" /> Şifre Değiştir</button>
                  <button
                    role="menuitem"
                    type="button"
                    className={cn(menuItem, 'text-danger hover:bg-danger-soft')}
                    onClick={async () => {
                      close();
                      await logout();
                      navigate('/giris', { replace: true });
                    }}
                  >
                    <LogOut className="size-4" /> Çıkış Yap
                  </button>
                </>
              )}
            </HeaderMenu>
          </div>
        </div>
        {teaches && <div className="border-t border-line px-3 py-2 sm:hidden"><ModeSwitch user={user} mode={mode} /></div>}
      </header>

      <main id="icerik" className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {/* Keyed by path so navigating away recovers from a failed screen. */}
        <ErrorBoundary key={pathname}>
          <Suspense fallback={<LoadingState />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </main>
      {tour && (tour === 'replay' || pathname === modeHome(user, mode)) && <QuickTour key={`${user.role}-${mode}-${tour}`} user={user} mode={mode} auto={tour === 'auto'} canSwitch={teaches} openMenu={setMenuOpen} onClose={() => setTour(null)} />}
    </div>
  );
}
