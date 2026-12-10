"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { fetchTitleFriends, type TitleFriend } from "@/lib/now-watching";
import { profileHref } from "@/lib/users";
import { WATCH_STATUS_LABELS } from "@/lib/watchlists";

import { Avatar } from "./Avatar";
import styles from "./TitleFriends.module.css";

/** Status eines Freundes in Worten, z. B. «schaut gerade · 12 Episoden». */
function describe(friend: TitleFriend): string {
  const status = friend.isNowWatching ? "Schaut gerade" : WATCH_STATUS_LABELS[friend.status];
  if (friend.watchedEpisodes === null || friend.watchedEpisodes <= 0) {
    return status;
  }
  const episodes =
    friend.watchedEpisodes === 1 ? "1 Episode" : `${friend.watchedEpisodes} Episoden`;
  return `${status} · ${episodes}`;
}

/**
 * «Freunde schauen das auch» auf der Titelseite (nur eingeloggt): Freunde, die den Titel in einer
 * freigegebenen Watchlist haben. Ohne Treffer oder bei einem Fehler erscheint nichts.
 */
export function TitleFriends({ titleId }: { titleId: string }) {
  const [friends, setFriends] = useState<TitleFriend[]>([]);

  useEffect(() => {
    let active = true;
    void fetchTitleFriends(titleId).then((result) => {
      if (active && result.ok) {
        setFriends(result.data);
      }
    });
    return () => {
      active = false;
    };
  }, [titleId]);

  if (friends.length === 0) {
    return null;
  }

  return (
    <section aria-labelledby="titel-freunde" className={styles.section}>
      <h2 id="titel-freunde" className={styles.heading}>
        {friends.length === 1
          ? "1 Freund hat das auf der Liste"
          : `${friends.length} Freunde haben das auf der Liste`}
      </h2>
      <ul className={styles.list}>
        {friends.map((friend) => (
          <li key={friend.user.id}>
            <Link
              href={profileHref(friend.user.username)}
              className={`${styles.chip} ${friend.isNowWatching ? styles.live : ""}`}
            >
              <Avatar
                name={friend.user.displayName}
                username={friend.user.username}
                src={friend.user.avatarUrl}
                size="sm"
                decorative
              />
              <span className={styles.text}>
                <span className={styles.name}>{friend.user.displayName}</span>
                <span className={styles.status}>{describe(friend)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
