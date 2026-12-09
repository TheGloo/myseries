import type { ReactNode } from "react";

import styles from "./Switch.module.css";

interface SwitchProps {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  name?: string;
  disabled?: boolean;
}

/**
 * Ein/Aus-Schalter: native Checkbox mit role="switch" (Leertaste schaltet um), das Label umschliesst
 * Eingabe und Beschriftung. Die Optik übernimmt eine dekorative Spur neben der Checkbox.
 */
export function Switch({ label, checked, onChange, name, disabled }: SwitchProps) {
  return (
    <label className={styles.switch}>
      <span className={styles.control}>
        <input
          type="checkbox"
          role="switch"
          className={styles.input}
          name={name}
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className={styles.track} aria-hidden="true">
          <span className={styles.thumb} />
        </span>
      </span>
      <span className={styles.label}>{label}</span>
    </label>
  );
}
