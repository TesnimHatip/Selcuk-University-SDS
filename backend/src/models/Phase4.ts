import { Schema, model, type HydratedDocument, type Model, type Types } from 'mongoose';

/**
 * Phase 4: AI requests and reviews, question documents, optical image reading,
 * outcome mapping revisions, evaluations, report archive, continuous
 * improvement (MÜDEK) and the question bank.
 */

// ------------------------------------------------------------------ AI request log

export type AiTask = 'CEVAP_ANAHTARI' | 'OC_ESLESTIRME' | 'DEGERLENDIRME' | 'PUAN_ONERISI';
export type ReviewStatus = 'BEKLIYOR' | 'ONAYLANDI' | 'DUZENLENDI' | 'REDDEDILDI' | 'KENDI_DEGERLENDIRMESI';

/** Every AI call: provider, model actually served, timing, status. No prompt text with personal data is stored. */
export interface IAiRequest {
  task: AiTask;
  provider: string;
  requestedModel: string;
  servedModel?: string;
  /** Whether provider-side model fallback was allowed for this call. */
  fallbackEnabled?: boolean;
  /** True when the call went to a configured test fixture instead of the provider (automated tests only). */
  testFixture: boolean;
  status: 'BASARILI' | 'HATA' | 'REDDEDILDI_MODEL';
  error?: string;
  inputSummary: string;
  startedAt: Date;
  finishedAt?: Date;
  inputTokens?: number;
  outputTokens?: number;
  actor: Types.ObjectId;
  course?: Types.ObjectId | null;
  exam?: Types.ObjectId | null;
}
const aiRequestSchema = new Schema<IAiRequest>(
  {
    task: { type: String, required: true },
    provider: { type: String, required: true },
    requestedModel: { type: String, required: true },
    servedModel: { type: String },
    fallbackEnabled: { type: Boolean, default: false },
    testFixture: { type: Boolean, default: false },
    status: { type: String, enum: ['BASARILI', 'HATA', 'REDDEDILDI_MODEL'], required: true },
    error: { type: String, maxlength: 1000 },
    inputSummary: { type: String, maxlength: 1000 },
    startedAt: { type: Date, required: true },
    finishedAt: { type: Date },
    inputTokens: { type: Number },
    outputTokens: { type: Number },
    actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    course: { type: Schema.Types.ObjectId, ref: 'Course', default: null },
    exam: { type: Schema.Types.ObjectId, ref: 'Exam', default: null },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
aiRequestSchema.index({ exam: 1, createdAt: -1 });
export const AiRequest: Model<IAiRequest> = model<IAiRequest>('AiRequest', aiRequestSchema);

const decisionSchema = new Schema(
  { action: String, by: { type: Schema.Types.ObjectId, ref: 'User' }, byName: String, at: Date, note: String },
  { _id: false },
);
export interface IDecision {
  action: string;
  by: Types.ObjectId;
  byName: string;
  at: Date;
  note?: string;
}

// ------------------------------------------------------------------ question document extraction

/**
 * BELGE: written in words ("Cevap: B", answer-key section); BELGE_ISARET: marked option (bold, highlight…);
 * AI_BELGE: the AI says it is written/marked in the document; AI_ONERI: the AI solved the question (opt-in only).
 */
export type ItemSource = 'BELGE' | 'BELGE_ISARET' | 'AI_BELGE' | 'AI_ONERI' | 'OGRETIM_ELEMANI' | 'YOK';
export type ItemStatus = 'OKUNDU' | 'BELIRSIZ' | 'OKUNAMADI';

export interface IExtractedQuestion {
  question: number;
  text: string;
  format: 'COKTAN_SECMELI' | 'ACIK_UCLU';
  options: { label: string; text: string }[];
  answer: string[];
  answerSource: ItemSource;
  /** Formatting the marked answer was read from (BELGE_ISARET). */
  answerMark?: string;
  points: number | null;
  pointsSource: ItemSource;
  status: ItemStatus;
  notes: string[];
  contentFlags: string[];
}

export interface IQuestionExtraction {
  exam: Types.ObjectId;
  course: Types.ObjectId;
  fileName: string;
  sha256: string;
  textLayer: boolean;
  pageCount: number | null;
  method: 'METIN' | 'METIN_VE_AI' | 'AI_BELGE';
  aiRequest?: Types.ObjectId | null;
  provider?: string;
  model?: string;
  items: IExtractedQuestion[];
  warnings: string[];
  status: 'BEKLIYOR' | 'ONAYLANDI' | 'REDDEDILDI';
  approvedVersion?: number;
  decisions: IDecision[];
  /** Images extracted from the document (stored privately, served through the exam API). */
  assets: { id: string; mime: string; storedName: string; width: number | null; height: number | null; previewable: boolean; source: 'DOCX' | 'PDF'; page: number | null; originalType: string }[];
  /** Word equations: readable linear form, LaTeX and the original OMML source. */
  equations: { id: string; linear: string; latex: string; omml: string }[];
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
export type QuestionExtractionDocument = HydratedDocument<IQuestionExtraction>;
const questionExtractionSchema = new Schema<IQuestionExtraction>(
  {
    exam: { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    course: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    fileName: { type: String, required: true },
    sha256: { type: String, required: true },
    textLayer: { type: Boolean, default: false },
    pageCount: { type: Number, default: null },
    method: { type: String, enum: ['METIN', 'METIN_VE_AI', 'AI_BELGE'], required: true },
    aiRequest: { type: Schema.Types.ObjectId, ref: 'AiRequest', default: null },
    provider: { type: String },
    model: { type: String },
    items: { type: Schema.Types.Mixed, default: [] },
    warnings: { type: [String], default: [] },
    status: { type: String, enum: ['BEKLIYOR', 'ONAYLANDI', 'REDDEDILDI'], default: 'BEKLIYOR' },
    approvedVersion: { type: Number },
    decisions: { type: [decisionSchema], default: [] },
    assets: { type: Schema.Types.Mixed, default: [] },
    equations: { type: Schema.Types.Mixed, default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, optimisticConcurrency: true, toJSON: { versionKey: false } },
);
questionExtractionSchema.index({ exam: 1, createdAt: -1 });
export const QuestionExtraction: Model<IQuestionExtraction> = model<IQuestionExtraction>('QuestionExtraction', questionExtractionSchema);

// ------------------------------------------------------------------ optical image reading (OMR)

export type MarkFlag = 'OK' | 'BOS' | 'COKLU' | 'BELIRSIZ';
export interface IOmrScan {
  exam: Types.ObjectId;
  fileName: string;
  storedName: string;
  sha256: string;
  studentNumber: string | null;
  studentNumberStatus: 'OKUNDU' | 'BELIRSIZ';
  bookletType: string | null;
  bookletStatus: 'OKUNDU' | 'BELIRSIZ' | 'YOK';
  examCode?: string | null;
  examCodeStatus?: 'OKUNDU' | 'BELIRSIZ' | 'YOK';
  /** Optical template (and version) whose printed form was read; null = built-in SDS form. */
  form?: { template: Types.ObjectId | null; name: string; version: number } | null;
  /** Form layout used for reading (needed to draw results on this scan later). */
  layout?: unknown;
  answers: string[];
  flags: MarkFlag[];
  /** 0..1 — share of bubbles whose darkness was far from the decision threshold. */
  confidence: number;
  reviewed: boolean;
  reviewedBy?: Types.ObjectId;
  reviewedAt?: Date;
  corrections: { field: string; from: string; to: string; by: Types.ObjectId; at: Date }[];
  imported: boolean;
  createdBy: Types.ObjectId;
  createdAt: Date;
}
export type OmrScanDocument = HydratedDocument<IOmrScan>;
const omrScanSchema = new Schema<IOmrScan>(
  {
    exam: { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    fileName: { type: String, required: true },
    storedName: { type: String, required: true },
    sha256: { type: String, required: true },
    studentNumber: { type: String, default: null },
    studentNumberStatus: { type: String, enum: ['OKUNDU', 'BELIRSIZ'], required: true },
    bookletType: { type: String, default: null },
    bookletStatus: { type: String, enum: ['OKUNDU', 'BELIRSIZ', 'YOK'], required: true },
    examCode: { type: String, default: null },
    examCodeStatus: { type: String, enum: ['OKUNDU', 'BELIRSIZ', 'YOK'], default: 'YOK' },
    form: { type: Schema.Types.Mixed, default: null },
    layout: { type: Schema.Types.Mixed, default: null },
    answers: { type: [String], default: [] },
    flags: { type: [String], default: [] },
    confidence: { type: Number, default: 0 },
    reviewed: { type: Boolean, default: false },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
    corrections: { type: Schema.Types.Mixed, default: [] },
    imported: { type: Boolean, default: false },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
omrScanSchema.index({ exam: 1, createdAt: 1 });
export const OmrScan: Model<IOmrScan> = model<IOmrScan>('OmrScan', omrScanSchema);

// ------------------------------------------------------------------ learning outcome mapping

export interface IAllocation {
  question: number;
  outcome: string;
  relation: 'BIRINCIL' | 'IKINCIL';
  /** Share of the question's points counted for this outcome; shares of one question sum to 1. */
  weight: number;
}

export interface ILearningOutcomeRevision {
  exam: Types.ObjectId;
  version: number;
  outcomes: { code: string; description: string }[];
  allocations: IAllocation[];
  source: 'MANUEL' | 'AI_ONAYLI';
  suggestion?: Types.ObjectId | null;
  createdBy: Types.ObjectId;
  createdByName: string;
  createdAt: Date;
}
const lorSchema = new Schema<ILearningOutcomeRevision>(
  {
    exam: { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    version: { type: Number, required: true },
    outcomes: { type: Schema.Types.Mixed, default: [] },
    allocations: { type: Schema.Types.Mixed, default: [] },
    source: { type: String, enum: ['MANUEL', 'AI_ONAYLI'], default: 'MANUEL' },
    suggestion: { type: Schema.Types.ObjectId, ref: 'OutcomeMappingSuggestion', default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdByName: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, toJSON: { versionKey: false } },
);
lorSchema.index({ exam: 1, version: -1 }, { unique: true });
export const LearningOutcomeRevision: Model<ILearningOutcomeRevision> = model<ILearningOutcomeRevision>('LearningOutcomeRevision', lorSchema);

export interface IOutcomeMappingSuggestion {
  exam: Types.ObjectId;
  aiRequest: Types.ObjectId;
  provider: string;
  model: string;
  suggestions: { question: number; outcome: string; relation: 'BIRINCIL' | 'IKINCIL'; weight: number; justification: string; uncertain: boolean; valid: boolean; problem?: string }[];
  status: 'BEKLIYOR' | 'ONAYLANDI' | 'REDDEDILDI' | 'DUZENLENDI';
  decisions: IDecision[];
  createdBy: Types.ObjectId;
  createdAt: Date;
}
const omsSchema = new Schema<IOutcomeMappingSuggestion>(
  {
    exam: { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    aiRequest: { type: Schema.Types.ObjectId, ref: 'AiRequest', required: true },
    provider: { type: String, required: true },
    model: { type: String, required: true },
    suggestions: { type: Schema.Types.Mixed, default: [] },
    status: { type: String, enum: ['BEKLIYOR', 'ONAYLANDI', 'REDDEDILDI', 'DUZENLENDI'], default: 'BEKLIYOR' },
    decisions: { type: [decisionSchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
export const OutcomeMappingSuggestion: Model<IOutcomeMappingSuggestion> = model<IOutcomeMappingSuggestion>('OutcomeMappingSuggestion', omsSchema);

// ------------------------------------------------------------------ AI-supported evaluation

export const EVALUATION_SECTIONS = [
  'genelDegerlendirme',
  'basariDuzeyi',
  'gucluYonler',
  'gelistirilmesiGerekenler',
  'zorSorular',
  'ogrenmeCiktisiBulgulari',
  'iyilestirmeOnerileri',
] as const;
export type EvaluationSection = (typeof EVALUATION_SECTIONS)[number];

export interface IEvidenceClaim {
  metric: string;
  question?: number | null;
  outcome?: string | null;
  value: number;
}

export interface IEvaluationItem {
  section: EvaluationSection;
  text: string;
  claims: IEvidenceClaim[];
  /** Backend check: every number and claim matches verified statistics. */
  verified: boolean;
  problems: string[];
}

export interface IAiEvaluation {
  exam: Types.ObjectId;
  course: Types.ObjectId;
  aiRequest?: Types.ObjectId | null;
  provider?: string;
  model?: string;
  generatedAt?: Date;
  evidence: Record<string, unknown>;
  items: IEvaluationItem[];
  status: ReviewStatus;
  /** Final text approved/edited/written by the instructor, per section. */
  finalText: Partial<Record<EvaluationSection, string>>;
  decisions: IDecision[];
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
const aiEvaluationSchema = new Schema<IAiEvaluation>(
  {
    exam: { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    course: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    aiRequest: { type: Schema.Types.ObjectId, ref: 'AiRequest', default: null },
    provider: { type: String },
    model: { type: String },
    generatedAt: { type: Date },
    evidence: { type: Schema.Types.Mixed, default: {} },
    items: { type: Schema.Types.Mixed, default: [] },
    status: { type: String, enum: ['BEKLIYOR', 'ONAYLANDI', 'DUZENLENDI', 'REDDEDILDI', 'KENDI_DEGERLENDIRMESI'], default: 'BEKLIYOR' },
    finalText: { type: Schema.Types.Mixed, default: {} },
    decisions: { type: [decisionSchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
aiEvaluationSchema.index({ exam: 1, createdAt: -1 });
export const AiEvaluation: Model<IAiEvaluation> = model<IAiEvaluation>('AiEvaluation', aiEvaluationSchema);

// ------------------------------------------------------------------ open-ended answers and AI score suggestions

export interface IOpenAnswer {
  exam: Types.ObjectId;
  student: Types.ObjectId;
  question: number;
  text: string;
  updatedBy: Types.ObjectId;
}
const openAnswerSchema = new Schema<IOpenAnswer>(
  {
    exam: { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    student: { type: Schema.Types.ObjectId, required: true },
    question: { type: Number, required: true },
    text: { type: String, required: true, maxlength: 20000 },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
openAnswerSchema.index({ exam: 1, student: 1, question: 1 }, { unique: true });
export const OpenAnswer: Model<IOpenAnswer> = model<IOpenAnswer>('OpenAnswer', openAnswerSchema);

export interface IScoreSuggestion {
  exam: Types.ObjectId;
  student: Types.ObjectId;
  question: number;
  aiRequest: Types.ObjectId;
  provider: string;
  model: string;
  suggestedScore: number;
  maxScore: number;
  explanation: string;
  needsReview: boolean;
  status: 'BEKLIYOR' | 'ONAYLANDI' | 'DUZENLENDI' | 'REDDEDILDI';
  finalScore?: number | null;
  decisions: IDecision[];
  createdBy: Types.ObjectId;
  createdAt: Date;
}
const scoreSuggestionSchema = new Schema<IScoreSuggestion>(
  {
    exam: { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    student: { type: Schema.Types.ObjectId, required: true },
    question: { type: Number, required: true },
    aiRequest: { type: Schema.Types.ObjectId, ref: 'AiRequest', required: true },
    provider: { type: String, required: true },
    model: { type: String, required: true },
    suggestedScore: { type: Number, required: true },
    maxScore: { type: Number, required: true },
    explanation: { type: String, maxlength: 3000 },
    needsReview: { type: Boolean, default: true },
    status: { type: String, enum: ['BEKLIYOR', 'ONAYLANDI', 'DUZENLENDI', 'REDDEDILDI'], default: 'BEKLIYOR' },
    finalScore: { type: Number, default: null },
    decisions: { type: [decisionSchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
scoreSuggestionSchema.index({ exam: 1, student: 1, question: 1, createdAt: -1 });
export const ScoreSuggestion: Model<IScoreSuggestion> = model<IScoreSuggestion>('ScoreSuggestion', scoreSuggestionSchema);

// ------------------------------------------------------------------ report archive

export interface IReportArchive {
  type: string;
  title: string;
  scope: { exam?: Types.ObjectId; course?: Types.ObjectId; department?: Types.ObjectId; faculty?: Types.ObjectId; term?: Types.ObjectId };
  anonymized: boolean;
  /** The exact report model that was approved (values identical to the downloadable files). */
  model: Record<string, unknown>;
  approvedBy: Types.ObjectId;
  approvedByName: string;
  note?: string;
  createdAt: Date;
}
const reportArchiveSchema = new Schema<IReportArchive>(
  {
    type: { type: String, required: true },
    title: { type: String, required: true },
    scope: { type: Schema.Types.Mixed, default: {} },
    anonymized: { type: Boolean, default: false },
    model: { type: Schema.Types.Mixed, required: true },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    approvedByName: { type: String, required: true },
    note: { type: String, maxlength: 300 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, toJSON: { versionKey: false } },
);
reportArchiveSchema.index({ 'scope.course': 1, createdAt: -1 });
reportArchiveSchema.index({ 'scope.department': 1, createdAt: -1 });
export const ReportArchive: Model<IReportArchive> = model<IReportArchive>('ReportArchive', reportArchiveSchema);

// ------------------------------------------------------------------ continuous improvement (MÜDEK)

export type ActionStatus = 'PLANLANDI' | 'UYGULANIYOR' | 'TAMAMLANDI' | 'IPTAL';
export interface IImprovementAction {
  courseDefinition: Types.ObjectId | null;
  courseCode: string;
  department: Types.ObjectId | null;
  sourceOffering: Types.ObjectId | null;
  sourceTerm: Types.ObjectId | null;
  outcomeCode?: string;
  issue: string;
  evidence: { text: string; metric?: string; value?: number | null };
  plannedAction: string;
  responsible: string;
  targetTerm: Types.ObjectId | null;
  status: ActionStatus;
  followUp?: { result: string; previousValue?: number | null; currentValue?: number | null; comparable: boolean; note?: string; evaluatedAt: Date; evaluatedBy: Types.ObjectId };
  history: { status: ActionStatus; by: Types.ObjectId; byName: string; at: Date; note?: string }[];
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
export type ImprovementActionDocument = HydratedDocument<IImprovementAction>;
const improvementSchema = new Schema<IImprovementAction>(
  {
    courseDefinition: { type: Schema.Types.ObjectId, ref: 'CourseDefinition', default: null },
    courseCode: { type: String, required: true },
    department: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
    sourceOffering: { type: Schema.Types.ObjectId, ref: 'Course', default: null },
    sourceTerm: { type: Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
    outcomeCode: { type: String, maxlength: 20 },
    issue: { type: String, required: true, maxlength: 1000 },
    evidence: { type: Schema.Types.Mixed, default: {} },
    plannedAction: { type: String, required: true, maxlength: 2000 },
    responsible: { type: String, required: true, maxlength: 120 },
    targetTerm: { type: Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
    status: { type: String, enum: ['PLANLANDI', 'UYGULANIYOR', 'TAMAMLANDI', 'IPTAL'], default: 'PLANLANDI' },
    followUp: { type: Schema.Types.Mixed },
    history: { type: Schema.Types.Mixed, default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
improvementSchema.index({ courseDefinition: 1, createdAt: -1 });
improvementSchema.index({ department: 1, status: 1 });
export const ImprovementAction: Model<IImprovementAction> = model<IImprovementAction>('ImprovementAction', improvementSchema);

// ------------------------------------------------------------------ question bank

export interface IBankUsage {
  exam: Types.ObjectId;
  question: number;
  term: Types.ObjectId | null;
  courseCode: string;
  stats?: { n: number; correctPct: number | null; difficulty: number | null; discrimination: number | null; meanScorePct: number | null; computedAt: Date } | null;
}
export interface IQuestionBankItem {
  courseDefinition: Types.ObjectId | null;
  courseCode: string;
  department: Types.ObjectId | null;
  owner: Types.ObjectId;
  ownerName: string;
  visibility: 'KISISEL' | 'DERS' | 'BOLUM';
  type: 'COKTAN_SECMELI' | 'ACIK_UCLU';
  text: string;
  options: { label: string; text: string }[];
  answer: string[];
  points: number | null;
  outcomeCodes: string[];
  topic?: string;
  usages: IBankUsage[];
  createdAt: Date;
  updatedAt: Date;
}
export type QuestionBankItemDocument = HydratedDocument<IQuestionBankItem>;
const bankSchema = new Schema<IQuestionBankItem>(
  {
    courseDefinition: { type: Schema.Types.ObjectId, ref: 'CourseDefinition', default: null },
    courseCode: { type: String, required: true },
    department: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    ownerName: { type: String, required: true },
    visibility: { type: String, enum: ['KISISEL', 'DERS', 'BOLUM'], default: 'KISISEL' },
    type: { type: String, enum: ['COKTAN_SECMELI', 'ACIK_UCLU'], required: true },
    text: { type: String, required: true, maxlength: 20000 },
    options: { type: Schema.Types.Mixed, default: [] },
    answer: { type: [String], default: [] },
    points: { type: Number, default: null },
    outcomeCodes: { type: [String], default: [] },
    topic: { type: String, maxlength: 200 },
    usages: { type: Schema.Types.Mixed, default: [] },
  },
  { timestamps: true, optimisticConcurrency: true, toJSON: { versionKey: false } },
);
bankSchema.index({ courseDefinition: 1, visibility: 1 });
bankSchema.index({ owner: 1 });
export const QuestionBankItem: Model<IQuestionBankItem> = model<IQuestionBankItem>('QuestionBankItem', bankSchema);
