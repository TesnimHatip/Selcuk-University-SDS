import {
  Archive,
  BookMarked,
  BookOpen,
  Building2,
  CalendarRange,
  ClipboardCheck,
  FileBarChart,
  History,
  Inbox,
  LayoutDashboard,
  Library,
  Network,
  Scale,
  ScanLine,
  Settings,
  ShieldAlert,
  ToggleRight,
  Users,
} from 'lucide-react';
import type { User } from '../../types';

/**
 * Working mode. A department head (or a dean who also teaches) has two separate jobs; each one has
 * its own menu and the header button switches between them. The mode only selects what is shown —
 * every request is authorised by the backend from the person's real assignments.
 */
export type WorkMode = 'yonetim' | 'ders';

export interface NavEntry {
  to: string;
  label: string;
  icon: typeof Users;
  end?: boolean;
  /** Anchor of the quick tour. */
  tour?: string;
  /** Further paths that belong to this entry. */
  also?: string[];
}
export interface NavGroup {
  title?: string;
  items: NavEntry[];
}

const TEACHING: NavGroup[] = [
  {
    items: [
      { to: '/dersler', label: 'Derslerim', icon: BookOpen, tour: 'dersler', also: ['/sinavlar'] },
      { to: '/raporlar', label: 'Raporlar', icon: FileBarChart, tour: 'raporlar' },
      { to: '/soru-bankasi', label: 'Soru Bankası', icon: Library, tour: 'banka' },
      { to: '/arsiv', label: 'Geçmiş Dönemler', icon: Archive, tour: 'arsiv' },
      { to: '/kayitlar', label: 'İşlem Kayıtları', icon: History, tour: 'kayitlar' },
    ],
  },
];

const DEAN: NavGroup[] = [
  {
    items: [
      { to: '/yonetim', label: 'Genel Bakış', icon: LayoutDashboard, end: true, tour: 'ozet' },
      { to: '/yonetim/donemler', label: 'Akademik Dönemler', icon: CalendarRange, tour: 'donemler' },
      { to: '/yonetim/bolumler', label: 'Bölümler ve Başkanlar', icon: Building2, tour: 'bolumler' },
      { to: '/yonetim/kullanicilar', label: 'Kullanıcılar', icon: Users, tour: 'kullanicilar' },
    ],
  },
  {
    title: 'Kurallar',
    items: [
      { to: '/yonetim/degerlendirme-kurallari', label: 'Değerlendirme Kuralları', icon: Scale, tour: 'kurallar' },
      { to: '/yonetim/optik-sablonlar', label: 'Optik Form Şablonları', icon: ScanLine, tour: 'optik' },
      { to: '/yonetim/ayarlar', label: 'Yapay Zekâ ve Analiz', icon: Settings, tour: 'ayarlar' },
    ],
  },
  {
    title: 'İzleme',
    items: [
      { to: '/yonetim/fakulte-raporu', label: 'Fakülte Raporu', icon: FileBarChart, tour: 'rapor' },
      { to: '/yonetim/islem-kayitlari', label: 'İşlem Kayıtları', icon: History, tour: 'kayitlar' },
    ],
  },
];

const HEAD: NavGroup[] = [
  {
    items: [
      { to: '/bolum', label: 'Genel Bakış', icon: LayoutDashboard, end: true, tour: 'ozet' },
      { to: '/bolum/raporlar', label: 'Gelen Raporlar', icon: Inbox, tour: 'raporlar' },
      { to: '/bolum/takip', label: 'Sınav Takibi', icon: ClipboardCheck, tour: 'takip' },
    ],
  },
  {
    title: 'Dersler',
    items: [
      { to: '/bolum/bologna', label: 'Bologna Dersleri', icon: BookMarked, tour: 'bologna' },
      { to: '/bolum/dersler', label: 'Ders Açma ve Görevlendirme', icon: ToggleRight, tour: 'dersler', also: ['/bolum/eski-kayitlar'] },
      { to: '/bolum/program-ciktilari', label: 'Program Çıktıları', icon: Network, tour: 'ciktilar' },
    ],
  },
  {
    title: 'Yönetim',
    items: [
      { to: '/yonetim/kullanicilar', label: 'Kullanıcılar', icon: Users, tour: 'kullanicilar' },
      { to: '/yonetim/islem-kayitlari', label: 'İşlem Kayıtları', icon: History, tour: 'kayitlar' },
    ],
  },
];

const TECHNICAL: NavGroup[] = [
  {
    items: [
      { to: '/yonetim', label: 'Genel Bakış', icon: LayoutDashboard, end: true, tour: 'ozet' },
      { to: '/yonetim/fakulteler', label: 'Fakülteler', icon: Building2, tour: 'fakulteler' },
      { to: '/yonetim/kullanicilar', label: 'Yönetici Hesapları', icon: Users, tour: 'kullanicilar' },
      { to: '/yonetim/hata-kayitlari', label: 'Hata Kayıtları', icon: ShieldAlert, tour: 'hatalar' },
      { to: '/yonetim/ayarlar', label: 'Yapay Zekâ ve Analiz', icon: Settings, tour: 'ayarlar' },
      { to: '/yonetim/islem-kayitlari', label: 'İşlem Kayıtları', icon: History, tour: 'kayitlar' },
    ],
  },
];

export function navigationFor(user: User, mode: WorkMode): NavGroup[] {
  if (user.role === 'BILGI_ISLEM') return TECHNICAL;
  if (mode === 'ders') return TEACHING;
  if (user.role === 'DEKANLIK') return DEAN;
  if (user.role === 'BOLUM_BASKANI') return HEAD;
  return TEACHING;
}

export const isActive = (item: NavEntry, path: string) => {
  const under = (base: string) => path === base || path.startsWith(`${base}/`);
  return (item.end ? path === item.to : under(item.to)) || !!item.also?.some(under);
};

// ------------------------------------------------------------------ mode

const MODE_KEY = 'sds_work_mode';
const TEACHING_PATHS = ['/dersler', '/sinavlar', '/raporlar', '/soru-bankasi', '/arsiv', '/kayitlar'];
const MANAGEMENT_PATHS = ['/yonetim', '/bolum'];
const startsWithAny = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(`${p}/`));

export const storedMode = {
  get: (): WorkMode | null => {
    try {
      const v = localStorage.getItem(MODE_KEY);
      return v === 'yonetim' || v === 'ders' ? v : null;
    } catch {
      return null;
    }
  },
  set: (mode: WorkMode) => {
    try {
      localStorage.setItem(MODE_KEY, mode);
    } catch {
      /* storage unavailable: the mode follows the address */
    }
  },
};

/** The address decides the mode; shared pages (help, password) keep the last one. */
export function modeFor(user: User, path: string): WorkMode {
  if (user.role !== 'DEKANLIK' && user.role !== 'BOLUM_BASKANI') return user.role === 'BILGI_ISLEM' ? 'yonetim' : 'ders';
  // A dean without a course has only the faculty workspace.
  if (user.role === 'DEKANLIK' && !user.teaching) return 'yonetim';
  if (startsWithAny(path, TEACHING_PATHS)) return 'ders';
  if (startsWithAny(path, MANAGEMENT_PATHS)) return 'yonetim';
  return storedMode.get() ?? 'yonetim';
}

export const modeHome = (user: User, mode: WorkMode) => (mode === 'ders' ? '/dersler' : user.role === 'BOLUM_BASKANI' ? '/bolum' : '/yonetim');
