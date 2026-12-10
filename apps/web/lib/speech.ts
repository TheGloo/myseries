"use client";

/**
 * Spracheingabe über die Web Speech API des Browsers (Chrome, Edge, Safari). Kostenlos und ohne
 * API-Key; die Erkennung läuft beim Anbieter des Browsers. Firefox kennt die API nicht.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

interface RecognitionResultEvent {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

interface RecognitionErrorEvent {
  error: string;
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") {
    return null;
  }
  const scope = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/** Die Unterstützung ändert sich zur Laufzeit nicht. */
function subscribeNever(): () => void {
  return () => {};
}

/** Deutsche Meldung zu einem Fehlercode der Spracherkennung. */
export function speechErrorMessage(code: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "Kein Zugriff aufs Mikrofon. Erlaube den Zugriff in den Browser-Einstellungen oder tippe den Text ein.";
    case "no-speech":
      return "Ich habe nichts gehört. Versuch es nochmals.";
    case "audio-capture":
      return "Kein Mikrofon gefunden.";
    case "network":
      return "Die Spracherkennung ist gerade nicht erreichbar. Tippe den Text ein.";
    default:
      return "Die Spracherkennung hat nicht geklappt. Tippe den Text ein oder versuch es nochmals.";
  }
}

export interface SpeechInput {
  /** `null`, solange nicht feststeht, ob der Browser Spracheingabe kann (vor dem Mount). */
  supported: boolean | null;
  listening: boolean;
  /** Noch nicht abgeschlossener Teil (live während des Sprechens). */
  interim: string;
  error: string | null;
  start: () => void;
  stop: () => void;
}

/**
 * Hook für die Spracheingabe. `onFinal` bekommt jeden fertig erkannten Satzteil.
 */
export function useSpeechInput(onFinal: (text: string) => void, lang = "de-DE"): SpeechInput {
  const supported = useSyncExternalStore(
    subscribeNever,
    () => recognitionConstructor() !== null,
    () => null,
  );
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const onFinalRef = useRef(onFinal);

  useEffect(() => {
    onFinalRef.current = onFinal;
  }, [onFinal]);

  useEffect(() => () => recognition.current?.abort(), []);

  const start = useCallback(() => {
    const Constructor = recognitionConstructor();
    if (!Constructor || recognition.current) {
      return;
    }
    const instance = new Constructor();
    instance.lang = lang;
    instance.continuous = true;
    instance.interimResults = true;
    instance.onresult = (event) => {
      let pending = "";
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index];
        const text = result?.[0]?.transcript ?? "";
        if (result?.isFinal) {
          if (text.trim()) {
            onFinalRef.current(text.trim());
          }
        } else {
          pending += text;
        }
      }
      setInterim(pending);
    };
    instance.onerror = (event) => {
      if (event.error !== "aborted") {
        setError(speechErrorMessage(event.error));
      }
    };
    instance.onend = () => {
      recognition.current = null;
      setListening(false);
      setInterim("");
    };
    setError(null);
    recognition.current = instance;
    try {
      instance.start();
      setListening(true);
    } catch {
      recognition.current = null;
      setError(speechErrorMessage("start"));
    }
  }, [lang]);

  const stop = useCallback(() => {
    recognition.current?.stop();
  }, []);

  return { supported, listening, interim, error, start, stop };
}
