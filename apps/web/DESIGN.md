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

| Gruppe        | Tokens                                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| Schrift       | `--font-sans` (Systemschriften), `--font-mono`, `--line-height` (1.5)                                      |
| Schriftgrösse | `--font-size-xs` 0.75rem, `-sm` 0.875rem, `-md` 1rem, `-lg` 1.25rem, `-xl` 1.5rem, `-2xl` 2rem             |
| Abstände      | `--space-1` 0.25rem, `-2` 0.5rem, `-3` 0.75rem, `-4` 1rem, `-5` 1.5rem, `-6` 2rem, `-7` 3rem               |
| Radien        | `--radius-sm` 4px, `--radius-md` 6px, `--radius-lg` 12px, `--radius-full` 999px                            |
| Schatten      | `--shadow-sm`, `--shadow-md`, `--shadow-lg`                                                                |
| Layout        | `--content-max-width` 2000px, `--page-gutter` clamp(space-4, 4vw, space-7), `--focus-ring-width` 3px       |
| Breakpoints   | `--bp-sm` 480px, `--bp-md` 768px, `--bp-lg` 1024px, `--bp-xl` 1280px, `--bp-2xl` 1600px, `--bp-3xl` 1920px |

Zusätzlich gibt es `--theme-preview-bordeaux` und `--theme-preview-toxic` (feste Verläufe
primary | accent des Zielthemas) für die Vorschau-Kreise im `ThemeSwitcher`.

Das Grundlayout ist fluid: `main`, die Leiste der Kopfzeile (`SiteHeader .bar`) und der
Innenbereich der Fusszeile (`SiteFooter .inner`) nutzen alle `max-width: var(--content-max-width)`
und als seitlichen Innenabstand `var(--page-gutter)`, damit ihre Kanten auf jeder Breite bündig
sind. Der Deckel von 2000px greift nur auf Ultrawide-Monitoren.

Seiten setzen keine eigene Seitenbreite: Titel-Detail, Profil, Freunde, Watchlists und Startseite
nutzen die volle Inhaltsbreite und verteilen Karten bzw. Listen auf breiten Screens mehrspaltig
(Freundeslisten ab 1024px als Raster mit mind. 22rem, Watchlist-Übersicht 3/4/5 Spalten ab
1024/1600/1920px, Schnellzugriff der Startseite ab 1024px `auto-fit`). Bewusst schmal bleiben nur
Formulare und Fliesstext: AuthCard, Einstellungs-Formulare, Suchfelder und kleine Formulare
(max. 40rem), Fliesstext wie die Inhaltsangabe max. `75ch`.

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
  `:disabled` bzw. `aria-disabled="true"` werden abgeschwächt. Es gibt keinen Fallback-Stil
  für Buttons ohne Klasse.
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
- Spalten: 2 (Handy), 3 ab 480px, 4 ab 768px, 5 ab 1024px, 6 ab 1280px, 7 ab 1600px, 8 ab 1920px.
- Poster im Seitenverhältnis 2:3 über `next/image` (`fill`, `loading="lazy"`, alt = Titel).
  `posterUrl` muss eine vollständige URL auf `image.tmdb.org` sein (siehe `images.remotePatterns`
  in `next.config.ts`), am einfachsten über `tmdbImageUrl(path, "w342")`.
- Ohne `posterUrl`: Platzhalter-Fläche `surface-2` mit den Initialen des Titels, ohne externe
  Ressourcen.
- `badge` wird oben rechts über dem Poster angezeigt (z. B. `.badge`).
- Hover und `:focus-visible`: Rahmen in `accent`, leichte Anhebung; bei
  `prefers-reduced-motion: reduce` ohne Bewegung.

### Einstellungs-Layout

`app/einstellungen/layout.tsx` (Stile in `layout.module.css`) rahmt `/einstellungen/*`;
`app/profil/layout.tsx` exportiert dasselbe Layout, damit `/profil` unter seiner URL bleibt.
Das Layout rendert `<main>`, die Seiten liefern nur Inhalt (ohne eigenes `<main>`).

- `components/SettingsNav.tsx` (Client, `usePathname`): `<nav aria-label="Einstellungen">` mit
  Profil (`/profil`), Benachrichtigungen, Privatsphäre. Der aktive Eintrag trägt
  `aria-current="page"` (Rand und Text in `accent`).
- Unter 768px: horizontale Tab-Leiste, die innerhalb der Leiste scrollt (`overflow-x: auto`,
  Raster mit `minmax(0, 1fr)`), daher kein Seiten-Scroll ab 360px. Ab 768px: Seitenleiste
  (13rem, sticky).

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
- Bild nur bei `https`-URL (`<img>`, `referrerPolicy="no-referrer"`, kein `next/image`), sonst
  Initialen auf `primary`/`primary-contrast`: erste Buchstaben von bis zu zwei Wörtern des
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

- Rendert das `<main>` der Seite, darin eine zentrierte Karte (`surface`, max. 28rem breit) mit
  dem Schriftzug «MySeries» als Text, dem Titel als `<h1>` (beschriftet die Karte per
  `aria-labelledby`), dem Inhalt und optional einem Fusszeilen-Link (`footer`).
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
4. Neue Farbpaare müssen in beiden Themen WCAG AA erfüllen und in der Kontrasttabelle stehen.
5. Jeder `<button>` und jeder Button-Link trägt `.btn` plus Variante oder hat ein eigenes
   Modul-Styling (z. B. die Radios im `ThemeSwitcher`); Buttons ohne Klasse sind ungestylt.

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
- Staffelliste (`SeasonList.module.css`): Episoden ab 1024px spaltenweise auf bis zu 3 Spalten
  (`columns: 28rem 3`), jede Episode bleibt zusammen (`break-inside: avoid`).
- Backdrop nur, wenn `backdropPath` gesetzt ist (`tmdbImageUrl(…, "w1280")`); abgedunkelt mit
  `color-mix(in srgb, var(--color-bg) 85–92%, transparent)`, unten deckend `--color-bg`. Ohne
  Backdrop nur Poster bzw. Platzhalter.
- Titel mit Jahr, Typ als Badge, Genres als `.badge`-Liste, Fakten, Handlung.
- Aktionen als Panels (`surface`): «Zur Watchlist» als `.btn-primary`, Alerts «Speichern» als
  `.btn-secondary`, «Auf Standard zurücksetzen» als `.btn-text`. Ladezustand mit `role="status"`
  und Kreis-Indikator (ohne Animation bei `prefers-reduced-motion`), Fehler mit `role="alert"`,
  aktive Zustände als Badge («In deiner Watchlist», «Alerts aktiv»/«Alerts pausiert»), laufende
  Aktionen mit `aria-busy`.
