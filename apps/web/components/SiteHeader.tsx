import Link from "next/link";

import { LogoutButton } from "@/components/LogoutButton";
import { NotificationBell } from "@/components/NotificationBell";
import { ThemeSwitcher } from "@/components/ThemeSwitcher";
import { getCurrentUser } from "@/lib/session";
import { DEFAULT_THEME, type Theme } from "@/lib/theme";
import { profileHref } from "@/lib/users";

type SiteHeaderProps = {
  /** Aktuelles Farbthema (im Layout aus dem Cookie ermittelt). */
  theme?: Theme;
};

export async function SiteHeader({ theme = DEFAULT_THEME }: SiteHeaderProps = {}) {
  const user = await getCurrentUser();

  return (
    <header className="site-header">
      <nav aria-label="Hauptnavigation">
        <Link href="/" className="site-brand">
          MySeries
        </Link>
        <Link href="/search">Suche</Link>
        {user ? <Link href="/watchlists">Watchlists</Link> : null}
        <div className="site-account">
          {user ? (
            <>
              <NotificationBell />
              <Link href="/freunde">Freunde</Link>
              <Link href={profileHref(user.username)}>Mein Profil</Link>
              <Link href="/profil">{user.displayName}</Link>
              <Link href="/einstellungen/privatsphaere">Einstellungen</Link>
              <LogoutButton />
            </>
          ) : (
            <>
              <Link href="/login">Anmelden</Link>
              <Link href="/registrieren">Registrieren</Link>
            </>
          )}
          <ThemeSwitcher initialTheme={theme} />
        </div>
      </nav>
    </header>
  );
}
