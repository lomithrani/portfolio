// The email that tells a portfolio's owner of a new proposal (services/proposalEmails.ts, Brevo:
// services/brevo.ts) against a real MongoDB. Brevo is faked at the fetch layer: no email is ever
// sent, and any other outside request fails the test. Each test creates its own accounts, named
// with a suffix unique to it, counts the site's emails on a key of its own, and removes them after.
// A sweep takes whatever is due in the database: the tests of this file only leave notices of their
// own, and no other file turns the emails on.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, mock, spyOn } from 'bun:test';
import mongoose from 'mongoose';
import { AGE_CONFIRMATION_KEYS, LEGAL_VERSION, withLocale } from 'portfolio-common';
import { env } from '../env';
import { createApp } from '../app';
import { Domain, JobPosting, RateLimitCounter, RoleProposal, User } from '../models/database';
import { sendEmail } from '../services/brevo';
import { logger } from '../services/logger';
import {
  PROPOSAL_EMAILS_PER_OWNER,
  PROPOSAL_EMAILS_PER_SENDER,
  RETRY_DELAYS_MS,
  accountLocale,
  describeProposalEmails,
  emailCounters,
  kickProposalEmails,
  proposalEmail,
  proposalEmailTimings,
  proposalEmailsKey,
  proposalEmailsSenderKey,
  startProposalEmails,
  sweepProposalEmails
} from '../services/proposalEmails';
import { peekRateLimit, takeRateLimitAmount } from '../services/rateLimit';
import { ROLE_PROPOSALS_PER_DAY, roleProposalsKey, sendRoleProposal } from '../services/roleProposals';
import { CONSENT, authCookie, signGoogleIdToken, useTestGoogleKeys } from './helpers';
import { assertDisposableDatabase } from './testDatabase';

const API_KEY = 'xkeysib-test-0123456789';
const FROM = 'notifications@portfolio.example';
const BREVO = 'https://api.brevo.com/v3/smtp/email';
const WEB = 'https://web.example';

let suffix: string;
const named = (name: string) => `pe-${name}-${suffix}`;
let app: ReturnType<typeof createApp>;
let connected = false;

/** What the fake Brevo answers next (the last one again once they are used), and what it was sent */
let answers: (() => Response | Promise<Response>)[] = [];
let sent: { headers: Headers; body: any; init: RequestInit }[] = [];
const taken = () => Response.json({ messageId: '<1@smtp-relay.example>' }, { status: 201 });
const refused = (status: number, code: string) => () =>
  Response.json({ code, message: `no: ${API_KEY} someone@example.com` }, { status });

const logged: string[] = [];

const settings = { key: env.BREVO_API_KEY, from: env.EMAIL_FROM, limit: env.EMAIL_DAILY_LIMIT };
const timings = { ...proposalEmailTimings };
const savedOrigins = env.ALLOWED_DOMAINS;

beforeAll(async () => {
  assertDisposableDatabase(env.MONGO_URL);
  await mongoose.connect(env.MONGO_URL, { serverSelectionTimeoutMS: 5000 });
  connected = true;
  await Promise.all([User.init(), Domain.init(), RoleProposal.init()]);
});

afterAll(async () => {
  if (connected) await mongoose.disconnect();
});

beforeEach(() => {
  suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  app = createApp();
  answers = [taken];
  sent = [];
  logged.length = 0;
  env.BREVO_API_KEY = API_KEY;
  env.EMAIL_FROM = FROM;
  env.EMAIL_DAILY_LIMIT = 100;
  env.ALLOWED_DOMAINS = ['https://first.example', WEB];
  Object.assign(proposalEmailTimings, timings, { delayMs: 0 });
  emailCounters.siteKey = `emails:test-${suffix}`;
  for (const level of ['info', 'warn', 'error', 'debug'] as const) {
    spyOn(logger, level).mockImplementation((message: string, data?: unknown) => {
      logged.push(`${level} ${message} ${JSON.stringify(data ?? {})}`);
    });
  }
  spyOn(globalThis, 'fetch').mockImplementation((async (input: string | URL | Request, init: RequestInit = {}) => {
    if (String(input) !== BREVO) throw new Error(`Unexpected request to ${String(input)}`);
    sent.push({ headers: new Headers(init.headers), body: JSON.parse(String(init.body)), init });
    return (answers.length > 1 ? answers.shift()! : answers[0])();
  }) as typeof fetch);
});

afterEach(async () => {
  mock.restore();
  env.BREVO_API_KEY = settings.key;
  env.EMAIL_FROM = settings.from;
  env.EMAIL_DAILY_LIMIT = settings.limit;
  env.ALLOWED_DOMAINS = savedOrigins;
  Object.assign(proposalEmailTimings, timings);
  emailCounters.siteKey = 'emails:site';
  if (!connected) return;
  const mine = new RegExp(`-${suffix}@`);
  const users = (await User.find({ email: mine }, '_id').lean()).map(({ _id }) => _id);
  const keys = [`emails:test-${suffix}`, ...users.flatMap((id) => [
    proposalEmailsKey(String(id)),
    roleProposalsKey(String(id)),
    ...users.map((sender) => proposalEmailsSenderKey(String(id), String(sender)))
  ])];
  await RateLimitCounter.deleteMany({ _id: new RegExp(`^(${keys.join('|')}):`) });
  await RoleProposal.deleteMany({ $or: [{ owner: { $in: users } }, { visitor: { $in: users } }] });
  await Domain.deleteMany({ admin: { $in: users } });
  await User.deleteMany({ _id: { $in: users } });
});

const createUser = async (name: string, fields: Record<string, unknown> = {}) => {
  const user = await User.create({ email: `${named(name)}@example.com`, googleId: named(name), ...fields });
  return { id: String(user._id), email: user.email, cookie: await authCookie(String(user._id)) };
};
type TestUser = Awaited<ReturnType<typeof createUser>>;

const send = (owner: TestUser, visitor: TestUser, message = 'Are you open to a role?', name = 'Zacharie Recruiter') =>
  sendRoleProposal({ ownerId: owner.id, visitorId: visitor.id }, { name, message }, { webOrigin: WEB });

const stored = (owner: TestUser) => RoleProposal.findOne({ owner: owner.id }).lean();
const makeDue = (owner: TestUser) => RoleProposal.updateMany({ owner: owner.id }, { $set: { 'notice.dueAt': new Date(0) } });

const call = async (method: string, path: string, user: TestUser, body?: unknown, language?: string) => {
  const response = await app.fetch(
    new Request(`http://localhost${path}`, {
      method,
      headers: {
        Cookie: user.cookie,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(language ? { 'Accept-Language': language } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
  );
  const text = await response.text();
  return { status: response.status, text, json: () => JSON.parse(text) };
};

describe('one email per new proposal', () => {
  it('is sent to the owner, in plain text, without who wrote or what they wrote', async () => {
    const owner = await createUser('owner');
    const visitor = await createUser('visitor');
    await send(owner, visitor, 'Call me on my secret line');
    // The sender's request sends nothing itself
    expect(sent).toHaveLength(0);

    expect(await sweepProposalEmails()).toEqual({ sent: 1, retried: 0, givenUp: 0, dropped: 0, postponed: 0 });
    const [{ headers, body, init }] = sent;
    expect(headers.get('api-key')).toBe(API_KEY);
    expect(init.redirect).toBe('manual');
    expect(body).toEqual({
      sender: { name: 'Portfolio', email: FROM },
      to: [{ email: owner.email, contactPixelTrackingConsent: false }],
      subject: 'You received a proposal',
      textContent: expect.any(String),
      headers: { idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/) }
    });
    expect(body.textContent).toContain(`${WEB}/opportunities/received`);
    for (const secret of [visitor.email, 'Zacharie', 'secret line', visitor.id, owner.id]) {
      expect(JSON.stringify(body)).not.toContain(secret);
    }
    // Told once
    expect((await stored(owner))!.notice).toBeUndefined();
    await sweepProposalEmails();
    expect(sent).toHaveLength(1);
    // Neither the key, nor who wrote or was written to, is logged
    expect(logged.join('\n')).toContain('Proposal emails sweep');
    for (const secret of [API_KEY, visitor.email, owner.email, 'Zacharie', owner.id]) {
      expect(logged.join('\n')).not.toContain(secret);
    }
  });

  it('never shows the owner what is left to send', async () => {
    const owner = await createUser('owner');
    await send(owner, await createUser('visitor'));
    expect((await stored(owner))!.notice).toMatchObject({ attempts: 0, origin: WEB });
    const { text, json } = await call('GET', '/proposals', owner);
    expect(json().proposals).toHaveLength(1);
    expect(text).not.toContain('notice');
    expect(text).not.toContain(WEB);
  });

  it('is not sent twice for one changed before the owner saw it, but is for one changed after', async () => {
    const owner = await createUser('owner');
    const visitor = await createUser('visitor');
    await send(owner, visitor, 'First');
    await send(owner, visitor, 'Second, before the email left');
    await sweepProposalEmails();
    await send(owner, visitor, 'Third, before the owner looked');
    expect(await sweepProposalEmails()).toMatchObject({ sent: 0, dropped: 1 });
    expect(sent).toHaveLength(1);

    expect((await call('PUT', '/proposals/seen', owner, { until: new Date().toISOString() })).status).toBe(200);
    // The same content again changes nothing
    await send(owner, visitor, 'Third, before the owner looked');
    expect((await stored(owner))!.notice).toBeUndefined();
    await send(owner, visitor, 'Fourth, after the owner looked');
    await sweepProposalEmails();
    expect(sent).toHaveLength(2);
    expect(sent[0].body.headers.idempotencyKey).not.toBe(sent[1].body.headers.idempotencyKey);
  });

  it('is sent for one never told, whenever it was first sent', async () => {
    const owner = await createUser('owner');
    const visitor = await createUser('visitor');
    // Sent while the emails were off: nobody was told
    env.BREVO_API_KEY = undefined;
    await send(owner, visitor, 'First');
    env.BREVO_API_KEY = API_KEY;
    await send(owner, visitor, 'Second');
    expect(await sweepProposalEmails()).toMatchObject({ sent: 1 });
  });

  it('is not sent again for one changed while its email was leaving', async () => {
    const owner = await createUser('owner');
    const visitor = await createUser('visitor');
    answers = [
      async () => {
        await send(owner, visitor, 'Second, meanwhile');
        return taken();
      },
      taken
    ];
    await send(owner, visitor, 'First');
    expect(await sweepProposalEmails()).toEqual({ sent: 1, retried: 0, givenUp: 0, dropped: 1, postponed: 0 });
    expect(sent).toHaveLength(1);
    expect(await stored(owner)).toMatchObject({ message: 'Second, meanwhile', toldAt: expect.any(Date) });
    expect((await stored(owner))!.notice).toBeUndefined();
    // Nor is when they were told shown to them
    expect((await call('GET', '/proposals', owner)).text).not.toContain('toldAt');
  });

  it('is sent for one changed right after the owner read the list that had the one before', async () => {
    const owner = await createUser('owner');
    const visitor = await createUser('visitor');
    await send(owner, visitor, 'First');
    await sweepProposalEmails();
    const [{ sentAt }] = (await call('GET', '/proposals', owner)).json().proposals;
    await Bun.sleep(2);
    await send(owner, visitor, 'Second');
    // The page marks what it listed, not this one
    expect((await call('PUT', '/proposals/seen', owner, { until: sentAt })).json()).toEqual({ unseen: 1 });
    expect(await sweepProposalEmails()).toMatchObject({ sent: 1 });
  });

  it('is not sent for one the owner saw or removed meanwhile', async () => {
    const owner = await createUser('owner');
    await send(owner, await createUser('visitor'));
    await call('PUT', '/proposals/seen', owner, { until: new Date().toISOString() });
    expect(await sweepProposalEmails()).toMatchObject({ dropped: 1, sent: 0 });
    expect((await stored(owner))!.notice).toBeUndefined();

    await send(owner, await createUser('other'));
    await RoleProposal.deleteMany({ owner: owner.id });
    await sweepProposalEmails();
    expect(sent).toHaveLength(0);
  });

  it('sends each one once when two sweeps run at once', async () => {
    const owner = await createUser('owner');
    for (const name of ['a', 'b', 'c']) await send(owner, await createUser(name));
    await Promise.all([sweepProposalEmails(), sweepProposalEmails()]);
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map(({ body }) => body.headers.idempotencyKey)).size).toBe(3);
  });

  it('keeps nothing to send while the emails are off', async () => {
    const owner = await createUser('owner');
    for (const off of [{ BREVO_API_KEY: undefined }, { EMAIL_FROM: undefined }, { EMAIL_DAILY_LIMIT: 0 }]) {
      const before = { BREVO_API_KEY: env.BREVO_API_KEY, EMAIL_FROM: env.EMAIL_FROM, EMAIL_DAILY_LIMIT: env.EMAIL_DAILY_LIMIT };
      Object.assign(env, off);
      await RoleProposal.deleteMany({ owner: owner.id });
      await send(owner, await createUser(`v${Object.keys(off)[0].toLowerCase()}`));
      expect((await stored(owner))!.notice).toBeUndefined();
      expect((await call('GET', '/proposals', owner)).json().emails).toEqual({ available: false, on: true });
      await sweepProposalEmails();
      Object.assign(env, before);
    }
    expect(sent).toHaveLength(0);
  });
});

describe('what the email says', () => {
  const posting = { title: 'Staff Engineer', company: 'Acme' };

  it('names the job, its company and its score, in either language', () => {
    const notice = { origin: WEB } as never;
    const en = withLocale('en', () => proposalEmail({ posting, score: 86, notice }));
    expect(en.subject).toBe('New proposal: Staff Engineer, Acme');
    expect(en.text).toContain('Job: Staff Engineer, Acme\nScore against your criteria: 86/100');
    expect(en.text).toContain(`${WEB}/opportunities/received`);
    const fr = withLocale('fr', () => proposalEmail({ posting, score: 0, notice }));
    expect(fr.subject.replace(/\s/g, ' ')).toBe('Nouvelle proposition : Staff Engineer, Acme');
    expect(fr.text.replace(/[\u00a0\u202f]/g, ' ')).toContain('Note selon vos critères : 0/100');
    for (const { text } of [en, fr]) expect(text).not.toMatch(/undefined|null|\n{3}/);
  });

  it('links to the first web app allowed when it does not know where it was sent from', () => {
    expect(proposalEmail({ posting, score: undefined, notice: undefined }).text).toContain('https://first.example/opportunities/received');
  });

  it('repeats nothing typed that leads somewhere, nor what cannot be seen', () => {
    for (const title of [
      'Win at https://evil.example',
      'Engineer evil.com/login',
      'Engineer www.evil.example',
      'Verify your account at portfolio-gentil.tech',
      'PortfolioSecurity.NET/login',
      'ASP.NET/login',
      'node.js.evil.example',
      'portfolió.com/login',
      'верификация.рф',
      'evil。com',
      'evil.com.br',
      'bit.ly/x',
      '1.2.3.4/login',
      'Telegram @evil',
      'Call 06/12/34/56/78',
      'उदाहरण.भारत',
      'Write to jane＠evil.example',
      'Call +33 6 12 34 56 78',
      ''
    ]) {
      const { subject, text } = proposalEmail({ posting: { ...posting, title }, score: 86, notice: undefined });
      expect(subject).toBe('You received a proposal');
      expect(text).not.toContain('Job:');
      expect(text).toContain('86/100');
    }
    for (const title of ['Node.js/React', 'Responsable R.H. (S.I.)', 'Node.js / ASP.NET engineer', 'Dev .NET, Vue.js', 'Sr. engineer (2.5 days on site)', 'CI/CD @ Lyon', 'C++ 60-70k']) {
      expect(proposalEmail({ posting: { ...posting, title }, score: 86, notice: undefined }).subject).toBe(`New proposal: ${title}, Acme`);
    }
    // The company alone is left out
    expect(proposalEmail({ posting: { ...posting, company: 'evil.com' }, score: undefined, notice: undefined }).subject).toBe(
      'New proposal: Staff Engineer'
    );
    // One line, whatever was typed: no header or line of its own
    expect(proposalEmail({ posting: { title: 'Staff\r\nBcc: x\u202e' }, score: undefined, notice: undefined }).subject).toBe(
      'New proposal: Staff Bcc: x'
    );
  });
});

describe("the owner's language", () => {
  it('is the one of the last sign-in, else the one the terms were accepted in, else English', () => {
    const french = { ageConfirmationKey: AGE_CONFIRMATION_KEYS.fr };
    const english = { ageConfirmationKey: AGE_CONFIRMATION_KEYS.en };
    expect(accountLocale({ locale: 'fr', legalAcceptances: [english] })).toBe('fr');
    expect(accountLocale({ locale: 'en', legalAcceptances: [french] })).toBe('en');
    expect(accountLocale({ legalAcceptances: [english, french] })).toBe('fr');
    expect(accountLocale({ legalAcceptances: [french, english] })).toBe('en');
    expect(accountLocale({})).toBe('en');
  });

  it('is kept as they sign in, and used for the email', async () => {
    useTestGoogleKeys();
    const owner = await createUser('owner', {
      legalAcceptances: [{ version: LEGAL_VERSION, acceptedAt: new Date(), ageConfirmationKey: AGE_CONFIRMATION_KEYS.en, source: 'landing' }]
    });
    const token = await signGoogleIdToken({ claims: { sub: named('owner'), email: owner.email } });
    const response = await app.fetch(
      new Request('http://localhost/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept-Language': 'fr' },
        body: JSON.stringify({ token, consent: CONSENT })
      })
    );
    expect(response.status).toBe(200);
    // Private to the API
    expect(await response.text()).not.toContain('locale');
    expect((await User.findById(owner.id).lean())!.locale).toBe('fr');

    await send(owner, await createUser('visitor'));
    await sweepProposalEmails();
    expect(sent[0].body.subject).toBe('Vous avez reçu une proposition');
  });
});

describe('PUT /proposals/emails', () => {
  it('turns them off and on again, for the session’s account only', async () => {
    const owner = await createUser('owner');
    const other = await createUser('other');
    expect((await call('GET', '/proposals', owner)).json().emails).toEqual({ available: true, on: true });
    const off = await call('PUT', '/proposals/emails', owner, { on: false }, 'fr');
    expect(off.json()).toEqual({ emails: { available: true, on: false } });
    expect((await call('GET', '/proposals', owner)).json().emails).toEqual({ available: true, on: false });
    expect((await call('GET', '/proposals', other)).json().emails).toEqual({ available: true, on: true });

    await send(owner, await createUser('visitor'));
    expect(await sweepProposalEmails()).toMatchObject({ dropped: 1 });
    expect(sent).toHaveLength(0);

    expect((await call('PUT', '/proposals/emails', owner, { on: true }, 'fr')).json().emails.on).toBe(true);
    await send(owner, await createUser('second'));
    await sweepProposalEmails();
    // In the language of the page the switch is on
    expect(sent.map(({ body }) => body.subject)).toEqual(['Vous avez reçu une proposition']);
  });

  it('needs a session and a yes or no', async () => {
    const owner = await createUser('owner');
    expect((await call('PUT', '/proposals/emails', { ...owner, cookie: '' }, { on: false })).status).toBe(401);
    for (const body of [{}, { on: 'no' }, { on: null }]) {
      expect((await call('PUT', '/proposals/emails', owner, body)).status).toBe(422);
    }
  });
});

describe('when Brevo does not take it', () => {
  it('tries again later, then gives up, without a word to its sender', async () => {
    const owner = await createUser('owner');
    answers = [refused(503, 'unavailable')];
    await send(owner, await createUser('visitor'));
    const keys: string[] = [];
    for (const [index, delay] of RETRY_DELAYS_MS.entries()) {
      const before = Date.now();
      expect(await sweepProposalEmails()).toMatchObject({ retried: 1 });
      const { notice } = (await stored(owner))!;
      keys.push(notice!.key);
      expect(notice!.attempts).toBe(index + 1);
      expect(notice!.dueAt.getTime()).toBeGreaterThanOrEqual(before + delay);
      expect(notice!.dueAt.getTime()).toBeLessThanOrEqual(Date.now() + delay);
      // Not due yet
      expect(await sweepProposalEmails()).toMatchObject({ retried: 0 });
      await makeDue(owner);
    }
    // Refused each time: a key of its own for each try, or Brevo could take it for a repeat
    expect(new Set(keys).size).toBe(RETRY_DELAYS_MS.length);
    expect(await sweepProposalEmails()).toMatchObject({ givenUp: 1 });
    expect((await stored(owner))!.notice).toBeUndefined();
    expect(sent).toHaveLength(RETRY_DELAYS_MS.length + 1);
    // Counted once for the owner, whatever the tries
    expect((await peekRateLimit(proposalEmailsKey(owner.id), PROPOSAL_EMAILS_PER_OWNER)).count).toBe(1);
    expect(logged.filter((line) => line.startsWith('error'))).toHaveLength(1);
    expect(logged.join('\n')).toContain('"status":503,"code":"unavailable"');
    for (const secret of [API_KEY, owner.email, 'someone@example.com']) expect(logged.join('\n')).not.toContain(secret);
  });

  it('asks again with the same key when no answer came: it may have been sent', async () => {
    const owner = await createUser('owner');
    answers = [
      () => {
        throw new TypeError('fetch failed');
      },
      refused(400, 'duplicate_parameter')
    ];
    await send(owner, await createUser('visitor'));
    expect(await sweepProposalEmails()).toMatchObject({ retried: 1 });
    await makeDue(owner);
    expect(await sweepProposalEmails()).toMatchObject({ sent: 1 });
    expect(sent[1].body.headers).toEqual(sent[0].body.headers);
  });

  it('asks again with the same key when only what is in front of Brevo answered', async () => {
    const owner = await createUser('owner');
    answers = [() => new Response('<html>', { status: 502 }), () => new Response('<html>', { status: 504 }), refused(400, 'duplicate_parameter')];
    await send(owner, await createUser('visitor'));
    for (const outcome of ['retried', 'retried', 'sent'] as const) {
      expect(await sweepProposalEmails()).toMatchObject({ [outcome]: 1 });
      await makeDue(owner);
    }
    expect(new Set(sent.map(({ body }) => body.headers.idempotencyKey)).size).toBe(1);
  });

  it('says what to check when the key or the address is refused', async () => {
    const owner = await createUser('owner');
    answers = [refused(401, 'unauthorized')];
    await send(owner, await createUser('visitor'));
    await sweepProposalEmails();
    expect(logged.join('\n')).toContain('does not block unknown IP addresses');
  });

  it('gives up on an answer that takes too long, follows no redirect, and never throws', async () => {
    const email = { to: 'owner@example.com', subject: 's', text: 't', key: crypto.randomUUID() };
    const options = { apiKey: API_KEY, from: FROM, timeoutMs: 20 };
    const answered = (answer: () => Response | Promise<Response>) => {
      answers = [answer];
      return sendEmail(email, options);
    };
    expect(await answered(() => new Response(null, { status: 302, headers: { location: 'https://evil.example' } }))).toEqual({
      outcome: 'refused',
      status: 302
    });
    expect(await answered(() => new Response('<html>', { status: 502 }))).toEqual({ outcome: 'refused', status: 502 });
    // A code that is not one is not repeated
    expect(await answered(refused(400, `bad ${API_KEY}`))).toEqual({ outcome: 'refused', status: 400 });
    expect(await answered(() => new Response('not json', { status: 201 }))).toEqual({ outcome: 'sent' });
    mock.restore();
    spyOn(globalThis, 'fetch').mockImplementation(((_: unknown, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)))) as never);
    expect(await sendEmail(email, options)).toEqual({ outcome: 'noAnswer', reason: 'TimeoutError' });
  });
});

describe('limits', () => {
  it('tells an owner of a few a day, the others wait on their page', async () => {
    const owner = await createUser('owner');
    await takeRateLimitAmount(proposalEmailsKey(owner.id), PROPOSAL_EMAILS_PER_OWNER, PROPOSAL_EMAILS_PER_OWNER.limit - 1);
    await send(owner, await createUser('a'));
    await send(owner, await createUser('b'));
    expect(await sweepProposalEmails()).toMatchObject({ sent: 1, dropped: 1 });
    expect((await call('GET', '/proposals/unseen', owner)).json()).toEqual({ unseen: 2 });
    // What was not sent does not count against the site's day
    expect((await peekRateLimit(emailCounters.siteKey, { windowMs: 86_400_000 })).count).toBe(1);
  });

  it('tells them of a few from one sender a day, so nobody uses up the others’ emails', async () => {
    const owner = await createUser('owner');
    const sender = await createUser('sender');
    for (let job = 0; job < PROPOSAL_EMAILS_PER_SENDER.limit + 2; job++) {
      const posting = { title: `Job ${job}` } as never;
      const id = new mongoose.Types.ObjectId();
      await JobPosting.collection.insertOne({ _id: id, recruiter: new mongoose.Types.ObjectId(sender.id) });
      await sendRoleProposal(
        { ownerId: owner.id, visitorId: sender.id },
        { name: 'Jane' },
        { job: { _id: String(id), posting, version: new Date(), sharedAt: new Date() }, webOrigin: WEB }
      );
    }
    expect(await sweepProposalEmails()).toMatchObject({ sent: PROPOSAL_EMAILS_PER_SENDER.limit, dropped: 2 });
    await send(owner, await createUser('other'));
    expect(await sweepProposalEmails()).toMatchObject({ sent: 1 });
    expect((await call('GET', '/proposals/unseen', owner)).json()).toEqual({ unseen: 5 });
    await JobPosting.deleteMany({ recruiter: sender.id });
  });

  it('counts one whose first try stopped before it was counted', async () => {
    const owner = await createUser('owner');
    await takeRateLimitAmount(proposalEmailsKey(owner.id), PROPOSAL_EMAILS_PER_OWNER, PROPOSAL_EMAILS_PER_OWNER.limit);
    await send(owner, await createUser('a'));
    // Claimed by a process that went away at once
    await RoleProposal.updateOne({ owner: owner.id }, { $set: { 'notice.attempts': 1 } });
    expect(await sweepProposalEmails()).toMatchObject({ dropped: 1, sent: 0 });
  });

  it('leaves what is over the site’s day for the next one', async () => {
    env.EMAIL_DAILY_LIMIT = 1;
    const owner = await createUser('owner');
    await send(owner, await createUser('a'));
    await send(owner, await createUser('b'));
    expect(await sweepProposalEmails()).toMatchObject({ sent: 1, postponed: 1 });
    const left = await RoleProposal.find({ owner: owner.id, notice: { $exists: true } }).lean();
    expect(left).toHaveLength(1);
    const midnight = new Date();
    midnight.setUTCHours(24, 0, 0, 0);
    expect(left[0].notice).toMatchObject({ attempts: 0, dueAt: midnight });
  });
});

describe('the job', () => {
  const until = async (done: () => boolean) => {
    for (let waited = 0; !done() && waited < 3000; waited += 10) await Bun.sleep(10);
    expect(done()).toBe(true);
  };

  it('sends what was left as it starts, what is sent after, and stops', async () => {
    const owner = await createUser('owner');
    // Nothing without the job: another process, or this one later, sends it
    await send(owner, await createUser('a'));
    await Bun.sleep(80);
    expect(sent).toHaveLength(0);

    const stop = startProposalEmails();
    await until(() => sent.length === 1);
    await send(owner, await createUser('b'));
    await until(() => sent.length === 2);
    await stop();
    await stop();
    kickProposalEmails();
    await send(owner, await createUser('c'));
    await Bun.sleep(80);
    expect(sent).toHaveLength(2);
  });

  it('sweeps again on its own', async () => {
    proposalEmailTimings.intervalMs = 20;
    const stop = startProposalEmails();
    try {
      const owner = await createUser('owner');
      answers = [refused(500, 'oops'), taken];
      await send(owner, await createUser('a'));
      await until(() => sent.length === 1);
      await until(() => logged.some((line) => line.includes('tried again later')));
      await Bun.sleep(30);
      await makeDue(owner);
      await until(() => sent.length === 2);
    } finally {
      await stop();
    }
  });

  it('does not start while the emails are off, and says why', async () => {
    env.BREVO_API_KEY = undefined;
    await startProposalEmails()();
    const on = { BREVO_API_KEY: API_KEY, EMAIL_FROM: FROM, EMAIL_DAILY_LIMIT: 250 };
    expect(describeProposalEmails(on)).toBe('on (Brevo, at most 250 requests per day)');
    expect(describeProposalEmails({ ...on, EMAIL_DAILY_LIMIT: 0 })).toBe('off (EMAIL_DAILY_LIMIT is 0)');
    expect(describeProposalEmails({ ...on, BREVO_API_KEY: undefined })).toBe('off (no BREVO_API_KEY)');
  });

  it('survives MongoDB failing in the middle', async () => {
    spyOn(RoleProposal, 'findOneAndUpdate').mockImplementation((() => {
      throw new Error('away');
    }) as never);
    expect(await sweepProposalEmails()).toEqual({ sent: 0, retried: 0, givenUp: 0, dropped: 0, postponed: 0 });
    expect(logged.join('\n')).toContain('the sweep failed');
  });
});

describe('the address it links to', () => {
  it('is the web app the proposal was sent from, only when it is an allowed one', async () => {
    const visitor = await createUser('visitor', {
      legalAcceptances: [{ version: LEGAL_VERSION, acceptedAt: new Date(), ageConfirmationKey: AGE_CONFIRMATION_KEYS.en, source: 'recruiter' }]
    });
    for (const [name, origin, kept] of [
      ['one', WEB, WEB],
      ['two', 'https://evil.example', undefined],
      ['three', undefined, undefined]
    ] as const) {
      const owner = await createUser(name);
      await Domain.create({ name: named(name), admin: owner.id, experiences: [] });
      const response = await app.fetch(
        new Request(`http://localhost/workflow/domains/${named(name)}/steps/meeting`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: visitor.cookie, ...(origin ? { Origin: origin } : {}) },
          body: JSON.stringify({ input: { name: 'Jane', message: 'Hello', job: null } })
        })
      );
      expect(response.status).toBe(200);
      expect(await response.text()).not.toContain('notice');
      expect((await stored(owner))!.notice!.origin).toBe(kept);
    }
    expect(ROLE_PROPOSALS_PER_DAY.limit).toBeGreaterThanOrEqual(3);
  });
});
