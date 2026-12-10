"use client";

import Link from "next/link";
import { type ChangeEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import type { AuthRequestError } from "@/lib/auth";
import type { AuthResult } from "@/lib/auth-client";
import {
  acceptFriendRequest,
  declineFriendRequest,
  fetchFriendRequests,
  fetchFriends,
  type Friend,
  type FriendRequest,
  type FriendUser,
  friendsErrorMessage,
  removeFriend,
  SEARCH_DEBOUNCE_MS,
  SEARCH_MAX_LENGTH,
  SEARCH_MIN_LENGTH,
  type SearchUser,
  searchUsers,
  sendFriendRequest,
  withdrawFriendRequest,
} from "@/lib/friends";
import { profileHref } from "@/lib/users";

import { Avatar, type AvatarSize } from "./Avatar";
import styles from "./FriendsManager.module.css";

interface Lists {
  friends: Friend[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
}

/** Bereich, in dem eine Aktion ausgelöst wurde: dort erscheint die Rückmeldung. */
type Origin = "friends" | "requests" | "search";

interface Feedback {
  origin: Origin;
  error: boolean;
  text: string;
}

/** Lädt Freundesliste und offene Anfragen; liefert die Listen oder den ersten Fehler. */
async function fetchLists(): Promise<Lists | AuthRequestError> {
  const [friendsResult, requestsResult] = await Promise.all([
    fetchFriends(),
    fetchFriendRequests(),
  ]);
  if (!friendsResult.ok) {
    return friendsResult.error;
  }
  if (!requestsResult.ok) {
    return requestsResult.error;
  }
  return {
    friends: friendsResult.data?.friends ?? [],
    incoming: requestsResult.data?.incoming ?? [],
    outgoing: requestsResult.data?.outgoing ?? [],
  };
}

/** Zeile mit Avatar, Name (Link aufs Profil), Benutzername und Aktionen. */
function UserRow({
  user,
  avatarSize = "md",
  children,
}: {
  user: FriendUser;
  avatarSize?: AvatarSize;
  children: ReactNode;
}) {
  return (
    <li className={styles.row}>
      <span className={styles.identity}>
        <Avatar
          name={user.displayName}
          username={user.username}
          src={user.avatarUrl}
          size={avatarSize}
          decorative
        />
        <span className={styles.names}>
          <Link className={styles.name} href={profileHref(user.username)}>
            {user.displayName}
          </Link>
          <span className={styles.username}>@{user.username}</span>
        </span>
      </span>
      <span className={styles.actions}>{children}</span>
    </li>
  );
}

/** Gestaltete Hinweisfläche für leere Zustände. */
function EmptyState({ children }: { children: ReactNode }) {
  return <p className={styles.empty}>{children}</p>;
}

/**
 * Freundesseite: Freundesliste als Kernstück zuoberst (grosse Karten), darunter offene Anfragen
 * (eingehend/ausgehend) und zuletzt die User-Suche.
 * Alle Daten werden im Browser über `/api/...` geladen und nach jeder Aktion aktualisiert.
 */
export function FriendsManager() {
  const [lists, setLists] = useState<Lists | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [busy, setBusy] = useState(false);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchUser[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  /** Laufende Nummer der Suche: veraltete Antworten werden verworfen. */
  const searchSeq = useRef(0);
  /** Zuletzt ausgeführter Suchbegriff (für die Aktualisierung nach Aktionen). */
  const lastSearch = useRef<string | null>(null);

  const applyLists = useCallback((loaded: Lists | AuthRequestError) => {
    if ("status" in loaded) {
      setLoadError(
        `Freunde und Anfragen konnten nicht geladen werden. ${friendsErrorMessage(loaded)}`,
      );
      return;
    }
    setLoadError(null);
    setLists(loaded);
  }, []);

  const loadLists = useCallback(async () => {
    applyLists(await fetchLists());
  }, [applyLists]);

  const runSearch = useCallback(async (term: string) => {
    const seq = ++searchSeq.current;
    lastSearch.current = term;
    setSearching(true);
    const result = await searchUsers(term);
    if (seq !== searchSeq.current) {
      return;
    }
    setSearching(false);
    if (result.ok) {
      setSearchError(null);
      setResults(result.data?.users ?? []);
    } else {
      setResults(null);
      setSearchError(friendsErrorMessage(result.error));
    }
  }, []);

  useEffect(() => {
    let active = true;
    void fetchLists().then((loaded) => {
      if (active) {
        applyLists(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, [applyLists]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < SEARCH_MIN_LENGTH) {
      return;
    }
    const timer = setTimeout(() => {
      void runSearch(term);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, runSearch]);

  function handleQueryChange(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.value;
    setQuery(next);
    if (next.trim().length < SEARCH_MIN_LENGTH) {
      // Laufende Suche verwerfen und Ergebnisse ausblenden.
      searchSeq.current += 1;
      lastSearch.current = null;
      setResults(null);
      setSearchError(null);
      setSearching(false);
    }
  }

  /**
   * Führt eine Aktion aus, meldet Erfolg oder Fehler im auslösenden Bereich und aktualisiert
   * Listen und Suche.
   */
  async function runAction(
    origin: Origin,
    action: () => Promise<AuthResult<unknown>>,
    success: string,
  ) {
    setBusy(true);
    setFeedback(null);
    const result = await action();
    setFeedback(
      result.ok
        ? { origin, error: false, text: success }
        : { origin, error: true, text: friendsErrorMessage(result.error) },
    );
    const refreshes: Promise<void>[] = [loadLists()];
    if (lastSearch.current) {
      refreshes.push(runSearch(lastSearch.current));
    }
    await Promise.all(refreshes);
    setBusy(false);
  }

  function handleRemove(friend: Friend) {
    if (
      !window.confirm(`${friend.displayName} (@${friend.username}) wirklich als Freund entfernen?`)
    ) {
      return;
    }
    void runAction(
      "friends",
      () => removeFriend(friend.id),
      `${friend.displayName} wurde entfernt.`,
    );
  }

  function handleAccept(request: FriendRequest) {
    void runAction(
      "requests",
      () => acceptFriendRequest(request.id),
      `Du bist jetzt mit ${request.user.displayName} befreundet.`,
    );
  }

  function handleDecline(request: FriendRequest) {
    void runAction(
      "requests",
      () => declineFriendRequest(request.id),
      `Anfrage von ${request.user.displayName} abgelehnt.`,
    );
  }

  function handleWithdraw(request: FriendRequest) {
    void runAction(
      "requests",
      () => withdrawFriendRequest(request.id),
      `Anfrage an ${request.user.displayName} zurückgezogen.`,
    );
  }

  function handleSend(user: SearchUser) {
    void runAction(
      "search",
      () => sendFriendRequest(user.username),
      `Anfrage an ${user.displayName} gesendet.`,
    );
  }

  function handleAcceptFromSearch(user: SearchUser) {
    const request = lists?.incoming.find((entry) => entry.user.id === user.id);
    void runAction(
      "search",
      // Ohne bekannte Anfrage-ID nimmt eine Gegenanfrage die offene Anfrage an.
      () => (request ? acceptFriendRequest(request.id) : sendFriendRequest(user.username)),
      `Du bist jetzt mit ${user.displayName} befreundet.`,
    );
  }

  function searchAction(user: SearchUser) {
    switch (user.relation) {
      case "friends":
        return (
          <button type="button" className="btn btn-secondary" disabled>
            Befreundet
          </button>
        );
      case "outgoing":
        return (
          <button type="button" className="btn btn-secondary" disabled>
            Angefragt
          </button>
        );
      case "incoming":
        return (
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => handleAcceptFromSearch(user)}
          >
            Annehmen
          </button>
        );
      default:
        return (
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => handleSend(user)}
          >
            Anfrage senden
          </button>
        );
    }
  }

  /** Rückmeldung zur letzten Aktion, nur im Bereich, in dem sie ausgelöst wurde. */
  function renderFeedback(origin: Origin) {
    if (feedback?.origin !== origin) {
      return null;
    }
    return feedback.error ? (
      <p role="alert" className={`error ${styles.message}`}>
        {feedback.text}
      </p>
    ) : (
      <p role="status" className={`notice ${styles.message}`}>
        {feedback.text}
      </p>
    );
  }

  const term = query.trim();

  const incomingCount = lists?.incoming.length ?? 0;
  const hasIncoming = incomingCount > 0;

  return (
    <div className={styles.friends}>
      {loadError ? (
        <p role="alert" className={`error ${styles.message}`}>
          {loadError}
        </p>
      ) : null}
      {!lists && !loadError ? <p className={styles.loading}>Wird geladen …</p> : null}

      {lists ? (
        <section aria-labelledby="freunde-liste" className={styles.section}>
          <div className={styles.friendsHead}>
            <h2 className={`${styles.sectionTitle} ${styles.friendsTitle}`}>
              <span id="freunde-liste">Deine Freunde</span>
              {lists.friends.length > 0 ? (
                <span className="badge badge-primary">
                  {lists.friends.length}
                  <span className="visually-hidden">
                    {lists.friends.length === 1 ? " Freund" : " Freunde"}
                  </span>
                </span>
              ) : null}
            </h2>
            {hasIncoming ? (
              <a className={styles.jumpLink} href="#offene-anfragen">
                {incomingCount === 1 ? "1 offene Anfrage" : `${incomingCount} offene Anfragen`}
              </a>
            ) : null}
          </div>
          {renderFeedback("friends")}
          {lists.friends.length === 0 ? (
            <EmptyState>
              Du hast noch keine Freunde. Unter <a href="#freunde-suchen">«Freunde finden»</a>{" "}
              kannst du nach Benutzernamen suchen.
            </EmptyState>
          ) : (
            <ul className={`${styles.list} ${styles.friendCards}`} aria-labelledby="freunde-liste">
              {lists.friends.map((friend) => (
                <UserRow key={friend.id} user={friend} avatarSize="lg">
                  <button
                    type="button"
                    className={`btn btn-text ${styles.dangerText}`}
                    disabled={busy}
                    onClick={() => handleRemove(friend)}
                  >
                    Entfernen
                  </button>
                </UserRow>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {lists ? (
        <section
          aria-labelledby="offene-anfragen"
          className={`${styles.section} ${styles.requests} ${hasIncoming ? styles.requestsActive : ""}`}
        >
          <h2 id="offene-anfragen" className={styles.sectionTitle}>
            Offene Anfragen
            {hasIncoming ? (
              <span className="badge badge-accent">
                {incomingCount}
                <span className="visually-hidden"> eingehend</span>
              </span>
            ) : null}
          </h2>
          {renderFeedback("requests")}
          <h3 id="anfragen-eingehend" className={styles.subTitle}>
            Eingehend
          </h3>
          {lists.incoming.length === 0 ? (
            <EmptyState>Keine eingehenden Anfragen.</EmptyState>
          ) : (
            <ul className={styles.list} aria-labelledby="anfragen-eingehend">
              {lists.incoming.map((request) => (
                <UserRow key={request.id} user={request.user}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => handleAccept(request)}
                  >
                    Annehmen
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busy}
                    onClick={() => handleDecline(request)}
                  >
                    Ablehnen
                  </button>
                </UserRow>
              ))}
            </ul>
          )}
          <h3 id="anfragen-ausgehend" className={styles.subTitle}>
            Ausgehend
          </h3>
          {lists.outgoing.length === 0 ? (
            <EmptyState>Keine ausgehenden Anfragen.</EmptyState>
          ) : (
            <ul className={styles.list} aria-labelledby="anfragen-ausgehend">
              {lists.outgoing.map((request) => (
                <UserRow key={request.id} user={request.user} avatarSize="sm">
                  <button
                    type="button"
                    className="btn btn-text"
                    disabled={busy}
                    onClick={() => handleWithdraw(request)}
                  >
                    Zurückziehen
                  </button>
                </UserRow>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <section aria-labelledby="freunde-suchen" className={`card ${styles.section}`}>
        <h2 id="freunde-suchen" className={styles.sectionTitle}>
          Freunde finden
        </h2>
        <div className={`form-field ${styles.searchField}`}>
          <label htmlFor="friend-search">Benutzername</label>
          <input
            id="friend-search"
            type="search"
            value={query}
            maxLength={SEARCH_MAX_LENGTH}
            autoComplete="off"
            aria-invalid={searchError ? true : undefined}
            aria-describedby={
              searchError ? "friend-search-hint friend-search-error" : "friend-search-hint"
            }
            onChange={handleQueryChange}
          />
          <p id="friend-search-hint" className="form-hint">
            Mindestens {SEARCH_MIN_LENGTH} Zeichen eingeben.
          </p>
          {searchError ? (
            <p id="friend-search-error" role="alert" className="form-error">
              {searchError}
            </p>
          ) : null}
        </div>
        {renderFeedback("search")}
        {searching ? <p className="form-hint">Suche läuft …</p> : null}
        {results && term.length >= SEARCH_MIN_LENGTH ? (
          results.length === 0 ? (
            <EmptyState>Keine Benutzer gefunden.</EmptyState>
          ) : (
            <ul className={styles.list} aria-label="Suchergebnisse">
              {results.map((user) => (
                <UserRow key={user.id} user={user} avatarSize="sm">
                  {searchAction(user)}
                </UserRow>
              ))}
            </ul>
          )
        ) : null}
      </section>
    </div>
  );
}
