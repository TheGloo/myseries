"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

import { tmdbImageUrl } from "@/lib/format";
import {
  type Activity,
  activityAction,
  activityTime,
  episodeSpan,
  groupByDay,
} from "@/lib/user-activity";

import { ScoreBadge } from "./Rating";
import styles from "./UserActivity.module.css";

/** So viele Einträge sind zuerst sichtbar; der Rest kommt mit «Mehr anzeigen». */
export const INITIAL_VISIBLE = 6;

function ActivityItem({ entry }: { entry: Activity }) {
  const titleHref = `/titles/${encodeURIComponent(entry.title.id)}`;
  const poster = tmdbImageUrl(entry.title.posterPath, "w92");
  const span = episodeSpan(entry);
  return (
    <li className={styles.item}>
      <Link href={titleHref} tabIndex={-1} aria-hidden="true" className={styles.posterLink}>
        {poster ? (
          <Image src={poster} alt="" width={46} height={69} className={styles.poster} />
        ) : (
          <span className={styles.placeholder} />
        )}
      </Link>
      <div className={styles.body}>
        <p className={styles.line}>{activityAction(entry)}</p>
        <Link href={titleHref} className={styles.title}>
          {entry.title.name}
        </Link>
        {span || entry.score !== null ? (
          <p className={styles.meta}>
            {span ? <span className={styles.episodes}>{span}</span> : null}
            {entry.score !== null ? <ScoreBadge score={entry.score} /> : null}
          </p>
        ) : null}
      </div>
      <time dateTime={entry.at} className={styles.time}>
        {activityTime(entry.at)}
      </time>
    </li>
  );
}

interface UserActivityProps {
  items: Activity[];
  isSelf: boolean;
  name: string;
}

/**
 * «Zuletzt geschaut» im Profil: Zeitleiste nach Tagen, was der User zuletzt geschaut und bewertet
 * hat (GET /users/:username/activity; Freigaben prüft die API).
 */
export function UserActivity({ items, isSelf, name }: UserActivityProps) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? items : items.slice(0, INITIAL_VISIBLE);
  const hidden = items.length - visible.length;

  return (
    <section
      id="zuletzt-geschaut"
      aria-labelledby="zuletzt-geschaut-titel"
      className={styles.section}
    >
      <h2 id="zuletzt-geschaut-titel" className={styles.heading}>
        Zuletzt geschaut
      </h2>
      {items.length === 0 ? (
        <p className={`muted ${styles.empty}`}>
          {isSelf
            ? "Sobald du Folgen abhakst, Titel als gesehen markierst oder bewertest, erscheint das hier."
            : `${name} hat in letzter Zeit nichts geschaut.`}
        </p>
      ) : (
        <>
          {groupByDay(visible).map((group) => (
            <div key={group.day} className={styles.day}>
              <h3 className={styles.dayHeading}>{group.day}</h3>
              <ul className={styles.list}>
                {group.items.map((entry) => (
                  <ActivityItem key={entry.id} entry={entry} />
                ))}
              </ul>
            </div>
          ))}
          {hidden > 0 ? (
            <button
              type="button"
              className={`btn btn-secondary ${styles.more}`}
              onClick={() => setShowAll(true)}
            >
              {hidden === 1 ? "1 weiteren Eintrag anzeigen" : `${hidden} weitere Einträge anzeigen`}
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
