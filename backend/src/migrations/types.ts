import type { Connection } from 'mongoose';

export interface MigrationContext {
  /** When true the migration only reports what it would change. */
  dryRun: boolean;
  log: (line: string) => void;
}

export interface Migration {
  id: string;
  description: string;
  run(conn: Connection, ctx: MigrationContext): Promise<void>;
}
