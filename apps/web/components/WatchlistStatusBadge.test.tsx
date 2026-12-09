import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { WATCH_STATUS_OPTIONS } from "@/lib/watchlists";

import { WatchlistStatusBadge } from "./WatchlistStatusBadge";

describe("WatchlistStatusBadge", () => {
  it.each(WATCH_STATUS_OPTIONS.map((option) => [option.value, option.label] as const))(
    "zeigt für %s das Label «%s» als Text",
    (status, label) => {
      render(<WatchlistStatusBadge status={status} />);
      const badge = screen.getByText(label);
      expect(badge).toHaveAttribute("data-status", status);
    },
  );

  it("unterscheidet die Status über eigene Varianten-Klassen", () => {
    const { container } = render(
      <>
        {WATCH_STATUS_OPTIONS.map((option) => (
          <WatchlistStatusBadge key={option.value} status={option.value} />
        ))}
      </>,
    );
    const classes = Array.from(container.querySelectorAll("[data-status]")).map(
      (badge) => badge.className,
    );
    expect(new Set(classes).size).toBe(WATCH_STATUS_OPTIONS.length);
  });
});
