/**
 * Gemeinsame Auth-Helfer für Browser, Server Components und Proxy (keine Server-only-Importe).
 * Validierungsregeln entsprechen den Schemas der API (apps/api/src/auth/routes.ts).
 */

/** Name des Session-Cookies (gesetzt von der API, identisch mit SESSION_COOKIE_NAME dort). */
export const SESSION_COOKIE_NAME = "myseries_session";

/** Pfade, die eine Anmeldung erfordern (inkl. aller Unterpfade). Bei Bedarf erweitern. */
export const PROTECTED_PATHS: readonly string[] = ["/profil"];

/** Seiten nur für Gäste; eingeloggte Benutzer werden weitergeleitet. */
export const GUEST_ONLY_PATHS: readonly string[] = ["/login", "/registrieren"];

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 256;
export const EMAIL_MAX_LENGTH = 254;
export const DISPLAY_NAME_MAX_LENGTH = 50;
export const USERNAME_PATTERN = /^[a-z0-9_]{3,30}$/;

export interface PublicUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  createdAt: string;
}

function matchesPath(pathname: string, base: string): boolean {
  return pathname === base || pathname.startsWith(`${base}/`);
}

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PATHS.some((base) => matchesPath(pathname, base));
}

export function isGuestOnlyPath(pathname: string): boolean {
  return GUEST_ONLY_PATHS.some((base) => matchesPath(pathname, base));
}

/**
 * Prüft den `next`-Parameter für Weiterleitungen nach dem Login. Akzeptiert werden nur relative
 * Pfade auf derselben Origin (beginnend mit genau einem `/`). Absolute URLs (`https://…`),
 * protokollrelative URLs (`//host`, `/\host`) und Steuerzeichen werden verworfen (kein Open Redirect).
 */
export function safeNextPath(value: unknown, fallback = "/"): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) {
    return fallback;
  }
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) {
    return fallback;
  }
  // Steuerzeichen (inkl. Tab/Zeilenumbruch) und Backslashes werden von Browsern teils umgedeutet.
  for (const char of raw) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f || char === "\\") {
      return fallback;
    }
  }
  // Gegenprobe: Die URL muss relativ zu einer beliebigen Basis auf derselben Origin bleiben.
  const base = "http://localhost.invalid";
  let parsed: URL;
  try {
    parsed = new URL(raw, base);
  } catch {
    return fallback;
  }
  if (parsed.origin !== base) {
    return fallback;
  }
  // Keine Weiterleitung zurück auf Login/Registrieren.
  if (isGuestOnlyPath(parsed.pathname)) {
    return fallback;
  }
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

/** Baut die Login-URL mit `next`-Parameter für eine geschützte Seite. */
export function loginUrlFor(pathWithSearch: string): string {
  const next = safeNextPath(pathWithSearch, "");
  return next ? `/login?${new URLSearchParams({ next }).toString()}` : "/login";
}

export interface RegisterInput {
  email: string;
  password: string;
  username: string;
  displayName: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export type FieldErrors<T> = Partial<Record<keyof T, string>>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateEmail(email: string): string | undefined {
  const value = email.trim();
  if (value.length === 0) {
    return "Bitte gib deine E-Mail-Adresse ein.";
  }
  if (value.length > EMAIL_MAX_LENGTH) {
    return "E-Mail-Adresse ist zu lang.";
  }
  if (!EMAIL_PATTERN.test(value)) {
    return "Ungültige E-Mail-Adresse.";
  }
  return undefined;
}

export function validateRegister(input: RegisterInput): FieldErrors<RegisterInput> {
  const errors: FieldErrors<RegisterInput> = {};

  const email = validateEmail(input.email);
  if (email) {
    errors.email = email;
  }

  if (input.password.length < PASSWORD_MIN_LENGTH) {
    errors.password = `Das Passwort muss mindestens ${PASSWORD_MIN_LENGTH} Zeichen lang sein.`;
  } else if (input.password.length > PASSWORD_MAX_LENGTH) {
    errors.password = `Das Passwort darf höchstens ${PASSWORD_MAX_LENGTH} Zeichen lang sein.`;
  }

  if (!USERNAME_PATTERN.test(input.username.trim().toLowerCase())) {
    errors.username = "Benutzername: 3–30 Zeichen, nur Buchstaben, Ziffern und Unterstrich.";
  }

  if (input.displayName.trim().length > DISPLAY_NAME_MAX_LENGTH) {
    errors.displayName = `Der Anzeigename darf höchstens ${DISPLAY_NAME_MAX_LENGTH} Zeichen lang sein.`;
  }

  return errors;
}

export function validateLogin(input: LoginInput): FieldErrors<LoginInput> {
  const errors: FieldErrors<LoginInput> = {};
  if (input.email.trim().length === 0) {
    errors.email = "Bitte gib deine E-Mail-Adresse ein.";
  } else if (input.email.trim().length > EMAIL_MAX_LENGTH) {
    errors.email = "E-Mail-Adresse ist zu lang.";
  }
  if (input.password.length === 0) {
    errors.password = "Bitte gib dein Passwort ein.";
  } else if (input.password.length > PASSWORD_MAX_LENGTH) {
    errors.password = `Das Passwort darf höchstens ${PASSWORD_MAX_LENGTH} Zeichen lang sein.`;
  }
  return errors;
}

export function hasErrors(errors: Record<string, string | undefined>): boolean {
  return Object.values(errors).some(Boolean);
}

/** Fehler einer Auth-Anfrage: HTTP-Status (0 = Netzwerkfehler) und optionaler API-Code. */
export interface AuthRequestError {
  status: number;
  code?: string;
}

/** Übersetzt API-Fehler in verständliche deutsche Meldungen. */
export function authErrorMessage(error: AuthRequestError): string {
  switch (error.status) {
    case 0:
      return "Der Server ist nicht erreichbar. Bitte prüfe deine Verbindung und versuche es erneut.";
    case 400:
      return "Bitte überprüfe deine Eingaben.";
    case 401:
      return "E-Mail oder Passwort ist falsch.";
    case 409:
      if (error.code === "USERNAME_TAKEN") {
        return "Dieser Benutzername ist bereits vergeben.";
      }
      if (error.code === "EMAIL_TAKEN") {
        return "Diese E-Mail-Adresse ist bereits registriert.";
      }
      return "E-Mail-Adresse oder Benutzername ist bereits vergeben.";
    case 429:
      return "Zu viele Versuche. Bitte warte einen Moment und versuche es später erneut.";
    default:
      return "Es ist ein unerwarteter Fehler aufgetreten. Bitte versuche es später erneut.";
  }
}
