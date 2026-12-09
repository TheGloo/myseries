/** Konfiguration des Trackers aus der Umgebung (TRACKER_*). */
export interface TrackerConfig {
  /** Scheduler im Worker aktiv (TRACKER_ENABLED, Default true). */
  enabled: boolean;
  /** Abstand zwischen zwei Läufen in Stunden (TRACKER_INTERVAL_HOURS, Default 6). */
  intervalHours: number;
  /** Gleichzeitig synchronisierte Titel (TRACKER_CONCURRENCY, Default 2). */
  concurrency: number;
  /** Pause pro Worker nach jedem Titel in ms (TRACKER_DELAY_MS, Default 250). */
  delayMs: number;
}

export const TRACKER_DEFAULTS: TrackerConfig = {
  enabled: true,
  intervalHours: 6,
  concurrency: 2,
  delayMs: 250,
};

/** Obergrenzen, damit Tippfehler nicht TMDB überlasten oder den Timer sprengen. */
/** setInterval erlaubt höchstens 2^31 - 1 ms (rund 24,8 Tage). */
const MAX_INTERVAL_HOURS = 24 * 24;
const MAX_CONCURRENCY = 20;
const MAX_DELAY_MS = 60_000;

export interface TrackerConfigResult {
  config: TrackerConfig;
  /** Variablen mit ungültigem Wert (Default wird verwendet). Enthält nie den Wert selbst. */
  invalid: (keyof typeof ENV_NAMES)[];
}

const ENV_NAMES = {
  TRACKER_ENABLED: "enabled",
  TRACKER_INTERVAL_HOURS: "intervalHours",
  TRACKER_CONCURRENCY: "concurrency",
  TRACKER_DELAY_MS: "delayMs",
} as const;

/**
 * Liest die TRACKER_*-Variablen. Fehlende Werte ergeben den Default, ungültige
 * ebenfalls (der Worker startet trotzdem); sie werden in `invalid` gemeldet.
 */
export function loadTrackerConfig(source: NodeJS.ProcessEnv = process.env): TrackerConfigResult {
  const invalid: TrackerConfigResult["invalid"] = [];
  const read = <T>(name: keyof typeof ENV_NAMES, parse: (raw: string) => T | undefined): T => {
    const fallback = TRACKER_DEFAULTS[ENV_NAMES[name]] as T;
    const raw = source[name]?.trim();
    if (raw === undefined || raw === "") {
      return fallback;
    }
    const value = parse(raw);
    if (value === undefined) {
      invalid.push(name);
      return fallback;
    }
    return value;
  };

  const config: TrackerConfig = {
    enabled: read("TRACKER_ENABLED", parseBoolean),
    intervalHours: read("TRACKER_INTERVAL_HOURS", (raw) => {
      const n = Number(raw);
      return Number.isFinite(n) && n > 0 && n <= MAX_INTERVAL_HOURS ? n : undefined;
    }),
    concurrency: read("TRACKER_CONCURRENCY", (raw) => {
      const n = Number(raw);
      return Number.isInteger(n) && n >= 1 && n <= MAX_CONCURRENCY ? n : undefined;
    }),
    delayMs: read("TRACKER_DELAY_MS", (raw) => {
      const n = Number(raw);
      return Number.isInteger(n) && n >= 0 && n <= MAX_DELAY_MS ? n : undefined;
    }),
  };
  return { config, invalid };
}

function parseBoolean(raw: string): boolean | undefined {
  const value = raw.toLowerCase();
  if (["true", "1", "yes", "on"].includes(value)) {
    return true;
  }
  if (["false", "0", "no", "off"].includes(value)) {
    return false;
  }
  return undefined;
}
