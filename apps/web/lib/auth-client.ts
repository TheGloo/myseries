import type { AuthRequestError, LoginInput, PublicUser, RegisterInput } from "@/lib/auth";

/** Ergebnis einer Auth-Anfrage aus dem Browser. */
export type AuthResult<T> = { ok: true; data: T } | { ok: false; error: AuthRequestError };

/**
 * POST an die API über den Proxy `/api/...` (gleiche Origin, Session-Cookie wird mitgesendet).
 * Content-Type application/json ist Pflicht (CSRF-Schutz der API).
 */
export async function postAuth<T>(path: string, body?: unknown): Promise<AuthResult<T>> {
  let response: Response;
  try {
    response = await fetch(`/api/auth/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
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
