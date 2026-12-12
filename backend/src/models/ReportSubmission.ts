import { Schema, model, type HydratedDocument, type Model, type Types } from 'mongoose';

/**
 * "Bölüm Başkanlığına Gönder": the only way a course report leaves the course team.
 *
 *   TASLAK            prepared by the responsible instructor, visible to the course team only
 *   GONDERILDI        a frozen version is visible to the head of the course's department
 *   REVIZYON_ISTENDI  the head asked for a correction with a reason; the next send adds a version
 *
 * Every sent version keeps the complete report model, so later changes of grades or keys never
 * alter what was submitted, and the head can never read live exam data through a report.
 */
export type SubmissionStatus = 'TASLAK' | 'GONDERILDI' | 'REVIZYON_ISTENDI';
export const SUBMISSION_STATUS_LABELS: Record<SubmissionStatus, string> = { TASLAK: 'Taslak', GONDERILDI: 'Gönderildi', REVIZYON_ISTENDI: 'Revizyon istendi' };

export interface ISubmissionOptions {
  papers: { high: number; middle: number; low: number };
  /** False (default): students appear without name and number. */
  includeIdentities: boolean;
  note?: string;
}

/** Figures used in the department and faculty overviews; copied from the frozen report. */
export interface ISubmissionSummary {
  students: number;
  mean: number | null;
  passingRate: number | null;
  finalized: boolean;
  preliminary: boolean;
  outcomes: number;
  outcomesBelow: number;
  exams: number;
}

export interface ISubmittedVersion {
  version: number;
  model: Record<string, unknown>;
  summary: ISubmissionSummary;
  options: ISubmissionOptions;
  submittedBy: Types.ObjectId;
  submittedByName: string;
  submittedAt: Date;
  viewedAt?: Date | null;
}

export interface IReportSubmission {
  /** "TYPE:examOrCourseId" — one record per report, however often it is sent. */
  key: string;
  type: string;
  title: string;
  course: Types.ObjectId;
  exam: Types.ObjectId | null;
  examLabel: string | null;
  department: Types.ObjectId;
  term: Types.ObjectId | null;
  status: SubmissionStatus;
  draft: ISubmissionOptions;
  draftUpdatedAt: Date;
  draftUpdatedByName: string;
  currentVersion: number;
  versions: ISubmittedVersion[];
  revision: { version: number; reason: string; by: Types.ObjectId; byName: string; at: Date } | null;
  history: { status: SubmissionStatus; version: number; by: Types.ObjectId; byName: string; at: Date; note?: string }[];
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
export type ReportSubmissionDocument = HydratedDocument<IReportSubmission>;

const schema = new Schema<IReportSubmission>(
  {
    key: { type: String, required: true, unique: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    course: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    exam: { type: Schema.Types.ObjectId, ref: 'Exam', default: null },
    examLabel: { type: String, default: null },
    department: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    term: { type: Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
    status: { type: String, enum: ['TASLAK', 'GONDERILDI', 'REVIZYON_ISTENDI'], default: 'TASLAK' },
    draft: { type: Schema.Types.Mixed, required: true },
    draftUpdatedAt: { type: Date, required: true },
    draftUpdatedByName: { type: String, required: true },
    currentVersion: { type: Number, default: 0 },
    versions: { type: Schema.Types.Mixed, default: [] },
    revision: { type: Schema.Types.Mixed, default: null },
    history: { type: Schema.Types.Mixed, default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, optimisticConcurrency: true, minimize: false, toJSON: { versionKey: false } },
);
schema.index({ department: 1, status: 1, updatedAt: -1 });
schema.index({ course: 1, updatedAt: -1 });
export const ReportSubmission: Model<IReportSubmission> = model<IReportSubmission>('ReportSubmission', schema);
