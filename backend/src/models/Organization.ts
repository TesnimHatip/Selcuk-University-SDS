import { Schema, model, type HydratedDocument, type Model, type Types } from 'mongoose';
import {
  TERM_SEASONS,
  TERM_STATUS,
  isValidAcademicYear,
  termOrder,
  type TermSeason,
  type TermStatus,
} from '../utils/constants';

/**
 * University organisation: Faculty -> Department, department heads, and the
 * academic calendar (AcademicYear -> AcademicTerm). Built for several
 * faculties although the first installation is Teknoloji Fakültesi.
 */

// ------------------------------------------------------------------ faculty

export interface IFaculty {
  code: string;
  name: string;
  isActive: boolean;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
export type FacultyDocument = HydratedDocument<IFaculty>;

const facultySchema = new Schema<IFaculty>(
  {
    code: { type: String, required: [true, 'Fakülte kodu zorunludur.'], trim: true, uppercase: true, maxlength: 10, unique: true },
    name: { type: String, required: [true, 'Fakülte adı zorunludur.'], trim: true, maxlength: 150 },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
export const Faculty: Model<IFaculty> = model<IFaculty>('Faculty', facultySchema);

// ------------------------------------------------------------------ department

export interface IDepartment {
  faculty: Types.ObjectId;
  code: string;
  name: string;
  isActive: boolean;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
export type DepartmentDocument = HydratedDocument<IDepartment>;

const departmentSchema = new Schema<IDepartment>(
  {
    faculty: { type: Schema.Types.ObjectId, ref: 'Faculty', required: [true, 'Fakülte zorunludur.'] },
    code: { type: String, required: [true, 'Bölüm kodu zorunludur.'], trim: true, uppercase: true, maxlength: 10 },
    name: { type: String, required: [true, 'Bölüm adı zorunludur.'], trim: true, maxlength: 150 },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
departmentSchema.index({ faculty: 1, code: 1 }, { unique: true });
export const Department: Model<IDepartment> = model<IDepartment>('Department', departmentSchema);

// ------------------------------------------------------------------ department head

export interface IDepartmentHeadAssignment {
  department: Types.ObjectId;
  user: Types.ObjectId;
  status: 'AKTIF' | 'SONA_ERDI';
  assignedBy: Types.ObjectId;
  assignedAt: Date;
  endedBy?: Types.ObjectId;
  endedAt?: Date;
  note?: string;
}

const headSchema = new Schema<IDepartmentHeadAssignment>(
  {
    department: { type: Schema.Types.ObjectId, ref: 'Department', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['AKTIF', 'SONA_ERDI'], default: 'AKTIF' },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignedAt: { type: Date, required: true },
    endedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    endedAt: { type: Date },
    note: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
// One active head per department; history is kept as ended assignments.
headSchema.index({ department: 1 }, { unique: true, partialFilterExpression: { status: 'AKTIF' } });
headSchema.index({ user: 1, status: 1 });
export const DepartmentHeadAssignment: Model<IDepartmentHeadAssignment> = model<IDepartmentHeadAssignment>(
  'DepartmentHeadAssignment',
  headSchema,
);

// ------------------------------------------------------------------ academic year / term

export interface IAcademicYear {
  code: string;
  startYear: number;
  createdBy?: Types.ObjectId;
  createdAt: Date;
}

const academicYearSchema = new Schema<IAcademicYear>(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      validate: { validator: isValidAcademicYear, message: 'Akademik yıl 2026-2027 biçiminde olmalıdır.' },
    },
    startYear: { type: Number, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);
export const AcademicYear: Model<IAcademicYear> = model<IAcademicYear>('AcademicYear', academicYearSchema);

export interface ITermStatusChange {
  from: TermStatus | null;
  to: TermStatus;
  changedBy: Types.ObjectId;
  changedAt: Date;
  note?: string;
}

export interface IAcademicTerm {
  academicYear: string;
  season: TermSeason;
  status: TermStatus;
  /** Sort key, see termOrder(). */
  order: number;
  startDate?: Date;
  endDate?: Date;
  statusHistory: ITermStatusChange[];
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
export type AcademicTermDocument = HydratedDocument<IAcademicTerm>;

const academicTermSchema = new Schema<IAcademicTerm>(
  {
    academicYear: {
      type: String,
      required: true,
      validate: { validator: isValidAcademicYear, message: 'Akademik yıl 2026-2027 biçiminde olmalıdır.' },
    },
    season: { type: String, enum: Object.values(TERM_SEASONS), required: true },
    status: { type: String, enum: Object.values(TERM_STATUS), default: TERM_STATUS.TASLAK },
    order: { type: Number, required: true },
    startDate: { type: Date },
    endDate: { type: Date },
    statusHistory: {
      type: [
        new Schema<ITermStatusChange>(
          {
            from: { type: String, default: null },
            to: { type: String, required: true },
            changedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
            changedAt: { type: Date, required: true },
            note: { type: String, maxlength: 300 },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, optimisticConcurrency: true, toJSON: { versionKey: false } },
);
academicTermSchema.index({ academicYear: 1, season: 1 }, { unique: true });
academicTermSchema.index({ order: -1 });
academicTermSchema.pre('validate', function (next) {
  if (this.academicYear && this.season) this.order = termOrder(this.academicYear, this.season);
  next();
});
export const AcademicTerm: Model<IAcademicTerm> = model<IAcademicTerm>('AcademicTerm', academicTermSchema);

export const termLabel = (t: Pick<IAcademicTerm, 'academicYear' | 'season'>) =>
  `${t.academicYear} ${t.season === 'GUZ' ? 'Güz' : 'Bahar'}`;
