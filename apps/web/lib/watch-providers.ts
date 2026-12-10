/** «Wo schauen?»: Streaming-, Leih- und Kaufangebote eines Titels (GET /titles/:id/providers). */

export interface WatchProvider {
  id: number;
  name: string;
  logoPath: string | null;
}

export type WatchOfferKind = "flatrate" | "free" | "ads" | "rent" | "buy";

export interface WatchProviders extends Record<WatchOfferKind, WatchProvider[]> {
  /** ISO-Ländercode der Angebote, z. B. `CH`. */
  region: string;
  /** Übersichtsseite bei TMDB mit Links zu den Anbietern; `null` ohne Angebote. */
  link: string | null;
}

/** Angebotsarten in der Reihenfolge der Anzeige, mit Überschrift. */
export const WATCH_OFFER_GROUPS: readonly { kind: WatchOfferKind; label: string }[] = [
  { kind: "flatrate", label: "Im Abo" },
  { kind: "free", label: "Kostenlos" },
  { kind: "ads", label: "Mit Werbung" },
  { kind: "rent", label: "Leihen" },
  { kind: "buy", label: "Kaufen" },
];

const REGION_NAMES: Record<string, string> = {
  CH: "der Schweiz",
  DE: "Deutschland",
  AT: "Österreich",
};

/** «der Schweiz», «Deutschland» usw. für Sätze wie «Angebote in …». */
export function regionName(region: string): string {
  return REGION_NAMES[region] ?? region;
}

function readProvider(value: unknown): WatchProvider | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { id, name, logoPath } = value as Record<string, unknown>;
  if (typeof id !== "number" || typeof name !== "string" || name === "") {
    return null;
  }
  return { id, name, logoPath: typeof logoPath === "string" && logoPath ? logoPath : null };
}

/** Prüft die API-Antwort; `null`, wenn sie nicht die erwartete Form hat. */
export function readWatchProviders(value: unknown): WatchProviders | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.region !== "string") {
    return null;
  }
  const result: WatchProviders = {
    region: raw.region,
    link: typeof raw.link === "string" && /^https:\/\//.test(raw.link) ? raw.link : null,
    flatrate: [],
    free: [],
    ads: [],
    rent: [],
    buy: [],
  };
  for (const { kind } of WATCH_OFFER_GROUPS) {
    const list = raw[kind];
    if (!Array.isArray(list)) {
      return null;
    }
    result[kind] = list.map(readProvider).filter((p): p is WatchProvider => p !== null);
  }
  return result;
}

/** `true`, wenn es mindestens ein Angebot gibt. */
export function hasOffers(providers: WatchProviders): boolean {
  return WATCH_OFFER_GROUPS.some(({ kind }) => providers[kind].length > 0);
}
