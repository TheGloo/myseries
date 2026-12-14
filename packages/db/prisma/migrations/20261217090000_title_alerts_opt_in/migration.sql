-- Alerts pro Titel sind opt-in: neue Titel-Einstellungen sind standardmässig aus.
-- Bestehende Datensätze bleiben unverändert.
ALTER TABLE "TitleAlertSetting" ALTER COLUMN "enabled" SET DEFAULT false;
