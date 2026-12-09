import { type AddressInfo, type Socket, createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { loadEnv } from "../env.js";
import { ConsoleMailer, MemoryMailer, SmtpMailer, createMailerFromEnv } from "./mailer.js";

const base = { DATABASE_URL: "postgresql://u:p@localhost:5432/db", NODE_ENV: "test" };

interface ReceivedMail {
  from: string;
  to: string[];
  data: string;
}

/** Minimaler SMTP-Server (ohne Auth/TLS, wie Mailpit auf Port 1025) für Tests des SmtpMailer. */
async function startFakeSmtpServer() {
  const messages: ReceivedMail[] = [];
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    let buffer = "";
    let inData = false;
    let current: ReceivedMail = { from: "", to: [], data: "" };
    socket.setEncoding("utf8");
    socket.write("220 localhost ESMTP test\r\n");
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      let index: number;
      while ((index = buffer.indexOf("\r\n")) !== -1) {
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (inData) {
          if (line === ".") {
            inData = false;
            messages.push(current);
            current = { from: "", to: [], data: "" };
            socket.write("250 OK\r\n");
          } else {
            current.data += `${line.startsWith("..") ? line.slice(1) : line}\n`;
          }
          continue;
        }
        const command = line.toUpperCase();
        if (command.startsWith("EHLO") || command.startsWith("HELO")) {
          socket.write("250 localhost\r\n");
        } else if (command.startsWith("MAIL FROM:")) {
          current.from = /<([^>]*)>/.exec(line)?.[1] ?? "";
          socket.write("250 OK\r\n");
        } else if (command.startsWith("RCPT TO:")) {
          current.to.push(/<([^>]*)>/.exec(line)?.[1] ?? "");
          socket.write("250 OK\r\n");
        } else if (command === "DATA") {
          inData = true;
          socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
        } else if (command === "QUIT") {
          socket.end("221 Bye\r\n");
        } else {
          socket.write("250 OK\r\n");
        }
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    messages,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        for (const socket of sockets) socket.destroy();
      }),
  };
}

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

  describe("Sperre für console in production (Factory-Guard)", () => {
    // Bewusst ohne loadEnv: simuliert Pfade, die die Env-Validierung umgehen (Worker, Alerts-CLI).
    const smtpEnv = {
      SMTP_HOST: "smtp.example.com",
      SMTP_PORT: 587,
      SMTP_SECURE: undefined,
      SMTP_USER: "user",
      SMTP_PASS: "geheimes-passwort",
      SMTP_FROM: "MySeries <noreply@example.com>",
    };

    it("wirft in production bei MAIL_TRANSPORT=console, ohne Secrets in der Meldung", () => {
      const create = () =>
        createMailerFromEnv({ ...smtpEnv, NODE_ENV: "production", MAIL_TRANSPORT: "console" });
      expect(create).toThrowError(/MAIL_TRANSPORT=console ist in production nicht erlaubt/);
      expect(create).toThrowError(
        expect.objectContaining({ message: expect.not.stringContaining("geheimes-passwort") }),
      );
    });

    it("liefert in production bei MAIL_TRANSPORT=smtp einen SmtpMailer", () => {
      expect(
        createMailerFromEnv({ ...smtpEnv, NODE_ENV: "production", MAIL_TRANSPORT: "smtp" }),
      ).toBeInstanceOf(SmtpMailer);
    });

    it("erlaubt console in development und test weiterhin", () => {
      for (const NODE_ENV of ["development", "test"] as const) {
        expect(
          createMailerFromEnv({ ...smtpEnv, NODE_ENV, MAIL_TRANSPORT: "console" }),
        ).toBeInstanceOf(ConsoleMailer);
      }
    });
  });

  it("SmtpMailer liefert die Mail per SMTP ohne Login aus (wie an Mailpit)", async () => {
    const server = await startFakeSmtpServer();
    try {
      const mailer = new SmtpMailer({
        host: "127.0.0.1",
        port: server.port,
        secure: false,
        from: "MySeries <no-reply@example.com>",
      });
      await mailer.send({
        to: "alice@example.com",
        subject: "Passwort",
        text: "Link: http://localhost:3000/passwort-neu?token=abc",
        html: "<p>Link</p>",
      });

      expect(server.messages).toHaveLength(1);
      const message = server.messages[0];
      expect(message?.from).toBe("no-reply@example.com");
      expect(message?.to).toEqual(["alice@example.com"]);
      expect(message?.data).toMatch(/^Subject: Passwort$/m);
      expect(message?.data).toContain("passwort-neu?token=abc");
      expect(message?.data).toContain("text/html");
    } finally {
      await server.close();
    }
  });

  it("übergibt zusätzliche Header (SMTP, Konsole, Speicher)", async () => {
    const headers = { "List-Unsubscribe": "<http://localhost:3000/email-abmelden?token=t>" };
    const message = { to: "alice@example.com", subject: "Alerts", text: "Text", headers };

    const server = await startFakeSmtpServer();
    try {
      await new SmtpMailer({
        host: "127.0.0.1",
        port: server.port,
        secure: false,
        from: "MySeries <no-reply@example.com>",
      }).send(message);
      expect(server.messages[0]?.data).toMatch(
        /^List-Unsubscribe: <http:\/\/localhost:3000\/email-abmelden\?token=t>$/m,
      );
    } finally {
      await server.close();
    }

    const lines: string[] = [];
    await new ConsoleMailer((line) => lines.push(line)).send(message);
    expect(lines.join("\n")).toContain(`List-Unsubscribe: ${headers["List-Unsubscribe"]}`);

    const memory = new MemoryMailer();
    await memory.send(message);
    expect(memory.sent[0]?.headers).toEqual(headers);
  });

  it("verlangt SMTP_HOST bei MAIL_TRANSPORT=smtp", () => {
    expect(() => loadEnv({ ...base, MAIL_TRANSPORT: "smtp" })).toThrowError(/SMTP_HOST: fehlt/);
    expect(() => loadEnv({ ...base, MAIL_TRANSPORT: "sendmail" })).toThrowError(/MAIL_TRANSPORT/);
  });
});
