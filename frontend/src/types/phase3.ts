import type { ExamType, FieldRange, LetterGrade, OfferingStatus, TermRef, CancelPolicy } from './index';

export type CourseCategory = 'ZORUNLU' | 'SECMELI';

export interface OutcomeDefinition {
  code: string;
  description: string;
}

export interface DefinitionData {
  code: string;
  name: string;
  semester: number | null;
  category: CourseCategory | null;
  credits: number | null;
  ects: number | null;
  theoryHours: number | null;
  practiceHours: number | null;
  language: string | null;
  objectives: string | null;
  content: string | null;
  prerequisites: string | null;
  outcomes: OutcomeDefinition[];
  extra: Record<string, string>;
}

export interface BolognaSource {
  type: 'FILE' | 'API' | 'WEB' | 'SYNTHETIC';
  label: string;
  fileName?: string;
  format?: 'XLSX' | 'CSV' | 'JSON';
  importedAt?: string;
}

export interface CourseDefinition extends DefinitionData {
  _id: string;
  department: string;
  version: number;
  source: BolognaSource;
  sourceStatus: 'KAYNAKTA_VAR' | 'KAYNAKTA_YOK';
  updatedAt: string;
}

export interface FieldChange {
  field: string;
  label: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface DefinitionVersion {
  _id: string;
  version: number;
  snapshot: DefinitionData;
  changeType: 'OLUSTURULDU' | 'GUNCELLENDI';
  fieldChanges: FieldChange[];
  source: BolognaSource;
  approvedBy: { name: string; surname: string };
  approvedAt: string;
}

export type ImportChangeType = 'YENI' | 'GUNCELLENEN' | 'DEGISMEYEN' | 'KAYNAKTA_YOK';

export interface BolognaImport {
  _id: string;
  source: BolognaSource;
  status: 'BEKLIYOR' | 'UYGULANDI' | 'REDDEDILDI';
  items: { code: string; name: string; changeType: ImportChangeType; incoming?: DefinitionData; fieldChanges: FieldChange[]; selected: boolean }[];
  warnings: string[];
  createdBy?: { name: string; surname: string };
  decidedBy?: { name: string; surname: string };
  decidedAt?: string;
  decisionNote?: string;
  appliedCount: number;
  createdAt: string;
}

export type BolognaProviderId = 'SELCUK_WEB' | 'API' | 'SYNTHETIC';
export interface BolognaProvider {
  id: BolognaProviderId;
  label: string;
  available: boolean;
  reason?: string;
  defaultUrl?: string;
  needsUrl?: boolean;
}

export interface OfferingRow {
  definition: { _id: string; code: string; name: string; semester: number | null; category: CourseCategory | null; ects: number | null; credits: number | null; version: number; sourceStatus: string };
  offering: { _id: string; offeringStatus: OfferingStatus; instructors: { _id: string; name: string; surname: string; email: string }[]; definitionVersion: number | null } | null;
}

export interface CompletionRow {
  _id: string;
  courseCode: string;
  courseName: string;
  offeringStatus: OfferingStatus;
  instructors: { _id: string; name: string; surname: string }[];
  examCount: number;
  completedCount: number;
  exams: { examType: ExamType; sequence: number; status: string; evaluationType: string }[];
  termEvaluationFinalizedAt: string | null;
}

export interface AnswerKeyRule {
  enabled: boolean;
  studentNumberPattern: string;
}

/** Printed form shown in the template editor. */
export interface OpticalPrintForm {
  optionCount: number;
  bookletCount: number;
  title?: string;
  subtitle?: string;
}

/** Scannable A4 form of a template version (read by "Optik Form Tarama"). */
export interface OmrFormLayout {
  studentNumber: { digits: number };
  booklet: { codes: string[] } | null;
  examCode?: { digits: number } | null;
  nameBox?: object | null;
  answers: { questions: number; options: string[] };
  title?: string;
  subtitle?: string;
}

export interface OpticalTemplateVersion {
  version: number;
  encoding: 'windows-1254' | 'utf-8';
  fields: { studentNumber: FieldRange; studentName: FieldRange | null; bookletType: FieldRange | null; examType: FieldRange | null; answers: FieldRange };
  answerKeyRule: AnswerKeyRule;
  form?: OpticalPrintForm | null;
  omrLayout?: OmrFormLayout | null;
  note?: string;
  createdBy: { name: string; surname: string } | string;
  createdAt: string;
}

export interface OpticalTemplate {
  _id: string;
  name: string;
  description?: string;
  isDefault: boolean;
  isActive: boolean;
  currentVersion: number;
  versions: OpticalTemplateVersion[];
}

export interface PolicyComponent {
  examType: ExamType;
  weight: number;
}

/** Nested weights: group share of the term score and the components inside the group (each 100 in total). */
export interface PolicyGroup {
  code?: string;
  label: string;
  weight: number;
  components: PolicyComponent[];
}
export interface BonusRule {
  enabled: boolean;
  maxPoints: number;
  description?: string;
}

export interface InstitutionPolicy {
  _id: string;
  groups?: PolicyGroup[];
  bonusRule?: BonusRule | null;
  version: number;
  effectiveTerm: TermRef | null;
  components: PolicyComponent[];
  makeupReplacesFinal: boolean;
  passingScore: number;
  minFinalScore: number | null;
  letterGrades: LetterGrade[];
  cancelPolicy: CancelPolicy;
  note?: string;
  createdBy?: { name: string; surname: string };
  createdAt: string;
}

export interface ResolvedPolicy {
  components: PolicyComponent[];
  groups?: PolicyGroup[];
  bonusRule?: BonusRule | null;
  makeupReplacesFinal: boolean;
  passingScore: number;
  minFinalScore: number | null;
  letterGrades: LetterGrade[];
  cancelPolicy: CancelPolicy;
  kurum: { id: string | null; version: number | null; effectiveTerm: string | null; legacy: boolean };
  ders: { id: string; version: number } | null;
}

export interface OfferingPolicyVersion {
  _id: string;
  version: number;
  components: PolicyComponent[];
  groups?: PolicyGroup[];
  bonusRule?: BonusRule | null;
  makeupReplacesFinal: boolean;
  note?: string;
  createdBy?: { name: string; surname: string };
  createdAt: string;
}

export interface TermStudentResult {
  studentNumber: string;
  fullName: string;
  components: { examType: ExamType; weight: number; score: number | null; note?: string; group?: string; contribution?: number }[];
  groups?: { code: string; label: string; weight: number; score: number; contribution: number }[];
  weightedScore?: number | null;
  bonus?: number;
  termScore: number | null;
  letter: string | null;
  coefficient: number | null;
  passed: boolean | null;
  notes: string[];
}

export interface TermEvaluationResponse {
  finalized: null | {
    _id: string;
    policy: { components: PolicyComponent[]; groups?: PolicyGroup[]; bonusRule?: BonusRule | null; makeupReplacesFinal: boolean; passingScore: number; minFinalScore: number | null; letterGrades: LetterGrade[]; kurumVersion: number | null; dersVersion: number | null };
    results: TermStudentResult[];
    finalizedBy: { name: string; surname: string };
    finalizedAt: string;
    origin: 'OGRETIM_ELEMANI' | 'DONEM_ARSIVI';
  };
  preview: { ready: boolean; preliminary?: boolean; statusLabel?: string; issues: string[]; policy: ResolvedPolicy; results: TermStudentResult[]; letterDistribution: { letter: string; count: number }[] };
  stale: boolean;
}

export interface AuditLogEntry {
  _id: string;
  actor: string | null;
  actorName: string;
  action: string;
  entityType: string;
  summary: string;
  reason?: string;
  before?: unknown;
  after?: unknown;
  undo?: { kind: string } | null;
  undoneAt?: string;
  undoneByName?: string;
  createdAt: string;
}
