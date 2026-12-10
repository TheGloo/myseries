import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import AppearanceSettingsPage from "./page";

const cookieValue = vi.fn<() => string | undefined>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = name === "theme" ? cookieValue() : undefined;
      return value === undefined ? undefined : { name, value };
    },
  }),
}));

describe("/einstellungen/darstellung", () => {
  beforeEach(() => {
    cookieValue.mockReset();
  });

  it("zeigt die Themenauswahl mit dem Thema aus dem Cookie als aktiver Option", async () => {
    cookieValue.mockReturnValue("toxic");
    render(await AppearanceSettingsPage());

    expect(screen.getByRole("heading", { level: 1, name: "Darstellung" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Farbthema" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Toxic" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Bordeaux" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("fällt ohne oder mit unbekanntem Cookie auf Bordeaux zurück", async () => {
    cookieValue.mockReturnValue("neon");
    render(await AppearanceSettingsPage());

    expect(screen.getByRole("radio", { name: "Bordeaux" })).toHaveAttribute("aria-checked", "true");
  });
});
