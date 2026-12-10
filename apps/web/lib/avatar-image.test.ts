import { describe, expect, it } from "vitest";

import { avatarFileError, blobToBase64, centerSquare } from "./avatar-image";

describe("avatarFileError", () => {
  it("akzeptiert PNG, JPEG und WebP bis 15 MB", () => {
    expect(avatarFileError({ type: "image/png", size: 1000 })).toBeNull();
    expect(avatarFileError({ type: "image/jpeg", size: 15 * 1024 * 1024 })).toBeNull();
    expect(avatarFileError({ type: "image/webp", size: 1 })).toBeNull();
  });

  it("weist andere Formate und zu grosse Dateien ab", () => {
    expect(avatarFileError({ type: "image/svg+xml", size: 10 })).toMatch(/PNG, JPEG oder WebP/);
    expect(avatarFileError({ type: "image/gif", size: 10 })).toMatch(/PNG, JPEG oder WebP/);
    expect(avatarFileError({ type: "image/png", size: 15 * 1024 * 1024 + 1 })).toMatch(/zu gross/);
  });
});

describe("centerSquare", () => {
  it("schneidet Quer- und Hochformat mittig zu", () => {
    expect(centerSquare(400, 200)).toEqual({ sx: 100, sy: 0, side: 200 });
    expect(centerSquare(300, 500)).toEqual({ sx: 0, sy: 100, side: 300 });
    expect(centerSquare(256, 256)).toEqual({ sx: 0, sy: 0, side: 256 });
  });
});

describe("blobToBase64", () => {
  it("kodiert die Bytes ohne data:-Präfix", async () => {
    const blob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])]);
    expect(await blobToBase64(blob)).toBe("iVBORw==");
  });
});
