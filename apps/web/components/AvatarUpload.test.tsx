import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mockFetchResponse, routerMock, userFixture } from "@/test/auth-mock";

import type * as AvatarImage from "@/lib/avatar-image";

import { AvatarUpload } from "./AvatarUpload";

vi.mock("next/navigation", () => ({ useRouter: () => routerMock }));

// Canvas gibt es in jsdom nicht: Das Verkleinern liefert hier ein festes WebP-Blob.
vi.mock("@/lib/avatar-image", async (importOriginal) => {
  const original = await importOriginal<typeof AvatarImage>();
  return {
    ...original,
    resizeAvatar: vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" })),
  };
});

function choose(file: File) {
  fireEvent.change(screen.getByLabelText("Profilbild auswählen"), { target: { files: [file] } });
}

const photo = new File([new Uint8Array([0xff, 0xd8, 0xff])], "foto.jpg", { type: "image/jpeg" });

describe("AvatarUpload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("zeigt ohne Bild die Initialen und keinen Entfernen-Button", () => {
    render(<AvatarUpload user={userFixture} />);
    expect(screen.getByRole("button", { name: "Bild auswählen" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Bild entfernen" })).not.toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("lädt das verkleinerte Bild via PUT /api/me/avatar hoch und zeigt es an", async () => {
    const avatarUrl = "/api/avatars/u1?v=abc";
    const fetchMock = mockFetchResponse(200, { user: { ...userFixture, avatarUrl } });
    render(<AvatarUpload user={userFixture} />);

    choose(photo);

    expect(await screen.findByRole("status")).toHaveTextContent("Profilbild gespeichert.");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/me/avatar");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(String(init.body))).toEqual({ image: "AQID" });
    expect(screen.getByRole("img", { name: "Avatar von Anna Muster" })).toHaveAttribute(
      "src",
      avatarUrl,
    );
    expect(screen.getByRole("button", { name: "Bild entfernen" })).toBeInTheDocument();
    expect(routerMock.refresh).toHaveBeenCalled();
  });

  it("weist andere Dateitypen ab, ohne die API aufzurufen", async () => {
    const fetchMock = mockFetchResponse(200, { user: userFixture });
    render(<AvatarUpload user={userFixture} />);

    choose(new File(["<svg/>"], "bild.svg", { type: "image/svg+xml" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("PNG, JPEG oder WebP");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("zeigt einen Fehler, wenn die API das Bild ablehnt", async () => {
    mockFetchResponse(400, { error: { code: "INVALID_IMAGE", message: "x" } });
    render(<AvatarUpload user={userFixture} />);

    choose(photo);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Das Bild konnte nicht gespeichert werden.",
    );
    expect(routerMock.refresh).not.toHaveBeenCalled();
  });

  it("entfernt das Bild via DELETE /api/me/avatar", async () => {
    const fetchMock = mockFetchResponse(200, { user: userFixture });
    render(<AvatarUpload user={{ ...userFixture, avatarUrl: "/api/avatars/u1?v=abc" }} />);

    fireEvent.click(screen.getByRole("button", { name: "Bild entfernen" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Profilbild entfernt.");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/me/avatar");
    expect(init.method).toBe("DELETE");
    await waitFor(() => expect(screen.queryByRole("img")).not.toBeInTheDocument());
  });
});
