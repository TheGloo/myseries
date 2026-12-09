import type { FastifyInstance, onRequestAsyncHookHandler } from "fastify";
import { ApiError } from "./errors.js";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * CSRF-Schutz für zustandsändernde Requests (POST/PUT/PATCH/DELETE):
 * 1. Der Origin-Header muss exakt dem Origin von WEB_URL entsprechen (fehlt er: 403).
 * 2. Der Content-Type muss application/json sein (HTML-Formulare können das nicht senden).
 * Zusätzlich ist das Session-Cookie SameSite=Lax.
 */
export function createCsrfProtection(webUrl: string): onRequestAsyncHookHandler {
  const allowedOrigin = new URL(webUrl).origin;

  return async (request) => {
    if (!STATE_CHANGING_METHODS.has(request.method)) {
      return;
    }

    if (request.headers.origin !== allowedOrigin) {
      throw new ApiError(403, "INVALID_ORIGIN", "Ungültiger oder fehlender Origin.");
    }

    const mediaType = request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
    if (mediaType !== "application/json") {
      throw new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type muss application/json sein.");
    }
  };
}

/**
 * Ersetzt den JSON-Parser so, dass ein leerer Body (z. B. bei POST /auth/logout) als
 * `undefined` gilt statt als Fehler. Alles andere übernimmt Fastifys sicherer Standard-Parser
 * (Schutz gegen Prototype Poisoning).
 */
export function installJsonParser(app: FastifyInstance): void {
  const defaultParser = app.getDefaultJsonParser("error", "error");
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (request, body, done) => {
    const text = typeof body === "string" ? body : body.toString("utf8");
    if (text === "") {
      done(null, undefined);
      return;
    }
    defaultParser(request, text, done);
  });
}
