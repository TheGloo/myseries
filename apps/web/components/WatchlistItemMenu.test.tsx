import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { WatchlistItemMenu } from "./WatchlistItemMenu";

function renderMenu(overrides: Partial<Parameters<typeof WatchlistItemMenu>[0]> = {}) {
  const props = {
    name: "Dark",
    status: "WATCHING" as const,
    targets: [
      { id: "wl-2", name: "Wochenende" },
      { id: "wl-3", name: "Später" },
    ],
    busy: false,
    onStatusChange: vi.fn(),
    onMove: vi.fn(),
    onRemove: vi.fn(),
    ...overrides,
  };
  render(
    <>
      <WatchlistItemMenu {...props} />
      <button type="button">Danach</button>
    </>,
  );
  return props;
}

const trigger = () => screen.getByRole("button", { name: "Aktionen für Dark" });

describe("WatchlistItemMenu", () => {
  it("öffnet per Klick und setzt den Fokus auf den ersten Eintrag", () => {
    renderMenu();
    fireEvent.click(trigger());

    const menu = screen.getByRole("menu", { name: "Aktionen für Dark" });
    expect(trigger()).toHaveAttribute("aria-controls", menu.id);
    expect(within(menu).getByRole("menuitemradio", { name: "Geplant" })).toHaveFocus();
  });

  it("navigiert mit Pfeiltasten, Pos1 und Ende (mit Umbruch)", () => {
    renderMenu();
    fireEvent.click(trigger());
    const menu = screen.getByRole("menu");
    const item = (name: string) =>
      within(menu).queryByRole("menuitemradio", { name }) ??
      within(menu).getByRole("menuitem", { name });

    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(item("Läuft")).toHaveFocus();
    fireEvent.keyDown(menu, { key: "End" });
    expect(item("Entfernen")).toHaveFocus();
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(item("Geplant")).toHaveFocus();
    fireEvent.keyDown(menu, { key: "ArrowUp" });
    expect(item("Entfernen")).toHaveFocus();
    fireEvent.keyDown(menu, { key: "Home" });
    expect(item("Geplant")).toHaveFocus();
  });

  it("öffnet auch mit Pfeil nach unten auf dem Button", () => {
    renderMenu();
    fireEvent.keyDown(trigger(), { key: "ArrowDown" });
    expect(screen.getByRole("menuitemradio", { name: "Geplant" })).toHaveFocus();
  });

  it("schliesst mit Escape und gibt den Fokus an den Button zurück", () => {
    renderMenu();
    fireEvent.click(trigger());
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
  });

  it("schliesst bei Klick ausserhalb", () => {
    renderMenu();
    fireEvent.click(trigger());
    fireEvent.mouseDown(screen.getByRole("button", { name: "Danach" }));
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("ruft die passenden Aktionen auf und schliesst danach", () => {
    const props = renderMenu();

    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Gesehen" }));
    expect(props.onStatusChange).toHaveBeenCalledWith("WATCHED");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();

    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole("menuitem", { name: "Später" }));
    expect(props.onMove).toHaveBeenCalledWith({ id: "wl-3", name: "Später" });

    fireEvent.click(trigger());
    fireEvent.click(screen.getByRole("menuitem", { name: "Entfernen" }));
    expect(props.onRemove).toHaveBeenCalledTimes(1);
  });

  it("sperrt den Button, solange eine Aktion läuft", () => {
    renderMenu({ busy: true });
    expect(trigger()).toBeDisabled();
    expect(trigger()).toHaveAttribute("aria-busy", "true");
  });
});
