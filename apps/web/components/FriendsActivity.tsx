"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import { tmdbImageUrl } from "@/lib/format";
import {
  activityAction,
  activityTime,
  episodeSpan,
  type FriendActivity,
  fetchFriendsActivity,
  groupByDay,
} from "@/lib/friends-activity";
import { profileHref } from "@/lib/users";

import { Avatar } from "./Avatar";
import styles from "./FriendsActivity.module.css";
import { ScoreBadge } from "./Rating";

/** So viele Einträge sind zuerst sichtbar; der Rest kommt mit «Mehr anzeigen». */
export const INITIAL_VISIBLE = 12;

type LoadState =
  { kind: "loading" } | { kind: "error" } | { kind: "loaded"; items: FriendActivity[] };

function ActivityItem({ entry }: { entry: FriendActivity }) {
  const titleHref = `/titles/${encodeURIComponent(entry.title.id)}`;
  const poster = tmdbImageUrl(entry.title.posterPath, "w92");
  const span = episodeSpan(entry);
  return (
    <li className={styles.item}>
      <Link
        href={profileHref(entry.user.username)}
        className={styles.avatar}
        tabIndex={-1}
        aria-hidden="true"
      >
        <Avatar
          name={entry.user.displayName}
          username={entry.user.username}
          src={entry.user.avatarUrl}
          size="sm"
          decorative
        />
      </Link>
      <div className={styles.body}>
        <p className={styles.line}>
          <Link href={profileHref(entry.user.username)} className={styles.friend}>
            {entry.user.displayName}
          </Link>{" "}
          {activityAction(entry)}
        </p>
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
      <div className={styles.side}>
        <time dateTime={entry.at} className={styles.time}>
          {activityTime(entry.at)}
        </time>
        <Link href={titleHref} tabIndex={-1} aria-hidden="true" className={styles.posterLink}>
          {poster ? (
            <Image src={poster} alt="" width={46} height={69} className={styles.poster} />
          ) : (
            <span className={styles.placeholder} />
          )}
        </Link>
      </div>
    </li>
  );
}

/**
 * «Aktivitäten»: Zeitleiste, was Freunde zuletzt geschaut und bewertet haben, nach Tagen
 * gruppiert (GET /friends/activity; Freigaben prüft die API).
 */
export function FriendsActivity() {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchFriendsActivity().then((result) => {
      if (active) {
        setState(result.ok ? { kind: "loaded", items: result.data } : { kind: "error" });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const visible =
    state.kind === "loaded" ? (showAll ? state.items : state.items.slice(0, INITIAL_VISIBLE)) : [];
  const hidden = state.kind === "loaded" ? state.items.length - visible.length : 0;

  return (
    <section id="aktivitaeten" aria-labelledby="aktivitaeten-titel" className={styles.section}>
      <h2 id="aktivitaeten-titel" className={styles.heading}>
        Aktivitäten
      </h2>
      {state.kind === "loading" ? (
        <p className="muted">Wird geladen …</p>
      ) : state.kind === "error" ? (
        <p role="alert" className="error">
          Konnte gerade nicht geladen werden. Bitte versuche es später erneut.
        </p>
      ) : state.items.length === 0 ? (
        <p className={`muted ${styles.empty}`}>
          Hier erscheint, was deine Freunde zuletzt geschaut und bewertet haben. Bisher gibt es
          nichts zu sehen, oder deine Freunde teilen ihre Watchlists und Statistiken nicht.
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
              {hidden === 1
                ? "1 weitere Aktivität anzeigen"
                : `${hidden} weitere Aktivitäten anzeigen`}
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
