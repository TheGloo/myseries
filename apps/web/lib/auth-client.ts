import type {
  AuthRequestError,
  ChangePasswordInput,
  LoginInput,
  PasswordResetRequestInput,
  ProfileInput,
  PublicUser,
  RegisterInput,
} from "@/lib/auth";
import type { PrivacySettings } from "@/lib/privacy";

/** Ergebnis einer Auth-Anfrage aus dem Browser. */
export type AuthResult<T> = { ok: true; data: T } | { ok: false; error: AuthRequestError };

/**
 * POST an die API über den Proxy `/api/...` (gleiche Origin, Session-Cookie wird mitgesendet).
 * Content-Type application/json ist Pflicht (CSRF-Schutz der API).
 */
export function postAuth<T>(path: string, body?: unknown): Promise<AuthResult<T>> {
  return requestApi<T>("POST", `/api/auth/${path}`, body);
}

/** Anfrage an einen beliebigen API-Pfad (`/api/...`) mit JSON-Body. */
export async function requestApi<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  body?: unknown,
): Promise<AuthResult<T>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      // Zustandsändernde Requests (auch DELETE ohne Body) brauchen application/json (CSRF-Schutz
      // der API); GET kommt ohne Content-Type aus.
      headers:
        method === "GET"
          ? { accept: "application/json" }
          : { "content-type": "application/json", accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch {
    return { ok: false, error: { status: 0 } };
  }

  let payload: unknown;
  try {
    payload = response.status === 204 ? undefined : await response.json();
  } catch {
    payload = undefined;
  }

  if (!response.ok) {
    const code = (payload as { error?: { code?: unknown } } | undefined)?.error?.code;
    return {
      ok: false,
      error: { status: response.status, code: typeof code === "string" ? code : undefined },
    };
  }
  return { ok: true, data: payload as T };
}

export function register(input: RegisterInput) {
  const displayName = input.displayName.trim();
  return postAuth<{ user: PublicUser }>("register", {
    email: input.email.trim(),
    password: input.password,
    username: input.username.trim().toLowerCase(),
    ...(displayName ? { displayName } : {}),
  });
}

export function login(input: LoginInput) {
  return postAuth<{ user: PublicUser }>("login", {
    email: input.email.trim(),
    password: input.password,
  });
}

export function logout() {
  return postAuth<undefined>("logout");
}

/** Fordert einen Reset-Link an; die API antwortet immer 202 (keine Aussage über die E-Mail). */
export function requestPasswordReset(input: PasswordResetRequestInput) {
  return postAuth<undefined>("password-reset/request", { email: input.email.trim() });
}

export function confirmPasswordReset(token: string, password: string) {
  return postAuth<undefined>("password-reset/confirm", { token, password });
}

export function updateProfile(input: ProfileInput) {
  return requestApi<{ user: PublicUser }>("PATCH", "/api/me/profile", {
    displayName: input.displayName.trim(),
    username: input.username.trim().toLowerCase(),
  });
}

/** Lädt ein (bereits verkleinertes) Profilbild hoch; `image` ist Base64 ohne data:-Präfix. */
export function uploadAvatar(image: string) {
  return requestApi<{ user: PublicUser }>("PUT", "/api/me/avatar", { image });
}

export function deleteAvatar() {
  return requestApi<{ user: PublicUser }>("DELETE", "/api/me/avatar");
}

export function updatePrivacy(settings: PrivacySettings) {
  return requestApi<{ privacy: PrivacySettings }>("PATCH", "/api/me/privacy", {
    profileVisibility: settings.profileVisibility,
    watchlistVisibility: settings.watchlistVisibility,
    statsVisibility: settings.statsVisibility,
  });
}

export function changePassword(input: ChangePasswordInput) {
  return requestApi<undefined>("POST", "/api/me/password", {
    currentPassword: input.currentPassword,
    newPassword: input.newPassword,
  });
}

/**
 * Löscht das eigene Konto samt allen Daten (POST /api/me/delete). Die API verlangt das aktuelle
 * Passwort und löscht das Session-Cookie.
 */
export function deleteAccount(password: string) {
  return requestApi<undefined>("POST", "/api/me/delete", { password });
}
