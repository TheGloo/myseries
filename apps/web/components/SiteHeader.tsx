import { SiteHeaderNav } from "@/components/SiteHeaderNav";
import { getCurrentUser } from "@/lib/session";
import { DEFAULT_THEME, type Theme } from "@/lib/theme";

import styles from "./SiteHeader.module.css";

type SiteHeaderProps = {
  /** Aktuelles Farbthema (im Layout aus dem Cookie ermittelt). */
  theme?: Theme;
};

/** Seitenkopf: lädt den Login-Zustand serverseitig, die Navigation selbst ist interaktiv. */
export async function SiteHeader({ theme = DEFAULT_THEME }: SiteHeaderProps = {}) {
  const user = await getCurrentUser();

  return (
    <header className={styles.header}>
      <SiteHeaderNav
        user={user ? { username: user.username, displayName: user.displayName } : null}
        theme={theme}
      />
    </header>
  );
}
