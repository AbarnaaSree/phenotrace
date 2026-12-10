// The only file allowed to call Relate's execute (plan §3.1; ESLint no-raw-execute gate).
// Runs in the dedicated worker and, unchanged, in Node for the worker unit tests and parity.
import { parseEnvelope } from '../../vendor/relate-wasm/envelope.js';
import { isWasmTrap } from '../../vendor/relate-wasm/trap.js';

/** The subset of RelateDb this app uses (relate.d.ts, 1.6.0). */
export interface RelateHandle {
  execute(query: string, paramsJson?: string | null, options?: unknown): string;
  classify(query: string, paramsJson?: string | null): string;
  begin(): void;
  commit(): string | undefined;
  rollback(): void;
  reset(): void;
  setStatementTimeout(ms?: number | null): void;
}

export class RelateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RelateError';
  }
}

/** A statement that hit setStatementTimeout (the TimedOut envelope); the handle stays usable. */
export class StatementTimeout extends RelateError {
  constructor(message: string) {
    super(message);
    this.name = 'StatementTimeout';
  }
}

const TIMEOUT = /timed ?out/i;

export function rows<T>(db: RelateHandle, q: string, p: object | null = null, o?: { readOnly?: boolean }): T[] {
  const env = parseEnvelope(db.execute(q, p ? JSON.stringify(p) : null, o)); // params MUST be a JSON string
  if (env.error) {
    // errors come back in the envelope
    throw TIMEOUT.test(env.error) ? new StatementTimeout(env.error) : new RelateError(env.error);
  }
  return env.rows as T[];
}

export function inTx<T>(db: RelateHandle, fn: () => T, keep = false): T {
  db.begin();
  try {
    const r = fn();
    if (keep) db.commit();
    else db.rollback();
    return r;
  } catch (e) {
    try {
      db.rollback();
    } catch {
      // the handle may already be gone (trap); the original error is what matters
    }
    throw e; // a failed statement poisons the TX until rollback
  }
}

/** The parts of Relate's wire envelope the Graph console shows (relate.d.ts execute/classify). */
export interface Envelope {
  columns: string[];
  columnTypes: string[];
  rows: Record<string, unknown>[];
  stats: Record<string, number> | null;
  elapsed_ms?: number;
  plan?: unknown;
  queryType?: string;
}

/** Run one statement and return its whole envelope (columns, types, stats, timing), not only the rows. */
export function envelope(db: RelateHandle, q: string, p: object | null = null, o?: { readOnly?: boolean }): Envelope {
  const env = parseEnvelope(db.execute(q, p ? JSON.stringify(p) : null, o)) as Envelope & { error?: string | null };
  if (env.error) throw TIMEOUT.test(env.error) ? new StatementTimeout(env.error) : new RelateError(env.error);
  return env;
}

/** classify, keeping the plan Relate derives without running the statement. */
export function classifyEnvelope(db: RelateHandle, q: string, p: object | null = null): Envelope {
  const env = JSON.parse(db.classify(q, p ? JSON.stringify(p) : null)) as Envelope & { error?: string | null };
  if (env.error) throw new RelateError(env.error);
  return env;
}

/** db.classify is an instance method (RelateDb.classify does not exist). */
export function classify(db: RelateHandle, q: string, p: object | null = null): string {
  const env = JSON.parse(db.classify(q, p ? JSON.stringify(p) : null)) as { queryType?: string; error?: string | null };
  if (env.error) throw new RelateError(env.error);
  return env.queryType ?? '';
}

export { isWasmTrap };
