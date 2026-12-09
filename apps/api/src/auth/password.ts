import { randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";

/**
 * Argon2id (Default von @node-rs/argon2) mit den OWASP-Mindestparametern:
 * 19 MiB Speicher, 2 Iterationen, Parallelität 1.
 */
const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

let dummyHash: Promise<string> | undefined;

/**
 * Hash eines zufälligen Passworts. Wird bei unbekannter E-Mail (oder unbrauchbarem Hash)
 * geprüft, damit der Login gleich lange dauert wie bei einem existierenden Konto.
 */
export function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(32).toString("hex"));
  return dummyHash;
}

/**
 * Prüft ein Passwort gegen einen gespeicherten Hash. Ohne gespeicherten Hash wird
 * gegen den Dummy-Hash geprüft (Timing) und immer `false` geliefert.
 */
export async function verifyPassword(
  storedHash: string | null | undefined,
  password: string,
): Promise<boolean> {
  const usable = storedHash?.startsWith("$argon2") === true;
  try {
    const matches = await verify(usable ? storedHash : await getDummyHash(), password);
    return usable && matches;
  } catch {
    return false;
  }
}
