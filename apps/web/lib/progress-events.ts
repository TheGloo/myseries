/**
 * Browser-Ereignis «Episodenfortschritt eines Titels hat sich serverseitig geändert» (MYS-73).
 * Beispiel: Wird eine Serie auf «Gesehen» gesetzt, hakt die API alle ausgestrahlten Episoden ab;
 * die SeasonList auf derselben Seite lädt den Fortschritt daraufhin neu (ohne Seiten-Reload).
 */
const PROGRESS_CHANGED_EVENT = "myseries:progress-changed";

interface ProgressChangedDetail {
  titlePublicId: string;
}

/** Meldet, dass der Fortschritt von `titlePublicId` neu geladen werden soll. */
export function notifyProgressChanged(titlePublicId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  window.dispatchEvent(
    new CustomEvent<ProgressChangedDetail>(PROGRESS_CHANGED_EVENT, { detail: { titlePublicId } }),
  );
}

/** Ruft `listener` bei Änderungen am Fortschritt von `titlePublicId` auf; liefert die Abmeldung. */
export function onProgressChanged(titlePublicId: string, listener: () => void): () => void {
  function handle(event: Event) {
    const detail = (event as CustomEvent<ProgressChangedDetail>).detail;
    if (detail?.titlePublicId === titlePublicId) {
      listener();
    }
  }
  window.addEventListener(PROGRESS_CHANGED_EVENT, handle);
  return () => window.removeEventListener(PROGRESS_CHANGED_EVENT, handle);
}
