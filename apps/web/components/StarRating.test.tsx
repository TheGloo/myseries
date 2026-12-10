import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { StarRating, Stars } from "./StarRating";

describe("Stars", () => {
  it("liest die Bewertung als Bild mit Text vor", () => {
    render(<Stars stars={3} />);
    expect(screen.getByRole("img", { name: "3 von 5 Sternen" })).toBeInTheDocument();
  });
});

describe("StarRating", () => {
  it("setzt die gewählte Zahl und entfernt sie bei einem zweiten Klick", () => {
    const onChange = vi.fn();
    const { rerender } = render(<StarRating value={null} onChange={onChange} label="Bewertung" />);
    const group = screen.getByRole("group", { name: "Bewertung" });
    expect(group.querySelectorAll("button")).toHaveLength(5);

    fireEvent.click(screen.getByRole("button", { name: "4 von 5 Sternen" }));
    expect(onChange).toHaveBeenLastCalledWith(4);

    rerender(<StarRating value={4} onChange={onChange} label="Bewertung" />);
    const selected = screen.getByRole("button", { name: "4 von 5 Sternen (entfernen)" });
    expect(selected).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(selected);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("sperrt die Buttons während des Speicherns", () => {
    render(<StarRating value={2} onChange={vi.fn()} label="Bewertung" busy />);
    for (const button of screen.getAllByRole("button")) {
      expect(button).toBeDisabled();
    }
  });
});
