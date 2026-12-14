import { Schema, model, type HydratedDocument, type Model, type Types } from 'mongoose';
import type { IFieldRange, IOpticalFormSettings, ILetterGrade } from './SystemSettings';
import { ALL_EXAM_TYPES, CANCEL_POLICIES, type CancelPolicy, type ExamType } from '../utils/constants';

// ------------------------------------------------------------------ audit log

export interface IAuditLog {
  actor: Types.ObjectId | null;
  /** Name at the time of the action, so the log stays readable if the user changes later. */
  actorName: string;
  action: string;
  entityType: string;
  entityId?: Types.ObjectId | string;
  department?: Types.ObjectId | null;
  /** Faculty the entry belongs to (scope of the Dekanlık view). */
  faculty?: Types.ObjectId | null;
  course?: Types.ObjectId | null;
  /** Functional role of the actor at the time of the action. */
  actorRole?: string;
  result?: 'BASARILI' | 'BASARISIZ';
  summary: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  /** E2: data needed to reverse the action (only for supported actions). */
  undo?: Record<string, unknown> | null;
  undoneAt?: Date;
  undoneBy?: Types.ObjectId;
  undoneByName?: string;
  /** Set on the audit entry written BY an undo: the entry that was reversed. */
  undoOf?: Types.ObjectId;
  createdAt: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorName: { type: String, required: true },
    action: { type: String, required: true },
    entityType: { type: String, required: true },
    entityId: { type: Schema.Types.Mixed },
    department: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
    faculty: { type: Schema.Types.ObjectId, ref: 'Faculty', default: null },
    course: { type: Schema.Types.ObjectId, ref: 'Course', default: null },
    actorRole: { type: String },
    result: { type: String, enum: ['BASARILI', 'BASARISIZ'], default: 'BASARILI' },
    summary: { type: String, required: true, maxlength: 1000 },
    before: { type: Schema.Types.Mixed },
    after: { type: Schema.Types.Mixed },
    reason: { type: String, maxlength: 500 },
    undo: { type: Schema.Types.Mixed, default: null },
    undoneAt: { type: Date },
    undoneBy: { type: Schema.Types.ObjectId, ref: 'User' },
    undoneByName: { type: String },
    undoOf: { type: Schema.Types.ObjectId, ref: 'AuditLog' },
  },
  { timestamps: { createdAt: true, updatedAt: false }, toJSON: { versionKey: false } },
);
auditLogSchema.index({ createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
auditLogSchema.index({ department: 1, createdAt: -1 });
auditLogSchema.index({ course: 1, createdAt: -1 });
auditLogSchema.index({ faculty: 1, createdAt: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });
export const AuditLog: Model<IAuditLog> = model<IAuditLog>('AuditLog', auditLogSchema);

// ------------------------------------------------------------------ optical templates

export interface IAnswerKeyRule {
  /** When true, lines whose student number matches the pattern are offered as answer-key candidates. */
  enabled: boolean;
  /** Regular expression tested against the trimmed student-number field. */
  studentNumberPattern: string;
}

/**
 * Image layout of a printed optical form for OMR (coordinates in pixels of the
 * normalised page, which is resized to width x height before reading).
 */
export interface IOmrLayout {
  width: number;
  height: number;
  bubbleRadius: number;
  /** Mean darkness (0..1) above which a bubble counts as marked. */
  fillThreshold: number;
  /** Darkness band around the threshold that is reported as uncertain. */
  uncertainMargin: number;
  studentNumber: { x: number; y: number; digits: number; dx: number; dy: number };
  booklet: { x: number; y: number; codes: string[]; dx: number } | null;
  answers: { x: number; y: number; questions: number; perColumn: number; columnDx: number; dx: number; dy: number; options: string[] };
  /** Exam code digits (columns of 0–9 bubbles), read like the student number. */
  examCode?: { x: number; y: number; digits: number; dx: number; dy: number } | null;
  /** Handwritten name/surname and signature box (not read; the student is identified by number). */
  nameBox?: { x: number; y: number; w: number; h: number } | null;
  /** Header lines printed on the form (institution, department). */
  title?: string;
  subtitle?: string;
}

export interface IOpticalTemplateVersion {
  version: number;
  omrLayout?: IOmrLayout | null;
  encoding: IOpticalFormSettings['encoding'];
  fields: IOpticalFormSettings['fields'];
  answerKeyRule: IAnswerKeyRule;
  /** Printed form derived from the template (illustration and blank form). */
  form?: IOpticalPrintForm | null;
  note?: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
}

export interface IOpticalPrintForm {
  /** Options printed per question (A..). */
  optionCount: number;
  /** Booklet codes printed on the form (A..); 0 = no booklet field. */
  bookletCount: number;
  title?: string;
  /** Second header line of the printed form (department, form name). */
  subtitle?: string;
}

export interface IOpticalTemplate {
  /** Owning faculty; null = created before faculty scoping, usable by every faculty. */
  faculty: Types.ObjectId | null;
  name: string;
  description?: string;
  isDefault: boolean;
  isActive: boolean;
  currentVersion: number;
  versions: IOpticalTemplateVersion[];
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
export type OpticalTemplateDocument = HydratedDocument<IOpticalTemplate>;

const rangeSchema = new Schema<IFieldRange>(
  { startIndex: { type: Number, required: true, min: 1, max: 1000 }, endIndex: { type: Number, required: true, min: 1, max: 1000 } },
  { _id: false },
);

const templateVersionSchema = new Schema<IOpticalTemplateVersion>(
  {
    version: { type: Number, required: true },
    encoding: { type: String, enum: ['windows-1254', 'utf-8'], default: 'windows-1254' },
    fields: {
      studentNumber: { type: rangeSchema, required: true },
      studentName: { type: rangeSchema, default: null },
      bookletType: { type: rangeSchema, default: null },
      examType: { type: rangeSchema, default: null },
      answers: { type: rangeSchema, required: true },
    },
    omrLayout: { type: Schema.Types.Mixed, default: null },
    answerKeyRule: {
      enabled: { type: Boolean, default: false },
      studentNumberPattern: { type: String, default: '^0+$', maxlength: 100 },
    },
    form: { type: Schema.Types.Mixed, default: null },
    note: { type: String, maxlength: 300 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdAt: { type: Date, required: true },
  },
  { _id: false },
);

const opticalTemplateSchema = new Schema<IOpticalTemplate>(
  {
    faculty: { type: Schema.Types.ObjectId, ref: 'Faculty', default: null },
    name: { type: String, required: [true, 'Şablon adı zorunludur.'], trim: true, maxlength: 100, unique: true },
    description: { type: String, trim: true, maxlength: 500 },
    isDefault: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    currentVersion: { type: Number, default: 1 },
    versions: { type: [templateVersionSchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, optimisticConcurrency: true, toJSON: { versionKey: false } },
);
export const OpticalTemplate: Model<IOpticalTemplate> = model<IOpticalTemplate>('OpticalTemplate', opticalTemplateSchema);

// ------------------------------------------------------------------ assessment policies

export interface IPolicyComponent {
  examType: ExamType;
  /** Percentage of the term score. Several exams of a repeatable component share it equally. */
  weight: number;
}

/**
 * Versioned assessment rules.
 *  KURUM: institution-wide (Dekanlık), effective from `effectiveTerm` onwards.
 *  DERS:  plan of one course offering (department head or responsible instructor).
 * A new version never changes a finalized TermEvaluation, which stores its own snapshot.
 */
/**
 * Nested weights: the term score is built from groups (e.g. Dönem içi %40 + Dönem sonu %60) and
 * each group from its own components (e.g. Ara sınav %70 + Proje %20 + Kısa sınav %10).
 * `components` always holds the equivalent flat weights, so older readers stay correct.
 */
export interface IPolicyGroup {
  code: string;
  label: string;
  weight: number;
  components: IPolicyComponent[];
}

/** Bonus added to the term score after the weighted calculation; never changes the weights. */
export interface ITermBonusRule {
  enabled: boolean;
  /** Highest bonus a student may receive in total (points of the 0–100 term score). */
  maxPoints: number;
  description?: string;
}

export interface IAssessmentPolicy {
  scope: 'KURUM' | 'DERS';
  /** KURUM only: faculty the rule belongs to (null = created before faculty scoping, valid for all). */
  faculty: Types.ObjectId | null;
  /** Empty = flat weights (all plans saved before nested weights). */
  groups: IPolicyGroup[];
  bonusRule: ITermBonusRule | null;
  offering: Types.ObjectId | null;
  /** KURUM only. Null = valid from the beginning. */
  effectiveTerm: Types.ObjectId | null;
  effectiveOrder: number;
  version: number;
  components: IPolicyComponent[];
  makeupReplacesFinal: boolean;
  /** KURUM only (null on DERS: taken from the institution). */
  passingScore: number | null;
  minFinalScore: number | null;
  letterGrades: ILetterGrade[];
  cancelPolicy: CancelPolicy | null;
  note?: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
}
export type AssessmentPolicyDocument = HydratedDocument<IAssessmentPolicy>;

const assessmentPolicySchema = new Schema<IAssessmentPolicy>(
  {
    scope: { type: String, enum: ['KURUM', 'DERS'], required: true },
    offering: { type: Schema.Types.ObjectId, ref: 'Course', default: null },
    effectiveTerm: { type: Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
    effectiveOrder: { type: Number, default: 0 },
    version: { type: Number, required: true },
    components: {
      type: [
        new Schema<IPolicyComponent>(
          { examType: { type: String, enum: ALL_EXAM_TYPES, required: true }, weight: { type: Number, required: true, min: 0, max: 100 } },
          { _id: false },
        ),
      ],
      default: [],
    },
    faculty: { type: Schema.Types.ObjectId, ref: 'Faculty', default: null },
    groups: { type: Schema.Types.Mixed, default: [] },
    bonusRule: { type: Schema.Types.Mixed, default: null },
    makeupReplacesFinal: { type: Boolean, default: true },
    passingScore: { type: Number, default: null, min: 0, max: 100 },
    minFinalScore: { type: Number, default: null, min: 0, max: 100 },
    letterGrades: {
      type: [new Schema<ILetterGrade>({ letter: String, minScore: Number, coefficient: Number }, { _id: false })],
      default: [],
    },
    cancelPolicy: { type: String, enum: [...Object.values(CANCEL_POLICIES), null], default: null },
    note: { type: String, maxlength: 300 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, toJSON: { versionKey: false } },
);
assessmentPolicySchema.index({ scope: 1, offering: 1, version: -1 }, { unique: true });
export const AssessmentPolicy: Model<IAssessmentPolicy> = model<IAssessmentPolicy>('AssessmentPolicy', assessmentPolicySchema);

// ------------------------------------------------------------------ term evaluation (dönem sonu)

export interface ITermComponentResult {
  examType: ExamType;
  weight: number;
  /** Percentage score (0..100) of the component, null when not taken. */
  score: number | null;
  examIds: Types.ObjectId[];
  note?: string;
  group?: string;
  /** Points this component adds to the 0–100 term score. */
  contribution?: number;
}

export interface ITermGroupResult {
  code: string;
  label: string;
  weight: number;
  /** Weighted average of the group's components (0..100). */
  score: number;
  contribution: number;
}

export interface ITermStudentResult {
  studentNumber: string;
  fullName: string;
  components: ITermComponentResult[];
  groups?: ITermGroupResult[];
  /** Weighted score before the bonus. */
  weightedScore?: number | null;
  bonus?: number;
  termScore: number | null;
  letter: string | null;
  coefficient: number | null;
  passed: boolean | null;
  notes: string[];
}

export interface IPolicySnapshot {
  kurumPolicy: Types.ObjectId | null;
  kurumVersion: number | null;
  dersPolicy: Types.ObjectId | null;
  dersVersion: number | null;
  components: IPolicyComponent[];
  groups?: IPolicyGroup[];
  bonusRule?: ITermBonusRule | null;
  makeupReplacesFinal: boolean;
  passingScore: number;
  minFinalScore: number | null;
  letterGrades: ILetterGrade[];
}

export interface ITermEvaluation {
  offering: Types.ObjectId;
  status: 'KESINLESTI';
  policy: IPolicySnapshot;
  results: ITermStudentResult[];
  examVersions: { exam: Types.ObjectId; updatedAt: Date }[];
  finalizedBy: Types.ObjectId;
  finalizedAt: Date;
  /** How the snapshot was produced: by the instructor or automatically when the term was archived. */
  origin: 'OGRETIM_ELEMANI' | 'DONEM_ARSIVI';
}

const termEvaluationSchema = new Schema<ITermEvaluation>(
  {
    offering: { type: Schema.Types.ObjectId, ref: 'Course', required: true, unique: true },
    status: { type: String, enum: ['KESINLESTI'], default: 'KESINLESTI' },
    policy: { type: Schema.Types.Mixed, required: true },
    results: { type: Schema.Types.Mixed, default: [] },
    examVersions: { type: Schema.Types.Mixed, default: [] },
    finalizedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    finalizedAt: { type: Date, required: true },
    origin: { type: String, enum: ['OGRETIM_ELEMANI', 'DONEM_ARSIVI'], default: 'OGRETIM_ELEMANI' },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
export const TermEvaluation: Model<ITermEvaluation> = model<ITermEvaluation>('TermEvaluation', termEvaluationSchema);

// ------------------------------------------------------------------ term bonus

/** Bonus points added to a student's term score (separate from exam-level bonus). Replaced, never summed. */
export interface ITermBonus {
  offering: Types.ObjectId;
  studentNumber: string;
  points: number;
  reason: string;
  updatedBy: Types.ObjectId;
  updatedByName: string;
  createdAt: Date;
  updatedAt: Date;
}
const termBonusSchema = new Schema<ITermBonus>(
  {
    offering: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    studentNumber: { type: String, required: true, maxlength: 30 },
    points: { type: Number, required: true, min: 0, max: 100 },
    reason: { type: String, required: true, maxlength: 300 },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedByName: { type: String, required: true },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
termBonusSchema.index({ offering: 1, studentNumber: 1 }, { unique: true });
export const TermBonus: Model<ITermBonus> = model<ITermBonus>('TermBonus', termBonusSchema);

// ------------------------------------------------------------------ migrations

export interface IMigrationRecord {
  id: string;
  appliedAt: Date;
  summary: string[];
}
const migrationSchema = new Schema<IMigrationRecord>(
  { id: { type: String, required: true, unique: true }, appliedAt: { type: Date, required: true }, summary: { type: [String], default: [] } },
  { toJSON: { versionKey: false } },
);
export const MigrationRecord: Model<IMigrationRecord> = model<IMigrationRecord>('MigrationRecord', migrationSchema, 'migrations');
