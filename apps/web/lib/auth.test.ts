import { describe, expect, it } from "vitest";

import {
  authErrorMessage,
  hasErrors,
  isGuestOnlyPath,
  isProtectedPath,
  loginUrlFor,
  safeNextPath,
  validateLogin,
  validateRegister,
} from "./auth";

describe("safeNextPath", () => {
  it.each([
    ["/profil", "/profil"],
    ["/profil/einstellungen?tab=1#x", "/profil/einstellungen?tab=1#x"],
    ["/search?q=a%20b", "/search?q=a%20b"],
  ])("akzeptiert den relativen Pfad %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each([
    "https://evil.example/",
    "http://evil.example/profil",
    "javascript:alert(1)",
    "//evil.example",
    "//evil.example/profil",
    "/\\evil.example",
    "\\\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "profil",
    "",
    " /profil",
  ])("verwirft %j", (input) => {
    expect(safeNextPath(input)).toBe("/");
  });

  it("verwirft Nicht-Strings und nimmt bei Arrays den ersten Wert", () => {
    expect(safeNextPath(undefined)).toBe("/");
    expect(safeNextPath(42)).toBe("/");
    expect(safeNextPath(["//evil.example", "/profil"])).toBe("/");
    expect(safeNextPath(["/profil", "//evil.example"])).toBe("/profil");
  });

  it("leitet nicht zurück auf Login oder Registrieren", () => {
    expect(safeNextPath("/login")).toBe("/");
    expect(safeNextPath("/registrieren?next=/profil")).toBe("/");
  });

  it("verwendet den übergebenen Fallback", () => {
    expect(safeNextPath("https://evil.example", "/search")).toBe("/search");
  });
});

describe("loginUrlFor", () => {
  it("hängt den Pfad als next-Parameter an", () => {
    expect(loginUrlFor("/profil?tab=1")).toBe("/login?next=%2Fprofil%3Ftab%3D1");
  });

  it("lässt unsichere Pfade weg", () => {
    expect(loginUrlFor("//evil.example")).toBe("/login");
  });
});

describe("Pfadlisten", () => {
  it("erkennt geschützte Pfade inkl. Unterpfaden", () => {
    expect(isProtectedPath("/profil")).toBe(true);
    expect(isProtectedPath("/profil/x")).toBe(true);
    expect(isProtectedPath("/profilbild")).toBe(false);
    expect(isProtectedPath("/search")).toBe(false);
    expect(isProtectedPath("/demnaechst")).toBe(true);
    expect(isProtectedPath("/rueckblick")).toBe(true);
    // Profilseiten sind öffentlich; die API entscheidet über die Sichtbarkeit.
    expect(isProtectedPath("/u/anna")).toBe(false);
  });

  it("erkennt Gast-Seiten", () => {
    expect(isGuestOnlyPath("/login")).toBe(true);
    expect(isGuestOnlyPath("/registrieren")).toBe(true);
    expect(isGuestOnlyPath("/")).toBe(false);
  });
});

describe("validateRegister", () => {
  const valid = {
    email: "anna@example.com",
    password: "0123456789",
    username: "Anna_99",
    displayName: "",
  };

  it("akzeptiert gültige Eingaben (Benutzername wird kleingeschrieben geprüft)", () => {
    expect(hasErrors(validateRegister(valid))).toBe(false);
  });

  it("verlangt mindestens 10 Zeichen Passwort", () => {
    expect(validateRegister({ ...valid, password: "012345678" }).password).toBe(
      "Das Passwort muss mindestens 10 Zeichen lang sein.",
    );
  });

  it("prüft E-Mail, Benutzername und Anzeigename", () => {
    const errors = validateRegister({
      email: "keine-mail",
      password: "0123456789",
      username: "ab",
      displayName: "x".repeat(51),
    });
    expect(errors.email).toBe("Ungültige E-Mail-Adresse.");
    expect(errors.username).toMatch(/3–30 Zeichen/);
    expect(errors.displayName).toMatch(/höchstens 50 Zeichen/);
    expect(validateRegister({ ...valid, username: "anna-99" }).username).toBeDefined();
    expect(validateRegister({ ...valid, email: " " }).email).toBe(
      "Bitte gib deine E-Mail-Adresse ein.",
    );
  });
});

describe("validateLogin", () => {
  it("verlangt E-Mail und Passwort", () => {
    expect(validateLogin({ email: "", password: "" })).toEqual({
      email: "Bitte gib deine E-Mail-Adresse ein.",
      password: "Bitte gib dein Passwort ein.",
    });
    expect(hasErrors(validateLogin({ email: "a@b.ch", password: "x" }))).toBe(false);
  });
});

describe("authErrorMessage", () => {
  it.each([
    [{ status: 401 }, "E-Mail oder Passwort ist falsch."],
    [{ status: 409, code: "EMAIL_TAKEN" }, "Diese E-Mail-Adresse ist bereits registriert."],
    [{ status: 409, code: "USERNAME_TAKEN" }, "Dieser Benutzername ist bereits vergeben."],
    [{ status: 409 }, "E-Mail-Adresse oder Benutzername ist bereits vergeben."],
    [{ status: 429 }, "Zu viele Versuche. Bitte warte einen Moment und versuche es später erneut."],
    [{ status: 0 }, expect.stringContaining("nicht erreichbar")],
    [{ status: 500 }, expect.stringContaining("unerwarteter Fehler")],
  ])("übersetzt %j", (error, expected) => {
    expect(authErrorMessage(error)).toEqual(expected);
  });
});
