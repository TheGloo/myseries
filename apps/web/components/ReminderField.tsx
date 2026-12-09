import { isReminderMode, MAX_REMINDER_DAYS_BEFORE, type ReminderDraft } from "@/lib/alerts";

import styles from "./ReminderField.module.css";

interface ReminderFieldProps {
  /** Präfix für die Element-IDs (eindeutig pro Seite). */
  idPrefix: string;
  label: string;
  value: ReminderDraft;
  onChange: (value: ReminderDraft) => void;
  error?: string | null;
  hint?: string;
}

/** Reminder-Auswahl: aus, am Tag selbst oder X Tage vorher (1–30). */
export function ReminderField({
  idPrefix,
  label,
  value,
  onChange,
  error,
  hint,
}: ReminderFieldProps) {
  const selectId = `${idPrefix}-mode`;
  const daysId = `${idPrefix}-days`;
  const hintId = hint ? `${idPrefix}-hint` : undefined;
  const errorId = error ? `${idPrefix}-error` : undefined;

  return (
    <div className="form-field">
      <label htmlFor={selectId}>{label}</label>
      <select
        id={selectId}
        value={value.mode}
        aria-describedby={hintId}
        onChange={(event) => {
          const next = event.target.value;
          if (isReminderMode(next)) {
            onChange({ ...value, mode: next });
          }
        }}
      >
        <option value="off">Aus</option>
        <option value="same-day">Am Tag selbst</option>
        <option value="before">Tage vorher …</option>
      </select>
      {hint ? (
        <p id={hintId} className="form-hint">
          {hint}
        </p>
      ) : null}
      {value.mode === "before" ? (
        <div className={styles.days}>
          <label htmlFor={daysId}>Tage vorher</label>
          <input
            className={styles.daysInput}
            id={daysId}
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_REMINDER_DAYS_BEFORE}
            step={1}
            value={value.days}
            aria-invalid={error ? true : undefined}
            aria-describedby={errorId}
            onChange={(event) => onChange({ ...value, days: event.target.value })}
          />
        </div>
      ) : null}
      {error ? (
        <p id={errorId} className="form-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
