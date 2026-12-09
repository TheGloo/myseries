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
5. Klassenbasierte Altstile in `globals.css` (Abschnitt «Bestehende Komponenten») werden bei der
   Überarbeitung der jeweiligen Seite in CSS Modules verschoben und dann entfernt.

## Migration Altklassen

Inventar aller Selektoren aus dem Abschnitt «Bestehende Komponenten» in `app/globals.css`
(Stand MYS-66), ermittelt per grep über `className`-Attribute, Template-Strings und `clsx` in
`app/` und `components/` (ohne Tests). Pfade relativ zu `apps/web`.

Zuordnung: Startseite/Suche/Titel-Detail → MYS-58, Watchlists inkl. geteilte Listen → MYS-59,
Profile/Statistiken/Freunde → MYS-60, Login/Registrierung/Passwort/Einstellungen → MYS-61,
SiteHeader/SiteFooter → MYS-63, PosterGrid → MYS-64, Rest → MYS-65.

Regeln für die Folgetasks:

- Der zuständige Task migriert seine Dateien. Wird eine Klasse zusätzlich in Dateien anderer Tasks
  verwendet (Spalte «Dateien», kursiv markiert), ersetzt jeder Task nur die Verwendungen in seinen
  eigenen Dateien. Die globale Regel löscht der Task, nach dem die Klasse nirgends mehr vorkommt
  (vorher per grep prüfen).
- Nach dem Entfernen einer Klasse aus `globals.css` die Zeile hier auf «entfernt» setzen.

| Klasse                       | Dateien                                                                                                                                                                                                                                                                                                           | zuständiger Task | Status                                 |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | -------------------------------------- |
| `search-form`                | ~~`components/SearchForm.tsx`~~ → `SearchForm.module.css`                                                                                                                                                                                                                                                         | MYS-58           | migriert (MYS-68)                      |
| `search-results`             | ~~`components/SearchResults.tsx`~~ → `PosterGrid`                                                                                                                                                                                                                                                                 | MYS-58           | migriert (MYS-68)                      |
| `search-result`              | ~~`components/SearchResults.tsx`~~ → `PosterGrid`                                                                                                                                                                                                                                                                 | MYS-58           | migriert (MYS-68)                      |
| `search-result-name`         | ~~`components/SearchResults.tsx`~~ → `PosterGrid`                                                                                                                                                                                                                                                                 | MYS-58           | migriert (MYS-68)                      |
| `search-result-year`         | ~~`components/SearchResults.tsx`~~ (MYS-68), _`components/WatchlistDetail.tsx`_, _`components/SharedWatchlist.tsx`_                                                                                                                                                                                               | MYS-58           | offen                                  |
| `backdrop`                   | `components/TitleDetail.tsx`                                                                                                                                                                                                                                                                                      | MYS-58           | migriert (MYS-69)                      |
| `backdrop-image`             | `components/TitleDetail.tsx`                                                                                                                                                                                                                                                                                      | MYS-58           | migriert (MYS-69)                      |
| `title-head`                 | `components/TitleDetail.tsx`                                                                                                                                                                                                                                                                                      | MYS-58           | migriert (MYS-69)                      |
| `facts`                      | `components/TitleDetail.tsx`, _`app/profil/page.tsx`_                                                                                                                                                                                                                                                             | MYS-58           | teilw. migriert (MYS-69)               |
| `original-name`              | `components/TitleDetail.tsx`                                                                                                                                                                                                                                                                                      | MYS-58           | migriert (MYS-69)                      |
| `seasons`                    | `components/SeasonList.tsx`                                                                                                                                                                                                                                                                                       | MYS-58           | offen                                  |
| `season`                     | `components/SeasonList.tsx`                                                                                                                                                                                                                                                                                       | MYS-58           | offen                                  |
| `season-progress`            | `components/SeasonList.tsx`                                                                                                                                                                                                                                                                                       | MYS-58           | offen                                  |
| `season-actions`             | `components/SeasonList.tsx`                                                                                                                                                                                                                                                                                       | MYS-58           | offen                                  |
| `title-alerts`               | `components/TitleAlertSettings.tsx`                                                                                                                                                                                                                                                                               | MYS-58           | migriert (MYS-69)                      |
| `watchlist-button`           | `components/WatchlistButton.tsx` (auf der Titel-Detailseite)                                                                                                                                                                                                                                                      | MYS-58           | migriert (MYS-69)                      |
| `memberships`                | `components/WatchlistButton.tsx` (auf der Titel-Detailseite)                                                                                                                                                                                                                                                      | MYS-58           | migriert (MYS-69)                      |
| `watchlist-list`             | `components/WatchlistOverview.tsx`, _`components/UserProfile.tsx`_                                                                                                                                                                                                                                                | MYS-59           | offen                                  |
| `watchlist-row`              | `components/WatchlistOverview.tsx`, _`components/UserProfile.tsx`_                                                                                                                                                                                                                                                | MYS-59           | offen                                  |
| `watchlist-name`             | `components/WatchlistOverview.tsx`, _`components/UserProfile.tsx`_                                                                                                                                                                                                                                                | MYS-59           | offen                                  |
| `watchlist-count`            | `components/WatchlistOverview.tsx`, _`components/UserProfile.tsx`_                                                                                                                                                                                                                                                | MYS-59           | offen                                  |
| `watchlist-actions`          | `components/WatchlistOverview.tsx`                                                                                                                                                                                                                                                                                | MYS-59           | offen                                  |
| `watchlist-items`            | `components/WatchlistDetail.tsx`, `components/SharedWatchlist.tsx`                                                                                                                                                                                                                                                | MYS-59           | offen                                  |
| `watchlist-item`             | `components/WatchlistDetail.tsx`, `components/SharedWatchlist.tsx`                                                                                                                                                                                                                                                | MYS-59           | offen                                  |
| `watchlist-item-name`        | `components/WatchlistDetail.tsx`, `components/SharedWatchlist.tsx`                                                                                                                                                                                                                                                | MYS-59           | offen                                  |
| `watchlist-item-actions`     | `components/WatchlistDetail.tsx`                                                                                                                                                                                                                                                                                  | MYS-59           | offen                                  |
| `status-filter`              | `components/WatchlistDetail.tsx`, `components/SharedWatchlist.tsx`                                                                                                                                                                                                                                                | MYS-59           | offen                                  |
| `profile-page`               | ~~`app/u/[username]/page.tsx`~~, _`app/u/[username]/watchlists/[id]/page.tsx`_                                                                                                                                                                                                                                    | MYS-60           | migriert (MYS-60), Regel offen         |
| `profile-header`             | `components/UserProfile.tsx`                                                                                                                                                                                                                                                                                      | MYS-60           | migriert (MYS-60), Regel offen         |
| `profile-avatar`             | `components/UserProfile.tsx`                                                                                                                                                                                                                                                                                      | MYS-60           | migriert (MYS-60), Regel offen         |
| `profile-avatar-placeholder` | `components/UserProfile.tsx`                                                                                                                                                                                                                                                                                      | MYS-60           | migriert (MYS-60), Regel offen         |
| `profile-username`           | `components/UserProfile.tsx`                                                                                                                                                                                                                                                                                      | MYS-60           | migriert (MYS-60), Regel offen         |
| `profile-hint`               | `components/UserProfile.tsx`                                                                                                                                                                                                                                                                                      | MYS-60           | migriert (MYS-60), Regel offen         |
| `stats-figures`              | `components/UserProfile.tsx`                                                                                                                                                                                                                                                                                      | MYS-60           | migriert (MYS-60), Regel offen         |
| `activity-chart`             | `components/UserProfile.tsx`                                                                                                                                                                                                                                                                                      | MYS-60           | migriert (MYS-60), Regel offen         |
| `activity-week`              | `components/UserProfile.tsx`                                                                                                                                                                                                                                                                                      | MYS-60           | migriert (MYS-60), Regel offen         |
| `activity-bar`               | `components/UserProfile.tsx`                                                                                                                                                                                                                                                                                      | MYS-60           | migriert (MYS-60), Regel offen         |
| `activity-label`             | `components/UserProfile.tsx`                                                                                                                                                                                                                                                                                      | MYS-60           | migriert (MYS-60), Regel offen         |
| `currently-watching`         | `components/UserProfile.tsx`                                                                                                                                                                                                                                                                                      | MYS-60           | migriert (MYS-60), Regel offen         |
| `friends-page`               | `app/freunde/page.tsx`                                                                                                                                                                                                                                                                                            | MYS-60           | migriert (MYS-60), Regel offen         |
| `friend-list`                | `components/FriendsManager.tsx`                                                                                                                                                                                                                                                                                   | MYS-60           | migriert (MYS-60), Regel offen         |
| `friend-item`                | `components/FriendsManager.tsx`                                                                                                                                                                                                                                                                                   | MYS-60           | migriert (MYS-60), Regel offen         |
| `friend-actions`             | `components/FriendsManager.tsx`                                                                                                                                                                                                                                                                                   | MYS-60           | migriert (MYS-60), Regel offen         |
| `friend-username`            | `components/FriendsManager.tsx`                                                                                                                                                                                                                                                                                   | MYS-60           | migriert (MYS-60), Regel offen         |
| `auth-page`                  | `app/login/page.tsx`, `app/registrieren/page.tsx`, `app/passwort-vergessen/page.tsx`, `app/passwort-neu/page.tsx`, `app/profil/page.tsx`, `app/einstellungen/privatsphaere/page.tsx`, `app/einstellungen/benachrichtigungen/page.tsx`                                                                             | MYS-61           | offen                                  |
| `auth-form`                  | `components/LoginForm.tsx`, `components/RegisterForm.tsx`, `components/ForgotPasswordForm.tsx`, `components/ResetPasswordForm.tsx`, `components/ChangePasswordForm.tsx`, `components/ProfileForm.tsx`, `components/PrivacyForm.tsx`, `components/AlertPreferencesForm.tsx`, _`components/TitleAlertSettings.tsx`_ | MYS-61           | offen                                  |
| `avatar-preview`             | ~~`components/ProfileForm.tsx`~~ → `ProfileForm.module.css`                                                                                                                                                                                                                                                       | MYS-61           | migriert (MYS-72), globale Regel offen |
| `alert-switches`             | ~~`components/AlertPreferencesForm.tsx`~~ → `SettingsForm.module.css`                                                                                                                                                                                                                                             | MYS-61           | migriert (MYS-72), globale Regel offen |
| `poster`                     | ~~`components/Poster.tsx`~~ → `Poster.module.css` (genutzt von Titel-Detail, Watchlists)                                                                                                                                                                                                                          | MYS-64           | migriert (MYS-68)                      |
| `poster-placeholder`         | ~~`components/Poster.tsx`~~ → `Poster.module.css`                                                                                                                                                                                                                                                                 | MYS-64           | migriert (MYS-68)                      |
| `pagination`                 | ~~`components/Pagination.tsx`~~ → `Pagination.module.css`                                                                                                                                                                                                                                                         | MYS-65           | migriert (MYS-66), entfernt            |
| `notification-bell`          | ~~`components/NotificationBell.tsx`~~ → `NotificationBell.module.css`                                                                                                                                                                                                                                             | MYS-65           | migriert (MYS-66), entfernt            |
| `notification-bell-button`   | ~~`components/NotificationBell.tsx`~~ → `.btn .btn-text` + Modul                                                                                                                                                                                                                                                  | MYS-65           | migriert (MYS-66), entfernt            |
| `notification-badge`         | ~~`components/NotificationBell.tsx`~~ → `NotificationBell.module.css`                                                                                                                                                                                                                                             | MYS-65           | migriert (MYS-66), entfernt            |
| `notification-panel`         | ~~`components/NotificationBell.tsx`~~ → `NotificationBell.module.css`                                                                                                                                                                                                                                             | MYS-65           | migriert (MYS-66), entfernt            |
| `notification-panel-header`  | ~~`components/NotificationBell.tsx`~~ → `NotificationBell.module.css`                                                                                                                                                                                                                                             | MYS-65           | migriert (MYS-66), entfernt            |
| `notification-mark-all`      | ~~`components/NotificationBell.tsx`~~ → `.btn .btn-text` + Modul                                                                                                                                                                                                                                                  | MYS-65           | migriert (MYS-66), entfernt            |
| `notification-list`          | ~~`components/NotificationBell.tsx`~~ → `NotificationBell.module.css`                                                                                                                                                                                                                                             | MYS-65           | migriert (MYS-66), entfernt            |
| `notification-empty`         | ~~`components/NotificationBell.tsx`~~ → `NotificationBell.module.css`                                                                                                                                                                                                                                             | MYS-65           | migriert (MYS-66), entfernt            |
| `notification-error`         | ~~`components/NotificationBell.tsx`~~ → `NotificationBell.module.css`                                                                                                                                                                                                                                             | MYS-65           | migriert (MYS-66), entfernt            |

Hinweise:

- «migriert (MYS-68)»: Startseite und Suche (MYS-68) verwenden die Klassen nicht mehr. Die
  globalen Regeln stehen noch in `globals.css`, weil MYS-68 `globals.css` nicht ändern durfte; sie
  sind nicht mehr referenziert und können beim nächsten Aufräumen von `globals.css` entfallen
  (`search-result-year` wird weiterhin von den Watchlist-Komponenten genutzt).

- `auth-page` und `auth-form` wurden in MYS-66 zusätzlich aus `app/email-abmelden/page.tsx` und
  `components/UnsubscribeForm.tsx` (Rest, E-Mail-Abmeldung) entfernt; die globalen Regeln bleiben,
  bis MYS-61 die übrigen Verwendungen migriert hat.
- MYS-72 (Einstellungen) hat `auth-page` aus `app/profil/page.tsx`,
  `app/einstellungen/privatsphaere/page.tsx` und `app/einstellungen/benachrichtigungen/page.tsx`,
  `auth-form` aus `ProfileForm`, `ChangePasswordForm`, `PrivacyForm` und `AlertPreferencesForm`,
  `facts` aus `app/profil/page.tsx` sowie `avatar-preview`, `alert-switches`, `checkbox-field`
  (AlertPreferencesForm) und `logout-button`/`logout-error` (LogoutButton) entfernt. Weil MYS-72
  `globals.css` nicht ändern durfte, bleiben die globalen Regeln von `avatar-preview`,
  `alert-switches`, `logout-button` und `logout-error` vorerst stehen, obwohl sie nicht mehr
  verwendet werden; ein Folgetask entfernt sie.
- MYS-71 hat `auth-page` aus `app/login`, `app/registrieren`, `app/passwort-vergessen` und
  `app/passwort-neu` sowie `auth-form` aus `LoginForm`, `RegisterForm`, `ForgotPasswordForm` und
  `ResetPasswordForm` entfernt (ersetzt durch `AuthCard` bzw. `AuthForm.module.css`). Übrig sind
  die Verwendungen in Profil und Einstellungen (MYS-61); erst danach die globalen Regeln löschen.
- `site-header` kam im Abschnitt nur als Elternselektor der Benachrichtigungsliste vor; die Klasse
  selbst steht im Abschnitt «Header, Footer» und gehört zu MYS-63. Ebenso gehören die Klassen
  dieses Abschnitts (`site-*`, `logout-*`, `theme-*`) zu MYS-63; sie sind keine Altklassen im
  Sinn dieses Inventars.
- MYS-60 hat Profil, «Profil nicht gefunden» und Freunde in CSS Modules migriert
  (`UserProfile.module.css`, `ProfileNotFound.module.css`, `FriendsManager.module.css`,
  `Avatar.module.css`, Seiten-Module unter `app/u/[username]/` und `app/freunde/`). Die
  Vorgabe des Tasks verbot Änderungen an `globals.css`; die nicht mehr verwendeten Regeln
  (Status «Regel offen») sowie `stats-comparison` (Abschnitt Tabelle) werden in einem
  Aufräum-Task entfernt. `profile-page` bleibt, bis MYS-59 `app/u/[username]/watchlists/[id]`
  migriert hat.
- Kursiv markierte Dateien gehören einem anderen Task als die Klasse (geteilte Verwendung).
- Rest-Stellen ohne Altklassen (`app/not-found.tsx` – seit MYS-71 mit `AuthCard` –,
  `components/ProfileNotFound.tsx`,
  `components/FormField.tsx`, `components/ReminderField.tsx`) nutzen nur Basis-Stile und mussten
  nicht migriert werden.
- MYS-69 (Titel-Detailseite, Teil von MYS-58) hat `TitleDetail.tsx`, `WatchlistButton.tsx`,
  `TitleAlertSettings.tsx`, `ReminderField.tsx` und `app/titles/[id]/page.tsx` auf CSS Modules
  umgestellt. Die Altklassen mit Status «migriert (MYS-69)» kommen dort nicht mehr vor; ihre Regeln
  stehen aber noch in `globals.css` (der Task durfte `globals.css` nicht ändern) und werden von
  einem eigenen Aufräum-Task entfernt. `facts` wird noch in `app/profil/page.tsx` verwendet,
  `auth-form` nicht mehr in `TitleAlertSettings.tsx`, `inline-form` nur noch in
  `WatchlistOverview.tsx`. Die Typ-Badges der Detailseite nutzen `.badge-accent` (Film) bzw.
  `.badge-primary` (Serie) statt `.badge-movie`/`.badge-tv`.

### Titel-Detailseite

`components/TitleDetail.tsx` (Stile in `TitleDetail.module.css`) rendert den Kopfbereich und nimmt
die Aktionen über die Prop `actions` entgegen (die Seite übergibt `WatchlistButton` und
`TitleAlertSettings`).

- Unter 768px einspaltig (Poster zentriert, max. 13rem), ab 768px zweispaltig (Poster 16rem | Infos).
- Backdrop nur, wenn `backdropPath` gesetzt ist (`tmdbImageUrl(…, "w1280")`); abgedunkelt mit
  `color-mix(in srgb, var(--color-bg) 85–92%, transparent)`, unten deckend `--color-bg`. Ohne
  Backdrop nur Poster bzw. Platzhalter.
- Titel mit Jahr, Typ als Badge, Genres als `.badge`-Liste, Fakten, Handlung.
- Aktionen als Panels (`surface`): «Zur Watchlist» als `.btn-primary`, Alerts «Speichern» als
  `.btn-secondary`, «Auf Standard zurücksetzen» als `.btn-text`. Ladezustand mit `role="status"`
  und Kreis-Indikator (ohne Animation bei `prefers-reduced-motion`), Fehler mit `role="alert"`,
  aktive Zustände als Badge («In deiner Watchlist», «Alerts aktiv»/«Alerts pausiert»), laufende
  Aktionen mit `aria-busy`.
