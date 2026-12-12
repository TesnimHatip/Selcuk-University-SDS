import { Schema, model, type Model } from 'mongoose';

/**
 * Sessions ended with "Çıkış Yap". Only a hash of the token is stored; the entry disappears when
 * the token would have expired anyway.
 */
export interface IRevokedSession {
  tokenHash: string;
  expiresAt: Date;
}
const schema = new Schema<IRevokedSession>({
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true },
});
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const RevokedSession: Model<IRevokedSession> = model<IRevokedSession>('RevokedSession', schema);
