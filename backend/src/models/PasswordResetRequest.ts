import { Schema, model, type Model, type Types } from 'mongoose';
import { RESET_REQUEST_STATUS, type ResetRequestStatus } from '../utils/constants';

export interface IPasswordResetRequest {
  user: Types.ObjectId;
  email: string;
  status: ResetRequestStatus;
  handledBy?: Types.ObjectId;
  handledAt?: Date;
  note?: string;
  createdAt: Date;
  updatedAt: Date;
}

const passwordResetRequestSchema = new Schema<IPasswordResetRequest>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    status: {
      type: String,
      enum: Object.values(RESET_REQUEST_STATUS),
      default: RESET_REQUEST_STATUS.BEKLEYEN,
    },
    handledBy: { type: Schema.Types.ObjectId, ref: 'User' },
    handledAt: { type: Date },
    note: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

passwordResetRequestSchema.index({ status: 1, createdAt: -1 });
// At most one pending request per user.
passwordResetRequestSchema.index(
  { user: 1 },
  { unique: true, partialFilterExpression: { status: RESET_REQUEST_STATUS.BEKLEYEN } },
);

export const PasswordResetRequest: Model<IPasswordResetRequest> = model<IPasswordResetRequest>(
  'PasswordResetRequest',
  passwordResetRequestSchema,
);
