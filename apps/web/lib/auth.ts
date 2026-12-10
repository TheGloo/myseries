/**
 * Gemeinsame Auth-Helfer für Browser, Server Components und Proxy (keine Server-only-Importe).
 * Validierungsregeln entsprechen den Schemas der API (apps/api/src/auth/routes.ts).
 */

/** Name des Session-Cookies (gesetzt von der API, identisch mit SESSION_COOKIE_NAME dort). */
export const SESSION_COOKIE_NAME = "myseries_session";

/** Pfade, die eine Anmeldung erfordern (inkl. aller Unterpfade). Bei Bedarf erweitern. */
export const PROTECTED_PATHS: readonly string[] = [
  "/profil",
  "/einstellungen",
  "/freunde",
  "/watchlists",
  "/demnaechst",
];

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

export const AVATAR_URL_MAX_LENGTH = 2048;

function validateNewPasswordValue(password: string): string | undefined {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Das Passwort muss mindestens ${PASSWORD_MIN_LENGTH} Zeichen lang sein.`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Das Passwort darf höchstens ${PASSWORD_MAX_LENGTH} Zeichen lang sein.`;
  }
  return undefined;
}

const PASSWORD_MISMATCH = "Die Passwörter stimmen nicht überein.";

export interface PasswordResetRequestInput {
  email: string;
}

export function validatePasswordResetRequest(
  input: PasswordResetRequestInput,
): FieldErrors<PasswordResetRequestInput> {
  const email = validateEmail(input.email);
  return email ? { email } : {};
}

/** Neues Passwort mit Bestätigung (Passwort-Reset). */
export interface NewPasswordInput {
  password: string;
  passwordConfirm: string;
}

export function validateNewPassword(input: NewPasswordInput): FieldErrors<NewPasswordInput> {
  const errors: FieldErrors<NewPasswordInput> = {};
  const password = validateNewPasswordValue(input.password);
  if (password) {
    errors.password = password;
  }
  if (input.passwordConfirm !== input.password) {
    errors.passwordConfirm = PASSWORD_MISMATCH;
  }
  return errors;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
  newPasswordConfirm: string;
}

export function validateChangePassword(
  input: ChangePasswordInput,
): FieldErrors<ChangePasswordInput> {
  const errors: FieldErrors<ChangePasswordInput> = {};
  if (input.currentPassword.length === 0) {
    errors.currentPassword = "Bitte gib dein aktuelles Passwort ein.";
  } else if (input.currentPassword.length > PASSWORD_MAX_LENGTH) {
    errors.currentPassword = `Das Passwort darf höchstens ${PASSWORD_MAX_LENGTH} Zeichen lang sein.`;
  }
  const newPassword = validateNewPasswordValue(input.newPassword);
  if (newPassword) {
    errors.newPassword = newPassword;
  }
  if (input.newPasswordConfirm !== input.newPassword) {
    errors.newPasswordConfirm = PASSWORD_MISMATCH;
  }
  return errors;
}

/** true, wenn `value` eine gültige https-URL ist (Voraussetzung für Avatar-URL und Vorschau). */
export function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value.trim()).protocol === "https:";
  } catch {
    return false;
  }
}

export interface ProfileInput {
  displayName: string;
  username: string;
  avatarUrl: string;
}

export function validateProfile(input: ProfileInput): FieldErrors<ProfileInput> {
  const errors: FieldErrors<ProfileInput> = {};
  const displayName = input.displayName.trim();
  if (displayName.length === 0) {
    errors.displayName = "Der Anzeigename darf nicht leer sein.";
  } else if (displayName.length > DISPLAY_NAME_MAX_LENGTH) {
    errors.displayName = `Der Anzeigename darf höchstens ${DISPLAY_NAME_MAX_LENGTH} Zeichen lang sein.`;
  }
  if (!USERNAME_PATTERN.test(input.username.trim().toLowerCase())) {
    errors.username = "Benutzername: 3–30 Zeichen, nur Buchstaben, Ziffern und Unterstrich.";
  }
  const avatarUrl = input.avatarUrl.trim();
  if (avatarUrl.length > AVATAR_URL_MAX_LENGTH) {
    errors.avatarUrl = `Die Avatar-URL darf höchstens ${AVATAR_URL_MAX_LENGTH} Zeichen lang sein.`;
  } else if (avatarUrl.length > 0 && !isHttpsUrl(avatarUrl)) {
    errors.avatarUrl = "Die Avatar-URL muss eine gültige https-URL sein (oder leer bleiben).";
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
      if (error.code === "INVALID_TOKEN") {
        return "Der Link ist ungültig oder abgelaufen. Bitte fordere einen neuen an.";
      }
      return "Bitte überprüfe deine Eingaben.";
    case 401:
      if (error.code === "UNAUTHENTICATED") {
        return "Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.";
      }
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
