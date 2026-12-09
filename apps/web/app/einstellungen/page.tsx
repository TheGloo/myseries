import { redirect } from "next/navigation";

/** /einstellungen hat keine eigene Übersicht (Unterseiten: privatsphaere, benachrichtigungen). */
export default function SettingsPage() {
  redirect("/einstellungen/privatsphaere");
}
