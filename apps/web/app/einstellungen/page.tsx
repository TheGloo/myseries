import { redirect } from "next/navigation";

/** /einstellungen hat (noch) nur eine Unterseite. */
export default function SettingsPage() {
  redirect("/einstellungen/privatsphaere");
}
