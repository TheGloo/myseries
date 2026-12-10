import type { FastifyInstance, FastifyReply } from "fastify";
import { errorBody, rateLimitedError } from "../http/errors.js";
import { parseTitleId, PUBLIC_TITLE_ID_PATTERN } from "./ids.js";
import {
  CatalogUpstreamError,
  MAX_SEARCH_PAGE,
  TitleNotFoundError,
  type CatalogService,
} from "./service.js";

interface SearchQuery {
  q: string;
  page: number;
}

interface TitleParams {
  id: string;
}

const searchSchema = {
  querystring: {
    type: "object",
    required: ["q"],
    additionalProperties: false,
    properties: {
      // Mindestens ein Nicht-Leerzeichen.
      q: { type: "string", minLength: 1, maxLength: 100, pattern: "\\S" },
      page: { type: "integer", minimum: 1, maximum: MAX_SEARCH_PAGE, default: 1 },
    },
  },
} as const;

const titleSchema = {
  params: {
    type: "object",
    required: ["id"],
    properties: {
      id: { type: "string", pattern: PUBLIC_TITLE_ID_PATTERN },
    },
  },
} as const;

/** Rate-Limit für GET /titles/search: höchstens so viele Anfragen pro IP und Zeitfenster. */
export const SEARCH_RATE_LIMIT_MAX = 60;
export const SEARCH_RATE_LIMIT_WINDOW_MS = 60 * 1000;
/** Rate-Limit für GET /titles/:id/providers (gleiches Zeitfenster wie die Suche). */
export const PROVIDERS_RATE_LIMIT_MAX = 120;

const ERROR_CODES = { 400: "BAD_REQUEST", 404: "NOT_FOUND", 502: "TMDB_UNAVAILABLE" } as const;

/** Antwortet im einheitlichen Fehlerformat (siehe http/errors.ts). */
function sendError(
  reply: FastifyReply,
  statusCode: keyof typeof ERROR_CODES,
  message: string,
): FastifyReply {
  return reply.code(statusCode).send(errorBody(ERROR_CODES[statusCode], message));
}

/**
 * Registriert GET /titles/search, GET /titles/trending, GET /titles/:id/providers und
 * GET /titles/:id.
 */
export function registerCatalogRoutes(app: FastifyInstance, catalog: CatalogService): void {
  app.get<{ Querystring: SearchQuery }>(
    "/titles/search",
    {
      schema: searchSchema,
      // Schützt die TMDB-Anbindung vor zu vielen Suchanfragen (z. B. Live-Vorschau), pro IP.
      config: {
        rateLimit: {
          max: SEARCH_RATE_LIMIT_MAX,
          timeWindow: SEARCH_RATE_LIMIT_WINDOW_MS,
          errorResponseBuilder: () => rateLimitedError(),
        },
      },
    },
    async (request, reply) => {
      try {
        return await catalog.search(request.query.q, request.query.page);
      } catch (error) {
        if (error instanceof CatalogUpstreamError) {
          request.log.warn({ err: error }, "TMDB-Suche fehlgeschlagen");
          return sendError(reply, 502, "TMDB ist nicht erreichbar");
        }
        throw error;
      }
    },
  );

  app.get("/titles/trending", async (request, reply) => {
    try {
      return { results: await catalog.trending() };
    } catch (error) {
      if (error instanceof CatalogUpstreamError) {
        request.log.warn({ err: error }, "TMDB-Trends nicht verfügbar");
        return sendError(reply, 502, "TMDB ist nicht erreichbar");
      }
      throw error;
    }
  });

  app.get<{ Params: TitleParams }>(
    "/titles/:id/providers",
    {
      schema: titleSchema,
      // Ein Cache-Fehlschlag kostet einen TMDB-Aufruf; deshalb wie die Suche begrenzt, pro IP.
      config: {
        rateLimit: {
          max: PROVIDERS_RATE_LIMIT_MAX,
          timeWindow: SEARCH_RATE_LIMIT_WINDOW_MS,
          errorResponseBuilder: () => rateLimitedError(),
        },
      },
    },
    async (request, reply) => {
      if (!parseTitleId(request.params.id)) {
        return sendError(reply, 400, "params/id ist ausserhalb des gültigen Bereichs");
      }
      try {
        return await catalog.watchProviders(request.params.id);
      } catch (error) {
        if (error instanceof TitleNotFoundError) {
          return sendError(reply, 404, "Titel nicht gefunden");
        }
        if (error instanceof CatalogUpstreamError) {
          request.log.warn({ err: error }, "TMDB-Angebote nicht verfügbar");
          return sendError(reply, 502, "TMDB ist nicht erreichbar");
        }
        throw error;
      }
    },
  );

  app.get<{ Params: TitleParams }>(
    "/titles/:id",
    { schema: titleSchema },
    async (request, reply) => {
      // Das Schema prüft das Format; hier zusätzlich den Wertebereich (Postgres-INTEGER).
      if (!parseTitleId(request.params.id)) {
        return sendError(reply, 400, "params/id ist ausserhalb des gültigen Bereichs");
      }
      try {
        return await catalog.getTitle(request.params.id);
      } catch (error) {
        if (error instanceof TitleNotFoundError) {
          return sendError(reply, 404, "Titel nicht gefunden");
        }
        if (error instanceof CatalogUpstreamError) {
          request.log.warn({ err: error }, "TMDB-Abruf fehlgeschlagen, kein Cache vorhanden");
          return sendError(reply, 502, "TMDB ist nicht erreichbar");
        }
        const described = describeTitleError(error);
        request.log.error(
          { titleId: request.params.id, ...described },
          "Titel konnte nicht geladen oder gespeichert werden",
        );
        // Der zentrale Error-Handler loggt den geworfenen Fehler samt Stack (und cause)
        // ein zweites Mal. Damit dort keine ungekürzte Prisma-Meldung (mit möglichem
        // Connection-String) landet, nur die bereinigte Fassung ohne cause weiterwerfen.
        throw new TitleLoadError(described);
      }
    },
  );
}

/** Bereinigter Fehler aus GET /titles/:id für den zentralen Error-Handler. */
export class TitleLoadError extends Error {
  override readonly name = "TitleLoadError";
  readonly prismaCode: string | null;

  constructor(described: TitleErrorLog) {
    super(`${described.errorName}: ${described.message}`);
    this.prismaCode = described.prismaCode;
  }
}

/** Länge, auf die Fehlermeldungen im Log gekürzt werden. */
const MAX_LOGGED_MESSAGE = 500;

export interface TitleErrorLog {
  /** Prisma-Fehlercode (z. B. P2002, P2028), falls vorhanden. */
  prismaCode: string | null;
  errorName: string;
  /** Gekürzte Meldung ohne URLs (z. B. Connection-String). */
  message: string;
}

/**
 * Bereitet einen Fehler aus GET /titles/:id fürs Log auf: Prisma-Code (auch aus
 * `cause`), Name und bereinigte Meldung. Nur ausgewählte Felder, damit keine
 * Secrets (z. B. DATABASE_URL) aus Fehlerobjekten ins Log gelangen.
 */
export function describeTitleError(error: unknown): TitleErrorLog {
  let prismaCode: string | null = null;
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error && prismaCode === null; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string" && /^P\d{4}$/.test(code)) {
      prismaCode = code;
    }
    current = current.cause;
  }
  const raw = error instanceof Error ? error.message : String(error);
  return {
    prismaCode,
    errorName: error instanceof Error ? error.name : typeof error,
    message: sanitizeMessage(raw),
  };
}

function sanitizeMessage(message: string): string {
  const cleaned = message
    // URLs mit Schema (postgresql://user:pass@host/db, prisma://…) vollständig entfernen.
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s"'`]+/gi, "[url entfernt]")
    // Zugangsdaten in Schlüssel-Wert-Form (password=…, api_key=…).
    .replace(/\b(password|passwd|pwd|secret|token|api[_-]?key)=[^\s&;"'`]+/gi, "$1=[entfernt]")
    .trim();
  return cleaned.length > MAX_LOGGED_MESSAGE ? `${cleaned.slice(0, MAX_LOGGED_MESSAGE)}…` : cleaned;
}
