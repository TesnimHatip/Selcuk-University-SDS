import type { Connection } from 'mongoose';
import { migration001 } from './001-phase3-structure';
import { migration002 } from './002-answer-key-history';
import type { Migration } from './types';

/** All migrations in order. Applied ones are recorded in the "migrations" collection. */
export const MIGRATIONS: Migration[] = [migration001, migration002];

export async function pendingMigrations(conn: Connection): Promise<string[]> {
  const db = conn.db!;
  const applied = new Set((await db.collection('migrations').find().project({ id: 1 }).toArray()).map((m) => m.id as string));
  // An empty database has nothing to migrate.
  const hasData = (await db.collection('users').countDocuments()) > 0;
  return hasData ? MIGRATIONS.filter((m) => !applied.has(m.id)).map((m) => m.id) : [];
}
