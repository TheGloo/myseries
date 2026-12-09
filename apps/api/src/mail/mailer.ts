import { type Transporter, createTransport } from "nodemailer";
import type { Env } from "../env.js";

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Zusätzliche Header, z. B. List-Unsubscribe (Name → Wert, ohne Zeilenumbrüche). */
  headers?: Record<string, string>;
}

/** Versendet E-Mails. Implementierungen: SMTP, Konsole (Entwicklung), Speicher (Tests). */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

declare module "fastify" {
  interface FastifyInstance {
    /** Mail-Versand der App (MAIL_TRANSPORT, in Tests z. B. MemoryMailer). */
    mailer: Mailer;
  }
}

export interface SmtpMailerOptions {
  host: string;
  port: number;
  /** TLS ab Verbindungsbeginn (typisch Port 465); sonst STARTTLS, falls vom Server angeboten. */
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
}

/** Versand über SMTP (nodemailer), lokal z. B. an Mailpit (localhost:1025). */
export class SmtpMailer implements Mailer {
  private readonly transporter: Transporter;

  constructor(private readonly options: SmtpMailerOptions) {
    this.transporter = createTransport({
      host: options.host,
      port: options.port,
      secure: options.secure,
      ...(options.user ? { auth: { user: options.user, pass: options.pass ?? "" } } : {}),
    });
  }

  async send(message: MailMessage): Promise<void> {
    await this.transporter.sendMail({
      from: this.options.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      ...(message.html === undefined ? {} : { html: message.html }),
      ...(message.headers === undefined ? {} : { headers: message.headers }),
    });
  }
}

/** Gibt Mails nur aus (lokale Entwicklung ohne SMTP). Enthält Links mit Tokens, nie in Produktion. */
export class ConsoleMailer implements Mailer {
  constructor(private readonly write: (line: string) => void = (line) => console.info(line)) {}

  async send(message: MailMessage): Promise<void> {
    this.write(
      [
        "----- E-Mail (MAIL_TRANSPORT=console) -----",
        `An: ${message.to}`,
        `Betreff: ${message.subject}`,
        ...Object.entries(message.headers ?? {}).map(([name, value]) => `${name}: ${value}`),
        "",
        message.text,
        "-------------------------------------------",
      ].join("\n"),
    );
  }
}

/** Sammelt Mails im Speicher (Tests). */
export class MemoryMailer implements Mailer {
  readonly sent: MailMessage[] = [];

  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }

  clear(): void {
    this.sent.length = 0;
  }
}

type MailEnv = Pick<
  Env,
  | "NODE_ENV"
  | "MAIL_TRANSPORT"
  | "SMTP_HOST"
  | "SMTP_PORT"
  | "SMTP_SECURE"
  | "SMTP_USER"
  | "SMTP_PASS"
  | "SMTP_FROM"
>;

/**
 * Wählt den Mailer anhand von MAIL_TRANSPORT (smtp|console).
 *
 * Zweite Absicherung neben `loadEnv`: In production wirft die Factory bei `console`, statt einen
 * ConsoleMailer zu liefern (Mails samt Reset- und Abmelde-Tokens würden sonst im Log landen).
 * Greift auch für Pfade, die die Env-Validierung umgehen (Worker, Alerts-CLI, Tests).
 */
export function createMailerFromEnv(env: MailEnv): Mailer {
  if (env.NODE_ENV === "production" && env.MAIL_TRANSPORT !== "smtp") {
    throw new Error(
      "MAIL_TRANSPORT=console ist in production nicht erlaubt, MAIL_TRANSPORT=smtp setzen und SMTP_* konfigurieren",
    );
  }
  if (env.MAIL_TRANSPORT === "smtp") {
    if (!env.SMTP_HOST) {
      throw new Error("SMTP_HOST fehlt (Pflicht bei MAIL_TRANSPORT=smtp)");
    }
    return new SmtpMailer({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE ?? env.SMTP_PORT === 465,
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
      from: env.SMTP_FROM,
    });
  }
  return new ConsoleMailer();
}
