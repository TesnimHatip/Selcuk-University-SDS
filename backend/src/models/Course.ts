import { Schema, model, type HydratedDocument, type Model, type Types } from 'mongoose';
import { OFFERING_STATUS, isValidAcademicYear, type OfferingStatus } from '../utils/constants';

/**
 * A course OFFERING: one course taught in one academic term (Phase 3). The
 * permanent catalogue data lives in CourseDefinition (Bologna).
 *
 * Legacy Phase 1/2 records have no term/department; they keep working with
 * their academicYear and are mapped explicitly by Dekanlık ("Eski Kayıt
 * Eşleştirme"). Their semester is never guessed.
 */
export interface ICourse {
  courseCode: string;
  courseName: string;
  academicYear: string;
  term: Types.ObjectId | null;
  department: Types.ObjectId | null;
  courseDefinition: Types.ObjectId | null;
  /** Bologna version of the definition when the offering was created/refreshed. */
  definitionVersion: number | null;
  /** Teaching availability in the term, decided by the department head. */
  offeringStatus: OfferingStatus;
  statusChangedBy?: Types.ObjectId;
  statusChangedAt?: Date;
  /** Unique key: code + term (or code + academic year for unmapped legacy records). */
  offeringKey?: string;
  /** Denormalised list of active assignments; CourseInstructor is the source of truth for access. */
  instructors: Types.ObjectId[];
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type CourseDocument = HydratedDocument<ICourse>;

/** BIL301-style codes, or the numeric codes used by the Selçuk Bologna system (e.g. 3301151). */
export const COURSE_CODE_REGEX = /^(?:[A-ZÇĞİÖŞÜ]{2,6}[0-9]{2,4}[A-Z]?|[0-9]{5,10})$/;

export const offeringKeyOf = (c: Pick<ICourse, 'courseCode' | 'term' | 'academicYear'>) =>
  c.term ? `${c.courseCode}|T:${c.term.toString()}` : `${c.courseCode}|Y:${c.academicYear}`;

const courseSchema = new Schema<ICourse>(
  {
    courseCode: {
      type: String,
      required: [true, 'Ders kodu zorunludur.'],
      trim: true,
      maxlength: 15,
      match: [COURSE_CODE_REGEX, 'Ders kodu BIL301 veya 3301151 biçiminde olmalıdır.'],
    },
    courseName: { type: String, required: [true, 'Ders adı zorunludur.'], trim: true, maxlength: 150 },
    academicYear: {
      type: String,
      required: [true, 'Akademik yıl zorunludur.'],
      validate: { validator: isValidAcademicYear, message: 'Akademik yıl 2026-2027 biçiminde olmalıdır.' },
    },
    term: { type: Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
    department: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
    courseDefinition: { type: Schema.Types.ObjectId, ref: 'CourseDefinition', default: null },
    definitionVersion: { type: Number, default: null },
    offeringStatus: { type: String, enum: Object.values(OFFERING_STATUS), default: OFFERING_STATUS.AKTIF },
    statusChangedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    statusChangedAt: { type: Date },
    offeringKey: { type: String },
    instructors: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

courseSchema.pre('validate', function (next) {
  this.offeringKey = offeringKeyOf(this);
  next();
});

// Partial: documents written before migration 001 have no offeringKey yet.
courseSchema.index({ offeringKey: 1 }, { unique: true, partialFilterExpression: { offeringKey: { $type: 'string' } } });
courseSchema.index({ academicYear: 1 });
courseSchema.index({ term: 1, department: 1, offeringStatus: 1 });
courseSchema.index({ courseDefinition: 1, term: 1 });

export const Course: Model<ICourse> = model<ICourse>('Course', courseSchema);
