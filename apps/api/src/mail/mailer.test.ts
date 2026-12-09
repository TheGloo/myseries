import { describe, expect, it } from "vitest";
import { loadEnv } from "../env.js";
import { ConsoleMailer, MemoryMailer, SmtpMailer, createMailerFromEnv } from "./mailer.js";

const base = { DATABASE_URL: "postgresql://u:p@localhost:5432/db", NODE_ENV: "test" };

describe("Mailer", () => {
  it("MemoryMailer sammelt Mails", async () => {
    const mailer = new MemoryMailer();
    await mailer.send({ to: "a@example.com", subject: "Hallo", text: "Text" });
    expect(mailer.sent).toEqual([{ to: "a@example.com", subject: "Hallo", text: "Text" }]);
    mailer.clear();
    expect(mailer.sent).toHaveLength(0);
  });

  it("ConsoleMailer gibt Empfänger, Betreff und Text aus", async () => {
    const lines: string[] = [];
    await new ConsoleMailer((line) => lines.push(line)).send({
      to: "a@example.com",
      subject: "Betreff",
      text: "Inhalt",
    });
    expect(lines.join("\n")).toMatch(/a@example\.com[\s\S]*Betreff[\s\S]*Inhalt/);
  });

  it("wählt den Transport über MAIL_TRANSPORT (Default console)", () => {
    expect(createMailerFromEnv(loadEnv(base))).toBeInstanceOf(ConsoleMailer);
    const smtp = loadEnv({
      ...base,
      MAIL_TRANSPORT: "smtp",
      SMTP_HOST: "localhost",
      SMTP_PORT: "1025",
    });
    expect(smtp.SMTP_PORT).toBe(1025);
    expect(smtp.SMTP_USER).toBeUndefined();
    expect(createMailerFromEnv(smtp)).toBeInstanceOf(SmtpMailer);
  });

  it("verlangt SMTP_HOST bei MAIL_TRANSPORT=smtp", () => {
    expect(() => loadEnv({ ...base, MAIL_TRANSPORT: "smtp" })).toThrowError(/SMTP_HOST: fehlt/);
    expect(() => loadEnv({ ...base, MAIL_TRANSPORT: "sendmail" })).toThrowError(/MAIL_TRANSPORT/);
  });
});
