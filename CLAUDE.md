# Hinweise für Agents

## Nach jeder Aufgabe: selbst nach `main` mergen und pushen

Der User will das nicht jedes Mal einzeln anordnen oder bestätigen. Ist eine Aufgabe fertig,
committest du, mergst deinen Branch selbst nach `main` und pushst, ohne nachzufragen. Ein Pull
Request ist nicht nötig. `main` ist Production: Jeder Push auf `main` geht sofort live (siehe
[Deployment](#deployment)).

1. Auf dem Arbeits-Branch committen, thematisch getrennt. Betreff auf Deutsch mit Präfix wie
   `Watchlists:`, `Stats:` oder `MYS-<nr>:`. Im Body steht, was sich ändert und welche Checks
   lokal liefen und welche nicht.
2. `git fetch origin`, `git checkout main`, `git pull --ff-only origin main`.
3. `git merge --no-ff <branch>` (lässt sich `main` einfach vorspulen, genügt `--ff-only`).
   Konflikte selbst auflösen.
4. Checks auf dem gemergten Stand laufen lassen (siehe unten). Ist etwas rot, das deine Änderung
   verursacht, zuerst beheben; nichts Rotes pushen.
5. `git push origin main`, danach den Arbeits-Branch pushen. Lehnt Git den Push ab, weil `main`
   inzwischen weiter ist, ab Schritt 2 wiederholen.
6. Das CI-Ergebnis des Commits auf `main` prüfen (`gh run list --branch main`). Wird es rot,
   sofort mit einem Folge-Commit beheben, ebenfalls direkt auf `main`.

Die Freigabe dafür steht in `.claude/settings.json`: `git push` (auch auf `main`) läuft ohne
Rückfrage, Force-Push (`--force`, `-f`, `+refspec`) und `--no-verify` sind dort gesperrt.

Nicht erlaubt: Force-Push, `--no-verify`, Branch-Schutz umgehen. Lehnt GitHub den Push auf `main`
aus anderen Gründen ab (Rechte, Branch-Schutz) oder lässt sich ein Konflikt nicht sicher lösen,
nicht weiter versuchen: den Arbeits-Branch gepusht lassen und dem User melden, was fehlt.

## Checks vor dem Push

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`.
- Die API-Integrationstests brauchen eine migrierte Postgres-DB über `DATABASE_URL` und leeren
  dabei alle Tabellen (`resetDatabase`). Nie gegen die Entwicklungs-DB laufen lassen, sondern
  gegen einen eigenen Wegwerf-Container. Ohne DB werden sie lokal übersprungen; in der CI ist die
  DB Pflicht.
- Die Komponententests der Web-App (jsdom) brauchen Node >= 22.19.
- Was lokal nicht lief, im Commit-Body und in der Antwort an den User nennen. Die CI auf `main`
  führt alles aus.

## Deployment

- Web (`apps/web`): Vercel-Projekt `myseries-web`. Deployt nur `main`, als Production. Andere
  Branches erzeugen keine Preview (`git.deploymentEnabled` in `apps/web/vercel.json`).
- API und Worker: Railway (`railway.api.json`, `railway.worker.json`). Deployen bei Pushes auf
  `main`, wenn sich beobachtete Pfade ändern (`apps/api/**`, `packages/db/**`, Lockfile u. a.).
  Migrationen laufen dabei automatisch (`preDeployCommand`).
- Die Deployments warten nicht auf die CI: Was auf `main` landet, ist live, auch wenn die Tests
  danach rot werden.
- Die CI bricht ältere Läufe desselben Branches ab, sobald ein neuer Push kommt. «cancelled» ist
  dann kein Fehler; massgeblich ist der neueste Lauf.
