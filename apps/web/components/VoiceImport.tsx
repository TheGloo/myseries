"use client";

import Image from "next/image";
import { useCallback, useId, useState } from "react";

import { releaseYear, tmdbImageUrl } from "@/lib/format";
import { useSpeechInput } from "@/lib/speech";
import { describeScope, parseWatchedText } from "@/lib/voice-import";
import {
  type Candidate,
  resolveEntry,
  type ResolvedEntry,
  type SaveOutcome,
  saveEntry,
} from "@/lib/voice-import-client";
import {
  WATCH_STATUS_LABELS,
  type Watchlist,
  type WatchlistItem,
  type WatchStatus,
} from "@/lib/watchlists";

import { MicIcon } from "./MicIcon";
import styles from "./VoiceImport.module.css";

interface VoiceImportProps {
  watchlist: Watchlist;
  items: WatchlistItem[];
  /** Neue oder geänderte Einträge (alle Listen) und eine Zusammenfassung fürs Statusfeld. */
  onSaved: (items: WatchlistItem[], summary: string) => void;
  onClose: () => void;
}

type Phase = "input" | "resolving" | "review" | "saving";

const EXAMPLE = "Breaking Bad, Dark Staffel 1 bis 2 und The Office bis Staffel 3 Folge 4";

/** Kategorien in der Reihenfolge der Auswahl. */
const CATEGORIES: readonly {
  value: WatchStatus;
  label: string;
  hint: string;
  example: string;
}[] = [
  { value: "WATCHED", label: "Gesehen", hint: "was du schon gesehen hast", example: EXAMPLE },
  {
    value: "WATCHING",
    label: "Läuft",
    hint: "was du gerade schaust",
    example: "Severance bis Staffel 2 Folge 3 und The Bear",
  },
  {
    value: "PLANNED",
    label: "Geplant",
    hint: "was du noch schauen willst",
    example: "Andor, Shōgun und Dune",
  },
];

type Entry = ResolvedEntry & { category: WatchStatus };

/** Was beim Speichern mit einem Eintrag passiert (Zeile unter dem Treffer). */
function describeOutcome(entry: Entry, candidate: Candidate): string {
  const series = candidate.type === "tv";
  const partial = series && entry.scope.kind !== "all";
  switch (entry.category) {
    case "PLANNED":
      return "Geplant";
    case "WATCHING":
      return partial ? `Läuft, gesehen: ${describeScope(entry.scope)}` : "Läuft";
    case "WATCHED":
      return partial ? `Läuft, gesehen: ${describeScope(entry.scope)}` : "Ganz gesehen";
  }
}

function candidateLabel(candidate: Candidate): string {
  const kind = candidate.type === "tv" ? "Serie" : "Film";
  const year = releaseYear(candidate.releaseDate);
  return `${candidate.name} (${[kind, year].filter(Boolean).join(", ")})`;
}

function summarize(outcomes: SaveOutcome[]): string {
  const saved = outcomes.filter((outcome) => outcome.ok);
  const failed = outcomes.length - saved.length;
  const parts = [
    saved.length === 1 ? "1 Titel nachgetragen." : `${saved.length} Titel nachgetragen.`,
  ];
  if (failed > 0) {
    parts.push(
      failed === 1 ? "1 Titel hat nicht geklappt." : `${failed} Titel haben nicht geklappt.`,
    );
  }
  return parts.join(" ");
}

/**
 * «Per Sprache eintragen»: Titel einsprechen oder eintippen, Treffer prüfen und gesammelt in der
 * gewählten Kategorie (Gesehen, Läuft, Geplant) speichern. Gespeichert wird erst nach dem
 * Bestätigen der Liste.
 */
export function VoiceImport({ watchlist, items, onSaved, onClose }: VoiceImportProps) {
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>("input");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [category, setCategory] = useState<WatchStatus>("WATCHED");
  const [failures, setFailures] = useState<SaveOutcome[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const headingId = useId();
  const textId = useId();
  const hintId = useId();

  const appendText = useCallback((spoken: string) => {
    setText((current) => (current.trim() ? `${current.trim()}, ${spoken}` : spoken));
  }, []);
  const speech = useSpeechInput(appendText);

  async function recognize() {
    speech.stop();
    const parsed = parseWatchedText(text);
    setMessage(null);
    setFailures([]);
    if (parsed.length === 0) {
      setMessage(
        "Ich habe keinen Titel erkannt. Nenne die Titel durch Kommas oder «und» getrennt.",
      );
      return;
    }
    setPhase("resolving");
    const resolved = await Promise.all(
      parsed.map((entry, index) => resolveEntry(entry, items, index)),
    );
    setEntries(resolved.map((entry) => ({ ...entry, category })));
    setPhase("review");
  }

  function change(key: string, update: Partial<Entry>) {
    setEntries((current) =>
      current.map((entry) => (entry.key === key ? { ...entry, ...update } : entry)),
    );
  }

  const chosen = entries.filter((entry) => entry.selectedId !== null);

  async function save() {
    setPhase("saving");
    setMessage(null);
    const outcomes: SaveOutcome[] = [];
    // Nacheinander, damit die Listen-Sperre der API nicht mehrfach gleichzeitig greift.
    for (const entry of chosen) {
      const candidate = entry.candidates.find((option) => option.id === entry.selectedId);
      if (candidate) {
        outcomes.push(await saveEntry(watchlist.id, candidate, entry.scope, entry.category));
      }
    }
    const changed = outcomes.flatMap((outcome) =>
      outcome.ok && outcome.item ? [outcome.item] : [],
    );
    const failed = outcomes.filter((outcome) => !outcome.ok);
    onSaved(changed, summarize(outcomes));
    if (failed.length === 0) {
      onClose();
      return;
    }
    // Fehlgeschlagene stehen lassen, damit man sie nochmals versuchen kann.
    const failedNames = new Set(failed.map((outcome) => outcome.name));
    setEntries((current) =>
      current.filter((entry) => {
        const candidate = entry.candidates.find((option) => option.id === entry.selectedId);
        return candidate !== undefined && failedNames.has(candidate.name);
      }),
    );
    setFailures(failed);
    setPhase("review");
  }

  const busy = phase === "resolving" || phase === "saving";
  const current = CATEGORIES.find((option) => option.value === category) ?? CATEGORIES[0]!;

  return (
    <section className={styles.panel} aria-labelledby={headingId}>
      <div className={styles.header}>
        <h2 id={headingId} className={styles.title}>
          Per Sprache eintragen
        </h2>
        <button
          type="button"
          className="btn btn-text"
          onClick={onClose}
          disabled={phase === "saving"}
        >
          Schliessen
        </button>
      </div>

      {phase === "input" || phase === "resolving" ? (
        <>
          <fieldset className={styles.categories} disabled={busy}>
            <legend className={styles.label}>Eintragen als</legend>
            <div className={styles.categoryOptions}>
              {CATEGORIES.map((option) => (
                <label key={option.value} className={styles.category}>
                  <input
                    type="radio"
                    name={`${headingId}-category`}
                    value={option.value}
                    checked={category === option.value}
                    onChange={() => setCategory(option.value)}
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <p id={hintId} className={styles.hint}>
            Sag oder tippe, {CATEGORIES.find((option) => option.value === category)?.hint}, z. B. «
            {EXAMPLE}». Bevor etwas gespeichert wird, kannst du jeden Treffer prüfen und die
            Kategorie pro Titel ändern.
          </p>

          {speech.supported ? (
            <div className={styles.mic}>
              <button
                type="button"
                className={`${styles.micButton} ${speech.listening ? styles.listening : ""}`}
                onClick={speech.listening ? speech.stop : speech.start}
                aria-pressed={speech.listening}
                disabled={busy}
              >
                <MicIcon />
                <span>{speech.listening ? "Aufnahme beenden" : "Einsprechen"}</span>
              </button>
              <p className={styles.micStatus} aria-live="polite">
                {speech.listening ? (speech.interim ? `… ${speech.interim}` : "Ich höre zu …") : ""}
              </p>
            </div>
          ) : speech.supported === false ? (
            <p className={styles.hint}>
              Dein Browser kann keine Spracheingabe. Tippe den Text ein oder nutze die
              Diktierfunktion deiner Tastatur.
            </p>
          ) : null}
          {speech.error ? (
            <p role="alert" className="error">
              {speech.error}
            </p>
          ) : null}

          <label htmlFor={textId} className={styles.label}>
            Erkannter Text
          </label>
          <textarea
            id={textId}
            className={styles.text}
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={3}
            maxLength={2000}
            aria-describedby={hintId}
            placeholder={current.example}
            disabled={busy}
          />
          {message ? (
            <p role="alert" className="error">
              {message}
            </p>
          ) : null}
          <div className={styles.actions}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void recognize()}
              disabled={busy || !text.trim()}
            >
              {phase === "resolving" ? "Suche Titel …" : "Titel erkennen"}
            </button>
          </div>
        </>
      ) : (
        <>
          {failures.length > 0 ? (
            <div role="alert" className="error">
              <p className={styles.failTitle}>Nicht gespeichert:</p>
              <ul className={styles.failList}>
                {failures.map((outcome) => (
                  <li key={outcome.name}>
                    {outcome.name}: {outcome.ok ? "" : outcome.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className={styles.hint}>
              Prüfe die Treffer. Nicht passende Titel kannst du ändern oder überspringen.
            </p>
          )}
          <ul className={styles.list}>
            {entries.map((entry) => (
              <EntryRow
                key={entry.key}
                entry={entry}
                disabled={phase === "saving"}
                onChange={(update) => change(entry.key, update)}
              />
            ))}
          </ul>
          <div className={styles.actions}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void save()}
              disabled={phase === "saving" || chosen.length === 0}
            >
              {phase === "saving"
                ? "Speichere …"
                : chosen.length === 1
                  ? "1 Titel speichern"
                  : `${chosen.length} Titel speichern`}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setPhase("input");
                setFailures([]);
              }}
              disabled={phase === "saving"}
            >
              Text bearbeiten
            </button>
          </div>
        </>
      )}
    </section>
  );
}

interface EntryRowProps {
  entry: Entry;
  disabled: boolean;
  onChange: (update: Partial<Entry>) => void;
}

function EntryRow({ entry, disabled, onChange }: EntryRowProps) {
  const selectId = useId();
  const categoryId = useId();
  const selected = entry.candidates.find((candidate) => candidate.id === entry.selectedId) ?? null;
  const poster = selected ? tmdbImageUrl(selected.posterPath, "w92") : null;

  return (
    <li className={`${styles.row} ${selected ? "" : styles.skipped}`}>
      <div className={styles.thumb} aria-hidden="true">
        {poster ? <Image src={poster} alt="" width={46} height={69} /> : null}
      </div>
      <div className={styles.rowBody}>
        <p className={styles.heard}>
          Gehört: <q>{entry.query}</q>
        </p>
        {entry.candidates.length > 0 ? (
          <>
            <label htmlFor={selectId} className="visually-hidden">
              Treffer für «{entry.query}»
            </label>
            <select
              id={selectId}
              className={styles.select}
              value={entry.selectedId ?? ""}
              onChange={(event) => onChange({ selectedId: event.target.value || null })}
              disabled={disabled}
            >
              {entry.candidates.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidateLabel(candidate)}
                </option>
              ))}
              <option value="">Überspringen</option>
            </select>
          </>
        ) : (
          <p className={styles.missing}>
            {entry.failed ? "Suche fehlgeschlagen." : "Kein passender Titel gefunden."}
          </p>
        )}
        {selected ? (
          <div className={styles.rowMeta}>
            <label htmlFor={categoryId} className="visually-hidden">
              Kategorie für «{selected.name}»
            </label>
            <select
              id={categoryId}
              className={styles.categorySelect}
              value={entry.category}
              onChange={(event) => onChange({ category: event.target.value as WatchStatus })}
              disabled={disabled}
            >
              {CATEGORIES.map((option) => (
                <option key={option.value} value={option.value}>
                  {WATCH_STATUS_LABELS[option.value]}
                </option>
              ))}
            </select>
            <p className={styles.scope}>
              {describeOutcome(entry, selected)}
              {selected.inList ? (
                <span className={styles.inList}> · steht in dieser Liste</span>
              ) : null}
            </p>
          </div>
        ) : null}
      </div>
    </li>
  );
}
