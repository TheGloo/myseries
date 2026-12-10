/**
 * «Demnächst» (GET /me/upcoming): künftige Termine der Titel in den eigenen Watchlists.
 * Typen und Formatierung für die Seite /demnaechst.
 */

export type UpcomingKind = "episodes" | "theatrical" | "digital" | "release";

export interface UpcomingEntry {
  /** Kalenderdatum YYYY-MM-DD. */
  date: string;
  kind: UpcomingKind;
  title: { id: string; type: "movie" | "tv"; name: string; posterPath: string | null };
  seasonNumber: number | null;
  episodes: { episodeNumber: number; name: string }[];
}

export interface UpcomingResult {
  from: string;
  until: string;
  entries: UpcomingEntry[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function utcDate(key: string): Date {
  return new Date(`${key}T00:00:00Z`);
}

const monthFormat = new Intl.DateTimeFormat("de-CH", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
// Feste Abkürzungen statt Intl («short» unterscheidet sich je nach ICU-Version, z. B. «Dez»/«Dez.»).
const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const MONTHS = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const longDateFormat = new Intl.DateTimeFormat("de-CH", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** Monatsüberschrift, z. B. «Dezember 2026». */
export function monthLabel(date: string): string {
  return monthFormat.format(utcDate(date));
}

/** Teile für das Datums-Kästchen: Wochentag («Do»), Tag («24»), Monat («Dez»). */
export function dateParts(date: string): { weekday: string; day: string; month: string } {
  const value = utcDate(date);
  return {
    weekday: WEEKDAYS[value.getUTCDay()] ?? "",
    day: String(value.getUTCDate()),
    month: MONTHS[value.getUTCMonth()] ?? "",
  };
}

/** Ausgeschriebenes Datum für Screenreader, z. B. «Donnerstag, 24. Dezember 2026». */
export function longDate(date: string): string {
  return longDateFormat.format(utcDate(date));
}

/** «Heute» bzw. «Morgen» relativ zu `today` (YYYY-MM-DD), sonst `null`. */
export function relativeDay(date: string, today: string): string | null {
  const diff = Math.round((utcDate(date).getTime() - utcDate(today).getTime()) / DAY_MS);
  if (diff === 0) return "Heute";
  if (diff === 1) return "Morgen";
  return null;
}

/** Episodennummern kompakt: «1–8» bei lückenloser Folge, sonst «1, 3, 5». */
export function episodeRange(numbers: number[]): string {
  if (numbers.length === 0) return "";
  const sorted = [...numbers].sort((a, b) => a - b);
  const first = sorted[0] ?? 0;
  const last = sorted[sorted.length - 1] ?? 0;
  const consecutive = last - first === sorted.length - 1;
  return consecutive && sorted.length > 1 ? `${first}–${last}` : sorted.join(", ");
}

/** Beschreibung eines Termins, z. B. «Staffel 2, Episode 5: Der Plan» oder «Kinostart». */
export function describeEntry(entry: UpcomingEntry): string {
  switch (entry.kind) {
    case "theatrical":
      return "Kinostart";
    case "digital":
      return "Digital erhältlich (Stream, Kauf oder Miete)";
    case "release":
      return "Erscheint";
    case "episodes": {
      const season = `Staffel ${entry.seasonNumber ?? 0}`;
      const [only] = entry.episodes;
      if (entry.episodes.length === 1 && only) {
        return `${season}, Episode ${only.episodeNumber}: ${only.name}`;
      }
      const numbers = entry.episodes.map((episode) => episode.episodeNumber);
      return `${season}, Episoden ${episodeRange(numbers)} (${entry.episodes.length} Episoden)`;
    }
  }
}

/** Gruppiert die (bereits sortierten) Einträge nach Monat, Reihenfolge bleibt erhalten. */
export function groupByMonth(
  entries: UpcomingEntry[],
): { month: string; entries: UpcomingEntry[] }[] {
  const groups: { month: string; entries: UpcomingEntry[] }[] = [];
  for (const entry of entries) {
    const month = entry.date.slice(0, 7);
    const last = groups[groups.length - 1];
    if (last && last.month === month) {
      last.entries.push(entry);
    } else {
      groups.push({ month, entries: [entry] });
    }
  }
  return groups;
}

/** Prüft die Antwort der API grob. */
export function readUpcoming(payload: unknown): UpcomingResult | undefined {
  const value = payload as Partial<UpcomingResult> | null | undefined;
  if (
    !value ||
    typeof value.from !== "string" ||
    typeof value.until !== "string" ||
    !Array.isArray(value.entries)
  ) {
    return undefined;
  }
  return { from: value.from, until: value.until, entries: value.entries };
}
