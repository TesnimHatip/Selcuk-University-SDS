export type Role = 'DEKANLIK' | 'BOLUM_BASKANI' | 'OGRETIM_ELEMANI' | 'YARDIMCI_OGRETIM_ELEMANI' | 'BILGI_ISLEM';
export type AssignmentRole = 'SORUMLU' | 'YARDIMCI';

export interface DepartmentRef {
  _id: string;
  code: string;
  name: string;
}

export interface User {
  _id: string;
  name: string;
  surname: string;
  email: string;
  personnelNumber: string;
  role: Role;
  /** Set when the database still stores a Phase 1/2 role value (before migration). */
  legacyRole?: string;
  department: string | DepartmentRef | null;
  faculty?: string | DepartmentRef | null;
  isActive: boolean;
  mustChangePassword: boolean;
  /** Signed-in account only: has at least one active course assignment (decided by the backend). */
  teaching?: boolean;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InstructorSummary {
  _id: string;
  name: string;
  surname: string;
  email: string;
}

export type TermSeason = 'GUZ' | 'BAHAR';
export type TermStatus = 'TASLAK' | 'ACIK' | 'KAPALI' | 'ARSIV';
export type OfferingStatus = 'AKTIF' | 'PASIF';

export interface TermRef {
  _id: string;
  academicYear: string;
  season: TermSeason;
  status: TermStatus;
}

export interface AcademicTerm extends TermRef {
  order: number;
  statusHistory: { from: TermStatus | null; to: TermStatus; changedBy: { name: string; surname: string } | string; changedAt: string; note?: string }[];
  createdAt: string;
}

export interface Faculty {
  _id: string;
  code: string;
  name: string;
  isActive: boolean;
}

export interface Department {
  _id: string;
  faculty: Pick<Faculty, '_id' | 'code' | 'name'>;
  code: string;
  name: string;
  isActive: boolean;
  head: { _id: string; user: InstructorSummary; assignedAt: string } | null;
}

export interface Course {
  _id: string;
  courseCode: string;
  courseName: string;
  academicYear: string;
  term: TermRef | null;
  department: DepartmentRef | null;
  courseDefinition: string | null;
  definitionVersion: number | null;
  offeringStatus: OfferingStatus;
  instructors: InstructorSummary[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type ExamType = 'MIDTERM' | 'FINAL' | 'MAKEUP' | 'PROJECT' | 'HOMEWORK' | 'PRACTICE' | 'QUIZ';
export type EvaluationType = 'MULTIPLE_CHOICE' | 'OPEN_ENDED' | 'MIXED';
export type ExamStatus = 'IN_PROGRESS' | 'COMPLETED';
export type CancelPolicy = 'TAM_PUAN' | 'PUANI_DAGIT';

export interface ExamSummary {
  _id: string;
  examType: ExamType;
  sequence: number;
  title?: string;
  evaluationType: EvaluationType;
  status: ExamStatus;
  completedStep: number;
  updatedAt: string;
  completedAt?: string;
}

export interface CourseAccessInfo {
  assignmentRole: AssignmentRole;
  writable: boolean;
  readOnlyReason?: string;
}

export interface CourseComponentSummary {
  examType: ExamType;
  label: string;
  repeatable: boolean;
  weight: number | null;
  exams: ExamSummary[];
}

export interface CourseDetail {
  course: Course;
  exams: ExamSummary[];
  components: CourseComponentSummary[];
  termEvaluation: { enabled: boolean; examCount: number };
  access?: CourseAccessInfo;
}

export interface CourseAssignment {
  _id: string;
  instructor: InstructorSummary & { role: Role };
  assignmentRole: AssignmentRole;
  status: 'AKTIF' | 'KALDIRILDI';
  assignedBy?: { name: string; surname: string };
  assignedAt?: string;
  revokedBy?: { name: string; surname: string };
  revokedAt?: string;
}

export * from './exam';
export * from './phase3';

export interface PeriodsResponse {
  terms: (TermRef & { courseCount: number; totalCount: number })[];
  legacyYears: { year: string; courseCount: number }[];
}

export type ResetRequestStatus = 'BEKLEYEN' | 'ONAYLANAN' | 'REDDEDILEN';

export interface PasswordResetRequest {
  _id: string;
  user: Pick<User, '_id' | 'name' | 'surname' | 'email' | 'personnelNumber' | 'role' | 'isActive'> | null;
  email: string;
  status: ResetRequestStatus;
  handledBy?: { _id: string; name: string; surname: string } | null;
  handledAt?: string;
  note?: string;
  createdAt: string;
}

export interface LetterGrade {
  letter: string;
  minScore: number;
  coefficient: number;
}

export interface GradingRules {
  midtermWeight: number;
  finalWeight: number;
  passingScore: number;
  minFinalScore: number;
  letterGrades: LetterGrade[];
}

/** 1-based, inclusive column range in an optical reader line. */
export interface FieldRange {
  startIndex: number;
  endIndex: number;
}

export type OpticalField = 'studentNumber' | 'studentName' | 'bookletType' | 'examType' | 'answers';

export interface OpticalFormSettings {
  encoding: 'windows-1254' | 'utf-8';
  fields: {
    studentNumber: FieldRange;
    studentName: FieldRange | null;
    bookletType: FieldRange | null;
    examType: FieldRange | null;
    answers: FieldRange;
  };
}

export interface SystemSettings {
  institutionName: string;
  activeAcademicYear: string;
  academicYears: string[];
  grading: GradingRules;
  opticalForm: OpticalFormSettings;
  aiPolicy: { allowExternalProcessing: boolean; allowStudentAnswerProcessing: boolean };
  analysis: { outcomeThreshold: number; minStudentsForOutcome: number; minStudentsForDiscrimination: number };
  updatedAt: string;
}

export interface AdminOverview {
  faculty?: { _id: string; code: string; name: string } | null;
  departmentCount?: number;
  activeHeadCount?: number;
  openTerms: { _id: string; academicYear: string; season: TermSeason }[];
  userCount: number;
  activeUserCount: number;
  deanCount: number;
  instructorCount: number;
  pendingResetCount: number;
  activeOfferingCount: number;
  legacyCourseCount: number;
}

export interface ApiEnvelope<T> {
  success: boolean;
  message?: string;
  data: T;
}
