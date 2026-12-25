// Sending an email with Brevo (BREVO_API_KEY, from EMAIL_FROM), the site's
// email service: what the emails about new proposals use
// (services/proposalEmails.ts). Plain text only: Brevo adds a picture that
// tells who opened it to HTML emails, which only its Enterprise plan leaves
// out. The recipient's consent to tracking is refused in the request too,
// which makes the links' clicks anonymous where the account tracks them.
//
// Its key goes in a header, never in a URL; neither it nor who is written to
// reaches a log line or an error, and a redirect is never followed (it would
// carry both to wherever it points). Logging is the caller's.

const BREVO_API = 'https://api.brevo.com/v3/smtp/email';

/** How long Brevo has to answer; callers pass a property of theirs so tests can shorten it */
export const BREVO_TIMEOUT_MS = 10_000;

/** Whom the emails are from, next to EMAIL_FROM: the site's name, never translated */
const SENDER_NAME = 'Portfolio';

export interface Email {
  to: string;
  subject: string;
  /** Plain text */
  text: string;
  /**
   * A UUID of this email: Brevo sends it once, however many requests carry it within 30 minutes
   * (its idempotencyKey), so an email whose answer was lost can be asked again
   */
  key: string;
}

export interface BrevoOptions {
  apiKey: string;
  from: string;
  timeoutMs?: number;
}

export type EmailResult =
  /** Brevo took it, now or in an earlier request with the same key */
  | { outcome: 'sent' }
  /** No answer in time, or the connection failed: Brevo may have sent it. `reason` is the error's name */
  | { outcome: 'noAnswer'; reason: string }
  /** Brevo did not take it: its status, and its error code when it gave one */
  | { outcome: 'refused'; status: number; code?: string };

/** What Brevo answers to a key it was given already, under either of the names its documentation has */
const DUPLICATE_CODES = ['duplicate_parameter', 'duplicate_request'];

/** Brevo's error code, never its message (which can repeat an address) */
const errorCode = async (response: Response): Promise<string | undefined> => {
  try {
    const body: unknown = await response.json();
    const code = body && typeof body === 'object' && 'code' in body ? body.code : undefined;
    return typeof code === 'string' && /^[a-z_]{1,60}$/i.test(code) ? code.toLowerCase() : undefined;
  } catch {
    // Not JSON: the status is enough
    return undefined;
  }
};

/** Sends `email`; never throws for what Brevo does (the result says) */
export async function sendEmail({ to, subject, text, key }: Email, options: BrevoOptions): Promise<EmailResult> {
  let response: Response;
  try {
    response = await fetch(BREVO_API, {
      method: 'POST',
      headers: { accept: 'application/json', 'api-key': options.apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        sender: { name: SENDER_NAME, email: options.from },
        to: [{ email: to, contactPixelTrackingConsent: false }],
        subject,
        textContent: text,
        headers: { idempotencyKey: key }
      }),
      redirect: 'manual',
      signal: AbortSignal.timeout(options.timeoutMs ?? BREVO_TIMEOUT_MS)
    });
  } catch (error) {
    return { outcome: 'noAnswer', reason: error instanceof Error ? error.name : 'unknown' };
  }
  if (response.ok) {
    // Its body (the message's id) is of no use here: read, so the connection can serve again
    await response.arrayBuffer().catch(() => undefined);
    return { outcome: 'sent' };
  }
  const code = await errorCode(response);
  if (code && DUPLICATE_CODES.includes(code)) return { outcome: 'sent' };
  return { outcome: 'refused', status: response.status, ...(code ? { code } : {}) };
}
