import type { Role, TermSeason, TermStatus, User } from '../types';
import { modeFor, modeHome } from '../components/layout/navigation';

export const ROLE_LABELS: Record<Role, string> = {
  DEKANLIK: 'Dekanlık Yönetimi',
  BOLUM_BASKANI: 'Bölüm Başkanlığı',
  OGRETIM_ELEMANI: 'Öğretim Elemanı',
  YARDIMCI_OGRETIM_ELEMANI: 'Yardımcı Öğretim Elemanı',
  BILGI_ISLEM: 'Bilgi İşlem Yöneticisi',
};

/** Roles that may be assigned to courses (the technical administrator has no academic access). */
export const TEACHING_ROLES: Role[] = ['DEKANLIK', 'BOLUM_BASKANI', 'OGRETIM_ELEMANI', 'YARDIMCI_OGRETIM_ELEMANI'];
/** Roles that open the management area; each one sees only its own scope. */
export const MANAGEMENT_ROLES: Role[] = ['DEKANLIK', 'BOLUM_BASKANI', 'BILGI_ISLEM'];

export const isDean = (user?: User | null) => user?.role === 'DEKANLIK';
export const isTechnical = (user?: User | null) => user?.role === 'BILGI_ISLEM';
export const isDepartmentHead = (user?: User | null) => user?.role === 'BOLUM_BASKANI';

/** Landing page after login. */
export function homePathFor(user: User): string {
  if (user.mustChangePassword) return '/sifre-degistir';
  return modeHome(user, modeFor(user, ''));
}

export const fullName = (u: { name: string; surname: string }) => `${u.name} ${u.surname}`;

export const initials = (u: { name: string; surname: string }) => `${u.name.charAt(0)}${u.surname.charAt(0)}`.toLocaleUpperCase('tr-TR');

export const SEASON_LABELS: Record<TermSeason, string> = { GUZ: 'Güz Dönemi', BAHAR: 'Bahar Dönemi' };
export const TERM_STATUS_LABELS: Record<TermStatus, string> = { TASLAK: 'Taslak', ACIK: 'Açık', KAPALI: 'Kapalı', ARSIV: 'Arşivlendi' };
export const TERM_STATUS_TONE: Record<TermStatus, 'neutral' | 'success' | 'dark' | 'gold'> = { TASLAK: 'neutral', ACIK: 'success', KAPALI: 'gold', ARSIV: 'dark' };
export const termName = (t: { academicYear: string; season: TermSeason }) => `${t.academicYear} ${t.season === 'GUZ' ? 'Güz' : 'Bahar'}`;
