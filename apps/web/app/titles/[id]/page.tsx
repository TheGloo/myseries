import { notFound } from "next/navigation";

import { TitleAlertSettings } from "@/components/TitleAlertSettings";
import { TitleDetail } from "@/components/TitleDetail";
import { TitleFriends } from "@/components/TitleFriends";
import { TitleRating } from "@/components/TitleRating";
import { loadWatchProviders, WatchProviders } from "@/components/WatchProviders";
import { WatchlistButton } from "@/components/WatchlistButton";
import { getTitle, type Title } from "@/lib/api";
import type { WatchProviders as WatchProvidersData } from "@/lib/watch-providers";
import { getCurrentUser } from "@/lib/session";

import styles from "./page.module.css";

export default async function TitleRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  let title: Title | null;
  let providers: WatchProvidersData | null;
  try {
    // Parallel: Die Angebote verzögern die Seite nicht; ihr Fehler ergibt nur `null`.
    [title, providers] = await Promise.all([getTitle(id), loadWatchProviders(id)]);
  } catch {
    return (
      <main className={styles.page}>
        <h1>Titel nicht verfügbar</h1>
        <p role="alert" className="error">
          Die Daten konnten gerade nicht geladen werden. Bitte versuche es später erneut.
        </p>
      </main>
    );
  }

  if (!title) {
    notFound();
  }

  const user = await getCurrentUser();

  return (
    <main className={styles.page}>
      <TitleDetail
        title={title}
        loggedIn={user !== null}
        providers={providers ? <WatchProviders providers={providers} /> : null}
        friends={user ? <TitleFriends titleId={title.publicId} /> : null}
        actions={
          <>
            {user ? <TitleRating titlePublicId={title.publicId} name={title.name} /> : null}
            <WatchlistButton titlePublicId={title.publicId} loggedIn={user !== null} />
            <TitleAlertSettings
              titlePublicId={title.publicId}
              titleType={title.type}
              loggedIn={user !== null}
            />
          </>
        }
      />
    </main>
  );
}
