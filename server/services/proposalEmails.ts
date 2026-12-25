import { randomUUID } from 'node:crypto';
import { AGE_CONFIRMATION_KEYS, DEFAULT_LOCALE, cleanHeadline, getLocale, parseLocale } from 'portfolio-common';
import type { Locale } from 'portfolio-common';
import { env } from '../env';
import type { ServerEnv } from '../env';
import { RoleProposal, User } from '../models/database';
import type { RoleProposal as StoredProposal } from '../models/database/roleProposal';
import { BREVO_TIMEOUT_MS, sendEmail } from './brevo';
import type { Email } from './brevo';
import { runWithLocale } from './locale';
import { logger } from './logger';
import { m } from './proposalEmails.messages';
import { rateLimitKey, refundRateLimit, takeRateLimit } from './rateLimit';
import type { RateLimit } from './rateLimit';

// The email that tells a portfolio's owner a recruiter sent them a proposal
// (services/roleProposals.ts), so that they need not open the site to find
// out. Off without BREVO_API_KEY and EMAIL_FROM (services/brevo.ts), or with
// EMAIL_DAILY_LIMIT at 0; an owner turns theirs off on "Proposals received"
// (PUT /proposals/emails).
//
// Nothing of the sender's request waits for it, or fails with it: the
// proposal is kept with what is left to do (`notice`: when, and how many
// times it was tried), in the same write, and a job of this process sends it
// a few seconds later. What Brevo did not take is tried again for a day
// (RETRY_DELAYS_MS), by whichever instance of the API runs then: a restart
// loses nothing. A notice is claimed before it is sent (its `dueAt` moves
// on), so two instances never send the same one at once, and its key makes
// Brevo send it once should an answer be lost.
//
// One email per proposal until the owner looks at their list (`toldAt`): one
// changed and sent again before that is not told twice, and one they saw
// meanwhile is not told at all. Decided here, not as it is sent: whether they
// were told of the one before is only known once its email left.
//
// What it says: the job's title, its company and its score. Never who sent
// it, their address or their message, which stay on the site; and nothing
// typed that holds a link, an address or a phone number: anyone with an
// account can send a proposal, and the email comes from the site.

const DAY_MS = 24 * 60 * 60_000;
const MINUTE_MS = 60_000;

/** Emails about proposals an owner gets per UTC day; the ones after wait on their page, counted in the menu */
export const PROPOSAL_EMAILS_PER_OWNER: RateLimit = { limit: 10, windowMs: DAY_MS };

/** Of which about what one account sent them: nobody uses up the emails that tell of the others */
export const PROPOSAL_EMAILS_PER_SENDER: RateLimit = { limit: 2, windowMs: DAY_MS };

/** The counters of what `ownerId` was sent, in all and about `senderId` (keyed by a hash: rateLimitKey) */
export const proposalEmailsKey = (ownerId: string) => rateLimitKey('proposal-email', ownerId);
export const proposalEmailsSenderKey = (ownerId: string, senderId: string) =>
  rateLimitKey('proposal-email-sender', `${ownerId}:${senderId}`);

/** Requests to Brevo per UTC day, for the whole site */
export const emailBudget = (): RateLimit => ({ limit: env.EMAIL_DAILY_LIMIT, windowMs: DAY_MS });

/** The key of that counter; a property so each test can count on its own */
export const emailCounters = { siteKey: 'emails:site' };

/** How long after each try that failed the next one is; the email is given up after the last */
export const RETRY_DELAYS_MS = [1, 5, 30, 2 * 60, 6 * 60, 15 * 60].map((minutes) => minutes * MINUTE_MS);

/** Notices one sweep goes through at most: the others wait for the next */
const SWEEP_SIZE = 50;

/** Properties so tests can shorten them */
export const proposalEmailTimings = {
  /** From a proposal sent to its email: the checks after it is kept (sendRoleProposal) are over by then */
  delayMs: 5_000,
  /** Between two sweeps: what is to be tried again, or was left by another process */
  intervalMs: MINUTE_MS,
  /** How long a claimed notice is this process's: longer than Brevo has to answer */
  claimMs: MINUTE_MS,
  timeoutMs: BREVO_TIMEOUT_MS,
  /** How long the job's stop waits for a sweep under way */
  stopWaitMs: 2_000
};

type EmailSettings = Pick<ServerEnv, 'BREVO_API_KEY' | 'EMAIL_FROM' | 'EMAIL_DAILY_LIMIT'>;

/** Whether this server emails owners about their proposals */
export const proposalEmailsEnabled = (settings: EmailSettings = env): boolean =>
  Boolean(settings.BREVO_API_KEY && settings.EMAIL_FROM) && settings.EMAIL_DAILY_LIMIT > 0;

/** One-line state, for the startup log (never the key) */
export const describeProposalEmails = (settings: EmailSettings): string => {
  if (!settings.BREVO_API_KEY) return 'off (no BREVO_API_KEY)';
  if (settings.EMAIL_DAILY_LIMIT <= 0) return 'off (EMAIL_DAILY_LIMIT is 0)';
  return `on (Brevo, at most ${settings.EMAIL_DAILY_LIMIT} requests per day)`;
};

// ── What the owner chose ────────────────────────────────────

/** GET /proposals: whether this server sends these emails, and whether the owner wants them */
export interface ProposalEmailsDto {
  available: boolean;
  /** On until the owner turns them off */
  on: boolean;
}

export async function proposalEmailsOf(ownerId: string): Promise<ProposalEmailsDto> {
  const owner = await User.findById(ownerId, { proposalEmails: 1 }).lean();
  return { available: proposalEmailsEnabled(), on: owner?.proposalEmails !== false };
}

/** The owner turns their emails on or off (off: also those not sent yet) */
export async function setProposalEmails(ownerId: string, on: boolean): Promise<ProposalEmailsDto> {
  await User.updateOne(
    { _id: ownerId },
    on
      ? { $unset: { proposalEmails: '' }, $set: { locale: getLocale() } }
      : { $set: { proposalEmails: false, locale: getLocale() } }
  );
  return { available: proposalEmailsEnabled(), on };
}

/**
 * The language to write to an account in: the one it last signed in with, or last chose about these
 * emails in, else (it has done neither since that is kept) the one it accepted the terms in, else
 * English
 */
export const accountLocale = (account: {
  locale?: string | null;
  legalAcceptances?: readonly { ageConfirmationKey?: string | null }[] | null;
}): Locale => {
  const known = parseLocale(account.locale);
  if (known) return known;
  return account.legalAcceptances?.at(-1)?.ageConfirmationKey === AGE_CONFIRMATION_KEYS.fr ? 'fr' : DEFAULT_LOCALE;
};

// ── What is left to send ────────────────────────────────────

/** Kept with a proposal until its owner was emailed about it (models/database/roleProposal.ts) */
export interface ProposalNotice {
  dueAt: Date;
  attempts: number;
  counted?: boolean;
  key: string;
  origin?: string;
}

/** The notice of a proposal sent at `sentAt` from the web app `origin`; undefined while these emails are off */
export const newProposalNotice = (sentAt: Date, origin?: string): ProposalNotice | undefined =>
  proposalEmailsEnabled()
    ? {
        dueAt: new Date(sentAt.getTime() + proposalEmailTimings.delayMs),
        attempts: 0,
        key: randomUUID(),
        ...(origin ? { origin } : {})
      }
    : undefined;

/** Names with a dot that a mail app does not turn into a link worth fearing: Node.js, ASP.NET */
const DOTTED_NAMES = /(?<![\p{L}\p{N}.@-])(?:[\p{L}\p{N}]+\.(?:js|ts)|(?:asp|ado|vb|ml)\.net(?!\/))(?![\p{L}\p{N}.@-])/giu;

/**
 * What a mail app could turn into a link, or a person could write to or call. Wider than the rule of
 * an anonymous card's headline (portfolio-common's parseDiscoveryCard), which refuses what someone
 * typed: here a job wrongly left out only makes the email say "You received a proposal"
 */
const LEADS_SOMEWHERE = [
  // evil.example, whatever its letters and its ending (an ideographic full stop is a dot too), but
  // not R.H.
  /[\p{L}\p{M}\p{N}][.\u3002][\p{L}\p{M}]{2,}/u,
  /:\/\//,
  /\d+(?:[.\u3002]\d+){3}/,
  // jane@example.com, @jane
  /\S@|@\S/,
  // A phone number, however it is spaced
  /(?:\d[^\p{L}\p{N}]{0,3}){8,}/u
];

/** What someone typed, as the email can repeat it: on one line, or nothing when it could lead somewhere */
const repeatable = (value: unknown): string | undefined => {
  const text = typeof value === 'string' ? cleanHeadline(value) : '';
  const read = text.replace(DOTTED_NAMES, ' ');
  return text && !LEADS_SOMEWHERE.some((pattern) => pattern.test(read)) ? text : undefined;
};

/** The email about `proposal`, in the language in use */
export const proposalEmail = (
  { posting, score, notice }: Pick<StoredProposal, 'posting' | 'score' | 'notice'>
): Pick<Email, 'subject' | 'text'> => {
  const { title, company } = (posting ?? {}) as { title?: unknown; company?: unknown };
  const named = repeatable(title);
  const hiring = repeatable(company);
  const job = named && hiring ? `${named}, ${hiring}` : named;
  const link = `${notice?.origin ?? env.ALLOWED_DOMAINS[0]}/opportunities/received`;
  return {
    subject: job ? m.subjectJob(job) : m.subject,
    text: m.text({ job, score: typeof score === 'number' ? score : undefined, link })
  };
};

// ── A sweep ─────────────────────────────────────────────────

export interface ProposalEmailCounts {
  sent: number;
  /** Not taken by Brevo, or no answer: tried again later */
  retried: number;
  /** Not taken after the last try */
  givenUp: number;
  /** Nothing to send anymore: seen, told already, turned off, or over the day of the owner or of the sender */
  dropped: number;
  /** Over the site's day: left for the next one */
  postponed: number;
}

/** Stops telling about it, unless it was sent again meanwhile (its notice is then another one) */
const settle = (proposal: StoredProposal, key: string) =>
  RoleProposal.updateOne({ _id: proposal._id, 'notice.key': key }, { $unset: { notice: '' } });

/** The next notice due, claimed: no other sweep takes it for proposalEmailTimings.claimMs */
const claimNext = () => {
  const now = Date.now();
  return RoleProposal.findOneAndUpdate(
    { 'notice.dueAt': { $lte: new Date(now) } },
    { $set: { 'notice.dueAt': new Date(now + proposalEmailTimings.claimMs) }, $inc: { 'notice.attempts': 1 } },
    { sort: { 'notice.dueAt': 1 }, returnDocument: 'after' }
  ).lean<StoredProposal>();
};

/** One claimed proposal: what became of its email */
async function tell(proposal: StoredProposal): Promise<keyof ProposalEmailCounts> {
  const { attempts, counted, key } = proposal.notice!;
  const owner = await User.findById(proposal.owner, { email: 1, locale: 1, proposalEmails: 1, legalAcceptances: 1 }).lean();
  if (!owner || owner.proposalEmails === false || proposal.seenAt || proposal.toldAt) {
    await settle(proposal, key);
    return 'dropped';
  }
  const site = await takeRateLimit(emailCounters.siteKey, emailBudget());
  if (site.retryAfterSeconds !== null) {
    // Not one of its tries
    await RoleProposal.updateOne(
      { _id: proposal._id, 'notice.key': key },
      { $set: { 'notice.dueAt': site.resetsAt }, $inc: { 'notice.attempts': -1 } }
    );
    return 'postponed';
  }
  if (!counted) {
    const ownerId = String(proposal.owner);
    const limits = [
      [proposalEmailsSenderKey(ownerId, String(proposal.visitor)), PROPOSAL_EMAILS_PER_SENDER],
      [proposalEmailsKey(ownerId), PROPOSAL_EMAILS_PER_OWNER]
    ] as const;
    let over = false;
    for (const [key, limit] of limits) over ||= (await takeRateLimit(key, limit)).retryAfterSeconds !== null;
    if (over) {
      await refundRateLimit(site.counterId);
      await settle(proposal, key);
      return 'dropped';
    }
    await RoleProposal.updateOne({ _id: proposal._id, 'notice.key': key }, { $set: { 'notice.counted': true } });
  }

  const { subject, text } = runWithLocale(accountLocale(owner), () => proposalEmail(proposal));
  const result = await sendEmail(
    { to: owner.email, subject, text, key },
    { apiKey: env.BREVO_API_KEY!, from: env.EMAIL_FROM!, timeoutMs: proposalEmailTimings.timeoutMs }
  );
  if (result.outcome === 'sent') {
    // Told, also when it was sent again meanwhile: what was changed is what they will read
    await RoleProposal.updateOne({ _id: proposal._id, owner: proposal.owner }, { $set: { toldAt: new Date() } });
    await settle(proposal, key);
    return 'sent';
  }

  const delay = RETRY_DELAYS_MS[attempts - 1];
  const details =
    result.outcome === 'noAnswer'
      ? { reason: result.reason }
      : {
          status: result.status,
          ...(result.code ? { code: result.code } : {}),
          // Brevo's answer to a wrong key, and to an address its "Block unknown IP addresses" refuses
          ...(result.status === 401 ? { hint: 'check BREVO_API_KEY, and that Brevo does not block unknown IP addresses' } : {})
        };
  if (delay === undefined) {
    logger.error('Proposal email: given up', { attempts, ...details });
    await settle(proposal, key);
    return 'givenUp';
  }
  logger.warn('Proposal email: not sent, tried again later', { attempts, ...details });
  await RoleProposal.updateOne(
    { _id: proposal._id, 'notice.key': key },
    {
      $set: {
        'notice.dueAt': new Date(Date.now() + delay),
        // Brevo refused this one: with the same key, it could take the next try for a repeat and
        // send nothing. Kept when it did not answer, nor what is in front of it: it may have sent it
        ...(result.outcome === 'refused' && ![502, 504].includes(result.status) ? { 'notice.key': randomUUID() } : {})
      }
    }
  );
  return 'retried';
}

const emptyCounts = (): ProposalEmailCounts => ({ sent: 0, retried: 0, givenUp: 0, dropped: 0, postponed: 0 });

/** The sweep this process is running, if any; `stopped` by the job's stop: it claims nothing more */
let sweeping: { done: Promise<ProposalEmailCounts>; stopped: boolean } | undefined;

const runSweep = async (isStopped: () => boolean): Promise<ProposalEmailCounts> => {
  const counts = emptyCounts();
  try {
    for (let done = 0; done < SWEEP_SIZE && !isStopped(); done++) {
      const proposal = await claimNext();
      if (!proposal?.notice) break;
      counts[await tell(proposal)]++;
    }
  } catch (error) {
    // MongoDB away: what was claimed is taken up again once its claim is over
    logger.error('Proposal emails: the sweep failed', { errorName: error instanceof Error ? error.name : 'unknown' });
  }
  // Counts only: never who wrote, nor to whom
  if (Object.values(counts).some((count) => count > 0)) logger.info('Proposal emails sweep', { ...counts });
  return counts;
};

/**
 * Sends what is due, the oldest first. Never throws. One at a time in this process: asked again
 * meanwhile, it answers with the sweep under way
 */
export function sweepProposalEmails(): Promise<ProposalEmailCounts> {
  if (!proposalEmailsEnabled()) return Promise.resolve(emptyCounts());
  if (!sweeping) {
    const sweep = { stopped: false, done: Promise.resolve(emptyCounts()) };
    sweeping = sweep;
    sweep.done = runSweep(() => sweep.stopped).finally(() => {
      sweeping = undefined;
    });
  }
  return sweeping.done;
}

// ── The job ─────────────────────────────────────────────────

let started = false;
const kicks = new Set<ReturnType<typeof setTimeout>>();

/** A proposal was just sent: a sweep once its notice is due. Only sets a timer, only while the job runs */
export const kickProposalEmails = (): void => {
  if (!started) return;
  // A little after: a timer can fire a moment early
  const timer = setTimeout(() => {
    kicks.delete(timer);
    void sweepProposalEmails();
  }, proposalEmailTimings.delayMs + 50);
  timer.unref();
  kicks.add(timer);
};

/**
 * Starts the job: a sweep every proposalEmailTimings.intervalMs, one as it starts, and one shortly
 * after a proposal is sent (kickProposalEmails). Nothing while the emails are off. Its timers never
 * keep the process alive. Returns the function that stops it (call it on shutdown): it waits a moment
 * for a sweep under way, and never throws
 */
export const startProposalEmails = (): (() => Promise<void>) => {
  if (!proposalEmailsEnabled() || started) return async () => {};
  started = true;
  const interval = setInterval(() => void sweepProposalEmails(), proposalEmailTimings.intervalMs);
  interval.unref();
  void sweepProposalEmails();

  return async () => {
    if (!started) return;
    started = false;
    clearInterval(interval);
    for (const timer of kicks) clearTimeout(timer);
    kicks.clear();
    if (sweeping) {
      sweeping.stopped = true;
      let wait: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([sweeping.done, new Promise((resolve) => (wait = setTimeout(resolve, proposalEmailTimings.stopWaitMs)))]);
      clearTimeout(wait);
    }
  };
};
