import { Schema, model, type HydratedDocument, type Model, type Types } from 'mongoose';
import { AppError } from '../utils/AppError';
import type { IOpticalFormSettings } from './SystemSettings';
import {
  ALL_EVALUATION_TYPES,
  ALL_EXAM_TYPES,
  CANCEL_POLICIES,
  EXAM_STATUS,
  type CancelPolicy,
  isValidAcademicYear,
  type EvaluationType,
  type ExamStatus,
  type ExamType,
} from '../utils/constants';

// ------------------------------------------------------------------ sub-documents

/** Metadata of an uploaded file. The file itself is parsed and then deleted. */
export interface IUploadedFile {
  originalName: string;
  size: number;
  sha256: string;
  uploadedAt: Date;
  uploadedBy: Types.ObjectId;
  recordCount: number;
  encoding?: string;
  warnings: string[];
}

/** One line of the optical reader output (or, later, one AI-scanned form). */
export interface IOpticalRecord {
  _id: Types.ObjectId;
  lineNumber: number;
  studentNumber: string;
  studentName: string;
  bookletType: string;
  examTypeCode: string;
  /** One entry per question: '' = blank, 'A'..'E' = marked option, anything else = invalid mark. */
  answers: string[];
}

export interface IAnswerKeyItem {
  question: number;
  /** Several letters when more than one option is accepted as correct. */
  accepted: string[];
  points: number;
}

export interface IBooklet {
  code: string;
  answerKey: IAnswerKeyItem[];
}

/** SCORED: open-ended question scored by the teacher. CANCELLED: question cancelled (iptal) in the answer key. */
export type QuestionStatus = 'CORRECT' | 'WRONG' | 'BLANK' | 'INVALID' | 'SCORED' | 'CANCELLED';
export const QUESTION_STATUSES: QuestionStatus[] = ['CORRECT', 'WRONG', 'BLANK', 'INVALID', 'SCORED', 'CANCELLED'];

/** A line of the optical file that the template rule identified as a possible answer key (not a student). */
export interface IAnswerKeyCandidate {
  lineNumber: number;
  studentNumber: string;
  bookletType: string;
  answers: string[];
}

/** Optical template version used to parse the exam's optical file (kept even if the template changes later). */
export interface IExamOpticalTemplate {
  template: Types.ObjectId | null;
  name: string;
  version: number;
  layout: Pick<IOpticalFormSettings, 'encoding' | 'fields'>;
}

/**
 * Canonical (academic) question identity across booklets. `positions[k-1]` is
 * the question number in this booklet of canonical question k. Canonical
 * numbering follows booklet A, so booklet A is the identity and never stored.
 */
export interface ICanonicalMapping {
  booklet: string;
  positions: number[];
}

/** Question file (PDF/Word) kept privately for the instructor and for Phase 4 AI parsing. */
export interface IStoredFile {
  originalName: string;
  storedName: string;
  mimeType: string;
  size: number;
  sha256: string;
  uploadedAt: Date;
  uploadedBy: Types.ObjectId;
}

export interface IQuestionResult {
  question: number;
  /** Multiple choice: marked option. Open ended: unused. */
  answer: string;
  status: QuestionStatus;
  earned: number;
  /** Who produced the score; AI suggestions will be stored separately and never become final on their own. */
  source: 'AUTO' | 'MANUAL';
}

export type HistoryType = 'MANUAL_SCORE' | 'MANUAL_SCORE_CLEARED' | 'BONUS' | 'PROJECT_SCORE' | 'MATCH' | 'REGRADE';
export const HISTORY_TYPES: HistoryType[] = ['MANUAL_SCORE', 'MANUAL_SCORE_CLEARED', 'BONUS', 'PROJECT_SCORE', 'MATCH', 'REGRADE'];

export interface IHistoryEntry {
  type: HistoryType;
  field: string;
  oldValue: number | string | null;
  newValue: number | string | null;
  reason: string;
  changedBy: Types.ObjectId;
  /** Display name at the time of the change (older entries are resolved from changedBy when read). */
  changedByName?: string;
  changedAt: Date;
}

export type MatchMethod = 'AUTO' | 'MANUAL' | 'SUGGESTION_CONFIRMED';

export interface IStudentResult {
  _id: Types.ObjectId;
  studentNumber: string;
  fullName: string;
  // Matching (multiple choice)
  opticalRecordId: Types.ObjectId | null;
  matchMethod: MatchMethod | null;
  bookletOverride: string | null;
  dismissedSuggestions: Types.ObjectId[];
  // Result
  attended: boolean;
  bookletType: string | null;
  questionResults: IQuestionResult[];
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  invalidCount: number;
  /** Automatically calculated score. Never overwritten by manual changes. */
  rawScore: number | null;
  bonus: number;
  projectScore: number | null;
  /** Teacher override of the final exam score (null = use raw + bonus). */
  manualScore: number | null;
  finalScore: number | null;
  history: IHistoryEntry[];
}

export interface ILearningOutcome {
  _id: Types.ObjectId;
  code: string;
  description: string;
  questions: number[];
  /** MANUAL now; EXTERNAL is reserved for a future Bologna/university integration. */
  source: 'MANUAL' | 'EXTERNAL';
  externalRef?: string;
  /** Bologna definition version the outcome text was copied from (EXTERNAL only). */
  definitionVersion?: number;
}

export interface IOpenQuestion {
  question: number;
  maxScore: number;
  /** Phase 4: question text and a teacher-approved rubric (needed for AI score suggestions). */
  text?: string;
  rubric?: string;
  rubricApproved?: boolean;
}

/** Phase 4: approved question content (canonical numbering), e.g. from the question document. */
export interface IExamQuestion {
  question: number;
  text: string;
  format: 'COKTAN_SECMELI' | 'ACIK_UCLU';
  options: { label: string; text: string }[];
}

export interface IOutcomeAllocation {
  question: number;
  outcome: string;
  relation: 'BIRINCIL' | 'IKINCIL';
  weight: number;
}

export interface IExam {
  course: Types.ObjectId;
  academicYear: string;
  term: Types.ObjectId | null;
  /** Assessment component (Ara Sınav, Ödev …). */
  examType: ExamType;
  /** 1 for single components; 1..n for repeatable ones (Ödev 1, Ödev 2). */
  sequence: number;
  title?: string;
  /** Assessment format (Çoktan Seçmeli, Açık Uçlu, Karma). */
  evaluationType: EvaluationType;
  status: ExamStatus;
  /** Number of wizard steps completed (0..steps). */
  completedStep: number;
  maxScore: number | null;
  /** Multiple-choice questions (for MIXED: the MC part; open questions are numbered after them). */
  questionCount: number | null;
  /** MIXED only: maximum score of the multiple-choice part. */
  mcMaxScore: number | null;
  bookletCount: number;
  distributeEvenly: boolean;
  allowMultipleAnswers: boolean;
  booklets: IBooklet[];
  /** Cancelled questions in canonical numbering (booklet A order). */
  cancelledQuestions: number[];
  cancelPolicy: CancelPolicy;
  canonicalMap: ICanonicalMapping[];
  opticalTemplate: IExamOpticalTemplate | null;
  answerKeyCandidates: IAnswerKeyCandidate[];
  /** TXT_FILE today; AI_SCAN is reserved for "AI ile Optik Tara" (Phase 4). */
  opticalSource: 'TXT_FILE' | 'AI_SCAN' | null;
  opticalRecords: IOpticalRecord[];
  openQuestions: IOpenQuestion[];
  files: {
    optical?: IUploadedFile;
    classList?: IUploadedFile;
    projectScores?: IUploadedFile;
    question?: IStoredFile;
  };
  studentResults: IStudentResult[];
  learningOutcomes: ILearningOutcome[];
  /** Bologna definition version the learning outcomes were taken from, if any. */
  outcomeSource: { definition: Types.ObjectId; version: number } | null;
  /** How each question's points are shared between outcomes (shares of one question sum to 1; no double counting). */
  outcomeAllocations: IOutcomeAllocation[];
  /** Achievement threshold (%) for learning outcomes of this exam; null = institution default. */
  outcomeThreshold: number | null;
  questions: IExamQuestion[];
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  completedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type ExamDocument = HydratedDocument<IExam>;

const uploadedFileSchema = new Schema<IUploadedFile>(
  {
    originalName: { type: String, required: true, maxlength: 255 },
    size: { type: Number, required: true },
    sha256: { type: String, required: true },
    uploadedAt: { type: Date, required: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    recordCount: { type: Number, required: true },
    encoding: { type: String },
    warnings: { type: [String], default: [] },
  },
  { _id: false },
);

const opticalRecordSchema = new Schema<IOpticalRecord>({
  lineNumber: { type: Number, required: true },
  studentNumber: { type: String, default: '' },
  studentName: { type: String, default: '' },
  bookletType: { type: String, default: '' },
  examTypeCode: { type: String, default: '' },
  answers: { type: [String], default: [] },
});

const answerKeyItemSchema = new Schema<IAnswerKeyItem>(
  {
    question: { type: Number, required: true, min: 1 },
    accepted: { type: [String], default: [] },
    points: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const bookletSchema = new Schema<IBooklet>(
  {
    code: { type: String, required: true, match: /^[A-Z]$/ },
    answerKey: { type: [answerKeyItemSchema], default: [] },
  },
  { _id: false },
);

const questionResultSchema = new Schema<IQuestionResult>(
  {
    question: { type: Number, required: true },
    answer: { type: String, default: '' },
    status: { type: String, enum: QUESTION_STATUSES, required: true },
    earned: { type: Number, required: true },
    source: { type: String, enum: ['AUTO', 'MANUAL'], default: 'AUTO' },
  },
  { _id: false },
);

const historySchema = new Schema<IHistoryEntry>(
  {
    type: { type: String, enum: HISTORY_TYPES, required: true },
    field: { type: String, required: true },
    oldValue: { type: Schema.Types.Mixed, default: null },
    newValue: { type: Schema.Types.Mixed, default: null },
    reason: { type: String, required: true, maxlength: 300 },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    changedByName: { type: String },
    changedAt: { type: Date, required: true },
  },
  { _id: false },
);

const studentResultSchema = new Schema<IStudentResult>({
  studentNumber: { type: String, required: true },
  fullName: { type: String, required: true },
  opticalRecordId: { type: Schema.Types.ObjectId, default: null },
  matchMethod: { type: String, enum: ['AUTO', 'MANUAL', 'SUGGESTION_CONFIRMED', null], default: null },
  bookletOverride: { type: String, default: null },
  dismissedSuggestions: { type: [Schema.Types.ObjectId], default: [] },
  attended: { type: Boolean, default: false },
  bookletType: { type: String, default: null },
  questionResults: { type: [questionResultSchema], default: [] },
  correctCount: { type: Number, default: 0 },
  wrongCount: { type: Number, default: 0 },
  blankCount: { type: Number, default: 0 },
  invalidCount: { type: Number, default: 0 },
  rawScore: { type: Number, default: null },
  bonus: { type: Number, default: 0 },
  projectScore: { type: Number, default: null },
  manualScore: { type: Number, default: null },
  finalScore: { type: Number, default: null },
  history: { type: [historySchema], default: [] },
});

const learningOutcomeSchema = new Schema<ILearningOutcome>({
  code: { type: String, required: true, trim: true, maxlength: 20 },
  description: { type: String, required: true, trim: true, maxlength: 500 },
  questions: { type: [Number], default: [] },
  source: { type: String, enum: ['MANUAL', 'EXTERNAL'], default: 'MANUAL' },
  externalRef: { type: String },
  definitionVersion: { type: Number },
});

const storedFileSchema = new Schema<IStoredFile>(
  {
    originalName: { type: String, required: true, maxlength: 255 },
    storedName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    sha256: { type: String, required: true },
    uploadedAt: { type: Date, required: true },
    uploadedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { _id: false },
);

const fieldRangeSchema = new Schema({ startIndex: Number, endIndex: Number }, { _id: false });

const examSchema = new Schema<IExam>(
  {
    course: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    academicYear: {
      type: String,
      required: true,
      validate: { validator: isValidAcademicYear, message: 'Akademik yıl 2026-2027 biçiminde olmalıdır.' },
    },
    term: { type: Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
    examType: { type: String, enum: ALL_EXAM_TYPES, required: true },
    sequence: { type: Number, default: 1, min: 1, max: 50 },
    title: { type: String, trim: true, maxlength: 100 },
    evaluationType: { type: String, enum: ALL_EVALUATION_TYPES, required: true },
    status: { type: String, enum: Object.values(EXAM_STATUS), default: EXAM_STATUS.IN_PROGRESS },
    completedStep: { type: Number, default: 0, min: 0 },
    maxScore: { type: Number, default: null, min: 1, max: 1000 },
    questionCount: { type: Number, default: null, min: 1 },
    mcMaxScore: { type: Number, default: null, min: 0, max: 1000 },
    bookletCount: { type: Number, default: 1, min: 1 },
    distributeEvenly: { type: Boolean, default: true },
    allowMultipleAnswers: { type: Boolean, default: false },
    booklets: { type: [bookletSchema], default: [] },
    cancelledQuestions: { type: [Number], default: [] },
    cancelPolicy: { type: String, enum: Object.values(CANCEL_POLICIES), default: CANCEL_POLICIES.TAM_PUAN },
    canonicalMap: {
      type: [new Schema<ICanonicalMapping>({ booklet: { type: String, match: /^[A-Z]$/ }, positions: [Number] }, { _id: false })],
      default: [],
    },
    opticalTemplate: {
      type: new Schema<IExamOpticalTemplate>(
        {
          template: { type: Schema.Types.ObjectId, ref: 'OpticalTemplate', default: null },
          name: { type: String, required: true },
          version: { type: Number, required: true },
          layout: {
            encoding: String,
            fields: {
              studentNumber: fieldRangeSchema,
              studentName: { type: fieldRangeSchema, default: null },
              bookletType: { type: fieldRangeSchema, default: null },
              examType: { type: fieldRangeSchema, default: null },
              answers: fieldRangeSchema,
            },
          },
        },
        { _id: false },
      ),
      default: null,
    },
    answerKeyCandidates: {
      type: [
        new Schema<IAnswerKeyCandidate>(
          { lineNumber: Number, studentNumber: String, bookletType: String, answers: [String] },
          { _id: false },
        ),
      ],
      default: [],
    },
    opticalSource: { type: String, enum: ['TXT_FILE', 'AI_SCAN', null], default: null },
    opticalRecords: { type: [opticalRecordSchema], default: [] },
    openQuestions: {
      type: [
        new Schema<IOpenQuestion>(
          { question: Number, maxScore: Number, text: { type: String, maxlength: 20000 }, rubric: { type: String, maxlength: 20000 }, rubricApproved: { type: Boolean, default: false } },
          { _id: false },
        ),
      ],
      default: [],
    },
    questions: {
      type: [
        new Schema<IExamQuestion>(
          { question: Number, text: { type: String, maxlength: 20000 }, format: { type: String, enum: ['COKTAN_SECMELI', 'ACIK_UCLU'] }, options: { type: Schema.Types.Mixed, default: [] } },
          { _id: false },
        ),
      ],
      default: [],
    },
    outcomeAllocations: {
      type: [
        new Schema<IOutcomeAllocation>(
          { question: Number, outcome: String, relation: { type: String, enum: ['BIRINCIL', 'IKINCIL'], default: 'BIRINCIL' }, weight: Number },
          { _id: false },
        ),
      ],
      default: [],
    },
    outcomeThreshold: { type: Number, default: null, min: 0, max: 100 },
    files: {
      optical: { type: uploadedFileSchema },
      classList: { type: uploadedFileSchema },
      projectScores: { type: uploadedFileSchema },
      question: { type: storedFileSchema },
    },
    studentResults: { type: [studentResultSchema], default: [] },
    learningOutcomes: { type: [learningOutcomeSchema], default: [] },
    outcomeSource: {
      type: new Schema({ definition: { type: Schema.Types.ObjectId, ref: 'CourseDefinition' }, version: Number }, { _id: false }),
      default: null,
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    completedAt: { type: Date },
  },
  // optimisticConcurrency: a save based on a stale copy (e.g. a second browser tab) fails instead of overwriting.
  { timestamps: true, optimisticConcurrency: true, toJSON: { versionKey: false } },
);

// One exam per component and sequence (Ara Sınav once; Ödev 1, Ödev 2 …). Migration 001 drops the Phase 2 index.
examSchema.index({ course: 1, examType: 1, sequence: 1 }, { unique: true });
examSchema.index({ academicYear: 1, status: 1 });
examSchema.index({ createdBy: 1 });

// An optical record may be assigned to at most one student.
examSchema.pre('validate', function (next) {
  const seen = new Set<string>();
  for (const s of this.studentResults) {
    if (!s.opticalRecordId) continue;
    const id = s.opticalRecordId.toString();
    if (seen.has(id)) {
      return next(AppError.conflict('Bir optik kayıt birden fazla öğrenciye atanamaz.'));
    }
    seen.add(id);
  }
  next();
});

export const Exam: Model<IExam> = model<IExam>('Exam', examSchema);
