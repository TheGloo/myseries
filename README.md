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
- Docker mit Docker Compose (für die lokale Postgres-Datenbank)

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
docker compose up -d       # startet Postgres 16 auf localhost:5432 (Volume: postgres-data)
docker compose ps          # Status / Healthcheck
docker compose down        # stoppt die Datenbank (Daten bleiben im Volume)
```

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

Legt den Testuser `test@myseries.local` (Anzeigename «Testuser») an. Der Seed ist idempotent.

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
CI (`.github/workflows/ci.yml`) führt `pnpm install --frozen-lockfile`, `pnpm lint`,
`pnpm typecheck` und `pnpm test` aus.

## Verwendung von `@myseries/db`

```ts
import { prisma } from "@myseries/db";

const users = await prisma.user.findMany();
```

## API und Worker (`@myseries/api`)

```bash
pnpm --filter @myseries/api dev          # API mit tsx watch auf PORT (Default 3001, Host 0.0.0.0)
pnpm --filter @myseries/api dev:worker   # Worker mit tsx watch
pnpm --filter @myseries/api build        # kompiliert nach apps/api/dist
pnpm --filter @myseries/api start        # API aus dist/
pnpm --filter @myseries/api start:worker # Worker aus dist/
```

`GET /health` liefert `200` und `{ "status": "ok" }`.

Beim Start werden die Umgebungsvariablen mit zod validiert (die `.env` im Repo-Root wird geladen,
bereits gesetzte Variablen haben Vorrang). Pflicht sind `DATABASE_URL` und `TMDB_API_KEY` (letzterer
nicht bei `NODE_ENV=test`); optional sind `PORT`, `HOST`, `LOG_LEVEL`, `NODE_ENV`, `TMDB_LANGUAGE`
(Default `de-DE`), `TMDB_REGION` (Region für Kino-/Digitaltermine, Default `CH`, Fallback DE, US) und `TITLE_CACHE_TTL_HOURS` (Default `24`). Fehlt eine Pflichtvariable, bricht der Start mit einer Meldung ab, die nur
die Variablennamen nennt, nie die Werte. Server und Worker beenden sich sauber bei `SIGTERM`/`SIGINT`.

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
  `type`, `tmdbId`, `name`, `posterPath`, `releaseDate`, `overview`.
- `GET /titles/:id`: liefert den Titel aus der DB, solange `fetchedAt` jünger als
  `TITLE_CACHE_TTL_HOURS` (Default 24) ist. Sonst wird TMDB abgefragt und Title/Season/Episode in
  einer Transaktion aktualisiert (entfallene Staffeln/Episoden werden gelöscht). Ist TMDB dann nicht
  erreichbar, wird der veraltete Eintrag geliefert. Die Antwort enthält die interne `id`, die Felder
  des Titles und bei Serien `seasons` mit `episodes` (aufsteigend sortiert).
- Fehler: ungültige Parameter `400`, Titel bei TMDB unbekannt `404`, TMDB nicht erreichbar ohne
  Cache-Eintrag `502`.

Die DB-Tests (`catalog.db.test.ts`) brauchen eine migrierte DB unter `DATABASE_URL`. In CI sind sie
Pflicht, lokal werden sie übersprungen, wenn keine DB erreichbar ist. Sie verwenden nur TMDB-IDs ab
990000001 und räumen diese selbst auf. TMDB wird in allen Tests gemockt.

### Tracker (`apps/api/src/tracker`)

Der Worker gleicht periodisch alle Titel mit TMDB ab und erkennt dabei neue Inhalte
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

`NEXT_PUBLIC_API_URL` (Default `http://localhost:3001`, siehe `.env.example`) ist die Basis-URL der API
für den Browser. Next.js lädt Env-Dateien nur aus `apps/web`; lokal daher bei Bedarf
`apps/web/.env.local` anlegen (wird nicht eingecheckt). `NEXT_PUBLIC_*`-Werte landen im Client-Bundle,
dort also nie Secrets ablegen.

Katalog-Seiten (Server Components, Daten ausschliesslich über die API, kein TMDB-Key im Web):

- `/search?q=…&page=…`: Suche mit Ergebnisliste, Pagination sowie Leer- und Fehlerzuständen.
- `/titles/{id}` (z. B. `movie-603`, `tv-1399`): Film- bzw. Serien-Detail, bei Serien Staffeln mit
  Episoden; unbekannte IDs liefern die 404-Seite.
- Bilder kommen von `image.tmdb.org` (`images.remotePatterns` in `next.config.ts`).
- Die TMDB-Attribution (Logo `public/tmdb-logo.svg` und Hinweistext) steht im Footer des Layouts.

## Hosting

- **Web → Vercel:** Projekt mit _Root Directory_ `apps/web` anlegen (Framework Preset Next.js).
  Vercel erkennt den pnpm-Workspace und installiert vom Repo-Root aus. Env-Variable
  `NEXT_PUBLIC_API_URL` auf die öffentliche URL der API setzen.
- **API → Railway:** Service mit Root Directory `apps/api` bzw. Build-/Start-Befehlen
  `pnpm --filter @myseries/api build` und `pnpm --filter @myseries/api start`. Railway setzt `PORT`
  automatisch; `DATABASE_URL` und weitere Secrets ausschliesslich als Service-Variablen hinterlegen.
  Der Worker läuft als eigener Service mit `pnpm --filter @myseries/api start:worker`.
