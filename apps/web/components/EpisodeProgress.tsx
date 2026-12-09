import styles from "./EpisodeProgress.module.css";

interface EpisodeProgressProps {
  /** Gesehene Episoden. */
  watched: number;
  /** Gesamtzahl Episoden; ohne bekannte Gesamtzahl wird nichts angezeigt. */
  total: number | null | undefined;
  /** Titel der Serie (für die zugängliche Beschriftung). */
  name: string;
}

function toCount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

/** Episodenfortschritt einer Serie als Balken plus Text «x / y Episoden». */
export function EpisodeProgress({ watched, total, name }: EpisodeProgressProps) {
  if (typeof total !== "number" || !Number.isFinite(total) || total <= 0) {
    return null;
  }
  const max = toCount(total);
  const value = Math.min(toCount(watched), max);
  const percent = Math.round((value / max) * 100);

  return (
    <div className={styles.progress}>
      <div
        className={styles.track}
        role="progressbar"
        aria-label={`Episodenfortschritt von ${name}`}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${value} von ${max} Episoden`}
      >
        <span className={styles.fill} style={{ width: `${percent}%` }} />
      </div>
      <span className={styles.label}>
        {value} / {max} Episoden
      </span>
    </div>
  );
}
