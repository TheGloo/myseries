import Image from "next/image";

import type { Season, Title } from "@/lib/api";
import { formatDate, formatRuntime, formatStatus, tmdbImageUrl, typeLabel } from "@/lib/format";

import { Poster } from "./Poster";

/** Detailansicht für Filme und Serien; bei Serien zusätzlich die Staffeln mit Episoden. */
export function TitleDetail({ title }: { title: Title }) {
  const backdrop = tmdbImageUrl(title.backdropPath, "w1280");
  const facts: { label: string; value: string | null }[] = [
    { label: "Genres", value: title.genres.length > 0 ? title.genres.join(", ") : null },
    {
      label: title.type === "movie" ? "Erscheinungsdatum" : "Erstausstrahlung",
      value: formatDate(title.releaseDate),
    },
    { label: "Laufzeit", value: formatRuntime(title.runtime) },
    { label: "Status", value: formatStatus(title.status) },
  ];

  return (
    <article className="title-detail">
      {backdrop ? (
        <div className="backdrop">
          <Image src={backdrop} alt="" fill priority sizes="100vw" className="backdrop-image" />
        </div>
      ) : null}
      <div className="title-head">
        <Poster path={title.posterPath} name={title.name} width={300} priority />
        <div>
          <h1>
            {title.name}{" "}
            <span className={`badge badge-${title.type}`}>{typeLabel(title.type)}</span>
          </h1>
          {title.originalName && title.originalName !== title.name ? (
            <p className="original-name">Originaltitel: {title.originalName}</p>
          ) : null}
          <dl className="facts">
            {facts.map((fact) => (
              <div key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value ?? "–"}</dd>
              </div>
            ))}
          </dl>
          <h2>Handlung</h2>
          <p>{title.overview || "Keine Beschreibung vorhanden."}</p>
        </div>
      </div>
      {title.type === "tv" ? <SeasonList seasons={title.seasons ?? []} /> : null}
    </article>
  );
}

function SeasonList({ seasons }: { seasons: Season[] }) {
  return (
    <section aria-labelledby="seasons-heading" className="seasons">
      <h2 id="seasons-heading">Staffeln</h2>
      {seasons.length === 0 ? (
        <p>Keine Staffeln vorhanden.</p>
      ) : (
        seasons.map((season) => (
          <details key={season.seasonNumber} className="season">
            <summary>
              {season.name} ({season.episodeCount}{" "}
              {season.episodeCount === 1 ? "Episode" : "Episoden"})
            </summary>
            {season.episodes.length === 0 ? (
              <p>Keine Episoden vorhanden.</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th scope="col">Nr.</th>
                    <th scope="col">Titel</th>
                    <th scope="col">Ausstrahlung</th>
                    <th scope="col">Laufzeit</th>
                  </tr>
                </thead>
                <tbody>
                  {season.episodes.map((episode) => (
                    <tr key={episode.episodeNumber}>
                      <td>{episode.episodeNumber}</td>
                      <td>{episode.name}</td>
                      <td>{formatDate(episode.airDate) ?? "–"}</td>
                      <td>{formatRuntime(episode.runtime) ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </details>
        ))
      )}
    </section>
  );
}
