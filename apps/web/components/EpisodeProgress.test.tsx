import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { EpisodeProgress } from "./EpisodeProgress";

describe("EpisodeProgress", () => {
  it("rendert einen zugänglichen Balken mit Text «x / y Episoden»", () => {
    render(<EpisodeProgress watched={4} total={10} name="Dark" />);

    const bar = screen.getByRole("progressbar", { name: "Episodenfortschritt von Dark" });
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "10");
    expect(bar).toHaveAttribute("aria-valuenow", "4");
    expect(screen.getByText("4 / 10 Episoden")).toBeInTheDocument();
  });

  it("begrenzt die Werte auf 0 bis Gesamtzahl", () => {
    const { rerender } = render(<EpisodeProgress watched={15} total={10} name="Dark" />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "10");
    expect(screen.getByText("10 / 10 Episoden")).toBeInTheDocument();

    rerender(<EpisodeProgress watched={-3} total={10} name="Dark" />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  });

  it.each([null, undefined, 0])("zeigt ohne bekannte Gesamtzahl (%s) keinen Balken", (total) => {
    const { container } = render(<EpisodeProgress watched={3} total={total} name="Dark" />);
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });
});
