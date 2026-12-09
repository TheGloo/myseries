# MySeries Design-System

Fundament für alle Seiten von `apps/web`. Tokens und Basis-Stile stehen in
[`app/globals.css`](app/globals.css), die Themenlogik in [`lib/theme.ts`](lib/theme.ts).

## Themen

| Thema      | Auswahl                                          | Charakter                   |
| ---------- | ------------------------------------------------ | --------------------------- |
| `bordeaux` | Standard (`:root` und `[data-theme="bordeaux"]`) | Bordeauxrot mit Gold-Akzent |
| `toxic`    | `[data-theme="toxic"]`                           | Violett mit Neongrün-Akzent |

- Beide Themen sind dunkel (`color-scheme: dark`).
- Das Thema steht im Cookie `theme` (Path=/, Max-Age=31536000, SameSite=Lax, Secure bei https).
  Das Root-Layout liest es serverseitig (`cookies()` aus `next/headers`) und rendert
  `<html data-theme="…">` – kein Inline-Script, kein Flackern.
- Unbekannte oder leere Cookie-Werte ergeben `bordeaux` (`resolveTheme`, Whitelist `THEMES`).
- Der Umschalter `components/ThemeSwitcher.tsx` (Radiogruppe, Pfeiltasten/Home/End) setzt
  `document.documentElement.dataset.theme` sofort und schreibt das Cookie.

## Tokens

### Farben (je Thema)

| Token                      | bordeaux  | toxic     | Verwendung                                    |
| -------------------------- | --------- | --------- | --------------------------------------------- |
| `--color-bg`               | `#1a0a0f` | `#12061d` | Seitenhintergrund                             |
| `--color-surface`          | `#2a1018` | `#22103a` | Karten, Header, Eingabefelder, Panels         |
| `--color-surface-2`        | `#3a1823` | `#2f1a4d` | Sekundär-Buttons, Hover, Platzhalter          |
| `--color-border`           | `#7a4453` | `#6a4f94` | Dekorative Linien (Trenner, Kartenrand)       |
| `--color-border-strong`    | `#a46878` | `#8f73bd` | Ränder von Bedienelementen (≥ 3:1)            |
| `--color-text`             | `#f3e9dc` | `#efe8ff` | Fliesstext                                    |
| `--color-text-muted`       | `#c4ada3` | `#b8a6d9` | Sekundärtext, Hinweise                        |
| `--color-primary`          | `#8e2440` | `#8b2cf5` | Primär-Buttons, Flächen (nicht als Textfarbe) |
| `--color-primary-hover`    | `#a12c4b` | `#9a45f7` | Hover von Primär-Buttons                      |
| `--color-primary-contrast` | `#ffffff` | `#ffffff` | Text auf `primary`                            |
| `--color-accent`           | `#d4af37` | `#39ff14` | Links, Fokus-Ring, Hervorhebungen             |
| `--color-accent-contrast`  | `#1a0a0f` | `#12061d` | Text auf `accent` (dunkel auf Gold/Grün)      |
| `--color-danger`           | `#ff8a8a` | `#ff7a9a` | Fehlertexte, Gefahr-Buttons                   |
| `--color-danger-contrast`  | `#1a0a0f` | `#12061d` | Text auf `danger`                             |
| `--color-success`          | `#86d993` | `#5ee89a` | Erfolgsmeldungen                              |
| `--color-focus`            | = accent  | = accent  | `:focus-visible`-Ring                         |

### Themenunabhängig

| Gruppe        | Tokens                                                                                         |
| ------------- | ---------------------------------------------------------------------------------------------- |
| Schrift       | `--font-sans` (Systemschriften), `--font-mono`, `--line-height` (1.5)                          |
| Schriftgrösse | `--font-size-xs` 0.75rem, `-sm` 0.875rem, `-md` 1rem, `-lg` 1.25rem, `-xl` 1.5rem, `-2xl` 2rem |
| Abstände      | `--space-1` 0.25rem, `-2` 0.5rem, `-3` 0.75rem, `-4` 1rem, `-5` 1.5rem, `-6` 2rem, `-7` 3rem   |
| Radien        | `--radius-sm` 4px, `--radius-md` 6px, `--radius-lg` 12px, `--radius-full` 999px                |
| Schatten      | `--shadow-sm`, `--shadow-md`, `--shadow-lg`                                                    |
| Layout        | `--content-max-width` 1100px, `--focus-ring-width` 3px                                         |
| Breakpoints   | `--bp-sm` 480px, `--bp-md` 768px, `--bp-lg` 1024px, `--bp-xl` 1280px                           |

Breakpoints sind nur dokumentierte Werte: Custom Properties funktionieren in `@media` nicht, daher
die Zahl direkt schreiben, z. B. `@media (min-width: 768px)`.

Keine externen Fonts: es wird ausschliesslich der System-Schrift-Stack verwendet.

## Kontrast (WCAG 2.1)

Anforderung AA: Text ≥ 4.5:1, Bedienelemente und Fokus-Indikatoren ≥ 3:1. Berechnet mit der
WCAG-Formel für relative Leuchtdichte.

| Paar                                 | bordeaux | toxic   | Ziel  |
| ------------------------------------ | -------- | ------- | ----- |
| `text` / `bg`                        | 15.99:1  | 16.51:1 | 4.5:1 |
| `text` / `surface`                   | 14.76:1  | 14.67:1 | 4.5:1 |
| `text` / `surface-2`                 | 13.11:1  | 12.83:1 | 4.5:1 |
| `text-muted` / `bg`                  | 9.00:1   | 8.88:1  | 4.5:1 |
| `text-muted` / `surface`             | 8.31:1   | 7.89:1  | 4.5:1 |
| `primary-contrast` / `primary`       | 8.48:1   | 5.56:1  | 4.5:1 |
| `primary-contrast` / `primary-hover` | 7.05:1   | 4.60:1  | 4.5:1 |
| `accent-contrast` / `accent`         | 9.13:1   | 14.48:1 | 4.5:1 |
| `accent` (Links) / `bg`              | 9.13:1   | 14.48:1 | 4.5:1 |
| `accent` (Links) / `surface`         | 8.42:1   | 12.87:1 | 4.5:1 |
| `danger` / `bg`                      | 8.46:1   | 7.95:1  | 4.5:1 |
| `danger` / `surface`                 | 7.80:1   | 7.07:1  | 4.5:1 |
| `danger-contrast` / `danger`         | 8.46:1   | 7.95:1  | 4.5:1 |
| `success` / `bg`                     | 11.30:1  | 12.61:1 | 4.5:1 |
| Fokus-Ring (`accent`) / `bg`         | 9.13:1   | 14.48:1 | 3:1   |
| Fokus-Ring (`accent`) / `surface`    | 8.42:1   | 12.87:1 | 3:1   |
| `border-strong` / `surface`          | 4.07:1   | 4.45:1  | 3:1   |
| `border-strong` / `surface-2`        | 3.62:1   | 3.89:1  | 3:1   |

`primary` ist als Textfarbe auf `bg` ungeeignet (zu dunkel) – für farbigen Text `accent` verwenden.
`--color-border` ist rein dekorativ (Trenner) und muss daher kein 3:1 erreichen.

## Basis-Stile (globals.css)

- **Buttons:** `.btn` plus Variante `.btn-primary`, `.btn-secondary`, `.btn-text`, `.btn-danger`;
  `:disabled` bzw. `aria-disabled="true"` werden abgeschwächt. Buttons ohne Klasse erhalten
  den Sekundär-Stil (Übergang für bestehende Seiten).
- **Formulare:** `input`, `select`, `textarea` mit Token-Farben; Checkboxen/Radios über
  `accent-color`. `FormField` rendert Hinweis (`.form-hint`) und Fehler (`.form-error`, verknüpft
  über `aria-describedby`, Feld mit `aria-invalid`).
- **Karte:** `.card`. **Badge:** `.badge`, `.badge-accent`, `.badge-primary`.
  **Tabelle:** `.table`.
- **Links:** `accent`, unterstrichen. **Fokus:** `:focus-visible` mit 3px-Ring in `accent`.
- **Hilfsklassen:** `.muted`, `.visually-hidden`, `.notice`, `.error`.

## Komponenten

### PosterGrid

`components/PosterGrid.tsx` (Stile in `PosterGrid.module.css`) ist das wiederverwendbare
Poster-Raster für Startseite, Suche, Watchlists und Profile.

```tsx
import { PosterGrid } from "@/components/PosterGrid";
import { tmdbImageUrl } from "@/lib/format";

<PosterGrid
  ariaLabel="Beliebte Serien"
  items={titles.map((t) => ({
    id: t.publicId,
    href: `/titles/${t.publicId}`,
    title: t.name,
    posterUrl: tmdbImageUrl(t.posterPath, "w342"),
    subtitle: releaseYear(t.firstAirDate) ?? undefined,
    badge: t.isNew ? <span className="badge badge-accent">Neu</span> : undefined,
  }))}
/>;
```

- Rendert `<ul>`/`<li>` mit je einem Link (Poster, Titel, optional Untertitel). `ariaLabel`
  beschriftet die Liste; eine leere `items`-Liste ergibt eine leere Liste.
- Spalten: 2 (Handy), 3 ab 480px, 4 ab 768px, 5 ab 1024px, 6 ab 1280px.
- Poster im Seitenverhältnis 2:3 über `next/image` (`fill`, `loading="lazy"`, alt = Titel).
  `posterUrl` muss eine vollständige URL auf `image.tmdb.org` sein (siehe `images.remotePatterns`
  in `next.config.ts`), am einfachsten über `tmdbImageUrl(path, "w342")`.
- Ohne `posterUrl`: Platzhalter-Fläche `surface-2` mit den Initialen des Titels, ohne externe
  Ressourcen.
- `badge` wird oben rechts über dem Poster angezeigt (z. B. `.badge`).
- Hover und `:focus-visible`: Rahmen in `accent`, leichte Anhebung; bei
  `prefers-reduced-motion: reduce` ohne Bewegung.

## Konventionen

1. Seiten und Komponenten verwenden **nur Tokens** (`var(--color-…)`, `var(--space-…)` usw.),
   keine festen Farb- oder Abstandswerte.
2. Seitenspezifische Stile gehören in **CSS Modules** neben die Komponente
   (`Komponente.module.css`).
3. `app/globals.css` wird von Folgetasks **nicht erweitert**. Neue Tokens oder Basis-Stile nur
   über einen eigenen Design-System-Task inkl. Nachtrag in dieser Datei und Kontrastprüfung.
4. Neue Farbpaare müssen in beiden Themen WCAG AA erfüllen und in der Kontrasttabelle stehen.
5. Klassenbasierte Altstile in `globals.css` (Abschnitt «Bestehende Komponenten») werden bei der
   Überarbeitung der jeweiligen Seite in CSS Modules verschoben und dann entfernt.
