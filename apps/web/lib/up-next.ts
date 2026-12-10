/**
 * «Weiterschauen» (GET /me/progress/up-next): Serien, die der User gerade schaut, mit der nächsten
 * Episode. Typen für Server- und Client-Komponenten.
 */

export interface UpNextEpisode {
  id: string;
  seasonNumber: number;
  episodeNumber: number;
  name: string;
  airDate: string | null;
  runtime: number | null;
}

export interface UpNextItem {
  title: { id: string; name: string; posterPath: string | null; backdropPath: string | null };
  /** Nächste ausgestrahlte, noch nicht gesehene Episode. */
  nextEpisode: UpNextEpisode | null;
  /** Nur ohne `nextEpisode`: nächste angekündigte Episode mit Termin. */
  upcomingEpisode: UpNextEpisode | null;
  watchedCount: number;
  airedCount: number;
  lastActivityAt: string;
  /** Als «Schaue ich gerade» gewählt (steht zuoberst). Fehlt bei älteren API-Ständen. */
  isNowWatching?: boolean;
}

/** Kurzform einer Episode, z. B. «S2 · E5». */
export function episodeCode(episode: Pick<UpNextEpisode, "seasonNumber" | "episodeNumber">) {
  return `S${episode.seasonNumber} · E${episode.episodeNumber}`;
}

/** Ausgeschrieben für Screenreader, z. B. «Staffel 2, Episode 5». */
export function episodeLabel(episode: Pick<UpNextEpisode, "seasonNumber" | "episodeNumber">) {
  return `Staffel ${episode.seasonNumber}, Episode ${episode.episodeNumber}`;
}

/** Prüft die Antwort der API grob, damit eine unerwartete Form nicht die Seite sprengt. */
export function readUpNextItems(payload: unknown): UpNextItem[] | undefined {
  const items = (payload as { items?: unknown } | null | undefined)?.items;
  return Array.isArray(items) ? (items as UpNextItem[]) : undefined;
}
