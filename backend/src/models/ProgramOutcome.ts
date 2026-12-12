import { Schema, model, type Model, type Types } from 'mongoose';

/**
 * Program outcomes (Program Çıktıları, PÇ) — future-readiness required by the
 * specification (§5). Definitions are entered by the department head when the
 * official program outcomes are available; the system ships none.
 *
 * ProgramOutcomeSet: immutable, versioned list of PÇ for one department.
 * OutcomeContributionMap: immutable, versioned ÖÇ -> PÇ shares for one course
 * definition, bound to the exact Bologna ÖÇ version and PÇ set version used.
 */

export interface IProgramOutcomeSet {
  department: Types.ObjectId;
  version: number;
  /** Term from which this version applies (informational; null = from the beginning). */
  effectiveTerm: Types.ObjectId | null;
  outcomes: { code: string; description: string }[];
  note?: string;
  createdBy: Types.ObjectId;
  createdByName: string;
  createdAt: Date;
}
const setSchema = new Schema<IProgramOutcomeSet>(
  {
    department: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    version: { type: Number, required: true },
    effectiveTerm: { type: Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
    outcomes: { type: [new Schema({ code: { type: String, required: true, maxlength: 20 }, description: { type: String, required: true, maxlength: 1000 } }, { _id: false })], default: [] },
    note: { type: String, maxlength: 300 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdByName: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, toJSON: { versionKey: false } },
);
setSchema.index({ department: 1, version: -1 }, { unique: true });
export const ProgramOutcomeSet: Model<IProgramOutcomeSet> = model<IProgramOutcomeSet>('ProgramOutcomeSet', setSchema);

export interface IContributionRow {
  courseOutcome: string;
  programOutcome: string;
  /** Share of the course outcome's measured points attributed to this PÇ; shares of one ÖÇ sum to 1. */
  weight: number;
}
export interface IOutcomeContributionMap {
  department: Types.ObjectId;
  courseDefinition: Types.ObjectId;
  definitionVersion: number;
  programOutcomeSetVersion: number;
  version: number;
  rows: IContributionRow[];
  note?: string;
  createdBy: Types.ObjectId;
  createdByName: string;
  createdAt: Date;
}
const mapSchema = new Schema<IOutcomeContributionMap>(
  {
    department: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    courseDefinition: { type: Schema.Types.ObjectId, ref: 'CourseDefinition', required: true },
    definitionVersion: { type: Number, required: true },
    programOutcomeSetVersion: { type: Number, required: true },
    version: { type: Number, required: true },
    rows: { type: [new Schema({ courseOutcome: String, programOutcome: String, weight: Number }, { _id: false })], default: [] },
    note: { type: String, maxlength: 300 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdByName: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, toJSON: { versionKey: false } },
);
mapSchema.index({ courseDefinition: 1, version: -1 }, { unique: true });
export const OutcomeContributionMap: Model<IOutcomeContributionMap> = model<IOutcomeContributionMap>('OutcomeContributionMap', mapSchema);
