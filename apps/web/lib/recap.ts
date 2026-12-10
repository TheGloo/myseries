/**
 * Wochenrückblick (GET /me/recap?week=2026-W50): Typen und Hilfen für die Anzeige.
 */

export interface RecapTitle {
  id: string;
  name: string;
  posterPath: string | null;
}

export interface RecapTotals {
  episodes: number;
  movies: number;
  minutes: number;
}

export interface RecapDay {
  date: string;
  episodes: number;
  movies: number;
}

export interface WeeklyRecap extends RecapTotals {
  week: string;
  weekStart: string;
  previousWeek: string;
  nextWeek: string | null;
  isCurrentWeek: boolean;
  previous: RecapTotals;
  days: RecapDay[];
  topSeries: (RecapTitle & { episodes: number })[];
  moviesWatched: RecapTitle[];
  finishedSeries: RecapTitle[];
  streakDays: number;
}

const WEEK_PATTERN = /^\d{4}-W\d{2}$/;

/** Woche aus `?week=` (nur das Format wird geprüft, den Rest prüft die API). */
export function readWeekParam(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw && WEEK_PATTERN.test(raw) ? raw : null;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

function list<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function totals(value: unknown): RecapTotals {
  const data = (value ?? {}) as Partial<RecapTotals>;
  return {
    episodes: count(data.episodes),
    movies: count(data.movies),
    minutes: count(data.minutes),
  };
}

/** Prüft die Antwort grob; `undefined` bei unerwarteter Form. */
export function readRecap(value: unknown): WeeklyRecap | undefined {
  const data = value as Partial<WeeklyRecap> | null | undefined;
  if (!data || typeof data.week !== "string" || typeof data.weekStart !== "string") {
    return undefined;
  }
  return {
    ...totals(data),
    week: data.week,
    weekStart: data.weekStart,
    previousWeek: typeof data.previousWeek === "string" ? data.previousWeek : "",
    nextWeek: typeof data.nextWeek === "string" ? data.nextWeek : null,
    isCurrentWeek: data.isCurrentWeek === true,
    previous: totals(data.previous),
    days: list<RecapDay>(data.days).map((day) => ({
      date: String(day.date),
      episodes: count(day.episodes),
      movies: count(day.movies),
    })),
    topSeries: list<RecapTitle & { episodes: number }>(data.topSeries),
    moviesWatched: list<RecapTitle>(data.moviesWatched),
    finishedSeries: list<RecapTitle>(data.finishedSeries),
    streakDays: count(data.streakDays),
  };
}

/** Kalenderwoche aus `2026-W50`, z. B. «KW 50». */
export function weekNumberLabel(week: string): string {
  const match = /-W(\d{2})$/.exec(week);
  return match ? `KW ${Number(match[1])}` : week;
}

const rangeFull = new Intl.DateTimeFormat("de-CH", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const rangeDayMonth = new Intl.DateTimeFormat("de-CH", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

/** Zeitraum der Woche, z. B. «7.–13. Dezember 2026» oder «28. Dezember – 3. Januar 2027». */
export function weekRangeLabel(weekStart: string): string {
  const start = new Date(`${weekStart}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) {
    return weekStart;
  }
  const end = new Date(start.getTime() + 6 * 24 * 60 * 60 * 1000);
  if (start.getUTCMonth() === end.getUTCMonth()) {
    return `${start.getUTCDate()}.–${rangeFull.format(end)}`;
  }
  return `${rangeDayMonth.format(start)} – ${rangeFull.format(end)}`;
}

/** Sehzeit, z. B. «4 Std. 16 Min.», «45 Min.» oder «0 Min.». */
export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  if (hours === 0) {
    return `${rest} Min.`;
  }
  return rest === 0 ? `${hours} Std.` : `${hours} Std. ${rest} Min.`;
}

/** Veränderung zur Vorwoche, z. B. «+3 zur Vorwoche», «gleich wie Vorwoche». */
export function deltaLabel(current: number, previous: number): string {
  const delta = current - previous;
  if (delta === 0) {
    return "gleich wie Vorwoche";
  }
  return `${delta > 0 ? "+" : "−"}${Math.abs(delta)} zur Vorwoche`;
}

const weekdayShort = new Intl.DateTimeFormat("de-CH", { weekday: "short", timeZone: "UTC" });
const weekdayLong = new Intl.DateTimeFormat("de-CH", { weekday: "long", timeZone: "UTC" });

export function weekdayLabel(date: string, style: "short" | "long" = "short"): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return date;
  }
  return (style === "short" ? weekdayShort : weekdayLong).format(parsed).replace(".", "");
}

/** Eine Zeile, die die Woche zusammenfasst. */
export function recapHeadline(recap: WeeklyRecap): string {
  const top = recap.topSeries[0];
  if (recap.episodes === 0 && recap.movies === 0) {
    return recap.isCurrentWeek
      ? "Diese Woche ist noch ruhig. Zeit für eine neue Folge?"
      : "In dieser Woche hast du nichts geschaut.";
  }
  if (top && top.episodes >= 3 && top.episodes * 2 > recap.episodes) {
    return `Diese Woche gehörte ${top.name}.`;
  }
  if (recap.movies > recap.episodes) {
    return recap.movies === 1 ? "Eine Filmwoche." : `Filmwoche: ${recap.movies} Filme.`;
  }
  return recap.episodes === 1
    ? "Eine Episode diese Woche."
    : `${recap.episodes} Episoden in einer Woche.`;
}
