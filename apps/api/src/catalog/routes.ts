import type { FastifyInstance, FastifyReply } from "fastify";
import { errorBody } from "../http/errors.js";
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

const ERROR_CODES = { 400: "BAD_REQUEST", 404: "NOT_FOUND", 502: "TMDB_UNAVAILABLE" } as const;

/** Antwortet im einheitlichen Fehlerformat (siehe http/errors.ts). */
function sendError(
  reply: FastifyReply,
  statusCode: keyof typeof ERROR_CODES,
  message: string,
): FastifyReply {
  return reply.code(statusCode).send(errorBody(ERROR_CODES[statusCode], message));
}

/** Registriert GET /titles/search und GET /titles/:id. */
export function registerCatalogRoutes(app: FastifyInstance, catalog: CatalogService): void {
  app.get<{ Querystring: SearchQuery }>(
    "/titles/search",
    { schema: searchSchema },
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
        throw error;
      }
    },
  );
}
