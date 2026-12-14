/** Phase 4 API types (mirror the backend responses). */

export interface AiStatus {
  available: boolean;
  provider: string | null;
  model: string | null;
  testFixture: boolean;
  externalProcessingAllowed: boolean;
  studentAnswerProcessingAllowed: boolean;
  apiKeyConfigured?: boolean;
  databaseBlocked?: boolean;
  reason?: string;
}

/** Result of "Bağlantıyı Doğrula" (no data is sent to the provider). */
export interface AiVerification {
  provider: string;
  model: string;
  displayName: string | null;
  inputTokenLimit: number | null;
  outputTokenLimit: number | null;
  testFixture: boolean;
  usable: boolean;
  reason: string | null;
  checkedAt: string;
  dataSent: false;
}

export interface Decision {
  action: string;
  byName: string;
  at: string;
  note?: string;
}

export type ItemSource = 'BELGE' | 'BELGE_ISARET' | 'AI_BELGE' | 'AI_ONERI' | 'OGRETIM_ELEMANI' | 'YOK';
export interface ExtractedQuestion {
  question: number;
  text: string;
  format: 'COKTAN_SECMELI' | 'ACIK_UCLU';
  options: { label: string; text: string }[];
  answer: string[];
  answerSource: ItemSource;
  points: number | null;
  pointsSource: ItemSource;
  status: 'OKUNDU' | 'BELIRSIZ' | 'OKUNAMADI';
  notes: string[];
  contentFlags: string[];
}
export interface QuestionExtraction {
  _id: string;
  fileName: string;
  textLayer: boolean;
  pageCount: number | null;
  method: 'METIN' | 'METIN_VE_AI' | 'AI_BELGE';
  provider?: string;
  model?: string;
  items: ExtractedQuestion[];
  warnings: string[];
  status: 'BEKLIYOR' | 'ONAYLANDI' | 'REDDEDILDI';
  approvedVersion?: number;
  decisions: Decision[];
  assets?: { id: string; mime: string; width: number | null; height: number | null; previewable: boolean; source: 'DOCX' | 'PDF'; page: number | null; originalType: string }[];
  equations?: { id: string; linear: string; latex: string; omml: string }[];
  createdAt: string;
}

export type MarkFlag = 'OK' | 'BOS' | 'COKLU' | 'BELIRSIZ';
export interface OmrScan {
  _id: string;
  fileName: string;
  studentNumber: string | null;
  studentNumberStatus: 'OKUNDU' | 'BELIRSIZ';
  bookletType: string | null;
  bookletStatus: 'OKUNDU' | 'BELIRSIZ' | 'YOK';
  examCode?: string | null;
  examCodeStatus?: 'OKUNDU' | 'BELIRSIZ' | 'YOK';
  form?: { name: string; version: number } | null;
  answers: string[];
  flags: MarkFlag[];
  confidence: number;
  reviewed: boolean;
  imported: boolean;
  corrections: { field: string; from: string; to: string; at: string }[];
  needsReview: boolean;
  duplicateNumber: boolean;
  createdAt: string;
}

/** Printed form "Optik Form Tarama" reads for an exam (template form or the built-in SDS form). */
export interface OmrFormInfo {
  name: string;
  version: number;
  source: 'SINAV' | 'VARSAYILAN' | 'SISTEM';
  studentNumberDigits: number;
  booklets: string[];
  examCodeDigits: number;
  nameBox: boolean;
  maxQuestions: number;
  options: string[];
}

export interface Allocation {
  question: number;
  outcome: string;
  relation: 'BIRINCIL' | 'IKINCIL';
  weight: number;
}
export interface OutcomeRevision {
  _id: string;
  version: number;
  source: 'MANUEL' | 'AI_ONAYLI';
  allocations: Allocation[];
  createdByName: string;
  createdAt: string;
}
export interface OutcomeSuggestion {
  _id: string;
  provider: string;
  model: string;
  suggestions: (Allocation & { justification: string; uncertain: boolean; valid: boolean; problem?: string })[];
  status: 'BEKLIYOR' | 'ONAYLANDI' | 'REDDEDILDI' | 'DUZENLENDI';
  decisions: Decision[];
  createdAt: string;
}

export interface QuestionStat {
  question: number;
  type: 'COKTAN_SECMELI' | 'ACIK_UCLU';
  cancelled: boolean;
  maxPoints: number | null;
  n: number;
  attended?: number;
  partial?: boolean;
  correctPct: number | null;
  wrongPct: number | null;
  blankPct: number | null;
  invalidPct: number | null;
  optionDistribution: Record<string, number> | null;
  optionNote?: string;
  correctAnswers: ({ booklet: string; position: number; accepted: string[] } | null)[] | null;
  avgEarned: number | null;
  difficulty: number | null;
  discrimination: number | null;
  discriminationNote?: string;
  scoreDistribution?: { range: string; count: number }[];
  missingScores?: number;
  outcomes: { outcome: string; weight: number; relation: 'BIRINCIL' | 'IKINCIL' }[];
}
export interface OutcomeStat {
  code: string;
  description: string;
  source: string;
  questionCount: number;
  questions: { question: number; relation: string; weight: number; maxPoints: number; allocatedMax: number }[];
  availableMax: number;
  avgEarned: number | null;
  achievementPct: number | null;
  students: number;
  attended?: number;
  partial?: boolean;
  coverageLabel?: string;
  studentsAboveThreshold: number;
  threshold: number;
  status: 'OLCULMEDI' | 'KISMI_ANALIZ' | 'YETERSIZ_VERI' | 'ULASILDI' | 'ULASILMADI';
  statusLabel: string;
}
export interface StudentStat {
  studentId: string;
  studentNumber: string;
  fullName: string;
  attended: boolean;
  attendanceLabel?: string;
  bookletType: string | null;
  rawScore: number | null;
  bonus: number;
  manualScore: number | null;
  finalScore: number | null;
  mappingMissing?: boolean;
  items: { question: number | null; position: number | null; answer: string | null; correct: string[] | null; status: string | null; earned: number | null; maxPoints: number | null }[];
  outcomes: { code: string; achievementPct: number | null }[];
}
export interface AdvancedAnalysis {
  classLevel: {
    enrolled: number;
    attended: number;
    graded: number;
    absent: number;
    participationRate: number | null;
    maxScore: number | null;
    mean: number;
    median: number;
    standardDeviation: number;
    min: number | null;
    max: number | null;
    distribution: { range: string; count: number }[];
    passingScore: number;
    passCount: number;
    passingRate: number | null;
    letterDistribution: { letter: string; count: number }[];
  };
  questions: QuestionStat[];
  outcomes: OutcomeStat[];
  allocationCheck: { mappedQuestionPoints: number; allocatedPoints: number };
  students: StudentStat[];
  representatives: { yuksek: string | null; orta: string | null; dusuk: string | null };
  mappingMissingBooklets: string[];
  coverage?: { attended: number; analyzed: number; excluded: number; excludedByBooklet: { booklet: string; count: number }[]; partial: boolean; label: string };
  thresholds: { outcomeThreshold: number; minStudentsForOutcome: number; minStudentsForDiscrimination: number };
  methods: Record<string, string>;
}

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
export interface AiEvaluation {
  _id: string;
  provider?: string;
  model?: string;
  generatedAt?: string;
  evidence: Record<string, unknown> & { testFixture?: boolean };
  items: { section: EvaluationSection; text: string; claims: { metric: string; question?: number | null; outcome?: string | null; value: number }[]; verified: boolean; problems: string[] }[];
  status: 'BEKLIYOR' | 'ONAYLANDI' | 'DUZENLENDI' | 'REDDEDILDI' | 'KENDI_DEGERLENDIRMESI';
  finalText: Partial<Record<EvaluationSection, string>>;
  decisions: Decision[];
  createdAt: string;
}

export interface OpenAnswer {
  _id: string;
  student: string;
  question: number;
  text: string;
}
export interface ScoreSuggestion {
  _id: string;
  student: string;
  question: number;
  provider: string;
  model: string;
  suggestedScore: number;
  maxScore: number;
  explanation: string;
  needsReview: boolean;
  status: 'BEKLIYOR' | 'ONAYLANDI' | 'DUZENLENDI' | 'REDDEDILDI';
  finalScore?: number | null;
  decisions: Decision[];
  createdAt: string;
}

export type ReportType = 'SINAV_DEGERLENDIRME' | 'SINAV_BASARI' | 'OGRENCI_PERFORMANS' | 'SORU_ANALIZ' | 'OGRENME_CIKTISI' | 'DONEM_DEGERLENDIRME' | 'IYILESTIRME' | 'BOLUM' | 'FAKULTE' | 'MUDEK';
export type ReportCell = string | number | null;
/** One marked optical sheet ("sınav kâğıdı"); `svg` is drawn by the backend. */
export interface PaperView {
  studentId: string;
  group: 'EN_IYI' | 'ORTA' | 'EN_ZAYIF' | 'SECILEN';
  studentNumber: string;
  fullName: string;
  booklet: string | null;
  score: number | null;
  maxScore: number | null;
  correct: number;
  wrong: number;
  blank: number;
  invalid: number;
  source: 'TARAMA' | 'YENIDEN_OLUSTURULDU';
  svg?: string;
}
export interface PaperCounts {
  high: number;
  middle: number;
  low: number;
}

export type SubmissionStatus = 'TASLAK' | 'GONDERILDI' | 'REVIZYON_ISTENDI';
export interface ReportSubmission {
  _id: string;
  type: ReportType;
  title: string;
  course: { _id: string; courseCode: string; courseName: string };
  exam: string | null;
  examLabel: string | null;
  department: string;
  term: { _id: string; academicYear: string; season: 'GUZ' | 'BAHAR' } | null;
  status: SubmissionStatus;
  statusLabel: string;
  currentVersion: number;
  revision: { version: number; reason: string; byName: string; at: string } | null;
  versions: { version: number; submittedByName: string; submittedAt: string; viewedAt: string | null; includeIdentities: boolean; note: string | null; summary: { students: number; mean: number | null; passingRate: number | null } }[];
  history: { status: SubmissionStatus; label: string; version: number; byName: string; at: string; note: string | null }[];
  draft?: { papers: PaperCounts; includeIdentities: boolean; note?: string };
  draftUpdatedAt?: string;
  viewer?: 'STAFF' | 'HEAD';
  updatedAt: string;
}
export interface SubmissionInput {
  type: ReportType;
  examId?: string;
  courseId?: string;
  papers?: PaperCounts;
  includeIdentities?: boolean;
  note?: string;
}

export interface MappingSuggestion {
  booklet: string;
  fileName: string;
  rows: { question: number; position: number | null; options: string | null; status: 'KESIN' | 'BENZER' | 'YOK'; note?: string }[];
  markedAnswers: { position: number; accepted: string[] }[];
  warnings: string[];
}
export interface GeneratedBooklets {
  seed: string;
  bookletCount: number;
  booklets: { code: string; positions: number[]; options: string[]; answers: string[][] }[];
  warnings: string[];
}

export interface ReportModel {
  type: ReportType;
  title: string;
  header: [string, string][];
  anonymized: boolean;
  generatedAt: string;
  sections: { heading: string; paragraphs?: string[]; kv?: [string, ReportCell][]; table?: { columns: string[]; rows: ReportCell[][] }; papers?: PaperView[] }[];
  notes: string[];
}
export interface ReportScope {
  examId?: string;
  courseId?: string;
  departmentId?: string;
  facultyId?: string;
  termId?: string;
  anonymize?: boolean;
  high?: number;
  middle?: number;
  low?: number;
}
export interface ArchivedReport {
  _id: string;
  type: ReportType;
  title: string;
  anonymized: boolean;
  approvedByName: string;
  note?: string;
  createdAt: string;
}

export type ActionStatus = 'PLANLANDI' | 'UYGULANIYOR' | 'TAMAMLANDI' | 'IPTAL';
export interface ImprovementAction {
  _id: string;
  courseCode: string;
  sourceOffering: string | null;
  sourceTerm: { academicYear: string; season: 'GUZ' | 'BAHAR' } | null;
  targetTerm: { _id: string; academicYear: string; season: 'GUZ' | 'BAHAR' } | null;
  outcomeCode?: string;
  issue: string;
  evidence: { text: string; metric?: string; value?: number | null };
  plannedAction: string;
  responsible: string;
  status: ActionStatus;
  followUp?: { result: string; previousValue?: number | null; currentValue?: number | null; comparable: boolean; note?: string; evaluatedAt: string };
  history: { status: ActionStatus; byName: string; at: string; note?: string }[];
  createdAt: string;
}

export interface BankItem {
  _id: string;
  courseCode: string;
  ownerName: string;
  visibility: 'KISISEL' | 'DERS' | 'BOLUM';
  type: 'COKTAN_SECMELI' | 'ACIK_UCLU';
  text: string;
  options: { label: string; text: string }[];
  answer: string[];
  points: number | null;
  outcomeCodes: string[];
  topic?: string;
  usages: { exam: string; question: number; courseCode: string; stats?: { n: number; correctPct: number | null; difficulty: number | null; discrimination: number | null; meanScorePct: number | null } | null }[];
  editable: boolean;
  summary: { usageCount: number; measured: number; students: number; correctPct: number | null; difficulty: number | null; discrimination: number | null; meanScorePct: number | null };
  updatedAt: string;
}

export interface ComparisonRow {
  courseId: string;
  term: string;
  termStatus: string | null;
  definitionVersion: number | null;
  finalized: boolean;
  preliminary?: boolean;
  policy: { components: { examType: string; weight: number }[]; passingScore: number; makeupReplacesFinal: boolean };
  students: number;
  mean: number | null;
  passingRate: number | null;
  examMeans: { exam: string; meanPct: number | null }[];
  outcomes: { code: string; description: string; achievementPct: number | null; exams: string[]; students: number }[];
  improvements: { id: string; outcomeCode?: string; issue: string; status: ActionStatus; followUp: ImprovementAction['followUp'] | null }[];
  notes: string[];
  outcomeComparability: { code: string; comparable: boolean; note?: string }[];
}

export interface ArchiveTerm {
  _id: string;
  label: string;
  status: string;
  offerings: number;
  finalized: number;
  reports: number;
}
