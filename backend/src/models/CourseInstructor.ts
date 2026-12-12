import { Schema, model, type Model, type Types } from 'mongoose';
import { ASSIGNMENT_ROLES, ASSIGNMENT_STATUS, type AssignmentRole, type AssignmentStatus } from '../utils/constants';

/**
 * Assignment of a person to a course offering (and therefore to its term).
 * Every course-level authorization check is made against this collection.
 * Revoked assignments are kept (status KALDIRILDI) for the audit trail and
 * grant no access.
 */
export interface ICourseInstructor {
  course: Types.ObjectId;
  instructor: Types.ObjectId;
  /** SORUMLU = responsible instructor, YARDIMCI = assistant (cannot manage assistants). */
  assignmentRole: AssignmentRole;
  status: AssignmentStatus;
  /** Term of the offering, copied for term-scoped queries (null for unmapped legacy courses). */
  term: Types.ObjectId | null;
  assignedBy: Types.ObjectId;
  assignedAt?: Date;
  revokedBy?: Types.ObjectId;
  revokedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const courseInstructorSchema = new Schema<ICourseInstructor>(
  {
    course: { type: Schema.Types.ObjectId, ref: 'Course', required: true },
    instructor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignmentRole: { type: String, enum: Object.values(ASSIGNMENT_ROLES), default: ASSIGNMENT_ROLES.SORUMLU },
    status: { type: String, enum: Object.values(ASSIGNMENT_STATUS), default: ASSIGNMENT_STATUS.AKTIF },
    term: { type: Schema.Types.ObjectId, ref: 'AcademicTerm', default: null },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    assignedAt: { type: Date },
    revokedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    revokedAt: { type: Date },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

courseInstructorSchema.index({ course: 1, instructor: 1 }, { unique: true });
courseInstructorSchema.index({ instructor: 1, status: 1 });

/** Filter for assignments that grant access ($ne also matches pre-migration documents without a status). */
export const ACTIVE_ASSIGNMENT = { status: { $ne: ASSIGNMENT_STATUS.KALDIRILDI } } as const;

export const CourseInstructor: Model<ICourseInstructor> = model<ICourseInstructor>(
  'CourseInstructor',
  courseInstructorSchema,
);
