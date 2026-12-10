"use client";

import Image from "next/image";
import Link from "next/link";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";

// Aus lib/api nur Typen: lib/api.ts nutzt serverseitig next/headers (Client-IP-Header).
import type { SearchItem, SearchPage } from "@/lib/api";
import { isRateLimited, parseRetryAfter, readErrorCode } from "@/lib/api-errors";
import {
  rateLimitRetryText,
  releaseYear,
  SEARCH_RATE_LIMIT_TITLE,
  tmdbImageUrl,
  typeLabel,
} from "@/lib/format";
import { MAX_QUERY_LENGTH } from "@/lib/search-constants";

import styles from "./SearchSuggestions.module.css";

/** Wartezeit nach dem letzten Tastendruck, bevor die Vorschau geladen wird. */
export const SUGGEST_DEBOUNCE_MS = 300;
/** Mindestlänge des (getrimmten) Suchbegriffs für die Vorschau. */
export const SUGGEST_MIN_LENGTH = 2;
/** Höchstzahl der Treffer in der Vorschau. */
export const SUGGEST_MAX_RESULTS = 6;

type SuggestState =
  | { status: "idle" | "loading" | "error" }
  | { status: "rate_limited"; retryAfterSeconds: number | null }
  | { status: "ready"; results: SearchItem[] };

interface SearchSuggestionsProps {
  /** ID des Eingabefelds (für das Label im Formular). */
  inputId: string;
  /** Vorbelegter Suchbegriff (z. B. auf der Startseite mit ?q=). */
  query?: string;
  inputClassName?: string;
  /** Steht dieser Anker in der URL (z. B. `/#suche`), bekommt das Feld beim Laden den Fokus. */
  focusOnHash?: string;
}

function searchHref(term: string): string {
  return `/?${new URLSearchParams({ q: term }).toString()}`;
}

/**
 * Suchfeld als Combobox mit Live-Vorschau: ab 2 Zeichen werden (verzögert um 300 ms) bis zu
 * 6 Treffer über `/api/titles/search` geladen. Ohne JavaScript bleibt es ein normales Feld `q`
 * im GET-Formular auf die Startseite; Enter ohne gewählten Vorschlag schickt das Formular ab.
 */
export function SearchSuggestions({
  inputId,
  query = "",
  inputClassName,
  focusOnHash,
}: SearchSuggestionsProps) {
  const [value, setValue] = useState(query);
  const [touched, setTouched] = useState(false);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<SuggestState>({ status: "idle" });
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const optionId = (index: number) => `${baseId}-option-${index}`;

  const term = value.trim();
  const eligible = term.length >= SUGGEST_MIN_LENGTH;

  // Über den Nav-Link «Suche» (`/#suche`) geöffnet: Fokus direkt ins Feld.
  useEffect(() => {
    if (focusOnHash && window.location.hash === `#${focusOnHash}`) {
      inputRef.current?.focus();
    }
  }, [focusOnHash]);

  // Vorschau laden: erst nach einer Eingabe, verzögert; veraltete Anfragen werden abgebrochen.
  useEffect(() => {
    // Unter der Mindestlänge bleibt die Vorschau geschlossen (siehe `expanded`).
    if (!touched || !eligible) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setState({ status: "loading" });
      const params = new URLSearchParams({ q: term });
      fetch(`/api/titles/search?${params.toString()}`, {
        signal: controller.signal,
        headers: { accept: "application/json" },
      })
        .then(async (response) => {
          if (!response.ok) {
            const code = await readErrorCode(response);
            if (controller.signal.aborted) return;
            if (isRateLimited(response.status, code)) {
              setState({
                status: "rate_limited",
                retryAfterSeconds: parseRetryAfter(response.headers.get("retry-after")),
              });
              setActiveIndex(-1);
              return;
            }
            throw new Error(`Status ${response.status}`);
          }
          const page = (await response.json()) as SearchPage;
          if (controller.signal.aborted) return;
          const results = Array.isArray(page?.results)
            ? page.results.slice(0, SUGGEST_MAX_RESULTS)
            : [];
          setState({ status: "ready", results });
          setActiveIndex(-1);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setState({ status: "error" });
          setActiveIndex(-1);
        });
    }, SUGGEST_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [touched, eligible, term]);

  // Klick ausserhalb schliesst die Vorschau.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent | MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const results = state.status === "ready" ? state.results : [];
  // Treffer plus «Alle Ergebnisse» als letzter Eintrag.
  const optionCount = state.status === "ready" && results.length > 0 ? results.length + 1 : 0;
  const expanded = open && eligible && state.status !== "idle";
  const activeOption = expanded && activeIndex >= 0 && activeIndex < optionCount ? activeIndex : -1;

  function close() {
    setOpen(false);
    setActiveIndex(-1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case "ArrowDown":
        if (!expanded) {
          if (eligible && state.status !== "idle") {
            event.preventDefault();
            setOpen(true);
          }
          return;
        }
        if (optionCount === 0) return;
        event.preventDefault();
        setActiveIndex((index) => (index + 1 >= optionCount ? 0 : index + 1));
        return;
      case "ArrowUp":
        if (!expanded || optionCount === 0) return;
        event.preventDefault();
        setActiveIndex((index) => (index <= 0 ? optionCount - 1 : index - 1));
        return;
      case "Enter":
        if (activeOption >= 0) {
          const link = optionRefs.current[activeOption];
          if (link) {
            event.preventDefault();
            close();
            link.click();
          }
        }
        // Sonst: normales Absenden des Formulars.
        return;
      case "Escape":
        if (expanded) {
          // Nur die Vorschau schliessen, das Feld nicht leeren.
          event.preventDefault();
          close();
        }
        return;
      default:
        return;
    }
  }

  return (
    <div
      ref={containerRef}
      className={styles.field}
      onBlur={(event) => {
        if (!containerRef.current?.contains(event.relatedTarget as Node | null)) {
          close();
        }
      }}
    >
      <input
        ref={inputRef}
        id={inputId}
        type="search"
        name="q"
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setTouched(true);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onFocus={() => {
          if (touched) setOpen(true);
        }}
        onKeyDown={onKeyDown}
        maxLength={MAX_QUERY_LENGTH}
        required
        placeholder="z. B. The Matrix"
        autoComplete="off"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listboxId}
        aria-activedescendant={activeOption >= 0 ? optionId(activeOption) : undefined}
        className={inputClassName}
      />
      {/* mousedown verhindern: Fokus bleibt im Feld, der Klick auf einen Vorschlag geht nicht verloren. */}
      <div
        className={styles.panel}
        hidden={!expanded}
        onMouseDown={(event) => event.preventDefault()}
      >
        {state.status === "loading" && (
          <p className={styles.status} role="status">
            Vorschau wird geladen …
          </p>
        )}
        {state.status === "error" && (
          <p className={`${styles.status} ${styles.error}`} role="status">
            Vorschau gerade nicht verfügbar. Mit Enter suchen.
          </p>
        )}
        {state.status === "rate_limited" && (
          <p className={`${styles.status} ${styles.error}`} role="status">
            {SEARCH_RATE_LIMIT_TITLE} {rateLimitRetryText(state.retryAfterSeconds)}
          </p>
        )}
        {state.status === "ready" && results.length === 0 && (
          <p className={styles.status} role="status">
            Keine Treffer
          </p>
        )}
        <ul
          id={listboxId}
          role="listbox"
          aria-label="Suchvorschläge"
          className={styles.list}
          hidden={optionCount === 0}
        >
          {results.map((item, index) => {
            const poster = tmdbImageUrl(item.posterPath, "w92");
            const year = releaseYear(item.releaseDate);
            return (
              <li
                key={item.id}
                id={optionId(index)}
                role="option"
                aria-selected={activeOption === index}
                className={styles.option}
              >
                <Link
                  ref={(element) => {
                    optionRefs.current[index] = element;
                  }}
                  href={`/titles/${item.id}`}
                  tabIndex={-1}
                  className={styles.link}
                  onClick={close}
                >
                  {poster ? (
                    <Image src={poster} alt="" width={46} height={69} className={styles.poster} />
                  ) : (
                    <span className={styles.placeholder} aria-hidden="true" />
                  )}
                  <span className={styles.text}>
                    <span className={styles.name}>{item.name}</span>
                    <span className={styles.meta}>
                      {[year, typeLabel(item.type)].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
          {optionCount > 0 && state.status === "ready" && (
            <li
              id={optionId(results.length)}
              role="option"
              aria-selected={activeOption === results.length}
              className={styles.option}
            >
              <Link
                ref={(element) => {
                  optionRefs.current[results.length] = element;
                }}
                href={searchHref(term)}
                tabIndex={-1}
                className={`${styles.link} ${styles.all}`}
                onClick={close}
              >
                Alle Ergebnisse für «{term}» anzeigen
              </Link>
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
