import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ScoreBadge, ScorePicker, ScoreSelect } from "./Rating";

describe("ScoreBadge", () => {
  it("zeigt die Punkte und liest sie mit Text vor", () => {
    render(<ScoreBadge score={8} />);
    expect(screen.getByRole("img", { name: "8 von 10 Punkten" })).toHaveTextContent("8/10");
  });
});

describe("ScorePicker", () => {
  it("setzt die gewählte Zahl und entfernt sie bei einem zweiten Klick", () => {
    const onChange = vi.fn();
    const { rerender } = render(<ScorePicker value={null} onChange={onChange} label="Bewertung" />);
    const group = screen.getByRole("group", { name: "Bewertung" });
    expect(group.querySelectorAll("button")).toHaveLength(10);

    fireEvent.click(screen.getByRole("button", { name: "7 von 10 Punkten" }));
    expect(onChange).toHaveBeenLastCalledWith(7);

    rerender(<ScorePicker value={7} onChange={onChange} label="Bewertung" />);
    const selected = screen.getByRole("button", { name: "7 von 10 Punkten (entfernen)" });
    expect(selected).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(selected);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("sperrt die Buttons während des Speicherns", () => {
    render(<ScorePicker value={2} onChange={vi.fn()} label="Bewertung" busy />);
    for (const button of screen.getAllByRole("button")) {
      expect(button).toBeDisabled();
    }
  });
});

describe("ScoreSelect", () => {
  it("bietet 1 bis 10 an und entfernt mit der leeren Option", () => {
    const onChange = vi.fn();
    render(<ScoreSelect value={6} onChange={onChange} label="Bewertung für Dune" />);
    const select = screen.getByRole("combobox", { name: "Bewertung für Dune" });
    expect(select).toHaveValue("6");
    expect(screen.getAllByRole("option")).toHaveLength(11);

    fireEvent.change(select, { target: { value: "9" } });
    expect(onChange).toHaveBeenLastCalledWith(9);
    fireEvent.change(select, { target: { value: "" } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
