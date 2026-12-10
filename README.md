# MySeries

Webapplikation um Watchlists für Filme und Serien zu machen, Alerts wenn neuer Content für einen Film oder Serie rauskommt, anschauen der Profile von Freunden.

Dieses Repository wird von GloAi HQ betreut.

## Struktur

```
apps/          Applikationen (Web, API, …)
apps/api       @myseries/api – Fastify-API (/health) und Worker
apps/web       @myseries/web – Next.js-Frontend (App Router)
packages/db    @myseries/db – Prisma-Schema, Migrationen, Seed, Prisma-Client
```

Das Repo ist ein pnpm-Workspace (`pnpm-workspace.yaml`). Gemeinsame Konfiguration liegt im Root:
`tsconfig.base.json` (strict), `eslint.config.js` (ESLint 9 Flat Config), `.prettierrc.json`.

## Voraussetzungen

- Node.js 22 (siehe `.nvmrc`, z. B. `nvm use`)
- pnpm 9 (am einfachsten via `corepack enable`; die Version ist in `package.json` unter `packageManager` fixiert)
- Docker mit Docker Compose (für die lokale Postgres-Datenbank und Mailpit)

## Setup

```bash
corepack enable
pnpm install            # führt via postinstall auch `prisma generate` aus
cp .env.example .env    # Platzhalter bei Bedarf anpassen
```

Die `.env` im Repo-Root wird von `packages/db/prisma.config.ts` geladen. Eine optionale
`packages/db/.env` hat Vorrang. `.env`-Dateien werden nie eingecheckt.

## Datenbank (Docker Compose)

```bash
docker compose up -d       # startet Postgres 16 auf localhost:5432 (Volume: postgres-data) und Mailpit
docker compose ps          # Status / Healthcheck
docker compose down        # stoppt die Container (Daten bleiben im Volume)
```

Mailpit fängt lokal alle Mails der API ab (SMTP `localhost:1025`, Web-UI <http://localhost:8025>).
Dafür in der `.env` `MAIL_TRANSPORT="smtp"`, `SMTP_HOST="localhost"`, `SMTP_PORT="1025"` setzen
(so in `.env.example`). Mit `MAIL_TRANSPORT="console"` werden Mails nur ins Log geschrieben.

## Migration

```bash
pnpm --filter @myseries/db exec prisma migrate dev
```

Wendet alle Migrationen an, generiert den Prisma-Client und führt anschliessend den Seed aus.
Für neue Schemaänderungen: `pnpm --filter @myseries/db exec prisma migrate dev --name <name>`.

## Seed

```bash
pnpm --filter @myseries/db exec prisma db seed
```

Legt den Testuser `test@myseries.local` (Benutzername `testuser`, Anzeigename «Testuser», Passwort
`testpasswort`, nur lokal) an. Der Seed ist idempotent.

## Entwicklung starten

```bash
pnpm dev
```

Startet Web und API parallel im Watch-Modus:

| App             | URL                                                          |
| --------------- | ------------------------------------------------------------ |
| `@myseries/web` | http://localhost:3000 (Next.js, Startseite)                  |
| `@myseries/api` | http://localhost:3001 (Fastify, `GET /health` liefert `200`) |

Die API braucht eine gültige `.env` (mindestens `DATABASE_URL`, siehe Setup). Der Worker wird nicht
mitgestartet (`pnpm --filter @myseries/api dev:worker`).

## Skripte

| Befehl           | Beschreibung                                            |
| ---------------- | ------------------------------------------------------- |
| `pnpm dev`       | startet Web (Port 3000) und API (Port 3001) parallel    |
| `pnpm build`     | baut alle Pakete/Apps                                   |
| `pnpm lint`      | ESLint in allen Paketen (gemeinsame `eslint.config.js`) |
| `pnpm typecheck` | TypeScript-Prüfung in allen Paketen                     |
| `pnpm test`      | Tests (Vitest) in allen Paketen                         |
| `pnpm format`    | formatiert das Repo mit Prettier                        |

Einzelne Pakete lassen sich mit `--filter` prüfen, z. B. `pnpm --filter @myseries/web test`.
CI (`.github/workflows/ci.yml`) startet einen Postgres-Service und führt `pnpm install --frozen-lockfile`,
`pnpm lint`, `pnpm typecheck`, `pnpm --filter @myseries/db migrate:deploy` und `pnpm test` aus.

Die API-Integrationstests (`auth.test.ts`, `catalog.db.test.ts`) brauchen eine laufende Datenbank mit
angewendeten Migrationen (`docker compose up -d`, dann `pnpm --filter @myseries/db migrate:deploy`).
In CI (Variable `CI` gesetzt) ist die DB Pflicht, ohne sie schlägt der Testlauf fehl. Lokal werden die
DB-Tests übersprungen, wenn keine migrierte DB unter `DATABASE_URL` erreichbar ist (Helfer
`requireDatabaseInCi()`). **Achtung:** Die Tests
leeren alle Tabellen der Datenbank aus `DATABASE_URL` (Helfer `resetDatabase()` in
`apps/api/src/test/db.ts`, nur unter `NODE_ENV=test`). Wer lokale Daten behalten will, setzt beim
Testlauf eine eigene `DATABASE_URL`.

## Verwendung von `@myseries/db`

```ts
import { prisma } from "@myseries/db";

const users = await prisma.user.findMany();
```

Build und Auflösung:

- `pnpm --filter @myseries/db build` führt `prisma generate` aus und kompiliert `src/` nach
  `packages/db/dist` (JS und `.d.ts`). `pnpm build` (`pnpm -r`, topologisch) baut `@myseries/db`
  vor `@myseries/api`.
- `exports` zeigt standardmässig auf `dist/`. Unter der Bedingung `development` zeigt es auf
  `src/index.ts`: Die API-Skripte `dev`, `dev:worker`, `tracker:run` und `alerts:run` starten tsx mit
  `--conditions=development`, Vitest löst `development` automatisch auf, und `apps/api/tsconfig.json`
  setzt `customConditions: ["development"]`. Für dev, Typecheck und Tests ist daher kein db-Build
  nötig. `apps/api/tsconfig.build.json` setzt `customConditions: []` und baut gegen `dist/`.
- `prisma` und `dotenv` (für `prisma.config.ts`) sind `dependencies`, damit
  `pnpm --filter @myseries/db migrate:deploy` auch nach `pnpm install --prod` funktioniert.

## API und Worker (`@myseries/api`)

```bash
pnpm --filter @myseries/api dev          # API mit tsx watch auf PORT (Default 3001, Host 0.0.0.0)
pnpm --filter @myseries/api dev:worker   # Worker mit tsx watch
pnpm build                               # baut zuerst @myseries/db, dann u. a. apps/api/dist
pnpm --filter @myseries/api start        # API aus dist/
pnpm --filter @myseries/api start:worker # Worker aus dist/
```

`GET /health` liefert `200` und `{ "status": "ok" }`.

Beim Start werden die Umgebungsvariablen mit zod validiert (die `.env` im Repo-Root wird geladen,
bereits gesetzte Variablen haben Vorrang). Pflicht sind `DATABASE_URL` und `TMDB_API_KEY` (letzterer
nicht bei `NODE_ENV=test`); optional sind `PORT`, `HOST`, `LOG_LEVEL`, `NODE_ENV`, `WEB_URL`,
`COOKIE_SECURE`, `TRUST_PROXY`, `PROXY_SECRET` (mind. 32 Zeichen), `TMDB_LANGUAGE` (Default `de-DE`), `TMDB_REGION` (Region für
Kino-/Digitaltermine, Default `CH`, Fallback DE, US) und `TITLE_CACHE_TTL_HOURS` (Default `24`),
`MAIL_TRANSPORT` (`smtp` oder `console`, Default `console`) mit `SMTP_*` (bei `smtp` ist
`SMTP_HOST` Pflicht), siehe `.env.example`. Bei `NODE_ENV=production` ist `MAIL_TRANSPORT=smtp`
Pflicht: `console` (auch als Default) bricht den Start ab, weil sonst Reset- und Abmelde-Tokens im
Log landen würden; zusätzlich wirft `createMailerFromEnv` in production bei `console`. Fehlt eine Pflichtvariable, bricht der Start mit einer Meldung
ab, die nur die Variablennamen nennt, nie die Werte. Server und Worker beenden sich sauber bei
`SIGTERM`/`SIGINT`.

### Authentifizierung

Session-basiert: Das Cookie `myseries_session` (HttpOnly, SameSite=Lax, `Secure` ausser bei
`COOKIE_SECURE=false`, 30 Tage) enthält ein zufälliges 32-Byte-Token; in der DB steht nur dessen
SHA-256-Hash. Passwörter werden mit Argon2id gehasht.

| Endpunkt              | Beschreibung                                                                    |
| --------------------- | ------------------------------------------------------------------------------- |
| `POST /auth/register` | `{ email, username, password, displayName? }` → `201 { user }` + Cookie         |
| `POST /auth/login`    | `{ email, password }` → `200 { user }` + Cookie, sonst `401` (ohne Enumeration) |
| `POST /auth/logout`   | löscht Session und Cookie → `204`                                               |
| `GET /auth/me`        | `200 { user }` oder `401`                                                       |

Passwort vergessen:

- `POST /auth/password-reset/request` `{ email }` → immer `202` (ohne Enumeration). Bei bekannter
  E-Mail werden offene Tokens ungültig, ein neues Token (32 Byte, in der DB nur SHA-256, 60 min gültig)
  erzeugt und eine Mail mit `${WEB_URL}/passwort-neu?token=…` gesendet. Versandfehler werden nur
  geloggt.
- `POST /auth/password-reset/confirm` `{ token, password }` → `204`: setzt das Passwort (min. 10
  Zeichen), verbraucht das Token und meldet alle Sessions des Users ab; ungültiges, abgelaufenes oder
  verbrauchtes Token → `400 INVALID_TOKEN`.
- **Mail:** `app.mailer` (`src/mail/mailer.ts`) mit `send({ to, subject, text, html? })`;
  `SmtpMailer` (nodemailer, `SMTP_*`) bei `MAIL_TRANSPORT=smtp`, sonst `ConsoleMailer`; in Tests
  `buildApp({ mailer: new MemoryMailer() })`.

Profil (`apps/api/src/routes/me.ts` und `apps/api/src/avatars`, alle mit Session, sonst `401`;
`GET /avatars/:userId` liefert das hochgeladene Bild ohne Session aus, `404` ohne Bild):

| Endpunkt            | Beschreibung                                                                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PATCH /me/profile` | `{ displayName?, username?, avatarUrl? \| null }` → `200 { user }` wie `GET /auth/me`; `displayName` 1–50 Zeichen, `username` 3–30 `[a-z0-9_]` (`409 USERNAME_TAKEN`), `avatarUrl` nur `https:`, ≤ 2048 |
| `PUT /me/avatar`    | `{ image }` (Base64, PNG/JPEG/WebP anhand der Signatur, ≤ 1 MB) → `200 { user }`; setzt `avatarUrl` auf `/api/avatars/<id>?v=…`; sonst `400 INVALID_IMAGE`. Das Web verkleinert vorher auf 256×256      |
| `DELETE /me/avatar` | entfernt Bild und `avatarUrl` → `200 { user }`                                                                                                                                                          |
| `POST /me/password` | `{ currentPassword, newPassword }` (≥ 10 Zeichen) → `204`; falsches aktuelles Passwort `401`; alle anderen Sessions des Users werden beendet, die aktuelle bleibt                                       |
| `GET /me/privacy`   | `200 { privacy: { profileVisibility, watchlistVisibility, statsVisibility } }`, Werte `NOBODY` \| `FRIENDS` \| `PUBLIC` (Default `FRIENDS`)                                                             |
| `PATCH /me/privacy` | dieselben drei Felder, alle optional → `200 { privacy }`; andere Werte oder unbekannte Felder `400 VALIDATION_ERROR`                                                                                    |

- **Sichtbarkeit:** `apps/api/src/friends/visibility.ts` ist der zentrale Kern für Daten anderer
  User: `canView(prisma, viewerId | null, ownerId, "profile" | "watchlists" | "stats")`. Eigentümer
  sieht immer alles; `watchlists`/`stats` nur, wenn Profil UND Bereich freigegeben sind; `FRIENDS`
  heisst angenommene Freundschaft (`Friendship.status = ACCEPTED`, Helfer `areFriends`); anonym nur
  `PUBLIC`. Die Regel selbst steckt in der reinen Funktion `decideVisibility`.
- **Friendship:** ein Datensatz pro Paar, richtungsunabhängig über `userLowId`/`userHighId`
  (`friendshipPair(a, b)`, DB-Check erzwingt die Sortierung wie in JavaScript).

Freunde-API (`apps/api/src/friends/routes.ts`), alle Routen nur angemeldet (`401`). `user` bzw.
Freund enthält nur `id`, `username`, `displayName`, `avatarUrl` (nie die E-Mail).

| Route                                | Verhalten                                                                                                                                                                                                                               |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /friends/requests`             | `{ username }` → `201 { request: { id, status, user, createdAt } }`; an sich selbst `400 CANNOT_REQUEST_SELF`, unbekannt `404 USER_NOT_FOUND`, bestehende Anfrage/Freundschaft (beide Richtungen) `409 REQUEST_EXISTS`                  |
|                                      | offene Gegenanfrage wird angenommen (`200`, `status: ACCEPTED`); nach Ablehnung darf der Ablehnende jederzeit, der ursprüngliche Absender erst nach 30 Tagen anfragen; höchstens 50 offene ausgehende (`429 TOO_MANY_PENDING_REQUESTS`) |
| `GET /friends/requests`              | `200 { incoming, outgoing }`, nur offene Anfragen, je `{ id, user, createdAt }`                                                                                                                                                         |
| `POST /friends/requests/:id/accept`  | nur Empfänger einer offenen Anfrage → `200 { request }` (`ACCEPTED`), sonst `404 REQUEST_NOT_FOUND`                                                                                                                                     |
| `POST /friends/requests/:id/decline` | nur Empfänger einer offenen Anfrage → `200 { request }` (`DECLINED`), sonst `404 REQUEST_NOT_FOUND`                                                                                                                                     |
| `DELETE /friends/requests/:id`       | Zurückziehen, nur Absender einer offenen Anfrage → `204`, sonst `404 REQUEST_NOT_FOUND`                                                                                                                                                 |
| `GET /friends`                       | `200 { friends: [{ id, username, displayName, avatarUrl, since }] }`                                                                                                                                                                    |
| `DELETE /friends/:userId`            | entfernt die Freundschaft → `204`, sonst `404 FRIEND_NOT_FOUND`                                                                                                                                                                         |
| `GET /users/search?q=`               | `q` 2–32 Zeichen (sonst `400`), Präfix auf `username` (Gross/klein egal), max. 20, ohne sich selbst; Profil `NOBODY` nur bei exaktem Namen → `200 { users: [{ …, relation: none \| friends \| outgoing \| incoming }] }`                |

Users-API (`apps/api/src/users/`), lesend mit **optionaler Session** (anonym erlaubt). `:username`
ist Gross/klein egal. Unbekannter User und fehlende Berechtigung (`canView`) liefern beide denselben
`404 NOT_FOUND`-Body. Nie E-Mail, Passwort-Hash oder Privacy-Rohwerte. Rate-Limit 60/min pro User-ID
bzw. IP (`429`).

| Route                                 | Verhalten                                                                                                                          |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `GET /users/:username/profile`        | Bereich `profile` → `200 { id, username, displayName, avatarUrl, memberSince, relation, isSelf, can: { stats, watchlists } }`      |
| `GET /users/:username/watchlists`     | Bereich `watchlists` → `200 [{ id, name, isDefault, itemCount, previewPosters }]`, Standardliste zuerst                            |
| `GET /users/:username/watchlists/:id` | Bereich `watchlists`, `?status=` optional (sonst `400`) → `200 { watchlist, items }` wie `GET /watchlists/:id`; fremde Liste `404` |
| `GET /users/:username/stats`          | Bereich `stats` → `200 { moviesWatched, seriesWatched, seriesStarted, episodesWatched, watchTimeHours, watchTimeIncomplete, … }`   |

- **Stats** (`computeUserStats(prisma, userId, now)` in `src/users/stats.service.ts`, vier feste
  SQL-Abfragen, keine DB-Zugriffe pro Titel). Jeder Titel zählt pro User einmal (über alle Listen):
  - `moviesWatched`/`seriesWatched`: Filme bzw. Serien mit `WATCHED` in mindestens einer Liste;
    `seriesStarted`: Serien mit `WATCHING`/`WATCHED` oder mindestens einer gesehenen Episode;
    `episodesWatched`: Anzahl `EpisodeProgress`.
  - `watchTimeHours`: gesehene Episoden (Laufzeit `Episode.runtime` → `Title.runtime` → 0) plus
    gesehene Filme (`Title.runtime` → 0), eine Nachkommastelle; `watchTimeIncomplete`, wenn dabei
    eine Laufzeit fehlte (0 gilt als fehlend).
  - `topGenres`: `[{ genre, count }]`, höchstens 5, über gesehene Filme und begonnene Serien, nach
    Anzahl absteigend, bei Gleichstand alphabetisch.
  - `activity`: 12 ISO-Wochen (UTC, älteste zuerst, inkl. laufender Woche, lückenlos)
    `[{ week: "2026-W50", weekStart: "2026-12-07", episodes, movies }]`; Filme nach frühestem
    `watchedAt`.
  - `currentlyWatching`: höchstens 10 Serien mit `WATCHING`,
    `[{ titleId, name, posterPath, watchedEpisodes, totalEpisodes, lastWatchedAt }]`, zuletzt gesehene
    zuerst (ohne gesehene Episode am Schluss, dann nach Name).

- **Optionale Session:** `{ preHandler: app.optionalAuth }` setzt `request.user` nur bei gültiger
  Session (kein `401`); `getViewerId(request)` liefert die ID oder `null`.
- **`resolveVisibleUser(prisma, username, viewerId, area)`** (`src/users/visible-user.ts`): löst den
  Usernamen auf, prüft `canView` und wirft sonst `404 NOT_FOUND` (z. B. für die Stats-Route).
- **Geschützte Routen:** `app.get("/x", { preHandler: app.requireAuth }, handler)`; im Handler liefert
  `getAuthUser(request)` (aus `src/auth/plugin.ts`) den angemeldeten User.
- **CSRF:** POST/PUT/PATCH/DELETE brauchen `Origin` = Origin von `WEB_URL` (sonst `403`) und
  `Content-Type: application/json` (sonst `415`), auch bei leerem Body.
- **Rate-Limits:** Login 10/15 min pro IP und 5/15 min pro E-Mail, Registrierung 5/h pro IP,
  Passwort-Reset-Anfrage 5/h pro IP und 3/h pro E-Mail, Bestätigung 10/15 min pro IP,
  Freundschaftsanfragen 20/h und User-Suche 30/min pro User, Users-API (Profil/Watchlists/Stats) 60/min
  pro User bzw. IP, Titelsuche (`GET /titles/search`) 60/min pro IP (`429`).
  Hinter einem Reverse Proxy `TRUST_PROXY` setzen, sonst zählt die IP des Proxys.
- **Fehlerformat:** `{ "error": { "code": "…", "message": "…", "details"?: … } }`, z. B.
  `VALIDATION_ERROR` (400, `details` mit `path`/`message`), `INVALID_CREDENTIALS`, `UNAUTHENTICATED`,
  `INVALID_ORIGIN`, `EMAIL_TAKEN`, `USERNAME_TAKEN`, `INVALID_TOKEN`, `RATE_LIMITED`.
- **Unerwartete Serverfehler (>= 500):** `{ "error": "internal_error", "requestId": "…" }`; der
  Fehler wird mit `reqId` geloggt. Bei `NODE_ENV=production` nie `message` oder Stack, sonst
  zusätzlich `message`. Bewusst geworfene Fachfehler wie `502 TMDB_UNAVAILABLE` behalten das
  einheitliche Fehlerformat.

### TMDB-Client (`apps/api/src/tmdb`)

```ts
import { createTmdbClientFromEnv, type TmdbClient } from "./tmdb/index.js";

const tmdb: TmdbClient = createTmdbClientFromEnv(env);
await tmdb.searchMulti("matrix", 1); // nur Filme und Serien, Personen werden gefiltert
await tmdb.getMovie(603);
await tmdb.getTv(1399); // inkl. aller Staffeln und Episoden (append_to_response in Blöcken zu 20)
```

- Native `fetch`, Timeout 10 s pro Versuch, höchstens 10 gleichzeitige Requests.
- Retry bei 429/5xx, Timeout und Netzwerkfehlern: `Retry-After` (Sekunden oder HTTP-Datum, max. 30 s),
  sonst exponentieller Backoff (500 ms, 1 s); höchstens 3 Versuche.
- Fehlerklassen: `TmdbNotFoundError` (404), `TmdbAuthError` (401/403), `TmdbUnavailableError`
  (nicht erreichbar nach allen Versuchen), Basisklasse `TmdbError`. Meldungen enthalten nie den Key.
- Ein v4-Token (JWT, beginnt mit `eyJ`) wird als Bearer-Header gesendet, ein v3-Key als `api_key`.
- Andere Module hängen nur vom Interface `TmdbClient` ab und können in Tests einen Mock injizieren.

### Katalog (`apps/api/src/catalog`, Routen `/titles`)

`buildApp({ tmdb, prisma?, titleCacheTtlHours? })` registriert die Katalog-Routen, sobald ein
`TmdbClient` übergeben wird (`server.ts` erzeugt ihn aus der Env). Öffentliche Titel-IDs haben das
Format `movie-<tmdbId>` bzw. `tv-<tmdbId>`.

- `GET /titles/search?q=&page=`: `q` 1–100 Zeichen, `page` 1–500 (Default 1). Ergebnisse kommen
  direkt von TMDB und werden nicht gespeichert: `page`, `totalPages` und `results` mit `id`,
  `type`, `tmdbId`, `name`, `posterPath`, `releaseDate`, `overview`. Rate-Limit 60/min pro IP
  (`429 RATE_LIMITED`).
- `GET /titles/trending`: angesagte Filme und Serien der Woche (TMDB `trending/all/week`, ohne
  Personen) als `{ results }` im Format der Suche, höchstens 20. Die Liste bleibt 3 Stunden im
  Speicher der API. Ist TMDB danach nicht erreichbar, gilt der alte Stand weiter, ohne Stand `502`;
  nach einem Fehler wird TMDB frühestens nach 5 Minuten erneut gefragt.
- `GET /titles/:id/providers`: «Wo schauen?», Angebote in der TMDB-Region (`TMDB_REGION`, Default
  `CH`; Daten von JustWatch) als `{ region, link, flatrate, free, ads, rent, buy }`, je Liste
  `{ id, name, logoPath }` nach TMDB-Priorität. Je Titel 12 Stunden im Speicher (höchstens 1000
  Titel), Rate-Limit 120/min pro IP. Unbekannter Titel `404`, TMDB nicht erreichbar `502`.
- `GET /titles/:id`: liefert den Titel aus der DB, solange `fetchedAt` jünger als
  `TITLE_CACHE_TTL_HOURS` (Default 24) ist. Sonst wird TMDB abgefragt und Title/Season/Episode in
  einer Transaktion aktualisiert (entfallene Staffeln/Episoden werden gelöscht). Ist TMDB dann nicht
  erreichbar, wird der veraltete Eintrag geliefert. Die Antwort enthält die interne `id`, die Felder
  des Titles und bei Serien `seasons` mit `episodes` (aufsteigend sortiert).
- Fehler (einheitliches Fehlerformat): ungültige Parameter `400`, Titel bei TMDB unbekannt `404`
  (`NOT_FOUND`), TMDB nicht erreichbar ohne Cache-Eintrag `502` (`TMDB_UNAVAILABLE`).

Die DB-Tests (`catalog.db.test.ts`) brauchen eine migrierte DB unter `DATABASE_URL`. In CI sind sie
Pflicht, lokal werden sie übersprungen, wenn keine DB erreichbar ist. Sie verwenden nur TMDB-IDs ab
990000001 und räumen diese selbst auf. TMDB wird in allen Tests gemockt.

### Watchlists (`apps/api/src/watchlists`)

Alle Routen brauchen eine Session (`401`), schreibende zusätzlich Origin/Content-Type (CSRF, `403`/`415`).
Jede Abfrage filtert auf den angemeldeten User: fremde oder nicht vorhandene Listen und Einträge
liefern einheitlich `404 NOT_FOUND`. Status: `PLANNED`, `WATCHING`, `WATCHED`.

| Endpunkt                               | Beschreibung                                                                                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /watchlists`                      | `{ watchlists: [{ id, name, isDefault, itemCount, previewPosters, createdAt, updatedAt }] }`, Standardliste zuerst                                           |
| `POST /watchlists`                     | `{ name }` (1–60 Zeichen) → `201 { watchlist }`; Name pro User eindeutig (`409 WATCHLIST_NAME_TAKEN`), max. 50 Listen (`409 WATCHLIST_LIMIT_REACHED`)        |
| `GET /watchlists/:id?status=`          | `{ watchlist, items }`, optional nach Status gefiltert (ungültig `400`)                                                                                      |
| `PATCH /watchlists/:id`                | `{ name }` → `{ watchlist }` (auch für die Standardliste)                                                                                                    |
| `DELETE /watchlists/:id`               | `204`; Standardliste `409 DEFAULT_WATCHLIST`                                                                                                                 |
| `POST /watchlists/:id/items`           | `{ titleId: "movie-603", status? }` → `201 { item }`; doppelt `409 ALREADY_IN_WATCHLIST`, unbekannter Titel `404`, max. 2000 Einträge (`409 WATCHLIST_FULL`) |
| `PATCH /watchlists/:id/items/:itemId`  | `{ status?, watchlistId? }` → `{ item }`: Status ändern und/oder in eine eigene Liste verschieben                                                            |
| `DELETE /watchlists/:id/items/:itemId` | `204`                                                                                                                                                        |
| `GET /titles/:id/watchlist-membership` | `{ titleId, memberships: [{ watchlistId, watchlistName, isDefault, itemId, status }] }` für die eigenen Listen                                               |

- **Standardliste «Meine Watchlist»** (`isDefault`): wird bei der Registrierung in derselben
  Transaktion angelegt; `ensureDefaultWatchlist(prisma, userId)` legt sie für Bestandsuser idempotent
  an (u. a. bei `GET /watchlists`). Schreibende Operationen eines Users laufen unter einem
  Postgres-Advisory-Lock, damit Standardliste und Limits auch bei parallelen Requests halten.
- **Titel:** Ist der Titel noch nicht in der DB, wird er über den Katalog von TMDB geladen (nur wenn
  `buildApp` einen `TmdbClient` erhält); TMDB nicht erreichbar → `502 TMDB_UNAVAILABLE`.
- **`previewPosters`** (in jeder Listenantwort, also `GET`, `POST`, `PATCH` und
  `GET /users/:username/watchlists`): TMDB-`posterPath` der bis zu 4 zuletzt hinzugefügten Einträge
  (`addedAt` absteigend, dann `id`), nur Einträge mit Poster; neue Liste `[]`. Wird mit der
  Listenabfrage gebündelt geladen (keine Abfrage pro Liste). Das Web zeigt sie als `w185`-Vorschau.
- Item-Antworten: `{ id, watchlistId, titleId, status, addedAt, updatedAt, watchedAt, title: { id, type, tmdbId, name, posterPath, releaseDate } }`.
- `watchedAt`: wird beim Anlegen mit `WATCHED` bzw. beim Wechsel zu `WATCHED` gesetzt, beim Wechsel
  weg von `WATCHED` auf `null`; ohne Statuswechsel (auch beim Verschieben) bleibt er erhalten.
  Bestehende `WATCHED`-Einträge wurden per Migration mit `updatedAt` befüllt.

### Episodenfortschritt (`apps/api/src/progress`)

Gesehene Episoden pro User (`EpisodeProgress`). Alle Routen brauchen eine Session (`401`), schreibende
zusätzlich Origin/Content-Type (CSRF, `403`/`415`). Titel-IDs im öffentlichen Format (`tv-1399`),
Episoden-IDs sind die internen IDs aus `GET /titles/:id` (`seasons[].episodes[].id`).

| Endpunkt                                                    | Beschreibung                                                                     |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `GET /me/progress/up-next`                                  | «Weiterschauen»: `{ items }`, siehe unten                                        |
| `GET /me/progress/titles/:titleId`                          | `{ watchedEpisodeIds }` (nach Staffel/Episode sortiert); unbekannter Titel `404` |
| `PUT /me/progress/episodes/:episodeId`                      | `204`, idempotent; unbekannte Episode `404`                                      |
| `DELETE /me/progress/episodes/:episodeId`                   | `204`, idempotent; unbekannte Episode `404`                                      |
| `PUT /me/progress/titles/:titleId/seasons/:seasonNumber`    | `204`: markiert alle Episoden der Staffel (`createMany` mit `skipDuplicates`)    |
| `DELETE /me/progress/titles/:titleId/seasons/:seasonNumber` | `204`: entfernt nur den Fortschritt dieser Staffel                               |

Unbekannter Titel/Staffel `404`, Film bei Staffel-Routen `400 NOT_A_SERIES`, ungültige Parameter
(Titel-ID, Episoden-ID, Staffelnummer ausserhalb 0–9999) `400`.

**«Weiterschauen»** (`GET /me/progress/up-next`, `progress/up-next.ts`): Serien aus den eigenen
Watchlists mit einem Eintrag «Läuft» oder mit gesehenen Episoden (Serien, die in allen Listen
«Gesehen» sind, fallen weg). Je Serie `{ title: { id, name, posterPath, backdropPath }, nextEpisode,
upcomingEpisode, watchedCount, airedCount, lastActivityAt }`. `nextEpisode` ist die erste ungesehene
reguläre Episode nach der zuletzt gesehenen (Lücken davor zählen nicht, Specials nie), sofern bis
heute (UTC) ausgestrahlt. Sonst steht sie mit Termin in `upcomingEpisode`; ohne Termin fällt die
Serie weg. Zuerst Serien mit `nextEpisode` nach letzter Aktivität, dann die übrigen nach Termin,
höchstens 20.

### Demnächst (`apps/api/src/upcoming`)

`GET /me/upcoming` (Session nötig, sonst `401`) → `{ from, until, entries }`: künftige Termine aller
Titel in den eigenen Watchlists (Status egal, ein Titel in mehreren Listen zählt einmal) von heute
(`from`, Zeitzone Europe/Zurich wie bei den Erinnerungen) bis 364 Tage danach (`until`), höchstens
150 Einträge nach Datum. Eintrag: `{ date, kind, title: { id, type, name, posterPath },
seasonNumber, episodes }`.

- `episodes`: Episoden einer Staffel (ohne Specials) am selben Tag, zusammengefasst
  (`episodes: [{ episodeNumber, name }]`).
- `theatrical` (Kinostart), `digital` (digitaler Termin) und `release` (Erscheinungsdatum von
  Filmen ohne Kinostart).

### Konto: Export und Löschen (`apps/api/src/account`)

Beide mit Session (sonst `401`):

- `GET /me/export` → `200` JSON als Download (`content-disposition: attachment`, Dateiname
  `myseries-export-<username>-<datum>.json`, höchstens 10 Abrufe in 15 Minuten): Konto und
  Privatsphäre, Watchlists mit Einträgen, gesehene Episoden, Freundschaften, Alert-Einstellungen
  und Benachrichtigungen (`format: "myseries-export"`, `version: 1`). Ohne Passwort-Hash, Tokens
  und Sessions (nur ihre Anzahl).
- `POST /me/delete` `{ password }` → `204`: löscht den User; Watchlists, Fortschritt,
  Freundschaften, Sessions, Alerts und Benachrichtigungen fallen per Cascade weg, der Katalog
  bleibt. Das Session-Cookie wird gelöscht. Falsches Passwort `401 INVALID_CREDENTIALS`, nichts
  wird gelöscht.

### Tracker (`apps/api/src/tracker`)

Der Worker gleicht periodisch alle Titel in Watchlists mit TMDB ab und erkennt dabei neue Inhalte
(`TRACKER_ENABLED`, `TRACKER_INTERVAL_HOURS`, `TRACKER_CONCURRENCY`, `TRACKER_DELAY_MS`). Manuell:
`pnpm --filter api tracker:run [--title <type-tmdbId>]`. Details siehe
[apps/api/README.md](apps/api/README.md).

## Web (`@myseries/web`)

Next.js (App Router, TypeScript strict) in `apps/web`.

```bash
pnpm --filter @myseries/web dev    # next dev auf Port 3000
pnpm --filter @myseries/web build  # Produktions-Build nach apps/web/.next
pnpm --filter @myseries/web start  # Produktions-Server auf Port 3000
pnpm --filter @myseries/web test   # Vitest mit jsdom und Testing Library
```

Lint läuft über die gemeinsame Flat Config im Root (`eslint.config.js`) inkl. der Regeln von
`@next/eslint-plugin-next` (recommended + Core Web Vitals) und `eslint-plugin-react-hooks`.

`API_URL` (Default `http://localhost:3001`, siehe `.env.example`) ist die Basis-URL der API und nur
serverseitig bekannt. Der Browser spricht die API nie direkt an: `next.config.ts` leitet
`/api/:path*` per Rewrite auf `${API_URL}/:path*` weiter (gleiche Origin, das Session-Cookie wird
mitgesendet). Rewrites werden beim Build ausgewertet, `API_URL` muss also auch beim Build gesetzt sein.
Next.js lädt Env-Dateien nur aus `apps/web`; lokal daher bei Bedarf `apps/web/.env.local` anlegen
(wird nicht eingecheckt).

Auth-Oberfläche:

- `/registrieren` und `/login`: Formulare mit Client-Validierung analog API (Passwort mind. 10
  Zeichen) und deutschen Fehlermeldungen (409, 401, 429). Nach Erfolg Weiterleitung auf `next`.
- Navigation: eingeloggt «Watchlists», «Freunde», «Mein Profil» (`/u/<username>`), Anzeigename (Link auf `/profil`), «Einstellungen» und «Abmelden» (POST `/api/auth/logout`,
  danach `/login`), sonst «Anmelden» und «Registrieren».
- `getCurrentUser()` (`lib/session.ts`) ruft in Server Components `/auth/me` mit dem Session-Cookie auf.
- Routenschutz in `proxy.ts` (Next.js 16, früher `middleware.ts`): Geschützte Pfade
  (`PROTECTED_PATHS` in `lib/auth.ts`, aktuell `/profil`, `/einstellungen`, `/freunde` und `/watchlists`) leiten ohne Session-Cookie auf
  `/login?next=…` um. `next` wird nur als relativer Pfad akzeptiert (kein Open Redirect).
  Eingeloggte werden von `/login` und `/registrieren` weitergeleitet; ein ungültiges Cookie wird dabei
  gelöscht.
- `/passwort-vergessen` (Link auf `/login`): zeigt nach dem Absenden immer dieselbe neutrale
  Bestätigung, unabhängig davon, ob die E-Mail existiert. Nur technische Fehler (Netzwerk, 429, 5xx)
  werden gemeldet.
- `/passwort-neu?token=…`: neues Passwort mit Bestätigung (mind. 10 Zeichen); bei ungültigem oder
  abgelaufenem Token Hinweis mit Link auf `/passwort-vergessen`, bei Erfolg `/login?passwort=neu`
  mit Erfolgsmeldung. Lokal kommt der Link per Mailpit (http://localhost:8025).
- `/profil` (geschützt): Profilbild hochladen oder entfernen (wird im Browser quadratisch auf
  256×256 zugeschnitten, PUT/DELETE `/api/me/avatar`), Anzeigename und Benutzername ändern
  (PATCH `/api/me/profile`) sowie Passwort ändern
  (POST `/api/me/password`, andere Sessions werden abgemeldet).
- `/einstellungen/privatsphaere` (geschützt, verlinkt von Navigation und `/profil`): Sichtbarkeit von
  Profil, Watchlists und Statistiken (Niemand / Nur Freunde / Alle). Lädt GET `/me/privacy`
  serverseitig mit dem Session-Cookie, speichert per PATCH `/api/me/privacy`. Watchlists und Stats
  sind nie offener als das Profil; die Seite zeigt die wirksame Stufe an.
- `/einstellungen/darstellung` (geschützt): Farbthema (Bordeaux / Toxic) wählen. Wirkt sofort und
  wird im Cookie `theme` dieses Browsers gespeichert (nicht im Konto).
- `/einstellungen/konto` (geschützt): «Daten herunterladen» (Link auf `/api/me/export`) und «Konto
  löschen» mit Passwort und Bestätigung (POST `/api/me/delete`), danach `/login?konto=geloescht`
  mit Meldung.
- `/freunde` (geschützt, verlinkt von der Navigation): Freundesliste mit «Entfernen» (Bestätigung,
  DELETE `/api/friends/:userId`), offene Anfragen eingehend («Annehmen»/«Ablehnen», POST
  `…/accept` bzw. `…/decline` mit Body `{}`) und ausgehend («Zurückziehen», DELETE), Suche nach
  Benutzername (GET `/api/users/search`, ab 2 Zeichen, 300 ms entprellt) mit Aktion je `relation`
  («Anfrage senden», «Angefragt», «Annehmen», «Befreundet»). Daten werden im Browser geladen und
  nach jeder Aktion aktualisiert; deutsche Fehlermeldungen für 400, 404, 409, 429 und 5xx.
  Namen in den Listen verlinken auf die Profilseite `/u/<username>`.
- `/u/<username>` (öffentlich, nicht in `PROTECTED_PATHS`; anonym nur, was auf «Alle» steht): Kopf mit
  Avatar (nur https, `referrerPolicy="no-referrer"`), Anzeigename, Username, «Mitglied seit» und
  Beziehungsstatus. Mit `can.stats` Kennzahlen (Filme, Serien gesehen/begonnen, Episoden, Sehzeit
  «geschätzt»), Top-Genres, Aktivität der letzten 12 Wochen als CSS-Balken und laufende Serien mit
  Fortschritt und Link auf `/titles/:id`. Eingeloggt auf fremden Profilen zusätzlich ein Vergleich
  (eigene Stats über `/api/users/<eigener username>/stats`). Daten lädt der Browser über
  `/api/users/:username/profile` bzw. `…/stats`; 404 zeigt «Profil nicht gefunden oder nicht freigegeben».
  Mit `can.watchlists` auf fremden Profilen Bereich «Watchlists» (GET `/api/users/:username/watchlists`)
  mit Name, Anzahl Einträge und Link auf das Listendetail; auf dem eigenen Profil nur ein Link auf
  `/watchlists`.
- `/u/<username>/watchlists/<id>` (öffentlich wie das Profil): read-only Listendetail mit Statusfilter
  `?status=planned|watching|watched` (GET `/api/users/:username/watchlists/:id?status=…`), Einträge mit
  Poster, Status und Link auf die Titel-Detailseite, ohne Bearbeitungsaktionen. 404 zeigt dieselbe
  Ansicht wie die Profilseite; die eigene Liste leitet auf `/watchlists/<id>` um.
- Lokal: In `.env` der API `WEB_URL="http://localhost:3000"` und `COOKIE_SECURE="false"` setzen.

Watchlist-Oberfläche (geschützt wie `/profil`, Fehler wie 409 auf Deutsch):

- `/watchlists`: eigene Listen mit Name, Anzahl Einträge und Kennzeichnung «Standard» (serverseitig
  GET `/watchlists`); Liste anlegen (POST), umbenennen (PATCH) und nach Bestätigung löschen
  (DELETE `/api/watchlists/:id`). Die Standardliste hat keinen Löschen-Button.
- `/watchlists/{id}?status=planned|watching|watched`: Einträge mit Poster, Name, Jahr und Link auf
  `/titles/{type}-{tmdbId}`; Filter «Alle / Geplant / Läuft / Gesehen» über `?status=`. Status
  ändern und in eine andere Liste verschieben (PATCH `…/items/:itemId`), entfernen (DELETE).
  Fremde oder unbekannte Listen liefern die 404-Seite.
- `/` (eingeloggt, ohne Suche): «Weiterschauen» mit der nächsten Episode je Serie, Fortschritt und
  Button «Gesehen» (PUT `/api/me/progress/episodes/:id`, danach GET `/api/me/progress/up-next`).
  Ohne offene Serien oder bei einem API-Fehler wird der Bereich ausgeblendet.
- `/demnaechst` (geschützt, in der Navigation als «Demnächst»): Termine aus `GET /api/me/upcoming`
  nach Monat gruppiert, je Eintrag Datum (mit «Heute»/«Morgen»), Poster, Typ und Beschreibung, z. B.
  «Staffel 5, Episoden 1–4 (4 Episoden)» oder «Kinostart»; Leer- und Fehlerzustand als Karte.
- `/titles/{id}`: Bereich «Watchlist» mit Auswahl der Liste (Standard vorausgewählt) und Status,
  Button «Zur Watchlist» (POST `/api/watchlists/:id/items`) und den bestehenden Mitgliedschaften
  (GET `/api/titles/:id/watchlist-membership`). Nicht eingeloggt: Link zum Login.

Katalog-Seiten (Server Components, Daten ausschliesslich über die API, kein TMDB-Key im Web):

- `/?q=…&page=…`: Die Suche ist Teil der Startseite: Ergebnisliste mit Pagination sowie Leer- und
  Fehlerzuständen unter dem Suchfeld. «Suche» im Header führt wie der Schriftzug auf `/`; alte
  Links auf `/search` werden samt Query dorthin weitergeleitet (`redirects` in `next.config.ts`).
- `/` ohne Suche: «Im Trend» ganz unten für alle (GET `/titles/trending`, 5 s Timeout) als
  waagrecht scrollende Poster-Reihe; bei einem Fehler oder ohne Daten fällt der Abschnitt weg.
- `/titles/{id}` (z. B. `movie-603`, `tv-1399`): Film- bzw. Serien-Detail, bei Serien Staffeln mit
  Episoden; unbekannte IDs liefern die 404-Seite. «Wo schauen?» unter der Handlung zeigt die
  Angebote aus `GET /titles/:id/providers` (parallel geladen, 5 s Timeout, bei Fehler weggelassen)
  mit Hinweis auf JustWatch als Quelle.
- Episodenfortschritt (nur Serien, nur eingeloggt; die Seite bleibt öffentlich): Checkbox pro
  Episode (Label mit Episodennummer und Titel), pro Staffel «Staffel gesehen» bzw. «Staffel
  zurücksetzen» und Anzeige «x/y gesehen». Lädt GET `/api/me/progress/titles/:titleId`, ändert per
  PUT/DELETE `/api/me/progress/episodes/:episodeId` bzw. `…/titles/:titleId/seasons/:seasonNumber`.
  Änderungen werden optimistisch angezeigt und bei einem Fehler mit Meldung zurückgesetzt.
- Bilder kommen von `image.tmdb.org` (`images.remotePatterns` in `next.config.ts`).
- Die TMDB-Attribution (Logo `public/tmdb-logo.svg` und Hinweistext) steht im Footer des Layouts.
- Installierbar als App: Web-App-Manifest `app/manifest.ts` (ausgeliefert als
  `/manifest.webmanifest`, `display: standalone`), Icons in `public/icons/` (192/512 px,
  maskierbar), Favicon `app/icon.svg` und iOS-Icon `app/apple-icon.png`. Kein Service Worker, damit
  keine Seiten mit Login-Daten offline im Cache landen.

## Deployment

Produktiv laufen drei Dienste: **api** und **worker** auf Railway (beide aus diesem Repo, eine
gemeinsame Postgres-Datenbank) und **web** auf Vercel. Der Browser spricht nur die Web-Domain an;
Next leitet `/api/*` serverseitig an die API weiter.

### Railway: Projekt, Postgres, api und worker

1. In Railway ein neues Projekt anlegen (_New Project → Empty Project_).
2. Datenbank hinzufügen: _Create → Database → PostgreSQL_. Der Service heisst standardmässig
   `Postgres` und stellt die Variable `DATABASE_URL` bereit.
3. Service **api** anlegen: _Create → GitHub Repo_ → dieses Repo wählen, Service in `api`
   umbenennen. Unter _Settings_:
   - _Source → Root Directory_ leer lassen (Repo-Root, wegen pnpm-Workspace und Lockfile).
   - _Config-as-code → Railway Config File_: Pfad **`/railway.api.json`** eintragen.
   - _Networking → Generate Domain_: öffentliche Domain erzeugen (z. B.
     `https://myseries-api.up.railway.app`). Diese URL ist später `API_URL` auf Vercel.
4. Service **worker** anlegen: nochmals _Create → GitHub Repo_ mit demselben Repo, in `worker`
   umbenennen. Unter _Settings_:
   - _Source → Root Directory_ leer lassen.
   - _Config-as-code → Railway Config File_: Pfad **`/railway.worker.json`** eintragen.
   - Keine öffentliche Domain (der Worker nimmt keine HTTP-Requests an).
5. Variablen pro Service unter _Variables_ setzen (siehe [Variablen](#variablen)). `DATABASE_URL`
   nicht kopieren, sondern als Referenzvariable eintragen: `DATABASE_URL=${{Postgres.DATABASE_URL}}`
   (in api und worker). Werte, die beide Services identisch brauchen (z. B.
   `ALERTS_UNSUBSCRIBE_SECRET`, `TMDB_API_KEY`, `SMTP_*`), können als _Shared Variables_ des
   Projekts angelegt und per `${{shared.NAME}}` referenziert werden.
6. Deploy auslösen. Die Config-Dateien legen fest:
   - `railway.api.json`: Build
     `pnpm install --frozen-lockfile --prod=false && pnpm --filter @myseries/api... build`,
     **Pre-Deploy** `pnpm --filter @myseries/db migrate:deploy`, Start
     `pnpm --filter @myseries/api start`, Healthcheck `GET /health`.
   - `railway.worker.json`: gleicher Build, Start `pnpm --filter @myseries/api start:worker`,
     **keine** Migrationen und kein Healthcheck.
   - `--prod=false` ist nötig, weil Service-Variablen wie `NODE_ENV=production` auch beim Build
     gelten und pnpm sonst die devDependencies `typescript` und `prisma` weglässt, die Build und
     Pre-Deploy-Migration brauchen.
   - Beide: Restart-Policy `ON_FAILURE` mit begrenzten Wiederholungen; `watchPatterns` lösen
     Deploys nur bei Änderungen an API, DB-Paket oder Workspace-Dateien aus.

### Vercel: web

1. _Add New → Project_ → dieses Repo importieren.
2. _Root Directory_: **`apps/web`** (Framework Preset Next.js). `apps/web/vercel.json` setzt
   `installCommand` (`pnpm install --frozen-lockfile`) und `buildCommand`
   (`pnpm --filter @myseries/web... build`), beide vom Repo-Root aus, damit der Lockfile gilt und
   benötigte Workspace-Pakete mitgebaut werden. Diese Befehle im UI nicht überschreiben.
3. _Settings → Environment Variables_: **`API_URL`** auf die öffentliche Railway-URL der API setzen
   (für Production und Preview). Fehlt sie im Produktions-Build, bricht `next build` mit der
   Meldung «API_URL fehlt …» ab. Nach einer Änderung neu deployen, weil der Rewrite beim Build
   festgelegt wird.
4. Nach dem ersten Deploy die Vercel-Domain (z. B. `https://myseries.vercel.app` oder eigene Domain)
   in Railway bei **api und worker** als `WEB_URL` eintragen.

### Variablen

Massgebend ist `apps/api/src/env.ts` (API und Worker validieren dieselbe Umgebung beim Start und
brechen bei Fehlern mit einer Liste der betroffenen Variablen ab) bzw. `apps/web/lib/api-rewrite.ts`
für `API_URL`. Die Beispielwerte sind Platzhalter, keine echten Secrets. «✓» = setzen, «–» = nicht
setzen bzw. nicht relevant.

| Variable                    | api | worker | Vercel | Pflicht/optional                                        | Beispielwert                          |
| --------------------------- | --- | ------ | ------ | ------------------------------------------------------- | ------------------------------------- |
| `NODE_ENV`                  | ✓   | ✓      | –      | Pflicht (in Produktion `production`)                    | `production`                          |
| `DATABASE_URL`              | ✓   | ✓      | –      | Pflicht (Referenzvariable)                              | `${{Postgres.DATABASE_URL}}`          |
| `TMDB_API_KEY`              | ✓   | ✓      | –      | Pflicht                                                 | `<tmdb-api-key>`                      |
| `ALERTS_UNSUBSCRIBE_SECRET` | ✓   | ✓      | –      | Pflicht in Produktion, mind. 32 Zeichen, überall gleich | `<zufallswert-mind-32-zeichen>`       |
| `WEB_URL`                   | ✓   | ✓      | –      | Pflicht (Default nur für lokal)                         | `https://myseries.vercel.app`         |
| `MAIL_TRANSPORT`            | ✓   | ✓      | –      | Pflicht in Produktion, nur `smtp` erlaubt               | `smtp`                                |
| `SMTP_HOST`                 | ✓   | ✓      | –      | Pflicht bei `MAIL_TRANSPORT=smtp`                       | `smtp.example.com`                    |
| `SMTP_PORT`                 | ✓   | ✓      | –      | optional, Default `587`                                 | `587`                                 |
| `SMTP_SECURE`               | ✓   | ✓      | –      | optional, ohne Angabe TLS nur bei Port 465              | `false`                               |
| `SMTP_USER`                 | ✓   | ✓      | –      | optional (je nach Mailanbieter)                         | `<smtp-user>`                         |
| `SMTP_PASS`                 | ✓   | ✓      | –      | optional (je nach Mailanbieter)                         | `<smtp-passwort>`                     |
| `SMTP_FROM`                 | ✓   | ✓      | –      | optional, Default `MySeries <no-reply@localhost>`       | `MySeries <no-reply@example.com>`     |
| `TRUST_PROXY`               | ✓   | –      | –      | Pflicht hinter Proxy (Default `false`)                  | `2`                                   |
| `PROXY_SECRET`              | ✓   | –      | ✓      | optional, mind. 32 Zeichen, in api und web gleich       | `<openssl-rand-hex-32>`               |
| `COOKIE_SECURE`             | ✓   | –      | –      | optional, Default `true` (in Produktion so lassen)      | `true`                                |
| `PORT`                      | ✓   | –      | –      | von Railway gesetzt, nicht selbst setzen                | (automatisch)                         |
| `HOST`                      | ✓   | –      | –      | optional, Default `0.0.0.0`                             | `0.0.0.0`                             |
| `LOG_LEVEL`                 | ✓   | ✓      | –      | optional, Default `info`                                | `info`                                |
| `TMDB_LANGUAGE`             | ✓   | ✓      | –      | optional, Default `de-DE`                               | `de-DE`                               |
| `TMDB_REGION`               | ✓   | ✓      | –      | optional, Default `CH`                                  | `CH`                                  |
| `TITLE_CACHE_TTL_HOURS`     | ✓   | –      | –      | optional, Default `24`                                  | `24`                                  |
| `ALERTS_ENABLED`            | –   | ✓      | –      | optional, Default `true`                                | `true`                                |
| `ALERTS_INTERVAL_MINUTES`   | –   | ✓      | –      | optional, Default `60` (1–10080)                        | `60`                                  |
| `ALERTS_TIMEZONE`           | –   | ✓      | –      | optional, Default `Europe/Zurich`                       | `Europe/Zurich`                       |
| `TRACKER_ENABLED`           | –   | ✓      | –      | optional, Default `true`                                | `true`                                |
| `TRACKER_INTERVAL_HOURS`    | –   | ✓      | –      | optional, Default `6`                                   | `6`                                   |
| `TRACKER_CONCURRENCY`       | –   | ✓      | –      | optional, Default `2`                                   | `2`                                   |
| `TRACKER_DELAY_MS`          | –   | ✓      | –      | optional, Default `250`                                 | `250`                                 |
| `API_URL`                   | –   | –      | ✓      | Pflicht (Build und Laufzeit)                            | `https://myseries-api.up.railway.app` |

Erläuterungen:

- **Der Worker braucht dieselbe Basis wie die API:** Er validiert beim Start dieselbe Umgebung
  (`loadEnvOrExit` aus `env.ts`). Ohne `TMDB_API_KEY`, `MAIL_TRANSPORT=smtp` samt `SMTP_HOST` oder
  `ALERTS_UNSUBSCRIBE_SECRET` startet er in Produktion nicht. `WEB_URL` braucht er für die Links in
  Alert-Mails (Titel, Einstellungen, Abmeldung); der Default `http://localhost:3000` wäre falsch.
- **`ALERTS_UNSUBSCRIBE_SECRET`** muss in api und worker identisch sein (der Worker signiert die
  Abmeldelinks, die API prüft sie). Erzeugen z. B. mit `openssl rand -base64 48`. Ein neuer Wert
  macht alle bisher verschickten Abmeldelinks ungültig.
- **`ALERTS_*` und `TRACKER_*`** verwendet nur der Worker. Die API validiert `ALERTS_*` zwar mit,
  nutzt die Werte aber nicht; dort weglassen (Defaults gelten).
- **`TRUST_PROXY`:** Anzahl der Proxy-Hops vor der API, damit die Rate-Limits die Client-IP und
  nicht die IP eines Proxys zählen. Der Weg ist Browser → Vercel (Rewrite) → Railway-Edge → API,
  daher `2`. Nicht `true` setzen, sonst würde ein vom Client gefälschter `X-Forwarded-For`-Header
  übernommen. Den Wert nach dem ersten Deploy anhand der protokollierten Request-IPs prüfen.
- **`PROXY_SECRET`:** Gemeinsames Secret zwischen Web (Next-Proxy) und API, mind. 32 Zeichen
  (kürzere Werte brechen den Start der API ab). In api (Railway) und web (Vercel) denselben Wert
  setzen, erzeugen z. B. mit `openssl rand -hex 32`. Nur serverseitig: keine `NEXT_PUBLIC_`-Variante,
  der Wert wird nie geloggt.
  - Web (`apps/web/lib/client-ip-headers.ts`): Ist es gesetzt, sendet das Web bei jeder Anfrage an
    die API (Rewrite `/api/*` über den Next-Proxy sowie serverseitige Aufrufe) die Client-IP in
    `x-myseries-client-ip` (erste Adresse aus dem `X-Forwarded-For` von Vercel) und das Secret in
    `x-myseries-proxy-secret`. Vom Browser gesendete Werte dieser Header entfernt der Proxy immer.
    Ohne `PROXY_SECRET` setzt das Web keinen der beiden Header.
  - API (`apps/api/src/http/client-ip.ts`): Schickt ein Request im Header `x-myseries-proxy-secret`
    denselben Wert mit (Vergleich in konstanter Zeit), übernehmen alle IP-basierten Rate-Limits die
    Client-IP aus `x-myseries-client-ip` statt der per `TRUST_PROXY` ermittelten IP. Ohne gültiges
    Secret, ohne konfiguriertes `PROXY_SECRET` oder bei ungültiger IP im Header gilt weiterhin
    `TRUST_PROXY` (bleibt `2`).
- **`COOKIE_SECURE`** nur lokal über HTTP auf `false` setzen; in Produktion weglassen oder `true`.
- **`NODE_ENV`** auf Vercel nicht setzen, Vercel und Next setzen ihn selbst.
- **`PORT`** setzt Railway automatisch für die API; der Worker öffnet keinen Port.

### Hinweise

- **Migrationen laufen im Pre-Deploy der API** (`pnpm --filter @myseries/db migrate:deploy` aus
  `railway.api.json`). Schlägt die Migration fehl, wird die neue Version nicht ausgerollt. Der
  Worker führt keine Migrationen aus; nach einer Schema-Änderung zuerst den API-Deploy abwarten.
- **`MAIL_TRANSPORT=console` ist in Produktion verboten:** API und Worker verweigern bei
  `NODE_ENV=production` den Start, wenn `MAIL_TRANSPORT` fehlt oder `console` ist, weil sonst Mails
  samt Reset- und Abmelde-Tokens im Log landen. In Produktion immer `MAIL_TRANSPORT=smtp` und
  `SMTP_*` setzen.
- **Cookie first-party über den Next-Proxy, kein CORS:** Die API-URL ist nur serverseitig bekannt
  (`API_URL`), es gibt keine im Browser sichtbare Variable dafür. Der Browser spricht nur `/api/*`
  auf der Web-Domain an, Next leitet per Rewrite auf `${API_URL}/*` weiter. Die API setzt das
  Session-Cookie ohne `Domain`-Attribut (`httpOnly`, `SameSite=Lax`, `Path=/`, siehe
  `apps/api/src/auth/session.ts`). Ein solches Host-only-Cookie ordnet der Browser dem Host zu, von
  dem er die Antwort erhalten hat, also der Web-Domain, weil die Antwort über den Rewrite kommt. Es
  bleibt damit ein First-Party-Cookie der Web-Domain und wird bei jedem `/api/*`-Request
  mitgesendet. CORS ist weder nötig noch konfiguriert, weil der Browser nie Cross-Origin auf die
  API zugreift. Ein `Domain` auf die API-Domain darf nicht gesetzt werden: Der Browser würde das
  Cookie dann verwerfen, weil die Domain nicht zur Web-Domain passt.
- **`WEB_URL` muss exakt der Origin des Frontends entsprechen** (Schema und Host, ohne Pfad):
  POST/PATCH/DELETE mit anderem `Origin`-Header lehnt die API ab (CSRF-Schutz). Bei einer eigenen
  Domain auf Vercel `WEB_URL` in api und worker anpassen.
- **CI-Job «API-Start aus dist»:** baut wie Railway, wendet die Migrationen auf die CI-Postgres an,
  startet `node dist/server.js` im Hintergrund und erwartet von `/health` innerhalb von 30 Sekunden
  Status 200, sonst schlägt der Job fehl.
