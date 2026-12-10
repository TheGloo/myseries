import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Avatar, avatarInitials } from "./Avatar";

describe("avatarInitials", () => {
  it("nimmt die ersten Buchstaben von bis zu zwei Wörtern des Anzeigenamens", () => {
    expect(avatarInitials("Anna Maria Muster", "anna")).toBe("AM");
    expect(avatarInitials("bruno", "b")).toBe("B");
    expect(avatarInitials("  émile  zola ", "ez")).toBe("ÉZ");
  });

  it("fällt auf die ersten zwei Zeichen des Benutzernamens zurück", () => {
    expect(avatarInitials("", "carla")).toBe("CA");
    expect(avatarInitials("   ", "x")).toBe("X");
    expect(avatarInitials("", "")).toBe("?");
  });
});

describe("Avatar", () => {
  it("zeigt ohne Bild die Initialen, für Screenreader verborgen", () => {
    const { container } = render(<Avatar name="Anna Muster" username="anna" />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    const initials = container.firstElementChild;
    expect(initials).toHaveTextContent("AM");
    expect(initials).toHaveAttribute("aria-hidden", "true");
  });

  it("zeigt bei https-src ein Bild mit Alt-Text", () => {
    render(<Avatar name="Anna Muster" username="anna" src="https://example.com/a.png" size="lg" />);
    const img = screen.getByRole("img", { name: "Avatar von Anna Muster" });
    expect(img).toHaveAttribute("src", "https://example.com/a.png");
    expect(img).toHaveAttribute("width", "96");
    expect(img).toHaveAttribute("referrerpolicy", "no-referrer");
  });

  it("zeigt hochgeladene Bilder unter /api/avatars", () => {
    render(<Avatar name="Anna Muster" username="anna" src="/api/avatars/u1?v=abc" />);
    const img = screen.getByRole("img", { name: "Avatar von Anna Muster" });
    expect(img).toHaveAttribute("src", "/api/avatars/u1?v=abc");
  });

  it.each(["/api/users/anna/profile", "/api/avatars/../auth/me", "//evil.example/a.png"])(
    "lädt keine anderen relativen Pfade (%s)",
    (src) => {
      const { container } = render(<Avatar name="Anna" username="anna" src={src} />);
      expect(container.querySelector("img")).toBeNull();
    },
  );

  it("ignoriert Bild-URLs ohne https und zeigt die Initialen", () => {
    const { container } = render(
      <Avatar name="" username="bruno" src="http://example.com/b.png" />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container).toHaveTextContent("BR");
  });

  it("setzt bei decorative ein leeres alt", () => {
    const { container } = render(
      <Avatar name="Anna" username="anna" src="https://example.com/a.png" decorative />,
    );
    expect(container.querySelector("img")).toHaveAttribute("alt", "");
  });
});
