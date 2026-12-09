/** Default-Zeitzone für «heute» bei Erinnerungen (ALERTS_TIMEZONE). */
export const DEFAULT_ALERTS_TIMEZONE = "Europe/Zurich";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Ob `timeZone` eine von Intl unterstützte IANA-Zeitzone ist. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Kalenderdatum (YYYY-MM-DD) des Zeitpunkts `date` in der Zeitzone `timeZone`. */
export function localDateKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/**
 * Kalenderdatum (YYYY-MM-DD) eines gespeicherten Termins. Termine (Episode.airDate,
 * Kinostart, digitaler Termin) werden als UTC-Mitternacht gespeichert, massgebend ist
 * also das UTC-Datum.
 */
export function utcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Tagesnummer (Tage seit 1970-01-01) eines Kalenderdatums YYYY-MM-DD. */
export function dayNumber(key: string): number {
  const [year, month, day] = key.split("-").map(Number);
  return Math.round(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1) / DAY_MS);
}

/** UTC-Mitternacht eines Kalenderdatums YYYY-MM-DD, verschoben um `offsetDays`. */
export function utcMidnight(key: string, offsetDays = 0): Date {
  return new Date((dayNumber(key) + offsetDays) * DAY_MS);
}
