const KEY = 'sds_academic_year';

/** Remembers the academic year the instructor last selected (per browser). */
export const selectedYearStorage = {
  get(): string | null {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set(year: string) {
    try {
      localStorage.setItem(KEY, year);
    } catch {
      /* ignore */
    }
  },
};
