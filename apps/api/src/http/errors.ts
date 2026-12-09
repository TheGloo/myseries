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

export function errorHandler(
  error: FastifyError,
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  if (error instanceof ApiError) {
    return reply.status(error.statusCode).send(errorBody(error.code, error.message, error.details));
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

  // Fehler von Fastify selbst (z. B. ungültiges JSON, zu grosser Body) mit 4xx-Status.
  const statusCode = error.statusCode;
  if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) {
    const code = clientErrorCodes[statusCode] ?? "BAD_REQUEST";
    return reply.status(statusCode).send(errorBody(code, error.message));
  }

  request.log.error({ err: error }, "Unerwarteter Fehler");
  return reply.status(500).send(errorBody("INTERNAL_ERROR", "Interner Serverfehler."));
}

export function notFoundHandler(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  return reply
    .status(404)
    .send(errorBody("NOT_FOUND", `Route ${request.method} ${request.url} nicht gefunden.`));
}
