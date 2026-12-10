import { SiteHeaderNav } from "@/components/SiteHeaderNav";
import { getCurrentUser } from "@/lib/session";

import styles from "./SiteHeader.module.css";

/** Seitenkopf: lädt den Login-Zustand serverseitig, die Navigation selbst ist interaktiv. */
export async function SiteHeader() {
  const user = await getCurrentUser();

  return (
    <header className={styles.header}>
      <SiteHeaderNav user={user ? { username: user.username } : null} />
    </header>
  );
}
