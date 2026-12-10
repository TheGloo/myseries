import Image from "next/image";
import Link from "next/link";

import { formatDate, tmdbImageUrl } from "@/lib/format";
import type { NowWatching } from "@/lib/now-watching";
import { episodeCode, episodeLabel } from "@/lib/up-next";

import { EpisodeProgress } from "./EpisodeProgress";
import styles from "./NowWatchingCard.module.css";

interface NowWatchingCardProps {
  nowWatching: NowWatching;
  /** Eigenes Profil («Schaue ich gerade») oder fremdes («Schaut gerade»). */
  isSelf: boolean;
  /** Anzeigename für die Überschrift auf fremden Profilen. */
  displayName: string;
}

/**
 * Hervorgehobene Karte «Schaue ich gerade» im Profil: Hintergrundbild der Serie, Poster, nächste
 * Episode und Fortschritt.
 */
export function NowWatchingCard({ nowWatching, isSelf, displayName }: NowWatchingCardProps) {
  const { title, nextEpisode, upcomingEpisode } = nowWatching;
  const href = `/titles/${encodeURIComponent(title.id)}`;
  const backdrop = tmdbImageUrl(title.backdropPath, "w780");
  const poster = tmdbImageUrl(title.posterPath, "w185");
  const caughtUp = !nextEpisode && !upcomingEpisode;
  return (
    <section aria-labelledby="profil-schaut-gerade" className={styles.card}>
      {backdrop ? (
        <Image
          src={backdrop}
          alt=""
          fill
          sizes="(min-width: 768px) 60rem, 100vw"
          className={styles.backdrop}
        />
      ) : null}
      <div className={styles.content}>
        {poster ? (
          <Link href={href} className={styles.posterLink} tabIndex={-1} aria-hidden="true">
            <Image src={poster} alt="" width={96} height={144} className={styles.poster} />
          </Link>
        ) : null}
        <div className={styles.body}>
          <h2 id="profil-schaut-gerade" className={styles.label}>
            <span className={styles.live} aria-hidden="true" />
            {isSelf ? "Schaue ich gerade" : `${displayName} schaut gerade`}
          </h2>
          <Link href={href} className={styles.name}>
            {title.name}
          </Link>
          {nextEpisode ? (
            <p className={styles.episode}>
              <span className="badge badge-primary" aria-hidden="true">
                {episodeCode(nextEpisode)}
              </span>
              <span className="visually-hidden">Als Nächstes {episodeLabel(nextEpisode)}: </span>
              <span>{nextEpisode.name}</span>
            </p>
          ) : upcomingEpisode ? (
            <p className={styles.episode}>
              Neue Episode {episodeCode(upcomingEpisode)} am {formatDate(upcomingEpisode.airDate)}
            </p>
          ) : caughtUp ? (
            <p className={styles.episode}>Auf dem aktuellen Stand</p>
          ) : null}
          <EpisodeProgress
            watched={nowWatching.watchedCount}
            total={nowWatching.airedCount}
            name={title.name}
          />
        </div>
      </div>
    </section>
  );
}
