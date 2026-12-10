/**
 * Fehlertyp und Rate-Limit-Hilfen der API, die auch Client Components brauchen.
 * Bewusst ohne Abhängigkeiten: lib/api.ts nutzt serverseitig next/headers und darf deshalb
 * nicht als Laufzeitwert in Client Components importiert werden.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Fehlercode aus dem einheitlichen Fehlerformat `{ error: { code } }`, falls vorhanden. */
    readonly code: string | null = null,
    /** Wartezeit in Sekunden aus dem Header `Retry-After`, falls vorhanden und lesbar. */
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Fehlercode der API bei überschrittenem Rate-Limit (HTTP 429). */
export const RATE_LIMITED_CODE = "RATE_LIMITED";

/** Rate-Limit erkennen: Status 429 oder Fehlercode `RATE_LIMITED` im Body. */
export function isRateLimited(status: number, code?: string | null): boolean {
  return status === 429 || code === RATE_LIMITED_CODE;
}

/** Prüft, ob ein Fehler ein Rate-Limit der API ist. */
export function isRateLimitError(error: unknown): error is ApiError {
  return error instanceof ApiError && isRateLimited(error.status, error.code);
}

/**
 * Liest den Header `Retry-After` (Sekunden oder HTTP-Datum) als ganze Sekunden.
 * Liefert `null`, wenn der Header fehlt oder nicht lesbar ist.
 */
export function parseRetryAfter(value: string | null, now = Date.now()): number | null {
  const raw = value?.trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) {
    return Number(raw);
  }
  const date = Date.parse(raw);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.ceil((date - now) / 1000));
}

/** Liest den Fehlercode aus dem einheitlichen Fehlerformat `{ error: { code } }`. */
export async function readErrorCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { error?: { code?: unknown } } | null;
    const code = body?.error?.code;
    return typeof code === "string" ? code : null;
  } catch {
    return null;
  }
}
