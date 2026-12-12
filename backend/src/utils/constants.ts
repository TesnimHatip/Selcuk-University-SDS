/**
 * Functional roles of the official specification (Yönerge, Bölüm 2).
 * "Yardımcı Öğretim Elemanı" is additionally scoped per course and term through
 * CourseInstructor.assignmentRole; the global role only says the person may
 * not be made the responsible instructor of a course.
 */
export const ROLES = {
  DEKANLIK: 'DEKANLIK',
  BOLUM_BASKANI: 'BOLUM_BASKANI',
  OGRETIM_ELEMANI: 'OGRETIM_ELEMANI',
  YARDIMCI_OGRETIM_ELEMANI: 'YARDIMCI_OGRETIM_ELEMANI',
  /** Optional technical administrator: accounts of deans, faculties, error logs. No academic rights. */
  BILGI_ISLEM: 'BILGI_ISLEM',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];
export const ALL_ROLES = Object.values(ROLES) as Role[];

export const ROLE_LABELS: Record<Role, string> = {
  DEKANLIK: 'Dekanlık Yönetimi',
  BOLUM_BASKANI: 'Bölüm Başkanlığı',
  OGRETIM_ELEMANI: 'Öğretim Elemanı',
  YARDIMCI_OGRETIM_ELEMANI: 'Yardımcı Öğretim Elemanı',
  BILGI_ISLEM: 'Bilgi İşlem Yöneticisi',
};

/**
 * Phase 1/2 role values. They stay readable so that a database that has not
 * been migrated yet keeps working; migration 001 rewrites them.
 */
export const LEGACY_ROLES = {
  ADMIN: 'ADMIN',
  ADMIN_OGRETIM_UYESI: 'ADMIN_OGRETIM_UYESI',
  OGRETIM_UYESI: 'OGRETIM_UYESI',
} as const;
export type LegacyRole = (typeof LEGACY_ROLES)[keyof typeof LEGACY_ROLES];
export type StoredRole = Role | LegacyRole;
export const STORED_ROLES = [...ALL_ROLES, ...Object.values(LEGACY_ROLES)] as StoredRole[];

/**
 * Legacy -> new role. ADMIN_OGRETIM_UYESI becomes DEKANLIK (the former system
 * administrator rights) and keeps its course assignments; it is NOT made a
 * department head, because no departmental scope exists for legacy accounts.
 */
export const LEGACY_ROLE_MAP: Record<LegacyRole, Role> = {
  ADMIN: ROLES.DEKANLIK,
  ADMIN_OGRETIM_UYESI: ROLES.DEKANLIK,
  OGRETIM_UYESI: ROLES.OGRETIM_ELEMANI,
};

export function effectiveRole(role: StoredRole): Role {
  return (LEGACY_ROLE_MAP as Record<string, Role>)[role] ?? (role as Role);
}

export const isDean = (role: StoredRole) => effectiveRole(role) === ROLES.DEKANLIK;
export const isTechnicalAdmin = (role: StoredRole) => effectiveRole(role) === ROLES.BILGI_ISLEM;

/** Roles that may be assigned to a course as the responsible instructor (SORUMLU). */
export const RESPONSIBLE_ELIGIBLE_ROLES: Role[] = [ROLES.DEKANLIK, ROLES.BOLUM_BASKANI, ROLES.OGRETIM_ELEMANI];
/** Roles that may be assigned to a course as an assistant (YARDIMCI). */
export const ASSISTANT_ELIGIBLE_ROLES: Role[] = [ROLES.OGRETIM_ELEMANI, ROLES.YARDIMCI_OGRETIM_ELEMANI];

/** Stored values (legacy included) that map to one of the given functional roles. */
export function storedRolesFor(roles: Role[]): StoredRole[] {
  return STORED_ROLES.filter((r) => roles.includes(effectiveRole(r)));
}

export const ASSIGNMENT_ROLES = { SORUMLU: 'SORUMLU', YARDIMCI: 'YARDIMCI' } as const;
export type AssignmentRole = (typeof ASSIGNMENT_ROLES)[keyof typeof ASSIGNMENT_ROLES];
export const ASSIGNMENT_STATUS = { AKTIF: 'AKTIF', KALDIRILDI: 'KALDIRILDI' } as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUS)[keyof typeof ASSIGNMENT_STATUS];

export const RESET_REQUEST_STATUS = {
  BEKLEYEN: 'BEKLEYEN',
  ONAYLANAN: 'ONAYLANAN',
  REDDEDILEN: 'REDDEDILEN',
} as const;
export type ResetRequestStatus = (typeof RESET_REQUEST_STATUS)[keyof typeof RESET_REQUEST_STATUS];

// ------------------------------------------------------------------ academic structure

export const TERM_SEASONS = { GUZ: 'GUZ', BAHAR: 'BAHAR' } as const;
export type TermSeason = (typeof TERM_SEASONS)[keyof typeof TERM_SEASONS];
export const TERM_SEASON_LABELS: Record<TermSeason, string> = { GUZ: 'Güz Dönemi', BAHAR: 'Bahar Dönemi' };

export const TERM_STATUS = { TASLAK: 'TASLAK', ACIK: 'ACIK', KAPALI: 'KAPALI', ARSIV: 'ARSIV' } as const;
export type TermStatus = (typeof TERM_STATUS)[keyof typeof TERM_STATUS];
export const TERM_STATUS_LABELS: Record<TermStatus, string> = {
  TASLAK: 'Taslak',
  ACIK: 'Açık',
  KAPALI: 'Kapalı',
  ARSIV: 'Arşivlendi',
};
/** Allowed lifecycle transitions. Archiving is final. */
export const TERM_TRANSITIONS: Record<TermStatus, TermStatus[]> = {
  TASLAK: ['ACIK'],
  ACIK: ['KAPALI'],
  KAPALI: ['ACIK', 'ARSIV'],
  ARSIV: [],
};

export const OFFERING_STATUS = { AKTIF: 'AKTIF', PASIF: 'PASIF' } as const;
export type OfferingStatus = (typeof OFFERING_STATUS)[keyof typeof OFFERING_STATUS];

export const COURSE_CATEGORIES = { ZORUNLU: 'ZORUNLU', SECMELI: 'SECMELI' } as const;
export type CourseCategory = (typeof COURSE_CATEGORIES)[keyof typeof COURSE_CATEGORIES];

// ------------------------------------------------------------------ exams

/** Assessment component (Yönerge Bölüm 3: bileşen). Stored codes of Phase 2 are kept. */
export const EXAM_TYPES = {
  MIDTERM: 'MIDTERM',
  FINAL: 'FINAL',
  MAKEUP: 'MAKEUP',
  PROJECT: 'PROJECT',
  HOMEWORK: 'HOMEWORK',
  PRACTICE: 'PRACTICE',
  QUIZ: 'QUIZ',
} as const;
export type ExamType = (typeof EXAM_TYPES)[keyof typeof EXAM_TYPES];
export const ALL_EXAM_TYPES = Object.values(EXAM_TYPES) as ExamType[];

export const EXAM_TYPE_LABELS: Record<ExamType, string> = {
  MIDTERM: 'Ara Sınav',
  FINAL: 'Final',
  MAKEUP: 'Bütünleme',
  PROJECT: 'Proje',
  HOMEWORK: 'Ödev',
  PRACTICE: 'Uygulama',
  QUIZ: 'Kısa Sınav',
};

/** Components a course may have several of (Ödev 1, Ödev 2 …). */
export const REPEATABLE_EXAM_TYPES: ExamType[] = ['PROJECT', 'HOMEWORK', 'PRACTICE', 'QUIZ'];

/** Assessment format (Yönerge Bölüm 3: sınav türü). */
export const EVALUATION_TYPES = {
  MULTIPLE_CHOICE: 'MULTIPLE_CHOICE',
  OPEN_ENDED: 'OPEN_ENDED',
  MIXED: 'MIXED',
} as const;
export type EvaluationType = (typeof EVALUATION_TYPES)[keyof typeof EVALUATION_TYPES];
export const ALL_EVALUATION_TYPES = Object.values(EVALUATION_TYPES) as EvaluationType[];

export type WizardStep = 'UPLOAD' | 'CLASS_LIST' | 'ANSWER_KEY' | 'QUESTIONS' | 'MATCHING' | 'SCORES' | 'GRADES' | 'LEARNING_OUTCOMES';

/**
 * Wizard steps per evaluation type. `exam.completedStep` stores how many
 * steps are done; the exam is COMPLETED when it equals the step count.
 * The sixth official stage, "Analiz ve Değerlendirme", follows completion.
 */
export const WIZARD_STEPS: Record<EvaluationType, WizardStep[]> = {
  MULTIPLE_CHOICE: ['UPLOAD', 'ANSWER_KEY', 'MATCHING', 'GRADES', 'LEARNING_OUTCOMES'],
  OPEN_ENDED: ['CLASS_LIST', 'QUESTIONS', 'SCORES', 'LEARNING_OUTCOMES'],
  MIXED: ['UPLOAD', 'ANSWER_KEY', 'MATCHING', 'SCORES', 'GRADES', 'LEARNING_OUTCOMES'],
};

export const EXAM_STATUS = {
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
} as const;
export type ExamStatus = (typeof EXAM_STATUS)[keyof typeof EXAM_STATUS];

/** What a cancelled (iptal) question is worth. */
export const CANCEL_POLICIES = {
  /** Everybody gets the question's points. */
  TAM_PUAN: 'TAM_PUAN',
  /** The question is removed and the score is rescaled over the remaining questions. */
  PUANI_DAGIT: 'PUANI_DAGIT',
} as const;
export type CancelPolicy = (typeof CANCEL_POLICIES)[keyof typeof CANCEL_POLICIES];

/** Answer options printed on the optical form. */
export const ANSWER_OPTIONS = ['A', 'B', 'C', 'D', 'E'] as const;
export const MAX_BOOKLETS = 26;
export const MAX_QUESTIONS = 200;
export const bookletCodes = (count: number) =>
  Array.from({ length: count }, (_, i) => String.fromCharCode(65 + i));

export const ACADEMIC_YEAR_REGEX = /^(\d{4})-(\d{4})$/;

export function isValidAcademicYear(value: string): boolean {
  const match = ACADEMIC_YEAR_REGEX.exec(value);
  return !!match && Number(match[2]) === Number(match[1]) + 1;
}

/** Academic year that is running on the given date (a year starts in September). */
export function currentAcademicYear(date = new Date()): string {
  const year = date.getFullYear();
  const start = date.getMonth() >= 8 ? year : year - 1;
  return `${start}-${start + 1}`;
}

/** Sortable position of a term: 2026-2027 Güz < 2026-2027 Bahar < 2027-2028 Güz. */
export function termOrder(academicYear: string, season: TermSeason): number {
  return Number(academicYear.slice(0, 4)) * 10 + (season === 'GUZ' ? 1 : 2);
}
