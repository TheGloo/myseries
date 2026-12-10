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
import type { Watchlist, WatchlistItem } from "@/lib/watchlists";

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
 * «Gesehenes nachtragen»: Titel einsprechen oder eintippen, Treffer prüfen und gesammelt als
 * gesehen speichern. Gespeichert wird erst nach dem Bestätigen der Liste.
 */
export function VoiceImport({ watchlist, items, onSaved, onClose }: VoiceImportProps) {
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>("input");
  const [entries, setEntries] = useState<ResolvedEntry[]>([]);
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
    setEntries(resolved);
    setPhase("review");
  }

  function select(key: string, selectedId: string | null) {
    setEntries((current) =>
      current.map((entry) => (entry.key === key ? { ...entry, selectedId } : entry)),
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
        outcomes.push(await saveEntry(watchlist.id, candidate, entry.scope));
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

  return (
    <section className={styles.panel} aria-labelledby={headingId}>
      <div className={styles.header}>
        <h2 id={headingId} className={styles.title}>
          Gesehenes nachtragen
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
          <p id={hintId} className={styles.hint}>
            Sag oder tippe, was du schon gesehen hast, z. B. «{EXAMPLE}». Bevor etwas gespeichert
            wird, kannst du jeden Treffer prüfen.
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
            placeholder={EXAMPLE}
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
                onSelect={(id) => select(entry.key, id)}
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
  entry: ResolvedEntry;
  disabled: boolean;
  onSelect: (id: string | null) => void;
}

function EntryRow({ entry, disabled, onSelect }: EntryRowProps) {
  const selectId = useId();
  const selected = entry.candidates.find((candidate) => candidate.id === entry.selectedId) ?? null;
  const poster = selected ? tmdbImageUrl(selected.posterPath, "w92") : null;
  const isMovie = selected?.type === "movie";
  const scope = isMovie ? "Ganz gesehen" : describeScope(entry.scope);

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
              onChange={(event) => onSelect(event.target.value || null)}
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
          <p className={styles.scope}>
            {scope}
            {selected.inList ? (
              <span className={styles.inList}> · steht in dieser Liste</span>
            ) : null}
          </p>
        ) : null}
      </div>
    </li>
  );
}
