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

## Alerts-Worker (`src/alerts`)

Erzeugt Benachrichtigungen (`Notification`) aus erkannten `ContentEvent`s und fällige Erinnerungen.

- **Fan-out** (`fanout.ts`, `fanOutContentEvents`): verarbeitet ContentEvents mit `notifiedAt = null`
  in Batches. Berechtigt ist ein User, wenn der Titel in einer seiner Watchlists steht, der früheste
  Eintrag (`WatchlistItem.addedAt`) vor `detectedAt` liegt, der Titel-Alert aktiv ist (opt-in:
  ohne `TitleAlertSetting` mit `enabled = true` gibt es keine Alerts für den Titel) und der Typ
  effektiv aktiv ist (`NEW_SEASON` → `newSeason`, `NEW_EPISODE` → `newEpisode`,
  `RELEASE_DATE`/`DATE_CHANGED` → `releaseDate`). Pro User und Ereignis höchstens eine
  Notification (`dedupeKey` `event:{id}`); danach wird `notifiedAt` gesetzt.
- **Erinnerungen** (`reminders.ts`, `createDueReminders`): künftige `Episode.airDate`,
  `Title.theatricalReleaseDate` und `Title.digitalReleaseDate` der Watchlist-Titel. Fällig, wenn in
  `ALERTS_TIMEZONE` gilt: heute ≥ Termin − `daysBefore` und heute ≤ Termin (effektives
  `reminderDaysBefore`). `dedupeKey` `reminder:{ref}:{YYYY-MM-DD}:{daysBefore}`: pro Termin genau
  eine Erinnerung, ein geänderter Termin ergibt eine neue. Die Uhr (`now`) ist injizierbar.
- **Lauf** (`run.ts`, `runAlerts`): unter eigenem Postgres Advisory Lock (parallele Läufe werden
  übersprungen, `alerts.skipped`), erst Fan-out, dann Erinnerungen, dann der E-Mail-Sammelversand,
  zuletzt der optionale Hook `afterNotifications`. Eine Logzeile `alerts.summary` pro Lauf.
- **E-Mail-Sammelversand** (`email.ts`, `sendAlertEmails`): Notifications mit `emailedAt = null`,
  `emailAttempts < 3`, jünger als 7 Tage, User mit `emailEnabled` (global; ohne Einstellungen an).
  Pro User und Lauf genau eine Mail (Text und HTML, gruppiert nach Titel mit Link
  `${WEB_URL}/titles/{id}`). Erfolg: `EmailDelivery` `SENT` und `emailedAt` in einer Transaktion.
  Fehler: `EmailDelivery` `FAILED`, `emailAttempts + 1`, Notifications bleiben für den nächsten Lauf
  offen. Transport über `MAIL_TRANSPORT` (`console` gibt Mails inkl. Abmeldelink im Log aus, nur
  für die Entwicklung). In production ist `console` technisch gesperrt: `loadEnv` bricht den Start
  von API, Worker und CLIs ab (auch ohne `MAIL_TRANSPORT`, weil der Default `console` wäre), und
  `createMailerFromEnv` wirft als zweite Absicherung, statt einen `ConsoleMailer` zu liefern.
- **Abmelden** (`unsubscribe.ts`): Token `{userId}.{HMAC-SHA256("alerts-email-unsubscribe:{userId}")}`
  mit `ALERTS_UNSUBSCRIBE_SECRET`, timing-safe geprüft. Link `${WEB_URL}/email-abmelden?token=…` im
  Mailtext und im Header `List-Unsubscribe`. Die Seite bestätigt per Button und ruft
  `POST /alerts/unsubscribe {token}` auf (ohne Session, 10 Anfragen pro IP in 15 Minuten):
  setzt `emailEnabled = false`, 204; ungültiges Token 400 `INVALID_TOKEN`.
- **Scheduler** (`scheduler.ts`): im Worker sofort beim Start, danach alle
  `ALERTS_INTERVAL_MINUTES` und zusätzlich direkt nach jedem Tracker-Lauf.

| Variable                    | Default                   | Bedeutung                                                              |
| --------------------------- | ------------------------- | ---------------------------------------------------------------------- |
| `ALERTS_ENABLED`            | `true`                    | Scheduler im Worker aktiv (`true`/`false`)                             |
| `ALERTS_INTERVAL_MINUTES`   | `60`                      | Abstand zwischen zwei Läufen (1–10080)                                 |
| `ALERTS_TIMEZONE`           | `Europe/Zurich`           | IANA-Zeitzone für «heute» bei Erinnerungen                             |
| `ALERTS_UNSUBSCRIBE_SECRET` | – (Pflicht in production) | Schlüssel der Abmeldelinks, mind. 32 Zeichen, in API und Worker gleich |

Ungültige Werte werden bei der Env-Validierung abgelehnt (Start mit Fehlermeldung).

```bash
pnpm --filter api alerts:run        # manueller Lauf
pnpm --filter api alerts:run:prod   # aus dist/ (nach build)
```

`worker.test.ts` (Datumslogik, Scheduler, Lock) läuft ohne DB; `worker.db.test.ts` (Zuordnung,
Erinnerungen, Advisory Lock) braucht eine migrierte DB unter `DATABASE_URL`.
