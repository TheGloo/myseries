import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";

/**
 * Einheitliches Fehlerformat aller API-Antworten:
 * `{ "error": { "code": "…", "message": "…", "details"?: … } }`
 */
export interface ErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

/** Fachlicher Fehler mit HTTP-Status und stabilem, maschinenlesbarem Code. */
export class ApiError extends Error {
  override readonly name = "ApiError";

  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export function errorBody(code: string, message: string, details?: unknown): ErrorBody {
  return details === undefined
    ? { error: { code, message } }
    : { error: { code, message, details } };
}

export function rateLimitedError(): ApiError {
  return new ApiError(429, "RATE_LIMITED", "Zu viele Anfragen. Bitte versuche es später erneut.");
}

const clientErrorCodes: Record<number, string> = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  405: "METHOD_NOT_ALLOWED",
  413: "PAYLOAD_TOO_LARGE",
  415: "UNSUPPORTED_MEDIA_TYPE",
  429: "RATE_LIMITED",
};

/**
 * Antwort auf unerwartete Serverfehler (Status >= 500). Enthält nie einen Stack und in
 * production auch keine Message; über die requestId lässt sich der Logeintrag finden.
 */
export interface InternalErrorBody {
  error: "internal_error";
  requestId: string;
  message?: string;
}

export interface ErrorHandlerOptions {
  /** NODE_ENV=production: 5xx-Antworten enthalten weder message noch stack. */
  production: boolean;
}

export type ErrorHandler = (
  error: FastifyError,
  request: FastifyRequest,
  reply: FastifyReply,
) => FastifyReply;

/**
 * Zentraler Error-Handler. 4xx-Fehler behalten das Format {@link ErrorBody}. Bewusst
 * geworfene {@link ApiError}s (auch 5xx wie TMDB_UNAVAILABLE) tragen eine kontrollierte
 * Message ohne Interna und bleiben ebenfalls unverändert. Alle übrigen Fehler mit Status
 * >= 500 werden mit reqId geloggt und als {@link InternalErrorBody} beantwortet.
 */
export function createErrorHandler(options: ErrorHandlerOptions): ErrorHandler {
  return (error, request, reply) => {
    if (error instanceof ApiError) {
      return reply
        .status(error.statusCode)
        .send(errorBody(error.code, error.message, error.details));
    }

    if (error instanceof ZodError) {
      const details = error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }));
      return reply
        .status(400)
        .send(errorBody("VALIDATION_ERROR", "Die Eingaben sind ungültig.", details));
    }

    const statusCode =
      typeof error.statusCode === "number" && error.statusCode >= 400 && error.statusCode < 600
        ? error.statusCode
        : 500;

    // Fehler von Fastify selbst (z. B. ungültiges JSON, zu grosser Body) mit 4xx-Status.
    if (statusCode < 500) {
      const code = clientErrorCodes[statusCode] ?? "BAD_REQUEST";
      return reply.status(statusCode).send(errorBody(code, error.message));
    }

    request.log.error({ err: error, reqId: request.id }, "Unerwarteter Fehler");
    const body: InternalErrorBody = { error: "internal_error", requestId: request.id };
    if (!options.production && typeof error.message === "string" && error.message !== "") {
      body.message = error.message;
    }
    return reply.status(statusCode).send(body);
  };
}

export function notFoundHandler(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  return reply
    .status(404)
    .send(errorBody("NOT_FOUND", `Route ${request.method} ${request.url} nicht gefunden.`));
}
