/** Verfügbare Farbthemen (Wert von `data-theme` am `<html>`-Element). */
export const THEMES = [
  "bordeaux",
  "toxic",
  "ozean",
  "wald",
  "mitternacht",
  "synthwave",
  "graphit",
  "kino",
  "papier",
  "polar",
  "sakura",
  "salbei",
] as const;

export type Theme = (typeof THEMES)[number];

export const DEFAULT_THEME: Theme = "bordeaux";

/**
 * Seitenhintergrund (`--color-bg` in globals.css) je Thema, für die Farbe der Browserleiste
 * (`theme-color`). Muss mit globals.css übereinstimmen.
 */
export const THEME_BACKGROUNDS: Record<Theme, string> = {
  bordeaux: "#0e0a0c",
  toxic: "#09070f",
  ozean: "#061013",
  wald: "#080e09",
  mitternacht: "#070a14",
  synthwave: "#0d0614",
  graphit: "#0c0c0d",
  kino: "#0a0908",
  papier: "#f7f3ea",
  polar: "#f2f6f9",
  sakura: "#fbf1f4",
  salbei: "#eef3ec",
};

/** Name des Cookies, in dem die Themenwahl gespeichert wird. */
export const THEME_COOKIE = "theme";

/** Cookie-Lebensdauer in Sekunden (ein Jahr). */
export const THEME_COOKIE_MAX_AGE = 31_536_000;

export function isTheme(value: unknown): value is Theme {
  return typeof value === "string" && (THEMES as readonly string[]).includes(value);
}

/** Liefert das Thema für einen (Cookie-)Wert; Unbekanntes oder Leeres ergibt das Standardthema. */
export function resolveTheme(value: string | null | undefined): Theme {
  return isTheme(value) ? value : DEFAULT_THEME;
}

/** Set-Cookie-String für `document.cookie`; `secure` bei Auslieferung über https. */
export function themeCookieString(theme: Theme, secure: boolean): string {
  const parts = [
    `${THEME_COOKIE}=${theme}`,
    "Path=/",
    `Max-Age=${THEME_COOKIE_MAX_AGE}`,
    "SameSite=Lax",
  ];
  if (secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

/** Nur im Browser: aktiviert das Thema sofort am `<html>`-Element und speichert es im Cookie. */
export function applyThemeInDocument(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", THEME_BACKGROUNDS[theme]);
  document.cookie = themeCookieString(theme, window.location.protocol === "https:");
}
