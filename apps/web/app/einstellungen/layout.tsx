import type { ReactNode } from "react";

import { SettingsNav } from "@/components/SettingsNav";

import styles from "./layout.module.css";

/**
 * Gemeinsames Layout für /einstellungen/* und /profil (dort per Re-Export eingebunden):
 * Unternavigation plus Inhaltsbereich.
 */
export default function SettingsLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <main className={styles.layout}>
      <SettingsNav />
      <div className={styles.content}>{children}</div>
    </main>
  );
}
