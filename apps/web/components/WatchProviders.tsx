import Image from "next/image";

import { getWatchProviders } from "@/lib/api";
import { tmdbImageUrl } from "@/lib/format";
import {
  hasOffers,
  regionName,
  WATCH_OFFER_GROUPS,
  type WatchProviders as WatchProvidersData,
} from "@/lib/watch-providers";

import styles from "./WatchProviders.module.css";

const JUSTWATCH_URL = "https://www.justwatch.com/ch";

/**
 * Lädt «Wo schauen?» für die Titelseite. Fehler (API oder TMDB nicht erreichbar, Timeout) ergeben
 * `null`: Die Seite lässt den Abschnitt dann weg.
 */
export async function loadWatchProviders(id: string): Promise<WatchProvidersData | null> {
  try {
    return await getWatchProviders(id);
  } catch {
    return null;
  }
}

/**
 * «Wo schauen?»: Angebote je Art (Abo, kostenlos, Leihen, Kaufen) mit Logo und Name. Die Daten
 * stammen von JustWatch (über TMDB) und werden entsprechend ausgewiesen.
 */
export function WatchProviders({ providers }: { providers: WatchProvidersData }) {
  const region = regionName(providers.region);
  const groups = WATCH_OFFER_GROUPS.filter(({ kind }) => providers[kind].length > 0);

  return (
    <section aria-labelledby="providers-heading" className={styles.section}>
      <h2 id="providers-heading" className={styles.heading}>
        Wo schauen?
      </h2>
      {hasOffers(providers) ? (
        <div className={styles.groups}>
          {groups.map(({ kind, label }) => (
            <div key={kind} className={styles.group}>
              <h3 id={`providers-${kind}`} className={styles.groupTitle}>
                {label}
              </h3>
              <ul aria-labelledby={`providers-${kind}`} className={styles.list}>
                {providers[kind].map((provider) => {
                  const logo = tmdbImageUrl(provider.logoPath, "w92");
                  return (
                    <li key={provider.id} className={styles.provider}>
                      {logo ? (
                        <Image src={logo} alt="" width={28} height={28} className={styles.logo} />
                      ) : (
                        <span className={styles.logoFallback} aria-hidden="true">
                          {Array.from(provider.name)[0]}
                        </span>
                      )}
                      <span>{provider.name}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className={`muted ${styles.empty}`}>
          In {region} sind gerade keine Streaming-, Leih- oder Kaufangebote bekannt.
        </p>
      )}
      <p className={styles.source}>
        Angebote in {region}, Daten von{" "}
        <a href={JUSTWATCH_URL} target="_blank" rel="noopener noreferrer">
          JustWatch
          <span className="visually-hidden"> (öffnet in neuem Fenster)</span>
        </a>
        .
        {providers.link ? (
          <>
            {" "}
            <a href={providers.link} target="_blank" rel="noopener noreferrer">
              Zu den Angeboten
              <span className="visually-hidden"> (öffnet in neuem Fenster)</span>
            </a>
          </>
        ) : null}
      </p>
    </section>
  );
}
