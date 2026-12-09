import type { ReactNode } from "react";

import { releaseYear, tmdbImageUrl } from "@/lib/format";
import { titleHref, type WatchlistItem } from "@/lib/watchlists";

import { EpisodeProgress } from "./EpisodeProgress";
import type { PosterGridItem } from "./PosterGrid";
import { WatchlistStatusBadge } from "./WatchlistStatusBadge";

/**
 * Episodenfortschritt eines Eintrags, falls die API ihn mitliefert. Die Watchlist-Routen liefern
 * ihn derzeit nicht; ohne Daten (oder bei Filmen) wird kein Balken angezeigt.
 */
interface ItemProgress {
  watchedEpisodes?: unknown;
  totalEpisodes?: unknown;
}

function progressOf(item: WatchlistItem): { watched: number; total: number } | null {
  if (item.title.type !== "tv") {
    return null;
  }
  const progress = (item as WatchlistItem & { progress?: ItemProgress | null }).progress;
  const watched = progress?.watchedEpisodes;
  const total = progress?.totalEpisodes;
  if (typeof watched !== "number" || typeof total !== "number") {
    return null;
  }
  return { watched, total };
}

/** Eintrag einer Watchlist als PosterGrid-Element: Poster, Titel, Jahr, Status-Badge, Fortschritt. */
export function watchlistGridItem(item: WatchlistItem, controls?: ReactNode): PosterGridItem {
  const progress = progressOf(item);
  const footer =
    progress || controls ? (
      <>
        {progress ? (
          <EpisodeProgress
            watched={progress.watched}
            total={progress.total}
            name={item.title.name}
          />
        ) : null}
        {controls}
      </>
    ) : undefined;

  return {
    id: item.id,
    href: titleHref(item.title),
    title: item.title.name,
    posterUrl: tmdbImageUrl(item.title.posterPath, "w342"),
    subtitle: releaseYear(item.title.releaseDate) ?? undefined,
    badge: <WatchlistStatusBadge status={item.status} />,
    footer,
  };
}
