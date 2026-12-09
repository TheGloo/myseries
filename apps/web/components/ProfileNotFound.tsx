import Link from "next/link";

/** Gemeinsame 404-Ansicht für Profil und freigegebene Watchlists (verrät nicht, was fehlt). */
export function ProfileNotFound() {
  return (
    <>
      <h1>Profil nicht gefunden oder nicht freigegeben</h1>
      <p>
        Dieses Profil gibt es nicht, oder es ist für dich nicht sichtbar.{" "}
        <Link href="/">Zur Startseite</Link>
      </p>
    </>
  );
}
