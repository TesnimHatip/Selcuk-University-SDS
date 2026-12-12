import { Schema, model, type Model, type Types } from 'mongoose';
import type { IBooklet, ICanonicalMapping } from './Exam';
import { CANCEL_POLICIES, type CancelPolicy } from '../utils/constants';

// ------------------------------------------------------------------ error log (E1)

/**
 * Server-side error and security events for Dekanlık ("Hata Kayıtları").
 * Request bodies, query strings and tokens are never stored, so the log holds
 * no student data or secrets; stack traces are kept only for server errors.
 */
export interface IErrorLog {
  level: 'HATA' | 'GUVENLIK';
  statusCode: number;
  code?: string;
  message: string;
  method: string;
  path: string;
  user?: Types.ObjectId | null;
  stack?: string;
  resolved: boolean;
  resolvedBy?: Types.ObjectId;
  resolvedAt?: Date;
  note?: string;
  createdAt: Date;
}

const errorLogSchema = new Schema<IErrorLog>(
  {
    level: { type: String, enum: ['HATA', 'GUVENLIK'], required: true },
    statusCode: { type: Number, required: true },
    code: { type: String, maxlength: 60 },
    message: { type: String, required: true, maxlength: 1000 },
    method: { type: String, required: true, maxlength: 10 },
    path: { type: String, required: true, maxlength: 300 },
    user: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    stack: { type: String, maxlength: 4000 },
    resolved: { type: Boolean, default: false },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    resolvedAt: { type: Date },
    note: { type: String, maxlength: 300 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, toJSON: { versionKey: false } },
);
errorLogSchema.index({ createdAt: -1 });
errorLogSchema.index({ level: 1, resolved: 1, createdAt: -1 });
// Retention: 365 days.
errorLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 365 * 24 * 3600, name: 'retention_365d' });
export const ErrorLog: Model<IErrorLog> = model<IErrorLog>('ErrorLog', errorLogSchema);

// ------------------------------------------------------------------ answer-key versions (E3)

export type AnswerKeySource = 'MANUEL' | 'OPTIK_ADAY' | 'BELGE_ONAYLI' | 'AI_ONAYLI' | 'GERI_ALMA' | 'KITAPCIK_ESLEME';

/** Complete, immutable snapshot of an exam's answer key after every definitive save. */
export interface IAnswerKeyVersion {
  exam: Types.ObjectId;
  course: Types.ObjectId;
  version: number;
  questionCount: number;
  bookletCount: number;
  maxScore: number | null;
  mcMaxScore: number | null;
  distributeEvenly: boolean;
  allowMultipleAnswers: boolean;
  booklets: IBooklet[];
  cancelledQuestions: number[];
  cancelPolicy: CancelPolicy;
  canonicalMap: ICanonicalMapping[];
  source: AnswerKeySource;
  /** Description of the source (e.g. optical line, AI extraction id). */
  sourceDetail?: string;
  reason?: string;
  createdBy: Types.ObjectId;
  createdByName: string;
  createdAt: Date;
}

const answerKeyVersionSchema = new Schema<IAnswerKeyVersion>(
  {
    exam: { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    course: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    version: { type: Number, required: true },
    questionCount: { type: Number, required: true },
    bookletCount: { type: Number, required: true },
    maxScore: { type: Number, default: null },
    mcMaxScore: { type: Number, default: null },
    distributeEvenly: { type: Boolean, default: true },
    allowMultipleAnswers: { type: Boolean, default: false },
    booklets: { type: Schema.Types.Mixed, required: true },
    cancelledQuestions: { type: [Number], default: [] },
    cancelPolicy: { type: String, enum: Object.values(CANCEL_POLICIES), default: 'TAM_PUAN' },
    canonicalMap: { type: Schema.Types.Mixed, default: [] },
    source: { type: String, enum: ['MANUEL', 'OPTIK_ADAY', 'BELGE_ONAYLI', 'AI_ONAYLI', 'GERI_ALMA', 'KITAPCIK_ESLEME'], required: true },
    sourceDetail: { type: String, maxlength: 300 },
    reason: { type: String, maxlength: 300 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdByName: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, toJSON: { versionKey: false } },
);
answerKeyVersionSchema.index({ exam: 1, version: -1 }, { unique: true });
export const AnswerKeyVersion: Model<IAnswerKeyVersion> = model<IAnswerKeyVersion>('AnswerKeyVersion', answerKeyVersionSchema);
