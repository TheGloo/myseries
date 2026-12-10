import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Activity } from "@/lib/user-activity";

import { INITIAL_VISIBLE, UserActivity } from "./UserActivity";

function entry(index: number, extra: Partial<Activity> = {}): Activity {
  return {
    id: `a${index}`,
    title: { id: `tv-${index + 1}`, type: "tv", name: `Serie ${index}`, posterPath: null },
    at: new Date(Date.now() - index * 60_000).toISOString(),
    episodes: {
      count: 3,
      first: { seasonNumber: 2, episodeNumber: 1, name: "Eins" },
      last: { seasonNumber: 2, episodeNumber: 3, name: "Drei" },
    },
    finished: false,
    score: null,
    ...extra,
  };
}

describe("UserActivity", () => {
  it("zeigt Tätigkeit, Titel, Episoden und Bewertung nach Tagen", () => {
    render(
      <UserActivity
        isSelf={false}
        name="Anna"
        items={[
          entry(0),
          entry(1, {
            title: { id: "movie-603", type: "movie", name: "Matrix", posterPath: null },
            episodes: null,
            finished: true,
            score: 9,
          }),
        ]}
      />,
    );

    expect(screen.getByRole("heading", { name: "Zuletzt geschaut" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Heute" })).toBeInTheDocument();
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(2);

    const first = within(items[0]!);
    expect(first.getByText("3 Folgen geschaut")).toBeInTheDocument();
    expect(first.getByRole("link", { name: "Serie 0" })).toHaveAttribute("href", "/titles/tv-1");
    expect(first.getByText("S2 · E1–E3")).toBeInTheDocument();

    const second = within(items[1]!);
    expect(second.getByText("Film gesehen und bewertet")).toBeInTheDocument();
    expect(second.getByRole("img", { name: "9 von 10 Punkten" })).toBeInTheDocument();
  });

  it("zeigt zuerst nur einen Teil und den Rest auf Wunsch", () => {
    const items = Array.from({ length: INITIAL_VISIBLE + 3 }, (_, i) => entry(i));
    render(<UserActivity isSelf={false} name="Anna" items={items} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(INITIAL_VISIBLE);
    fireEvent.click(screen.getByRole("button", { name: "3 weitere Einträge anzeigen" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(INITIAL_VISIBLE + 3);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("erklärt den leeren Zustand", () => {
    render(<UserActivity isSelf={false} name="Anna" items={[]} />);
    expect(screen.getByText("Anna hat in letzter Zeit nichts geschaut.")).toBeInTheDocument();
  });
});
