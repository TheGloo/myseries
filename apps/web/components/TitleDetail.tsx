import Image from "next/image";
import type { ReactNode } from "react";

import type { Title } from "@/lib/api";
import {
  formatDate,
  formatRuntime,
  formatStatus,
  releaseYear,
  tmdbImageUrl,
  typeLabel,
} from "@/lib/format";

import { Poster } from "./Poster";
import { SeasonList } from "./SeasonList";
import styles from "./TitleDetail.module.css";

interface TitleDetailProps {
  title: Title;
  loggedIn?: boolean;
  /** Aktionen (Watchlist, Benachrichtigungen) in der Info-Spalte unter der Beschreibung. */
  actions?: ReactNode;
  /** «Wo schauen?» zwischen Beschreibung und Aktionen. */
  providers?: ReactNode;
  /** «Freunde schauen das auch» nach «Wo schauen?». */
  friends?: ReactNode;
}

/**
 * Detailansicht für Filme und Serien: Kopfbereich (Backdrop, Poster, Titel, Jahr, Genres,
 * Beschreibung) mit den Aktionen; bei Serien zusätzlich die Staffeln mit Episoden und
 * (eingeloggt) dem Episodenfortschritt.
 */
export function TitleDetail({
  title,
  loggedIn = false,
  actions,
  providers,
  friends,
}: TitleDetailProps) {
  const backdrop = tmdbImageUrl(title.backdropPath, "w1280");
  const year = releaseYear(title.releaseDate);
  const facts: { label: string; value: string | null }[] = [
    {
      label: title.type === "movie" ? "Erscheinungsdatum" : "Erstausstrahlung",
      value: formatDate(title.releaseDate),
    },
    { label: "Laufzeit", value: formatRuntime(title.runtime) },
    { label: "Status", value: formatStatus(title.status) },
  ];

  return (
    <article className={styles.detail}>
      <div className={backdrop ? `${styles.hero} ${styles.withBackdrop}` : styles.hero}>
        {backdrop ? (
          <div className={styles.backdrop} data-testid="title-backdrop">
            <Image
              src={backdrop}
              alt=""
              fill
              priority
              sizes="100vw"
              className={styles.backdropImage}
            />
          </div>
        ) : null}
        <div className={styles.head}>
          <div className={styles.posterCol}>
            <Poster path={title.posterPath} name={title.name} width={300} priority />
          </div>
          <div className={styles.info}>
            <header className={styles.titleBlock}>
              <h1 className={styles.title}>
                {title.name}
                {year ? <span className={styles.year}> ({year})</span> : null}
              </h1>
              <p className={styles.meta}>
                <span
                  className={`badge ${title.type === "movie" ? "badge-accent" : "badge-primary"}`}
                >
                  {typeLabel(title.type)}
                </span>
              </p>
              {title.originalName && title.originalName !== title.name ? (
                <p className={styles.originalName}>Originaltitel: {title.originalName}</p>
              ) : null}
            </header>
            {title.genres.length > 0 ? (
              <ul aria-label="Genres" className={styles.genres}>
                {title.genres.map((genre) => (
                  <li key={genre} className="badge">
                    {genre}
                  </li>
                ))}
              </ul>
            ) : null}
            <dl className={styles.facts}>
              {facts.map((fact) => (
                <div key={fact.label} className={styles.fact}>
                  <dt>{fact.label}</dt>
                  <dd>{fact.value ?? "–"}</dd>
                </div>
              ))}
            </dl>
            <section aria-labelledby="overview-heading" className={styles.overview}>
              <h2 id="overview-heading">Handlung</h2>
              <p>{title.overview || "Keine Beschreibung vorhanden."}</p>
            </section>
            {providers}
            {friends}
            {actions ? <div className={styles.actions}>{actions}</div> : null}
          </div>
        </div>
      </div>
      {title.type === "tv" ? (
        <SeasonList
          titlePublicId={title.publicId}
          seasons={title.seasons ?? []}
          loggedIn={loggedIn}
        />
      ) : null}
    </article>
  );
}
