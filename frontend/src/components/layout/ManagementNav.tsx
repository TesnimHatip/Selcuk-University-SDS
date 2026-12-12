import {
  Archive,
  BookMarked,
  BookOpen,
  Building,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  FileBarChart,
  History,
  KeyRound,
  LayoutDashboard,
  Library,
  Link2,
  Network,
  Scale,
  ScanLine,
  Settings,
  ShieldAlert,
  Sparkles,
  ToggleRight,
  TrendingUp,
  UserCog,
  Users,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { cn } from '../../lib/cn';
import { isDean, isDepartmentHead } from '../../lib/roles';
import type { User } from '../../types';

export interface ManagementItem {
  to: string;
  label: string;
  icon: typeof Users;
  end?: boolean;
}

export interface ManagementSection {
  title: string;
  items: ManagementItem[];
}

/**
 * One navigation for the whole management area. The dean's header shows only "Yönetim Paneli",
 * so every dean function (reports, archive, continuous improvement…) is listed here.
 * The department head gets a single "Bölüm Yönetimi" area joining the department pages and
 * the user/password/audit pages. Route permissions are unchanged — this only decides what is listed.
 */
export function managementSections(user: User | null | undefined): ManagementSection[] {
  if (isDean(user)) {
    return [
      {
        title: 'Yönetim Paneli',
        items: [
          { to: '/yonetim', label: 'Genel Bakış', icon: LayoutDashboard, end: true },
          { to: '/yonetim/fakulteler', label: 'Fakülteler', icon: Building },
          { to: '/yonetim/bolumler', label: 'Bölümler', icon: Building },
          { to: '/yonetim/bolum-baskanlari', label: 'Bölüm Başkanı Atama', icon: UserCog },
          { to: '/yonetim/donemler', label: 'Akademik Dönemler', icon: CalendarRange },
          { to: '/yonetim/dersler', label: 'Ders Açılışları', icon: BookOpen },
          { to: '/yonetim/eski-kayitlar', label: 'Eski Kayıt Eşleştirme', icon: Link2 },
        ],
      },
      {
        title: 'Kullanıcılar',
        items: [
          { to: '/yonetim/kullanicilar', label: 'Kullanıcılar', icon: Users },
          { to: '/yonetim/sifre-talepleri', label: 'Şifre Talepleri', icon: KeyRound },
        ],
      },
      {
        title: 'Değerlendirme',
        items: [
          { to: '/yonetim/degerlendirme-kurallari', label: 'Değerlendirme Kuralları', icon: Scale },
          { to: '/yonetim/optik-sablonlar', label: 'Optik Form Şablonları', icon: ScanLine },
        ],
      },
      {
        title: 'Akademik Takip',
        items: [
          { to: '/akademik-yil', label: 'Dönemler', icon: CalendarDays },
          { to: '/dersler', label: 'Dersler', icon: BookOpen, end: true },
          { to: '/raporlar', label: 'Raporlar', icon: FileBarChart },
          { to: '/iyilestirme', label: 'Sürekli İyileştirme', icon: TrendingUp },
          { to: '/soru-bankasi', label: 'Soru Bankası', icon: Library },
          { to: '/arsiv', label: 'Arşiv', icon: Archive },
        ],
      },
      {
        title: 'Sistem',
        items: [
          { to: '/yonetim/islem-kayitlari', label: 'İşlem Kayıtları', icon: History },
          { to: '/yonetim/hata-kayitlari', label: 'Hata Kayıtları', icon: ShieldAlert },
          { to: '/yonetim/yapay-zeka', label: 'Yapay Zekâ ve Veri Koruma', icon: Sparkles },
          { to: '/yonetim/ayarlar', label: 'Sistem Ayarları', icon: Settings },
        ],
      },
    ];
  }
  if (isDepartmentHead(user)) {
    return [
      {
        title: 'Bölüm',
        items: [
          { to: '/bolum', label: 'Ders Açma / Kapatma', icon: ToggleRight, end: true },
          { to: '/bolum/bologna', label: 'Bologna Dersleri', icon: BookMarked },
          { to: '/bolum/takip', label: 'Sınav Tamamlanma Takibi', icon: ClipboardCheck },
          { to: '/bolum/program-ciktilari', label: 'Program Çıktıları', icon: Network },
        ],
      },
      {
        title: 'Kullanıcı ve Kayıtlar',
        items: [
          { to: '/yonetim', label: 'Genel Bakış', icon: LayoutDashboard, end: true },
          { to: '/yonetim/kullanicilar', label: 'Kullanıcılar', icon: Users },
          { to: '/yonetim/sifre-talepleri', label: 'Şifre Talepleri', icon: KeyRound },
          { to: '/yonetim/islem-kayitlari', label: 'İşlem Kayıtları', icon: History },
        ],
      },
    ];
  }
  return [];
}

/** Top-level pages that the dean reaches from the management panel (shown with its side navigation). */
export const DEAN_PANEL_PAGES = ['/akademik-yil', '/dersler', '/raporlar', '/iyilestirme', '/soru-bankasi', '/arsiv'];

const itemClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex shrink-0 items-center gap-2.5 rounded-lg border px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors',
    isActive ? 'border-gold-200 bg-gold-50 text-ink' : 'border-transparent text-ink-700 hover:bg-white hover:text-ink',
  );

export function ManagementSideNav({ user, top }: { user: User | null | undefined; top?: ReactNode }) {
  const sections = managementSections(user);
  return (
    <aside className="lg:w-60 lg:shrink-0">
      {top}
      <nav
        aria-label="Yönetim menüsü"
        className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 lg:mx-0 lg:flex-col lg:gap-4 lg:overflow-visible lg:px-0"
      >
        {sections.map((section) => (
          <div key={section.title} className="flex gap-1 lg:flex-col">
            <div className="mb-1 hidden px-3 text-xs font-semibold tracking-wide text-muted uppercase lg:block">{section.title}</div>
            {section.items.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} className={itemClass}>
                <Icon className="size-4" />
                {label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
    </aside>
  );
}
