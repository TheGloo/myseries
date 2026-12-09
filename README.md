# MySeries

Webapplikation um Watchlists für Filme und Serien zu machen, Alerts wenn neuer Content für einen Film oder Serie rauskommt, anschauen der Profile von Freunden.

Dieses Repository wird von GloAi HQ betreut.

## Struktur

```
apps/          Applikationen (Web, API, …)
apps/api       @myseries/api – Fastify-API (/health) und Worker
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

## Skripte

| Befehl           | Beschreibung                           |
| ---------------- | -------------------------------------- |
| `pnpm dev`       | startet alle Apps im Entwicklungsmodus |
| `pnpm build`     | baut alle Pakete/Apps                  |
| `pnpm lint`      | ESLint in allen Paketen                |
| `pnpm typecheck` | TypeScript-Prüfung in allen Paketen    |
| `pnpm test`      | Tests (Vitest) in allen Paketen        |
| `pnpm format`    | formatiert das Repo mit Prettier       |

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
bereits gesetzte Variablen haben Vorrang). Pflicht ist `DATABASE_URL`; optional sind `PORT`, `HOST`,
`LOG_LEVEL` und `NODE_ENV`. Fehlt eine Pflichtvariable, bricht der Start mit einer Meldung ab, die nur
die Variablennamen nennt, nie die Werte. Server und Worker beenden sich sauber bei `SIGTERM`/`SIGINT`.
