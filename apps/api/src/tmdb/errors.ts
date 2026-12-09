/**
 * Fehler des TMDB-Clients. Meldungen enthalten nie den API-Key und nie die
 * vollständige URL (beim v3-Key steht der Key im Query-String), sondern nur Pfad und Status.
 */
export class TmdbError extends Error {
  override readonly name: string = "TmdbError";

  constructor(
    message: string,
    /** HTTP-Status der letzten Antwort, sofern vorhanden. */
    readonly status?: number,
  ) {
    super(message);
  }
}

/** Die Ressource existiert bei TMDB nicht (HTTP 404). */
export class TmdbNotFoundError extends TmdbError {
  override readonly name = "TmdbNotFoundError";
}

/** Der API-Key ist ungültig oder fehlt die Berechtigung (HTTP 401/403). */
export class TmdbAuthError extends TmdbError {
  override readonly name = "TmdbAuthError";
}

/** TMDB ist nicht erreichbar: Timeout, Netzwerkfehler, 429 oder 5xx nach allen Versuchen. */
export class TmdbUnavailableError extends TmdbError {
  override readonly name = "TmdbUnavailableError";
}
