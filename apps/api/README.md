# @myseries/api

Fastify-API und Worker. Allgemeines Setup, Env-Variablen, TMDB-Client und Katalog siehe
[README im Repo-Root](../../README.md#api-und-worker-myseriesapi).

## Tracker (`src/tracker`)

Der Tracker gleicht periodisch alle zu beobachtenden Titel mit TMDB ab. Pro Titel läuft der zentrale
Sync des Katalogs (`CatalogService.syncTitle`): Title/Season/Episode werden aktualisiert,
`fetchedAt` und `lastCheckedAt` gesetzt und neue `ContentEvent`s gespeichert (dedupliziert über
`dedupeKey`, ein wiederholter Lauf erzeugt keine Duplikate).

- **Titelauswahl** (`run.ts`, `watchlistTitlesSource`): Standardquelle sind alle Titel, die in
  mindestens einer Watchlist stehen (`WatchlistItem`), am längsten nicht geprüfte zuerst. Eine
  einzige Abfrage auf `Title` mit EXISTS-Bedingung, jeder Titel genau einmal pro Lauf, auch wenn
  er in mehreren Watchlists steht. Titel ohne Watchlist-Eintrag werden nicht geprüft (bleiben aber
  im Katalog-Cache). Mit `--title` im Skript wird die Quelle durch genau diesen Titel ersetzt,
  unabhängig von Watchlists.
- **Lauf** (`run.ts`, `runTracker`): Titelquelle als injizierbare Funktion. Begrenzte
  Parallelität und Pause pro Titel. Retry/Backoff bei 429 (inkl. `Retry-After`) und 5xx macht der TMDB-Client; scheitert ein Titel
  endgültig (auch 404 oder Timeout), wird er als fehlgeschlagen gezählt und der Lauf geht weiter.
- **Lock** (`lock.ts`): Postgres Advisory Lock (`pg_try_advisory_xact_lock`) pro Lauf. Läuft
  bereits ein Lauf (z. B. Worker und manuelles Skript gleichzeitig), wird der zweite übersprungen
  und geloggt (`tracker.skipped`).
- **Logging**: `tracker.start`, Zusammenfassung `tracker.summary` (Start, Dauer, `total`,
  `checked`, `updated`, `failed`, `events` je Typ) und pro Fehler eine Warnung
  `tracker.title_failed` mit Titel-ID, Fehlerklasse und HTTP-Status. API-Key und URLs mit Key
  werden nie geloggt.
- **Scheduler** (`scheduler.ts`): läuft im Worker (`src/worker.ts`), erster Lauf beim Start, danach
  im Intervall. Überlappende Ticks werden ausgelassen. Bei `SIGTERM`/`SIGINT` beendet der Lauf die
  aktuellen Titel und stoppt dann; der Worker wartet darauf.

### Konfiguration

| Variable                 | Default | Bedeutung                                           |
| ------------------------ | ------- | --------------------------------------------------- |
| `TRACKER_ENABLED`        | `true`  | Scheduler im Worker aktiv (`true`/`false`, `1`/`0`) |
| `TRACKER_INTERVAL_HOURS` | `6`     | Abstand zwischen zwei Läufen (> 0, höchstens 576)   |
| `TRACKER_CONCURRENCY`    | `2`     | Gleichzeitig synchronisierte Titel (1–20)           |
| `TRACKER_DELAY_MS`       | `250`   | Pause pro Worker nach jedem Titel in ms (0–60000)   |

Ungültige Werte verhindern den Start nicht: Es gilt der Default, und der Worker loggt eine Warnung
mit dem Variablennamen.

### Manueller Lauf

```bash
pnpm --filter api tracker:run                     # alle Titel in Watchlists
pnpm --filter api tracker:run --title tv-1399     # nur ein Titel
pnpm --filter api tracker:run:prod                # aus dist/ (nach build)
```

Das Skript gibt die Zusammenfassung als JSON aus. Exit-Code `0` auch bei einzelnen fehlgeschlagenen
Titeln oder übersprungenem Lauf; `1` nur bei Gesamtabbruch (z. B. DB nicht erreichbar, ungültige
Env), `2` bei ungültigen Argumenten.

### Tests

`run.test.ts` und `scheduler.test.ts` laufen ohne DB (TMDB per gemocktem `fetch`, Fake-Timer).
`tracker.db.test.ts` (Advisory Lock, keine Duplikat-Events, Titelauswahl über Watchlists) braucht wie `catalog.db.test.ts` eine
migrierte DB unter `DATABASE_URL`; lokal ohne DB übersprungen, in CI Pflicht. Verwendet nur TMDB-IDs
ab 990000101.
