import type { CancelPolicy, CourseAccessInfo, EvaluationType, ExamStatus, ExamType, FieldRange, TermRef } from './index';

export interface UploadedFile {
  originalName: string;
  size: number;
  sha256: string;
  uploadedAt: string;
  uploadedBy: string;
  recordCount: number;
  encoding?: string;
  warnings: string[];
}

export interface OpticalRecord {
  _id: string;
  lineNumber: number;
  studentNumber: string;
  studentName: string;
  bookletType: string;
  examTypeCode: string;
  answers: string[];
}

export interface AnswerKeyItem {
  question: number;
  accepted: string[];
  points: number;
}

export interface Booklet {
  code: string;
  answerKey: AnswerKeyItem[];
}

export type QuestionStatus = 'CORRECT' | 'WRONG' | 'BLANK' | 'INVALID' | 'SCORED' | 'CANCELLED';

export interface QuestionResult {
  question: number;
  answer: string;
  status: QuestionStatus;
  earned: number;
  source: 'AUTO' | 'MANUAL';
}

export type HistoryType = 'MANUAL_SCORE' | 'MANUAL_SCORE_CLEARED' | 'BONUS' | 'PROJECT_SCORE' | 'MATCH' | 'REGRADE';

export interface HistoryEntry {
  type: HistoryType;
  field: string;
  oldValue: number | string | null;
  newValue: number | string | null;
  reason: string;
  changedBy: string;
  /** Display name of the person (stable ID is changedBy). */
  changedByName?: string;
  changedAt: string;
}

export type MatchMethod = 'AUTO' | 'MANUAL' | 'SUGGESTION_CONFIRMED';

export interface StudentResult {
  _id: string;
  studentNumber: string;
  fullName: string;
  opticalRecordId: string | null;
  matchMethod: MatchMethod | null;
  bookletOverride: string | null;
  attended: boolean;
  bookletType: string | null;
  questionResults: QuestionResult[];
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  invalidCount: number;
  rawScore: number | null;
  bonus: number;
  projectScore: number | null;
  manualScore: number | null;
  finalScore: number | null;
  history: HistoryEntry[];
}

export interface LearningOutcome {
  _id: string;
  code: string;
  description: string;
  questions: number[];
  source: 'MANUAL' | 'EXTERNAL';
  externalRef?: string;
  definitionVersion?: number;
}

export interface OpenQuestion {
  question: number;
  maxScore: number;
  text?: string;
  rubric?: string;
  rubricApproved?: boolean;
}

export interface AnswerKeyCandidate {
  lineNumber: number;
  studentNumber: string;
  bookletType: string;
  answers: string[];
}

export interface CanonicalMapping {
  booklet: string;
  positions: number[];
}

export interface Exam {
  _id: string;
  course: { _id: string; courseCode: string; courseName: string; academicYear: string; term: string | TermRef | null; courseDefinition: string | null };
  academicYear: string;
  examType: ExamType;
  sequence: number;
  title?: string;
  label: string;
  evaluationType: EvaluationType;
  access?: CourseAccessInfo;
  status: ExamStatus;
  completedStep: number;
  steps: string[];
  maxScore: number | null;
  questionCount: number | null;
  totalQuestionCount: number;
  mcMaxScore: number | null;
  detectedQuestionCount: number | null;
  cancelledQuestions: number[];
  cancelPolicy: CancelPolicy;
  canonicalMap: CanonicalMapping[];
  missingBookletMappings: string[];
  answerKeyCandidates: AnswerKeyCandidate[];
  opticalTemplate: { template: string | null; name: string; version: number; layout: { encoding: string; fields: Record<string, FieldRange | null> } } | null;
  outcomeSource: { definition: string; version: number } | null;
  bookletCount: number;
  distributeEvenly: boolean;
  allowMultipleAnswers: boolean;
  booklets: Booklet[];
  opticalSource: 'TXT_FILE' | 'AI_SCAN' | null;
  opticalRecords: OpticalRecord[];
  openQuestions: OpenQuestion[];
  files: {
    optical?: UploadedFile;
    classList?: UploadedFile;
    projectScores?: UploadedFile;
    question?: { originalName: string; mimeType: string; size: number; sha256: string; uploadedAt: string };
  };
  studentResults: StudentResult[];
  learningOutcomes: LearningOutcome[];
  /** Phase 4: approved question content and outcome shares. */
  questions?: { question: number; text: string; format: 'COKTAN_SECMELI' | 'ACIK_UCLU'; options: { label: string; text: string }[] }[];
  outcomeAllocations?: { question: number; outcome: string; relation: 'BIRINCIL' | 'IKINCIL'; weight: number }[];
  outcomeThreshold?: number | null;
  answerOptions: string[];
  updatedAt: string;
  completedAt?: string;
}

export type CandidateReason = 'EXACT' | 'LEADING_ZEROS' | 'NUMBER_TYPO' | 'NAME';
export type StudentMatchStatus = 'MATCHED' | 'UNMATCHED' | 'CONFLICT' | 'NEEDS_REVIEW';

export interface MatchCandidate {
  opticalRecordId: string;
  lineNumber: number;
  studentNumber: string;
  studentName: string;
  bookletType: string;
  reason: CandidateReason;
  similarity: number;
}

export interface StudentMatchView {
  studentId: string;
  studentNumber: string;
  fullName: string;
  status: StudentMatchStatus;
  reviewReason?: 'SUGGESTION' | 'BOOKLET';
  matchMethod: MatchMethod | null;
  record: MatchCandidate | null;
  bookletType: string | null;
  bookletOverride: string | null;
  candidates: MatchCandidate[];
}

export interface RecordView extends MatchCandidate {
  issue: 'DUPLICATE_NUMBER' | 'NOT_IN_CLASS_LIST' | 'CANDIDATE' | 'DISMISSED';
}

export interface MatchingView {
  students: StudentMatchView[];
  unassignedRecords: RecordView[];
  bookletCodes: string[];
  summary: {
    total: number;
    matched: number;
    unmatched: number;
    conflicts: number;
    needsReview: number;
    unassignedRecords: number;
    canComplete: boolean;
  };
}

export interface ExamAnalysis {
  studentCount: number;
  attendedCount: number;
  absentCount: number;
  maxScore: number | null;
  average: number;
  median: number;
  highest: number | null;
  lowest: number | null;
  standardDeviation: number;
  aboveHalfCount: number;
  distribution: { range: string; count: number }[];
  learningOutcomeCount: number;
  questionCount: number | null;
  cancelledQuestions: number[];
}
