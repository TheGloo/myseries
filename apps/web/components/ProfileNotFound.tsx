import Link from "next/link";

import styles from "./ProfileNotFound.module.css";

/** Gemeinsame 404-Ansicht für Profil und freigegebene Watchlists (verrät nicht, was fehlt). */
export function ProfileNotFound() {
  return (
    <div className={`card ${styles.card}`}>
      <span className={styles.icon} aria-hidden="true">
        ?
      </span>
      <h1 className={styles.title}>Profil nicht gefunden oder nicht freigegeben</h1>
      <p className={styles.text}>
        Dieses Profil gibt es nicht, oder es ist für dich nicht sichtbar.
      </p>
      <p className={styles.actions}>
        <Link className="btn btn-primary" href="/">
          Zur Startseite
        </Link>
      </p>
    </div>
  );
}
