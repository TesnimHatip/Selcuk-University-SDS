import type { Role, TermSeason, TermStatus, User } from '../types';

export const ROLE_LABELS: Record<Role, string> = {
  DEKANLIK: 'Dekanlık Yönetimi',
  BOLUM_BASKANI: 'Bölüm Başkanlığı',
  OGRETIM_ELEMANI: 'Öğretim Elemanı',
  YARDIMCI_OGRETIM_ELEMANI: 'Yardımcı Öğretim Elemanı',
};

export const ALL_ROLES: Role[] = ['DEKANLIK', 'BOLUM_BASKANI', 'OGRETIM_ELEMANI', 'YARDIMCI_OGRETIM_ELEMANI'];
/** Roles that open the management panel (department heads see only their own departments' data). */
export const MANAGEMENT_ROLES: Role[] = ['DEKANLIK', 'BOLUM_BASKANI'];

export const isDean = (user?: User | null) => user?.role === 'DEKANLIK';
export const isDepartmentHead = (user?: User | null) => user?.role === 'BOLUM_BASKANI';
export const canManage = (user?: User | null) => !!user && MANAGEMENT_ROLES.includes(user.role);

/** Landing page after login. */
export function homePathFor(user: User): string {
  if (user.mustChangePassword) return '/sifre-degistir';
  if (user.role === 'DEKANLIK') return '/yonetim';
  if (user.role === 'BOLUM_BASKANI') return '/bolum';
  return '/akademik-yil';
}

export const fullName = (u: { name: string; surname: string }) => `${u.name} ${u.surname}`;

export const initials = (u: { name: string; surname: string }) =>
  `${u.name.charAt(0)}${u.surname.charAt(0)}`.toLocaleUpperCase('tr-TR');

export const SEASON_LABELS: Record<TermSeason, string> = { GUZ: 'Güz Dönemi', BAHAR: 'Bahar Dönemi' };
export const TERM_STATUS_LABELS: Record<TermStatus, string> = { TASLAK: 'Taslak', ACIK: 'Açık', KAPALI: 'Kapalı', ARSIV: 'Arşivlendi' };
export const TERM_STATUS_TONE: Record<TermStatus, 'neutral' | 'success' | 'dark' | 'gold'> = { TASLAK: 'neutral', ACIK: 'success', KAPALI: 'gold', ARSIV: 'dark' };
export const termName = (t: { academicYear: string; season: TermSeason }) => `${t.academicYear} ${t.season === 'GUZ' ? 'Güz' : 'Bahar'}`;
