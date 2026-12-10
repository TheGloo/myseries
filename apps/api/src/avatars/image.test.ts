import { describe, expect, it } from "vitest";
import { avatarPath, detectAvatarType } from "./image.js";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d];
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10];
const WEBP = [...Buffer.from("RIFF"), 0x24, 0, 0, 0, ...Buffer.from("WEBPVP8 ")];

describe("detectAvatarType", () => {
  it("erkennt PNG, JPEG und WebP an der Signatur", () => {
    expect(detectAvatarType(Uint8Array.from(PNG))).toBe("image/png");
    expect(detectAvatarType(Uint8Array.from(JPEG))).toBe("image/jpeg");
    expect(detectAvatarType(Uint8Array.from(WEBP))).toBe("image/webp");
  });

  it("weist andere Formate und zu kurze Daten ab", () => {
    expect(detectAvatarType(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(detectAvatarType(Buffer.from("GIF89a"))).toBeNull();
    expect(detectAvatarType(Buffer.from("RIFF0000WAVE"))).toBeNull();
    expect(detectAvatarType(Uint8Array.from([0x89, 0x50]))).toBeNull();
    expect(detectAvatarType(new Uint8Array())).toBeNull();
  });
});

describe("avatarPath", () => {
  it("baut einen versionierten Pfad unter /api/avatars", () => {
    expect(avatarPath("abc123", new Date(36))).toBe("/api/avatars/abc123?v=10");
  });
});
