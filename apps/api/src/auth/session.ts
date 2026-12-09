import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "@myseries/db";
import type { CookieSerializeOptions } from "@fastify/cookie";
import type { FastifyReply } from "fastify";

export const SESSION_COOKIE_NAME = "myseries_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Felder eines Users, die nach aussen gehen dürfen (nie passwordHash). */
export const publicUserSelect = {
  id: true,
  email: true,
  username: true,
  displayName: true,
  avatarUrl: true,
  createdAt: true,
} as const;

export interface PublicUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  createdAt: Date;
}

/** 32 Byte Zufall, base64url (43 Zeichen). */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

/** SHA-256 (hex). In der DB steht nur dieser Hash, nie das Token selbst. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export interface CreatedSession {
  token: string;
  expiresAt: Date;
}

export class SessionService {
  constructor(private readonly prisma: PrismaClient) {}

  async create(userId: string): Promise<CreatedSession> {
    const token = generateToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await this.prisma.session.create({
      data: { userId, tokenHash: hashToken(token), expiresAt },
    });
    return { token, expiresAt };
  }

  /** Liefert den User zu einem gültigen, nicht abgelaufenen Token, sonst `null`. */
  async findUser(token: string): Promise<PublicUser | null> {
    if (!TOKEN_PATTERN.test(token)) {
      return null;
    }
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { id: true, expiresAt: true, user: { select: publicUserSelect } },
    });
    if (!session) {
      return null;
    }
    if (session.expiresAt.getTime() <= Date.now()) {
      await this.prisma.session.deleteMany({ where: { id: session.id } });
      return null;
    }
    return session.user;
  }

  async revoke(token: string): Promise<void> {
    if (!TOKEN_PATTERN.test(token)) {
      return;
    }
    await this.prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  }
}

function baseCookieOptions(secure: boolean): CookieSerializeOptions {
  return { httpOnly: true, sameSite: "lax", secure, path: "/" };
}

export function setSessionCookie(
  reply: FastifyReply,
  session: CreatedSession,
  secure: boolean,
): void {
  reply.setCookie(SESSION_COOKIE_NAME, session.token, {
    ...baseCookieOptions(secure),
    expires: session.expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply, secure: boolean): void {
  reply.clearCookie(SESSION_COOKIE_NAME, baseCookieOptions(secure));
}
