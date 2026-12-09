import type { PrismaClient } from "@myseries/db";

/** Fester Schlüssel des Postgres Advisory Locks für den Tracker-Lauf. */
export const TRACKER_LOCK_KEY = 4_242_023n;

/** Maximale Laufzeit, für die der Lock gehalten wird (danach gibt Postgres ihn frei). */
export const TRACKER_LOCK_MAX_HOLD_MS = 12 * 60 * 60 * 1000;

export type LockOutcome<T> = { acquired: true; value: T } | { acquired: false };

/** Führt `fn` nur aus, wenn kein anderer Lauf den Lock hält. */
export interface RunLock {
  run<T>(fn: () => Promise<T>): Promise<LockOutcome<T>>;
}

export interface AdvisoryLockOptions {
  key?: bigint;
  maxHoldMs?: number;
  /** Wird aufgerufen, wenn der Lock nicht sauber freigegeben werden konnte. */
  onReleaseError?: (error: unknown) => void;
}

/**
 * Advisory Lock über `pg_try_advisory_xact_lock` in einer Transaktion, die
 * für die Dauer des Laufs offen bleibt. Der Lock ist so an die Verbindung der
 * Transaktion gebunden und wird beim Commit, Rollback oder Verbindungsabbruch
 * (z. B. Absturz des Workers) garantiert freigegeben. Session-Locks wären mit
 * dem Connection-Pool von Prisma unzuverlässig (Unlock auf anderer Verbindung).
 */
export function createAdvisoryLock(
  prisma: PrismaClient,
  options: AdvisoryLockOptions = {},
): RunLock {
  const key = options.key ?? TRACKER_LOCK_KEY;
  const maxHoldMs = options.maxHoldMs ?? TRACKER_LOCK_MAX_HOLD_MS;

  return {
    async run<T>(fn: () => Promise<T>): Promise<LockOutcome<T>> {
      let outcome: LockOutcome<T> | undefined;
      try {
        await prisma.$transaction(
          async (tx) => {
            const rows = await tx.$queryRaw<{ locked: boolean }[]>`
              SELECT pg_try_advisory_xact_lock(${key}::bigint) AS locked`;
            if (rows[0]?.locked !== true) {
              outcome = { acquired: false };
              return;
            }
            outcome = { acquired: true, value: await fn() };
          },
          { timeout: maxHoldMs, maxWait: 10_000 },
        );
      } catch (error) {
        // Ist der Lauf schon fertig, zählt sein Ergebnis; nur die Freigabe schlug fehl
        // (z. B. maxHoldMs überschritten). Postgres gibt den Lock dann selbst frei.
        if (outcome === undefined) {
          throw error;
        }
        options.onReleaseError?.(error);
      }
      if (outcome === undefined) {
        throw new Error("Advisory Lock: kein Ergebnis");
      }
      return outcome;
    },
  };
}

/** Prozessinterner Lock (Tests, Einzelaufrufe ohne DB). */
export function createInMemoryLock(): RunLock {
  let held = false;
  return {
    async run<T>(fn: () => Promise<T>): Promise<LockOutcome<T>> {
      if (held) {
        return { acquired: false };
      }
      held = true;
      try {
        return { acquired: true, value: await fn() };
      } finally {
        held = false;
      }
    },
  };
}
