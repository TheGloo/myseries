import { describe, expect, it } from "vitest";
import { getPrisma, prisma } from "./index.js";

describe("@myseries/db", () => {
  it("liefert immer dieselbe Prisma-Client-Instanz", () => {
    expect(getPrisma()).toBe(prisma);
    expect(getPrisma()).toBe(getPrisma());
  });

  it("stellt das User-Modell bereit", () => {
    expect(typeof prisma.user.findUnique).toBe("function");
  });
});
