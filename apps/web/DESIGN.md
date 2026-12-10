# MySeries Design-System

Fundament für alle Seiten von `apps/web`. Tokens und Basis-Stile stehen in
[`app/globals.css`](app/globals.css), die Themenlogik in [`lib/theme.ts`](lib/theme.ts).

## Themen

| Thema         | Auswahl                                          | Charakter                                      |
| ------------- | ------------------------------------------------ | ---------------------------------------------- |
| `bordeaux`    | Standard (`:root` und `[data-theme="bordeaux"]`) | Fast schwarz, Weinrot/Rosé mit Gold-Akzent     |
| `toxic`       | `[data-theme="toxic"]`                           | Fast schwarz, Violett mit Neongrün-Akzent      |
| `ozean`       | `[data-theme="ozean"]`                           | Dunkel, Tiefsee-Petrol mit Koralle-Akzent      |
| `wald`        | `[data-theme="wald"]`                            | Dunkel, Tannengrün mit Orange-Akzent           |
| `mitternacht` | `[data-theme="mitternacht"]`                     | Dunkel, Nachtblau mit Eisblau-Akzent           |
| `synthwave`   | `[data-theme="synthwave"]`                       | Dunkel, Retro-Magenta mit Cyan-Akzent          |
| `graphit`     | `[data-theme="graphit"]`                         | Dunkel, Neutrales Anthrazit mit Orange         |
| `kino`        | `[data-theme="kino"]`                            | Dunkel, Schwarz wie der Kinosaal, Popcorn-Gelb |
| `papier`      | `[data-theme="papier"]`                          | Hell, warmes Papier mit Tintenblau             |
| `polar`       | `[data-theme="polar"]`                           | Hell, kühles Eisweiss mit Petrol               |
| `sakura`      | `[data-theme="sakura"]`                          | Hell, Kirschblüten-Rosa mit Pflaume            |
| `salbei`      | `[data-theme="salbei"]`                          | Hell, Salbeigrün mit Terrakotta                |

- Acht Themen sind dunkel (`color-scheme: dark`), `papier`, `polar`, `sakura` und `salbei` sind
  hell (`color-scheme: light`, eigene, leichtere `--shadow-*`). Die Farbwerte aller Themen stehen
  in `globals.css`; die Tabellen unten zeigen exemplarisch `bordeaux` und `toxic`.
- Die Kontrastpaare aus der Kontrasttabelle prüft `lib/theme-palettes.test.ts` für **alle**
  Themen direkt in `globals.css` (WCAG AA). Neue Themen brauchen ausserdem einen Eintrag in
  `THEMES`, `THEME_BACKGROUNDS` (gleich `--color-bg`, für `theme-color`), `THEME_INFO` im
  `ThemeSwitcher` und eine `--theme-preview-…`-Vorschau.
- Die Farbe der Browserleiste (`theme-color`) folgt dem Thema: serverseitig über
  `generateViewport` im Root-Layout, beim Umschalten setzt `applyThemeInDocument` das Meta-Tag.
- Das Thema steht im Cookie `theme` (Path=/, Max-Age=31536000, SameSite=Lax, Secure bei https).
  Das Root-Layout liest es serverseitig (`cookies()` aus `next/headers`) und rendert
  `<html data-theme="…">` – kein Inline-Script, kein Flackern.
- Unbekannte oder leere Cookie-Werte ergeben `bordeaux` (`resolveTheme`, Whitelist `THEMES`).
- Die Auswahl `components/ThemeSwitcher.tsx` liegt unter Einstellungen → Darstellung
  (`/einstellungen/darstellung`, nicht mehr in der Kopfzeile): Radiogruppe aus Karten mit
  Farbvorschau, Name, Beschreibung und sichtbarem «Aktiv» (Pfeiltasten/Home/End). Sie setzt
  `document.documentElement.dataset.theme` sofort und schreibt das Cookie.

## Gestaltung

Moderne, dunkle Streaming-Optik (Redesign Dezember 2026):

- **Flächen:** fast schwarzer Hintergrund mit zwei weichen Lichtkegeln oben (`--glow-1`,
  `--glow-2` im `body`), Karten mit leichtem Verlauf, feine Ränder in `border`, grosse Radien.
- **Bedienelemente:** Buttons als Pills, Primär-Buttons mit Verlauf (`--gradient-primary`) und
  farbigem Schatten; Eingabefelder mind. 2.75rem hoch, Fokus mit Ring plus Schein.
- **Marke:** Logo-Marke (Play-Symbol auf `--gradient-primary`) und Wortmarke in Verlaufsschrift
  (`--gradient-brand`). Bei `forced-colors: active` fällt Verlaufsschrift auf `CanvasText` zurück.
- **Kopfzeile:** fixiert (`position: sticky`), halbtransparent mit Unschärfe (Glas).
- **Bewegung:** kurze Übergänge mit `--ease-out`; alles Bewegte hat eine Variante für
  `prefers-reduced-motion: reduce` (keine Transformationen, keine Animationen).

## Tokens

### Farben (je Thema)

| Token                      | bordeaux  | toxic     | Verwendung                                     |
| -------------------------- | --------- | --------- | ---------------------------------------------- |
| `--color-bg`               | `#0e0a0c` | `#09070f` | Seitenhintergrund                              |
| `--color-surface`          | `#18111a` | `#130f1e` | Karten, Panels, Eingabefelder                  |
| `--color-surface-2`        | `#231a25` | `#1d172d` | Sekundär-Buttons, Hover, Platzhalter           |
| `--color-border`           | `#3a2c38` | `#30284a` | Dekorative Linien (Trenner, Kartenrand)        |
| `--color-border-strong`    | `#7f6879` | `#6e62a0` | Ränder von Bedienelementen (≥ 3:1)             |
| `--color-text`             | `#f8f1f3` | `#f2eeff` | Fliesstext                                     |
| `--color-text-muted`       | `#b8a8b2` | `#ada3cb` | Sekundärtext, Hinweise, inaktive Navigation    |
| `--color-primary`          | `#c8174f` | `#7434e6` | Primär-Flächen (nicht als Textfarbe)           |
| `--color-primary-hover`    | `#d6265c` | `#8143f0` | Hover von Primär-Flächen                       |
| `--color-primary-contrast` | `#ffffff` | `#ffffff` | Text auf `primary` und `gradient-primary`      |
| `--color-accent`           | `#f5c04e` | `#a6ff3d` | Links, Fokus-Ring, Hervorhebungen, Fortschritt |
| `--color-accent-contrast`  | `#1a0f0a` | `#0c0814` | Text auf `accent`                              |
| `--color-danger`           | `#ff7a8c` | `#ff7a9c` | Fehlertexte, Gefahr-Buttons                    |
| `--color-danger-contrast`  | `#14090d` | `#0c0814` | Text auf `danger`                              |
| `--color-success`          | `#5fdc8f` | `#5fe39a` | Erfolgsmeldungen                               |
| `--color-focus`            | = accent  | = accent  | `:focus-visible`-Ring                          |

### Verläufe und Leuchten (je Thema)

| Token                      | bordeaux                   | toxic                     | Verwendung                        |
| -------------------------- | -------------------------- | ------------------------- | --------------------------------- |
| `--gradient-primary`       | `#c8174f` → `#c92a3a`      | `#7434e6` → `#a22bcf`     | Primär-Buttons, Logo, Symbole     |
| `--gradient-primary-hover` | `#d6265c` → `#d63a3f`      | `#8143f0` → `#ad38d8`     | Hover von Primär-Buttons          |
| `--gradient-brand`         | `#ffd27a` → `#ff6f8e`      | `#c6ff6b` → `#b79dff`     | Wortmarke, Hero-Titel (Text-Clip) |
| `--glow-1`, `--glow-2`     | primary 22 % / accent 10 % | primary 26 % / accent 8 % | Lichtkegel im Seitenhintergrund   |

Text auf `--gradient-primary` ist immer `--color-primary-contrast` (siehe Kontrasttabelle, beide
Enden des Verlaufs geprüft).

### Themenunabhängig

| Gruppe        | Tokens                                                                                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schrift       | `--font-sans` (Systemschriften, «Segoe UI Variable Text» zuerst), `--font-display` (Überschriften), `--font-mono`                                                |
| Zeilen        | `--line-height` 1.55, `--line-height-tight` 1.15, `--letter-spacing-tight` -0.02em, `--letter-spacing-wide` 0.08em                                               |
| Schriftgrösse | `--font-size-xs` 0.75rem, `-sm` 0.875rem, `-md` 1rem, `-lg` 1.25rem, `-xl` 1.5rem, `-2xl` 2rem, `-3xl` clamp(2.25–3.5rem), `--font-size-display` clamp(3–5.5rem) |
| Abstände      | `--space-1` 0.25rem, `-2` 0.5rem, `-3` 0.75rem, `-4` 1rem, `-5` 1.5rem, `-6` 2rem, `-7` 3rem, `-8` 4.5rem                                                        |
| Radien        | `--radius-sm` 8px, `--radius-md` 12px, `--radius-lg` 18px, `--radius-xl` 28px, `--radius-full` 999px                                                             |
| Schatten      | `--shadow-sm`, `--shadow-md`, `--shadow-lg` (weich, für dunkle Flächen)                                                                                          |
| Bewegung      | `--ease-out` cubic-bezier(0.22, 1, 0.36, 1), `--duration-fast` 150ms, `--duration-base` 250ms                                                                    |
| Layout        | `--content-max-width` 2000px, `--page-gutter` clamp(space-4, 4vw, space-7), `--header-height` 4rem, `--focus-ring-width` 3px                                     |
| Breakpoints   | `--bp-sm` 480px, `--bp-md` 768px, `--bp-lg` 1024px, `--bp-xl` 1280px, `--bp-2xl` 1600px, `--bp-3xl` 1920px                                                       |

Zusätzlich gibt es je Thema `--theme-preview-<thema>` (feste Streifen bg | primary | accent des
Zielthemas) für die Farbvorschau im `ThemeSwitcher`.

Das Grundlayout ist fluid: `main`, die Leiste der Kopfzeile (`SiteHeader .bar`) und der
Innenbereich der Fusszeile (`SiteFooter .inner`) nutzen alle `max-width: var(--content-max-width)`
und als seitlichen Innenabstand `var(--page-gutter)`, damit ihre Kanten auf jeder Breite bündig
sind. Der Deckel von 2000px greift nur auf Ultrawide-Monitoren.

Sticky Footer: `body` ist eine Flex-Spalte mit `min-height: 100dvh` (Fallback `100vh`), `main` hat
`flex: 1`. Auf kurzen Seiten steht die Fusszeile so am unteren Fensterrand, ohne Scrollbalken. Die
Fusszeile ist bewusst kompakt (einzeilig ab 768px, kein Aussenabstand oben; den Abstand liefert
der Innenabstand von `main`), damit Seiten, die knapp ins Fenster passen, nicht scrollen.

Seiten setzen keine eigene Seitenbreite: Titel-Detail, Profil, Freunde, Watchlists und Startseite
nutzen die volle Inhaltsbreite und verteilen Karten bzw. Listen auf breiten Screens mehrspaltig
(Freundeslisten ab 1024px als Raster mit mind. 22rem, Watchlist-Übersicht 3/4/5 Spalten ab
1024/1600/1920px, Schnellzugriff der Startseite ab 1024px `auto-fit`). Bewusst schmal bleiben nur
Formulare und Fliesstext: AuthCard, Einstellungs-Formulare, Suchfelder und kleine Formulare
(max. 40rem), Fliesstext wie die Inhaltsangabe max. `75ch`.

Breakpoints sind nur dokumentierte Werte: Custom Properties funktionieren in `@media` nicht, daher
die Zahl direkt schreiben, z. B. `@media (min-width: 768px)`.

Keine externen Fonts: es wird ausschliesslich der System-Schrift-Stack verwendet (die CSP erlaubt
nur `font-src 'self'`).

## Kontrast (WCAG 2.1)

Anforderung AA: Text ≥ 4.5:1, Bedienelemente und Fokus-Indikatoren ≥ 3:1. Berechnet mit der
WCAG-Formel für relative Leuchtdichte.

| Paar                                                     | bordeaux | toxic   | Ziel  |
| -------------------------------------------------------- | -------- | ------- | ----- |
| `text` / `bg`                                            | 17.68:1  | 17.59:1 | 4.5:1 |
| `text` / `surface`                                       | 16.64:1  | 16.55:1 | 4.5:1 |
| `text` / `surface-2`                                     | 15.14:1  | 15.21:1 | 4.5:1 |
| `text-muted` / `bg`                                      | 8.70:1   | 8.46:1  | 4.5:1 |
| `text-muted` / `surface`                                 | 8.19:1   | 7.96:1  | 4.5:1 |
| `text-muted` / `surface-2`                               | 7.45:1   | 7.32:1  | 4.5:1 |
| `primary-contrast` / `primary`                           | 5.69:1   | 6.22:1  | 4.5:1 |
| `primary-contrast` / `primary-hover`                     | 4.89:1   | 5.26:1  | 4.5:1 |
| `primary-contrast` / `gradient-primary` (Endfarbe)       | 5.42:1   | 5.55:1  | 4.5:1 |
| `primary-contrast` / `gradient-primary-hover` (Endfarbe) | 4.63:1   | 4.85:1  | 4.5:1 |
| `accent-contrast` / `accent`                             | 11.22:1  | 16.02:1 | 4.5:1 |
| `accent` (Links) / `bg`                                  | 11.74:1  | 16.20:1 | 4.5:1 |
| `accent` (Links) / `surface`                             | 11.05:1  | 15.24:1 | 4.5:1 |
| `accent` (Links) / `surface-2`                           | 10.06:1  | 14.01:1 | 4.5:1 |
| `danger` / `bg`                                          | 7.88:1   | 8.12:1  | 4.5:1 |
| `danger` / `surface`                                     | 7.42:1   | 7.64:1  | 4.5:1 |
| `danger-contrast` / `danger`                             | 7.83:1   | 8.03:1  | 4.5:1 |
| `success` / `bg` (auch `bg` auf `success`)               | 11.36:1  | 12.34:1 | 4.5:1 |
| `success` / `surface`                                    | 10.69:1  | 11.61:1 | 4.5:1 |
| `gradient-brand` (Schriftzug, dunkleres Ende) / `bg`     | 7.42:1   | 8.85:1  | 4.5:1 |
| Fokus-Ring (`accent`) / `bg`                             | 11.74:1  | 16.20:1 | 3:1   |
| Fokus-Ring (`accent`) / `surface`                        | 11.05:1  | 15.24:1 | 3:1   |
| `border-strong` / `bg`                                   | 3.90:1   | 3.74:1  | 3:1   |
| `border-strong` / `surface`                              | 3.67:1   | 3.51:1  | 3:1   |
| `border-strong` / `surface-2`                            | 3.34:1   | 3.23:1  | 3:1   |

`primary` ist als Textfarbe auf `bg` ungeeignet (zu dunkel) – für farbigen Text `accent` verwenden.
`--color-border` ist rein dekorativ (Trenner) und muss daher kein 3:1 erreichen.

Halbtransparente Flächen (Kopfzeile `bg` 82 %, Panels `surface` 88 %) liegen über dunklem
Hintergrund; der Titel-Backdrop ist dort, wo Text steht, zu mind. 82 % mit `bg` abgedunkelt
(gemessen im Worst Case: `text-muted` ≥ 5.9:1).

## Basis-Stile (globals.css)

- **Buttons:** `.btn` (Pill, mind. 2.5rem hoch, `font-size-sm`) plus Variante `.btn-primary`
  (Verlauf mit farbigem Schatten), `.btn-secondary`, `.btn-text`, `.btn-danger`; kurzes Eindrücken
  bei `:active`. `:disabled` bzw. `aria-disabled="true"` werden abgeschwächt. Es gibt keinen
  Fallback-Stil für Buttons ohne Klasse.
- **Formulare:** `input`, `select`, `textarea` mit Token-Farben, mind. 2.75rem hoch, Radius `sm`,
  Fokus mit Ring in `focus` plus Schein; `select` mit eigenem Pfeil. Checkboxen/Radios über
  `accent-color`. `FormField` rendert Hinweis (`.form-hint`) und Fehler (`.form-error`, verknüpft
  über `aria-describedby`, Feld mit `aria-invalid`).
- **Überschriften:** `--font-display`, enge Laufweite, `text-wrap: balance`; `h1` fluid bis 2.75rem.
- **Karte:** `.card` (Radius `lg`, leichter Verlauf). **Badge:** `.badge` (Pill mit Rand),
  `.badge-accent`, `.badge-primary` (Verlauf). **Tabelle:** `.table` (Zeilen-Hover).
- **Links:** `accent`, dezent unterstrichen (volle Farbe beim Hover). **Fokus:** `:focus-visible`
  mit 3px-Ring in `accent`.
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
- Spalten: 2 (Handy), 3 ab 480px, 4 ab 768px, 5 ab 1024px, 6 ab 1280px, 7 ab 1600px, 8 ab 1920px.
- `layout="row"`: eine einzelne Reihe mit festen Spalten (8.5rem, ab 768px 10rem), die waagrecht
  scrollt (`scroll-snap`, nur die Reihe scrollt, nicht die Seite). Innenabstand für Hover-Anhebung
  und Fokusring, seitlich per negativem Rand ausgeglichen (Poster bündig mit der Überschrift).
- Poster im Seitenverhältnis 2:3 über `next/image` (`fill`, `loading="lazy"`, alt = Titel).
  `posterUrl` muss eine vollständige URL auf `image.tmdb.org` sein (siehe `images.remotePatterns`
  in `next.config.ts`), am einfachsten über `tmdbImageUrl(path, "w342")`.
- Ohne `posterUrl`: Platzhalter-Fläche `surface-2` mit Leuchten in `primary` und den Initialen
  des Titels, ohne externe Ressourcen.
- `badge` wird oben rechts über dem Poster angezeigt (z. B. `.badge`).
- `actions` (optional): Bedienelement oben rechts auf dem Poster, ausserhalb des Links (z. B. das
  Drei-Punkte-Menü der Watchlists). Mit `actions` weicht `badge` nach oben links aus. `footer`
  steht unter dem Link (z. B. der Episodenfortschritt).
- Poster mit Radius `md`, feinem Ring (`border`) und Schatten. Hover und `:focus-visible`: Ring
  in `accent`, leichte Anhebung, Bild zoomt minimal, Glanz-Verlauf; bei
  `prefers-reduced-motion: reduce` ohne Bewegung.

### Watchlist-Gruppen

`components/WatchlistGroups.tsx` (Stile in `WatchlistGroups.module.css`): Einträge der eigenen und
freigegebenen Listen nach Status gruppiert, in der Reihenfolge Läuft, Geplant, Gesehen. Jede Gruppe
ist eine `section` mit `h2` (`--font-size-xl`, Trennlinie `border-strong`) und eigenem `PosterGrid`
(`aria-label` = Gruppenname); leere Gruppen fallen weg.

- Die ganze Überschrift ist ein Link (mind. 44px hoch, Hover `surface-2`): Punkt in der Farbe des
  Status-Badges, Name, Anzahl als Pill, rechts «›». Klick filtert über `?status=` auf die Gruppe.
- Mit aktivem Filter steht nur diese Gruppe da; rechts «Alle anzeigen», der Link führt zurück zu
  allen Gruppen. Die Filter-Chips darüber bleiben.

### Watchlist-Eintragsmenü

`components/WatchlistItemMenu.tsx` (Stile in `WatchlistItemMenu.module.css`): Drei-Punkte-Button
oben rechts auf jedem Poster der Listendetailseite (über `PosterGrid` `actions`). Das Menü enthält
«Status» (`menuitemradio`, Häkchen in `accent` beim aktuellen Status), «Verschieben nach» (nur mit
anderen eigenen Listen) und «Entfernen» in `danger`.

- Button 2.25rem rund, `bg` 72 % mit Blur und Rand `border`, damit er auf hellen und dunklen
  Postern lesbar bleibt; Trefferfläche per `::before` mind. 44px. Hover/offen: `surface-2`,
  Symbol in `accent`.
- Menü als Panel (`surface`, Radius `lg`, `shadow-lg`) unter dem Button, rechtsbündig; ragt es
  links aus dem Fenster (linke Spalte auf dem Handy), geht es linksbündig auf.
- Tastatur nach WAI-ARIA Menu Button: Fokus beim Öffnen auf dem ersten Eintrag, Pfeiltasten mit
  Umbruch, Pos1/Ende, Escape schliesst mit Fokus zurück auf den Button, Tab und Klick ausserhalb
  schliessen.

### Kopfzeile, Suche und Startseite

- `components/SiteHeader.module.css`: fixierte Kopfzeile (`position: sticky`, `z-index: 40`) mit
  `bg` 82 % und `backdrop-filter: blur`. Schriftzug = Logo-Marke (Play-Symbol, `aria-hidden`) plus
  Wortmarke; der Link heisst weiterhin «MySeries». Navigation als Pills in `text-muted`; der aktive
  Link ist gefüllt, fett und hat einen Punkt in `accent`.
- `components/SearchForm.tsx`: Pill-Suchleiste. Lupe (dekorativ) und «Suchen»-Button liegen per
  Grid in derselben Zelle über dem Feld; das Feld hat entsprechend Innenabstand. Variante `large`
  für den Hero (4rem hoch).
- `app/page.tsx`: Hero mit Kicker, Titel «MySeries» in `--font-size-display` und Verlaufsschrift,
  Lead und grosser Suche, dahinter ein Lichtkegel in `primary`. Eingeloggt: Schnellzugriff-Karten
  mit Symbol und Pfeil (`nav` «Schnellzugriff»); Gäste sehen drei Funktions-Kacheln (Watchlists,
  Alerts, Freunde) als Liste «Funktionen».
- `components/ContinueWatching.tsx`: «Weiterschauen» zwischen Hero und Schnellzugriff (nur eingeloggt,
  ohne Suche): Karten mit Poster (2:3), Name, Episoden-Badge `badge-primary` («S2 · E5»),
  `EpisodeProgress` und `btn-primary` «Gesehen». Während einer Suche ist der Hero kompakt
  (ohne Kicker und Lead, Titel `--font-size-3xl`).
- `components/TrendingSection.tsx`: «Im Trend» ganz unten (für alle, ohne Suche): Überschrift wie
  «Weiterschauen» mit Zusatz in `text-muted`, darunter `PosterGrid` mit `layout="row"` und
  Typ-Badge wie in der Suche.

### Wo schauen?

`components/WatchProviders.tsx` (Stile in `WatchProviders.module.css`) unter der Handlung auf der
Titelseite: Überschrift wie «Handlung», je Angebotsart (Im Abo, Kostenlos, Mit Werbung, Leihen,
Kaufen) ein Label in `text-muted` (Grossbuchstaben, `--letter-spacing-wide`) und Anbieter als Pills
in `surface-2` mit rundem Logo (`w92`, ohne Logo der Anfangsbuchstabe). Darunter klein die Quelle
(JustWatch) und der Link zu den Angeboten, beide in neuem Fenster mit versteckter Ansage.

### Einstellungs-Layout

`app/einstellungen/layout.tsx` (Stile in `layout.module.css`) rahmt `/einstellungen/*`;
`app/profil/layout.tsx` exportiert dasselbe Layout, damit `/profil` unter seiner URL bleibt.
Das Layout rendert `<main>`, die Seiten liefern nur Inhalt (ohne eigenes `<main>`).

- `components/SettingsNav.tsx` (Client, `usePathname`): `<nav aria-label="Einstellungen">` mit
  Profil (`/profil`), Benachrichtigungen, Privatsphäre, Darstellung, Konto. Der aktive Eintrag trägt
  `aria-current="page"` (Rand und Text in `accent`).
- Aktiver Eintrag: gefüllte Fläche, fetter Text und Punkt in `accent` (nicht nur über Farbe).
- Unter 768px: Segment-Leiste (Pill), die innerhalb der Leiste scrollt (`overflow-x: auto`),
  daher kein Seiten-Scroll ab 360px. Ab 768px: Seitenleiste (14rem, sticky unter der Kopfzeile,
  `top: calc(var(--header-height) + var(--space-4))`).

### Formulare und Schalter

- `components/SettingsForm.module.css`: gemeinsame Stile der Einstellungsformulare (`form`,
  `message` für Erfolgs-/Fehlermeldungen zusammen mit `.notice`/`.error`, `group` als Karte für
  Fieldsets, `actions`, `submit`). Submit-Buttons sind `.btn .btn-primary`, beim Speichern
  `disabled` mit `aria-busy="true"` und Spinner (ohne Animation bei reduzierter Bewegung).
- Erfolgsmeldungen stehen sichtbar in `role="status"`, Formularfehler in `role="alert"`,
  Feldfehler über `FormField` (`aria-describedby` + `aria-invalid`).
- `components/Switch.tsx`: native Checkbox mit `role="switch"` im umschliessenden Label;
  die Spur ist dekorativ. Farben: Spur `surface-2` mit Rand `border-strong`, eingeschaltet
  `accent` mit Knopf in `accent-contrast`; Fokus-Ring an der Spur.
- `components/LogoutButton.tsx`: `.btn .btn-secondary` in kompakter Grösse
  (`LogoutButton.module.css`), beim Abmelden `aria-busy`.

### Avatar

`components/Avatar.tsx` (Stile in `Avatar.module.css`): runder Avatar für Profile, Freundeslisten
und künftige Stellen (Header, Kommentare).

```tsx
<Avatar
  name={user.displayName}
  username={user.username}
  src={user.avatarUrl}
  size="md"
  decorative
/>
```

- Grössen `sm` (32px), `md` (48px), `lg` (96px, auf dem Handy 72px).
- Bild nur für hochgeladene Bilder (`/api/avatars/<id>?v=…`) oder `https`-URLs (`<img>`,
  `referrerPolicy="no-referrer"`, kein `next/image`), sonst
  Initialen auf `gradient-primary`/`primary-contrast`: erste Buchstaben von bis zu zwei Wörtern des
  Anzeigenamens, sonst die ersten zwei Zeichen des Benutzernamens.
- Initialen sind immer `aria-hidden`. Bild-Alt «Avatar von …»; mit `decorative` (Name steht
  daneben) `alt=""`.

### AuthCard und Auth-Formulare

`components/AuthCard.tsx` (Stile in `AuthCard.module.css`) ist der Rahmen für Login,
Registrierung, Passwort vergessen/neu, E-Mail-Abmeldung und die 404-Seite.

```tsx
import { AuthCard } from "@/components/AuthCard";

<AuthCard
  title="Anmelden"
  footer={{ text: "Noch kein Konto?", href: "/registrieren", label: "Registrieren" }}
>
  <LoginForm next={next} />
</AuthCard>;
```

- Rendert das `<main>` der Seite, darin eine zentrierte Glas-Karte (`surface` 90 %, Unschärfe,
  Radius `xl`, max. 28rem breit, Leuchten in `primary` dahinter) mit dem Schriftzug «MySeries» in
  Verlaufsschrift, dem Titel als `<h1>` (beschriftet die Karte per `aria-labelledby`), dem Inhalt
  und optional einem Fusszeilen-Link (`footer`).
- Ab 360px ohne horizontales Scrollen: Karte `width: 100%`, Eingabefelder `width: 100%`, lange
  Wörter brechen um (`overflow-wrap: anywhere`).
- Formulare darin nutzen `components/AuthForm.module.css`: `.form` (Spalte mit Abstand),
  `.submit` (Primär-Button über volle Breite, zusammen mit `.btn .btn-primary`), `.message`
  (umrandete Box für `.error`/`.notice`), `.links` (Sekundär-Links).
- Barrierefreiheit: Feldfehler über `FormField` (`id`, `aria-describedby`, `aria-invalid`),
  Formularfehler mit `role="alert"`, Erfolg mit `role="status"`. Während des Absendens ist der
  Button `disabled` mit `aria-busy="true"` und Lade-Text («Wird angemeldet …»); ein Ref sperrt
  zusätzlich eine zweite Absendung, bis die Antwort da ist.

## Konventionen

1. Seiten und Komponenten verwenden **nur Tokens** (`var(--color-…)`, `var(--space-…)` usw.),
   keine festen Farb- oder Abstandswerte.
2. Seitenspezifische Stile gehören in **CSS Modules** neben die Komponente
   (`Komponente.module.css`).
3. `app/globals.css` wird von Folgetasks **nicht erweitert**. Neue Tokens oder Basis-Stile nur
   über einen eigenen Design-System-Task inkl. Nachtrag in dieser Datei und Kontrastprüfung.
4. Neue Farbpaare müssen in allen Themen WCAG AA erfüllen, in der Kontrasttabelle stehen und in
   `lib/theme-palettes.test.ts` ergänzt werden.
5. Jeder `<button>` und jeder Button-Link trägt `.btn` plus Variante oder hat ein eigenes
   Modul-Styling (z. B. die Radios im `ThemeSwitcher`); Buttons ohne Klasse sind ungestylt.
6. Modul-Regeln für Eingabefelder brauchen mind. Spezifität (0,2,0) (z. B. `.form .input`), sonst
   gewinnt die globale Regel `input:not([type=…])` (0,1,1) bei Rand, Radius, Innenabstand und
   Hintergrund.
7. Verlaufsschrift (`background-clip: text`) braucht einen Fallback für
   `@media (forced-colors: active)` (`color: CanvasText`).
8. Bewegung (Transform, Animation) immer mit Variante für `prefers-reduced-motion: reduce`.

## Migration Altklassen

Abgeschlossen (MYS-67): Alle Seiten und Komponenten verwenden CSS Modules neben der Komponente
bzw. die Basis-Klassen aus `globals.css`. Der frühere Abschnitt «Bestehende Komponenten», die
Regeln für Abmelden-Button und Themen-Umschalter (jetzt `LogoutButton.module.css` bzw.
`ThemeSwitcher.module.css`) und die Übergangsregel für Buttons ohne Klasse sind entfernt.
`globals.css` enthält nur noch Tokens, Themen und Basis-Stile.

## Seiten

### Titel-Detailseite

`components/TitleDetail.tsx` (Stile in `TitleDetail.module.css`) rendert den Kopfbereich und nimmt
die Aktionen über die Prop `actions` entgegen (die Seite übergibt `WatchlistButton` und
`TitleAlertSettings`).

- Unter 768px einspaltig (Poster zentriert, max. 13rem), ab 768px zweispaltig (Poster 16rem | Infos),
  ab 1440px Poster 20rem. Die Infos nutzen die Restbreite, die Handlung ist auf `75ch` begrenzt.
- Fakten als kleine Kacheln; die Labels sind erst ab 768px in Grossschrift (sonst bricht
  «Erscheinungsdatum» auf dem Handy mitten im Wort um). Aktionen als Panels nebeneinander
  (`auto-fit`, mind. 22rem).
- Staffelliste (`SeasonList.module.css`): Episoden ab 1024px spaltenweise auf bis zu 3 Spalten
  (`columns: 28rem 3`), jede Episode bleibt zusammen (`break-inside: avoid`).
- Backdrop nur, wenn `backdropPath` gesetzt ist (`tmdbImageUrl(…, "w1280")`): randloser Banner
  bis an die Kanten von `main`. Oben ein Bild-Band (`--band`, clamp(7rem, 18vw, 16rem)) mit
  leichter Abdunkelung (`bg` 25 %), in dem kein Text steht – nur das Poster ragt hinein. Ab
  Bandende mind. `bg` 82 %, dann 92 %, unten deckend `--color-bg`; seitlich zusätzlich
  abgedunkelt. Ohne Backdrop nur Poster bzw. Platzhalter.
- Titel mit Jahr, Typ als Badge, Genres als `.badge`-Liste, Fakten, Handlung.
- Aktionen als Panels (`surface`): «Zur Watchlist» als `.btn-primary`, Alerts «Speichern» als
  `.btn-secondary`, «Auf Standard zurücksetzen» als `.btn-text`. Ladezustand mit `role="status"`
  und Kreis-Indikator (ohne Animation bei `prefers-reduced-motion`), Fehler mit `role="alert"`,
  aktive Zustände als Badge («In deiner Watchlist», «Alerts aktiv»/«Alerts pausiert»), laufende
  Aktionen mit `aria-busy`.
- Endgültige Aktionen (`components/DeleteAccountForm.tsx`): Abschnitt als Karte mit Rand in
  `danger`, Button `.btn .btn-danger`, Passwort plus Checkbox (`.checkbox-field`) als ausdrückliche
  Bestätigung; fehlt eine Angabe, steht der Fehler am Feld (`aria-invalid`).

### Demnächst

`app/demnaechst/page.tsx` (Stile in `page.module.css`): Monatsüberschriften in `text-muted`
(Grossbuchstaben, `--letter-spacing-wide`), darunter Einträge als Zeilen in `surface` (ab 1024px
zweispaltig). Links ein Datums-Kästchen in `surface-2` (Wochentag, Tag, Monat; `<time>` mit
ausgeschriebenem Datum als `aria-label`), dann Poster (`w92`), Typ-Badge (Film `badge-accent`, Serie
`badge-primary`), «Heute»/«Morgen» in `accent`, Name und Beschreibung in `text-muted`.
