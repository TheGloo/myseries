"use client";

import Link from "next/link";
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";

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

interface Lists {
  friends: Friend[];
  incoming: FriendRequest[];
  outgoing: FriendRequest[];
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

function UserLabel({ user }: { user: FriendUser }) {
  return (
    <span className="friend-name">
      <strong>
        <Link href={profileHref(user.username)}>{user.displayName}</Link>
      </strong>{" "}
      <span className="friend-username">@{user.username}</span>
    </span>
  );
}

/**
 * Freundesseite: Freundesliste, offene Anfragen (eingehend/ausgehend) und User-Suche.
 * Alle Daten werden im Browser über `/api/...` geladen und nach jeder Aktion aktualisiert.
 */
export function FriendsManager() {
  const [lists, setLists] = useState<Lists | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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

  /** Führt eine Aktion aus, meldet Erfolg oder Fehler und aktualisiert Listen und Suche. */
  async function runAction(action: () => Promise<AuthResult<unknown>>, success: string) {
    setBusy(true);
    setActionError(null);
    setNotice(null);
    const result = await action();
    if (result.ok) {
      setNotice(success);
    } else {
      setActionError(friendsErrorMessage(result.error));
    }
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
    void runAction(() => removeFriend(friend.id), `${friend.displayName} wurde entfernt.`);
  }

  function handleAccept(request: FriendRequest) {
    void runAction(
      () => acceptFriendRequest(request.id),
      `Du bist jetzt mit ${request.user.displayName} befreundet.`,
    );
  }

  function handleDecline(request: FriendRequest) {
    void runAction(
      () => declineFriendRequest(request.id),
      `Anfrage von ${request.user.displayName} abgelehnt.`,
    );
  }

  function handleWithdraw(request: FriendRequest) {
    void runAction(
      () => withdrawFriendRequest(request.id),
      `Anfrage an ${request.user.displayName} zurückgezogen.`,
    );
  }

  function handleSend(user: SearchUser) {
    void runAction(
      () => sendFriendRequest(user.username),
      `Anfrage an ${user.displayName} gesendet.`,
    );
  }

  function handleAcceptFromSearch(user: SearchUser) {
    const request = lists?.incoming.find((entry) => entry.user.id === user.id);
    void runAction(
      // Ohne bekannte Anfrage-ID nimmt eine Gegenanfrage die offene Anfrage an.
      () => (request ? acceptFriendRequest(request.id) : sendFriendRequest(user.username)),
      `Du bist jetzt mit ${user.displayName} befreundet.`,
    );
  }

  function searchAction(user: SearchUser) {
    switch (user.relation) {
      case "friends":
        return (
          <button type="button" disabled>
            Befreundet
          </button>
        );
      case "outgoing":
        return (
          <button type="button" disabled>
            Angefragt
          </button>
        );
      case "incoming":
        return (
          <button type="button" disabled={busy} onClick={() => handleAcceptFromSearch(user)}>
            Annehmen
          </button>
        );
      default:
        return (
          <button type="button" disabled={busy} onClick={() => handleSend(user)}>
            Anfrage senden
          </button>
        );
    }
  }

  const term = query.trim();

  return (
    <div className="friends">
      {actionError ? (
        <p role="alert" className="error">
          {actionError}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="notice">
          {notice}
        </p>
      ) : null}

      <section aria-labelledby="freunde-suchen">
        <h2 id="freunde-suchen">Freunde finden</h2>
        <div className="form-field">
          <label htmlFor="friend-search">Benutzername</label>
          <input
            id="friend-search"
            type="search"
            value={query}
            maxLength={SEARCH_MAX_LENGTH}
            autoComplete="off"
            aria-describedby="friend-search-hint"
            onChange={handleQueryChange}
          />
          <p id="friend-search-hint" className="form-hint">
            Mindestens {SEARCH_MIN_LENGTH} Zeichen eingeben.
          </p>
        </div>
        {searchError ? (
          <p role="alert" className="error">
            {searchError}
          </p>
        ) : null}
        {searching ? <p className="form-hint">Suche läuft …</p> : null}
        {results && term.length >= SEARCH_MIN_LENGTH ? (
          results.length === 0 ? (
            <p>Keine Benutzer gefunden.</p>
          ) : (
            <ul className="friend-list" aria-label="Suchergebnisse">
              {results.map((user) => (
                <li key={user.id} className="friend-item">
                  <UserLabel user={user} />
                  <span className="friend-actions">{searchAction(user)}</span>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </section>

      {loadError ? (
        <p role="alert" className="error">
          {loadError}
        </p>
      ) : null}
      {!lists && !loadError ? <p>Wird geladen …</p> : null}

      {lists ? (
        <>
          <section aria-labelledby="offene-anfragen">
            <h2 id="offene-anfragen">Offene Anfragen</h2>
            <h3 id="anfragen-eingehend">Eingehend</h3>
            {lists.incoming.length === 0 ? (
              <p>Keine eingehenden Anfragen.</p>
            ) : (
              <ul className="friend-list" aria-labelledby="anfragen-eingehend">
                {lists.incoming.map((request) => (
                  <li key={request.id} className="friend-item">
                    <UserLabel user={request.user} />
                    <span className="friend-actions">
                      <button type="button" disabled={busy} onClick={() => handleAccept(request)}>
                        Annehmen
                      </button>
                      <button type="button" disabled={busy} onClick={() => handleDecline(request)}>
                        Ablehnen
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <h3 id="anfragen-ausgehend">Ausgehend</h3>
            {lists.outgoing.length === 0 ? (
              <p>Keine ausgehenden Anfragen.</p>
            ) : (
              <ul className="friend-list" aria-labelledby="anfragen-ausgehend">
                {lists.outgoing.map((request) => (
                  <li key={request.id} className="friend-item">
                    <UserLabel user={request.user} />
                    <span className="friend-actions">
                      <button type="button" disabled={busy} onClick={() => handleWithdraw(request)}>
                        Zurückziehen
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="freunde-liste">
            <h2 id="freunde-liste">Freunde</h2>
            {lists.friends.length === 0 ? (
              <p>Du hast noch keine Freunde. Suche oben nach Benutzernamen.</p>
            ) : (
              <ul className="friend-list" aria-labelledby="freunde-liste">
                {lists.friends.map((friend) => (
                  <li key={friend.id} className="friend-item">
                    <UserLabel user={friend} />
                    <span className="friend-actions">
                      <button type="button" disabled={busy} onClick={() => handleRemove(friend)}>
                        Entfernen
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
