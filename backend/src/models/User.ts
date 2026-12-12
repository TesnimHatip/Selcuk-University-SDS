import { Schema, model, type HydratedDocument, type Model, type Types } from 'mongoose';
import { ROLES, STORED_ROLES, effectiveRole, type StoredRole } from '../utils/constants';

export interface IUser {
  name: string;
  surname: string;
  email: string;
  personnelNumber: string;
  passwordHash: string;
  /** Functional role; legacy Phase 1/2 values are mapped with effectiveRole() until migrated. */
  role: StoredRole;
  /** Home department (scope for Bölüm Başkanlığı user management). Null for faculty-level users. */
  department: Types.ObjectId | null;
  /** Faculty of a faculty-level user (Dekanlık). For others it follows from the department. */
  faculty: Types.ObjectId | null;
  isActive: boolean;
  mustChangePassword: boolean;
  /** Incremented on password change/reset so previously issued tokens stop working. */
  tokenVersion: number;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type UserDocument = HydratedDocument<IUser>;

const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: [true, 'Ad zorunludur.'], trim: true, maxlength: 60 },
    surname: { type: String, required: [true, 'Soyad zorunludur.'], trim: true, maxlength: 60 },
    email: {
      type: String,
      required: [true, 'E-posta zorunludur.'],
      unique: true,
      trim: true,
      lowercase: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Geçerli bir e-posta adresi giriniz.'],
    },
    personnelNumber: {
      type: String,
      required: [true, 'Personel numarası zorunludur.'],
      unique: true,
      trim: true,
      maxlength: 20,
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: STORED_ROLES, default: ROLES.OGRETIM_ELEMANI, required: true },
    department: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
    faculty: { type: Schema.Types.ObjectId, ref: 'Faculty', default: null },
    isActive: { type: Boolean, default: true },
    mustChangePassword: { type: Boolean, default: true },
    tokenVersion: { type: Number, default: 0, select: false },
    lastLoginAt: { type: Date },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret.passwordHash;
        delete ret.tokenVersion;
        delete ret.__v;
        // Clients always see the functional role, even before migration 001 has run.
        if (typeof ret.role === 'string' && ret.role !== effectiveRole(ret.role as StoredRole)) {
          ret.legacyRole = ret.role;
          ret.role = effectiveRole(ret.role as StoredRole);
        }
        return ret;
      },
    },
  },
);

userSchema.index({ role: 1, isActive: 1 });
userSchema.index({ department: 1 });
userSchema.index({ faculty: 1 });

export const User: Model<IUser> = model<IUser>('User', userSchema);
