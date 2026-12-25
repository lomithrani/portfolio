// The proposals recruiters send from a page for recruiters without booking a time (the meeting
// step's submit, services/workflowSteps/meeting.ts; GET /proposals and the routes beside it,
// services/roleProposals.ts) against a real MongoDB (MONGO_URL, which must be local or come from
// TEST_MONGO_URL). Each test creates its own accounts, portfolios and postings, named with a suffix
// unique to that test, and removes them after: tests pass in any order (--randomize). Booking a
// time is covered by tests/appointments.test.ts (it needs its fake Google).
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, mock, spyOn } from 'bun:test';
import mongoose, { Types } from 'mongoose';
import { ROLE_PROPOSAL_LIMITS, parseRoleProposal, roleProposalExpiry, withLocale } from 'portfolio-common';
import { env } from '../env';
import { createApp } from '../app';
import {
  Domain,
  JobPosting,
  Match,
  PerfectJob,
  RateLimitCounter,
  RoleProposal,
  User,
  Workflow,
  WorkflowInstance
} from '../models/database';
import type { JobPosting as StoredJobPosting } from '../models/database/jobPosting';
import { toJobSnapshot } from '../services/jobPostings';
import { logger } from '../services/logger';
import { ROLE_PROPOSALS_PER_DAY, roleProposalsKey } from '../services/roleProposals';
import { openStepOfType, recordStepData } from '../services/workflows';
import { jobSharesKey } from '../services/workflowSteps/job';
import { bookingFields } from '../services/workflowSteps/meeting';
import { CONSENT, authCookie, openRecruiterSpace } from './helpers';
import { assertDisposableDatabase } from './testDatabase';

const testNames = () => {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const id = (name: string) => `rp-${name}-${suffix}`;
  return { suffix, id, email: (name: string) => `${id(name)}@example.com` };
};

let app: ReturnType<typeof createApp>;
let t: ReturnType<typeof testNames>;

const call = async (
  method: string,
  path: string,
  { body, cookie, language }: { body?: unknown; cookie?: string; language?: string } = {}
) => {
  const headers: Record<string, string> = {};
  if (cookie) headers.Cookie = cookie;
  if (language) headers['Accept-Language'] = language;
  const text = body === undefined ? undefined : JSON.stringify(body);
  if (text !== undefined) headers['Content-Type'] = 'application/json';
  const response = await app.fetch(new Request(`http://localhost${path}`, { method, headers, body: text }));
  const responseText = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    text: responseText,
    json: <T = any>() => JSON.parse(responseText) as T
  };
};

interface TestUser {
  id: string;
  email: string;
  cookie: string;
  domain: string;
}

const createUser = async (name: string, { recruiter = false, domain = false } = {}): Promise<TestUser> => {
  const email = t.email(name);
  const user = await User.create({ email, googleId: t.id(`sub-${name}`), name });
  const id = user._id.toString();
  if (recruiter) expect(await openRecruiterSpace(id)).toBe(true);
  if (domain) await Domain.create({ name: t.id(name), admin: user._id, experiences: [] });
  return { id, email, cookie: await authCookie(id), domain: t.id(name) };
};

const createJob = async (recruiter: TestUser, fields: Record<string, unknown> = {}) => {
  const job = await JobPosting.create({
    recruiter: recruiter.id,
    title: 'Staff Engineer',
    description: 'Build things.',
    company: 'Acme',
    status: 'open',
    publishedAt: new Date(),
    location: { country: 'FR', city: 'Lyon', workMode: 'hybrid', remoteDaysPerWeek: 2 },
    contract: { type: 'cdi' },
    workingTime: { arrangement: 'weekly_hours', hoursPerWeek: 35 },
    pay: { min: 50000, max: 60000, currency: 'EUR', period: 'year' },
    ...fields
  });
  return job._id.toString();
};

interface Step {
  id: string;
  type: string;
  config: Record<string, unknown>;
}
const job: Step = { id: 'job', type: 'job', config: {} };
const jobMatch: Step = { id: 'job-match', type: 'job-match', config: { minScore: 70, showDetails: false } };
const meeting: Step = { id: 'meeting', type: 'meeting', config: {} };
const note: Step = { id: 'note', type: 'note', config: { title: 'Before you book', text: 'Remote only.' } };

const setJourney = async (owner: TestUser, ...steps: Step[]) => {
  expect((await call('PUT', '/workflow', { body: { steps }, cookie: owner.cookie })).status).toBe(200);
};

const submit = (owner: TestUser, stepId: string, input: unknown, visitor?: TestUser, language?: string) =>
  call('POST', `/workflow/domains/${owner.domain}/steps/${stepId}`, { body: { input }, cookie: visitor?.cookie, language });

const share = async (owner: TestUser, recruiter: TestUser, jobId: string) =>
  expect((await submit(owner, 'job', { jobId }, recruiter)).status).toBe(200);

/** The step `id` of the journey as `visitor` reads it */
const stepOf = async (owner: TestUser, visitor: TestUser, id = 'meeting') => {
  const journey = (await call('GET', `/workflow/domains/${owner.domain}`, { cookie: visitor.cookie })).json();
  return journey.steps.find((step: { id: string }) => step.id === id);
};

const received = async (owner: TestUser) => (await call('GET', '/proposals', { cookie: owner.cookie })).json();
const unseen = async (owner: TestUser) => (await call('GET', '/proposals/unseen', { cookie: owner.cookie })).json().unseen;

/** `user` removes the proposal `id` as their list showed it, sent at `until` */
const remove = (user: TestUser, id: string, until = new Date().toISOString()) =>
  call('DELETE', `/proposals/${id}`, { body: { until }, cookie: user.cookie });

/** An owner whose journey is a job step then the meeting, and a recruiter who shared an open job there */
const sharedJob = async (...steps: Step[]) => {
  const owner = await createUser('owner', { domain: true });
  const recruiter = await createUser('recruiter', { recruiter: true });
  await setJourney(owner, ...(steps.length ? steps : [job, meeting]));
  const jobId = await createJob(recruiter);
  await share(owner, recruiter, jobId);
  return { owner, recruiter, jobId };
};

const removeTestData = async (suffix: string) => {
  const named = new RegExp(`-${suffix}(@|$)`);
  const users = (await User.find({ email: named }, '_id').lean()).map((user) => user._id);
  const ids = users.map(String);
  const keys = [...ids.map(roleProposalsKey), ...ids.flatMap((owner) => ids.map((visitor) => jobSharesKey(owner, visitor)))];
  if (keys.length) await RateLimitCounter.deleteMany({ _id: new RegExp(`^(${keys.join('|')}):`) });
  await RoleProposal.deleteMany({ $or: [{ owner: { $in: users } }, { visitor: { $in: users } }] });
  await WorkflowInstance.deleteMany({ $or: [{ owner: { $in: users } }, { visitor: { $in: users } }] });
  await Match.deleteMany({ $or: [{ candidate: { $in: users } }, { recruiter: { $in: users } }] });
  await Workflow.deleteMany({ user: { $in: users } });
  await PerfectJob.deleteMany({ user: { $in: users } });
  await JobPosting.deleteMany({ recruiter: { $in: users } });
  await Domain.deleteMany({ $or: [{ admin: { $in: users } }, { name: named }] });
  await User.deleteMany({ _id: { $in: users } });
};

let connected = false;
const savedMatching = env.matchingEnabled;

beforeAll(async () => {
  assertDisposableDatabase(env.MONGO_URL);
  await mongoose.connect(env.MONGO_URL, { serverSelectionTimeoutMS: 5000 });
  connected = true;
  await Promise.all([User.init(), Domain.init(), Workflow.init(), WorkflowInstance.init(), RoleProposal.init()]);
});

afterAll(async () => {
  if (connected) await mongoose.disconnect();
});

beforeEach(() => {
  t = testNames();
  app = createApp();
});

afterEach(async () => {
  mock.restore();
  env.matchingEnabled = savedMatching;
  if (connected) await removeTestData(t.suffix);
});

describe('what a proposal says (parseRoleProposal)', () => {
  it('keeps the text as the owner reads it: nothing invisible, the name on one line', () => {
    expect(parseRoleProposal({ name: ' Jane\n\u202eDoe\u200b ', message: ' Hello\r\nthere \u0000' })).toEqual({
      ok: true,
      proposal: { name: 'Jane Doe', message: 'Hello\nthere' }
    });
    // Nothing else is read from it, an address included
    expect(parseRoleProposal({ name: 'Jane', message: '  ', email: 'someone@else.example' } as never)).toEqual({
      ok: true,
      proposal: { name: 'Jane' }
    });
  });

  it('needs a name, and a message on a journey that asks for no job, within their lengths', () => {
    const { name, message } = ROLE_PROPOSAL_LIMITS;
    for (const input of [undefined, null, {}, { name: ' \u200b ' }, { name: 42 }, { name: ['Jane'] }]) {
      expect(parseRoleProposal(input as never)).toEqual({ ok: false, field: 'name', message: 'Give your name.' });
    }
    expect(parseRoleProposal({ name: 'x'.repeat(name) }).ok).toBe(true);
    expect(parseRoleProposal({ name: 'x'.repeat(name + 1) })).toMatchObject({ ok: false, field: 'name' });
    expect(parseRoleProposal({ name: 'Jane', message: 'x'.repeat(message) }).ok).toBe(true);
    expect(parseRoleProposal({ name: 'Jane', message: 'x'.repeat(message + 1) })).toMatchObject({ ok: false, field: 'message' });
    expect(parseRoleProposal({ name: 'Jane', message: '\u200b' }, { messageRequired: true })).toEqual({
      ok: false,
      field: 'message',
      message: 'Say what you are proposing: the role, the company, the pay range.'
    });
    expect(withLocale('fr', () => parseRoleProposal({}))).toMatchObject({ message: 'Indiquez votre nom.' });
  });

  it('is removed ROLE_PROPOSAL_LIMITS.retentionMonths after it was last sent, by the database', async () => {
    expect(roleProposalExpiry(new Date('2026-12-25T10:00:00Z'))).toEqual(new Date('2027-12-25T10:00:00Z'));
    const indexes = await RoleProposal.collection.indexes();
    expect(indexes.find((index) => index.key.expiresAt === 1)?.expireAfterSeconds).toBe(0);
    expect(indexes.find((index) => index.key.visitor === 1 && index.key.owner === 1)?.unique).toBe(true);
  });
});

describe('sending a proposal without booking a time (the meeting step)', () => {
  it('gives the owner the job shared, who sent it and what they say, with no calendar at all', async () => {
    const { owner, recruiter, jobId } = await sharedJob();
    expect(await stepOf(owner, recruiter)).toMatchObject({ status: 'pending' });
    // Shared, not sent: nothing reached the owner yet
    expect(await received(owner)).toEqual({ proposals: [], more: false, emails: { available: false, on: true } });

    const sent = await submit(owner, 'meeting', { name: 'Jane Recruiter', message: 'We are a **small** team.' }, recruiter);
    expect(sent.status).toBe(200);
    const step = sent.json().steps.find((entry: { id: string }) => entry.id === 'meeting');
    expect(step).toMatchObject({ status: 'succeeded', view: { sentAt: expect.any(String) } });
    expect(Object.keys(step.view)).toEqual(['sentAt']);

    expect(await received(owner)).toEqual({
      proposals: [
        {
          _id: expect.any(String),
          name: 'Jane Recruiter',
          email: recruiter.email,
          message: 'We are a **small** team.',
          job: { deleted: false, _id: jobId, title: 'Staff Engineer', company: 'Acme', status: 'open', readable: true },
          sentAt: step.view.sentAt,
          seen: false
        }
      ],
      more: false,
      emails: { available: false, on: true }
    });
    // Nothing of the recruiter's account but the address to answer to
    expect(JSON.stringify(await received(owner))).not.toContain(recruiter.id);
    const stored = (await RoleProposal.findOne({ owner: owner.id }).lean())!;
    expect(stored).not.toHaveProperty('email');
    expect(stored.expiresAt).toEqual(roleProposalExpiry(stored.sentAt));
  });

  it("carries the job's score on a journey that scores it, and stays shut under its minimum", async () => {
    const { owner, recruiter, jobId } = await sharedJob(job, jobMatch, meeting);
    // Nothing rated: every job scores 100
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    expect((await received(owner)).proposals[0]).toMatchObject({ score: 100, job: { _id: jobId } });

    const criteria = { contractTypes: { importance: 5, types: ['freelance'], dealBreaker: true } };
    expect((await call('PUT', '/perfect-job', { body: { criteria }, cookie: owner.cookie })).status).toBe(200);
    const refused = await submit(owner, 'meeting', { name: 'Jane', message: 'Please' }, recruiter);
    expect([refused.status, refused.text]).toEqual([403, 'Complete the earlier steps of the hiring journey first']);
    expect((await received(owner)).proposals).toHaveLength(1);
  });

  it('needs a session, the steps before it, and never goes to oneself', async () => {
    const owner = await createUser('owner', { domain: true });
    const visitor = await createUser('visitor', { recruiter: true });
    await setJourney(owner, note, job, meeting);
    const input = { name: 'Jane', message: 'Hello' };
    expect((await submit(owner, 'meeting', input)).status).toBe(401);
    expect((await submit(owner, 'meeting', input, visitor)).status).toBe(403);
    expect((await submit(owner, 'meeting', input, owner)).status).toBe(403);
    expect(await RoleProposal.countDocuments({ owner: owner.id })).toBe(0);
  });

  it('asks for a message when the journey asks for no job, and names what it refuses, in either language', async () => {
    const owner = await createUser('owner', { domain: true });
    const visitor = await createUser('visitor', { recruiter: true });
    await setJourney(owner, meeting);
    const refused = await submit(owner, 'meeting', { name: 'Jane' }, visitor, 'fr');
    expect(refused.status).toBe(422);
    expect(refused.json()).toMatchObject({ on: 'body', property: 'input.message' });
    // French spaces before a colon are non-breaking ones
    expect(refused.json().message.replace(/\s/g, ' ')).toBe(
      "Décrivez ce que vous proposez : le poste, l'entreprise, la fourchette de rémunération."
    );
    for (const input of ['Jane', null, [], { message: 'Hello' }, { bookedAt: new Date() }]) {
      expect((await submit(owner, 'meeting', input, visitor)).json()).toMatchObject({ property: 'input.name' });
    }
    // Nothing kept of who tried
    expect(await WorkflowInstance.countDocuments({ owner: owner.id })).toBe(0);

    expect((await submit(owner, 'meeting', { name: 'Jane', message: 'Platform lead, 70-80 k€.' }, visitor)).status).toBe(200);
    const [proposal] = (await received(owner)).proposals;
    expect(proposal).toMatchObject({ name: 'Jane', message: 'Platform lead, 70-80 k€.' });
    expect(proposal).not.toHaveProperty('job');
    expect(proposal).not.toHaveProperty('score');
  });

  it('needs the terms in force, and no recruiter space', async () => {
    const owner = await createUser('owner', { domain: true });
    const visitor = await createUser('visitor');
    await setJourney(owner, meeting);
    const input = { name: 'Jane', message: 'Platform lead' };
    const refused = await submit(owner, 'meeting', input, visitor);
    expect(refused.status).toBe(422);
    expect(refused.json()).toMatchObject({
      property: 'consent',
      message: 'Confirm your age and accept the terms of use to send your proposal.'
    });
    expect(await RoleProposal.countDocuments({ owner: owner.id })).toBe(0);

    const accepted = await call('PUT', '/me/consent', { body: { ...CONSENT, source: 'recruiter' }, cookie: visitor.cookie });
    expect(accepted.status).toBe(200);
    expect((await submit(owner, 'meeting', input, visitor)).status).toBe(200);
    expect((await User.findById(visitor.id).lean())!.recruiter).toBeUndefined();
  });

  it('replaces the one about the same job, new to the owner again, and changes nothing sent twice', async () => {
    const { owner, recruiter } = await sharedJob();
    const first = (await submit(owner, 'meeting', { name: 'Jane', message: 'Hello' }, recruiter)).json();
    const { sentAt } = first.steps[1].view;
    expect(await unseen(owner)).toBe(1);
    expect((await call('PUT', '/proposals/seen', { body: { until: sentAt }, cookie: owner.cookie })).json()).toEqual({ unseen: 0 });

    // The same again (a second press, a retry): not sent, not counted, still seen
    expect((await submit(owner, 'meeting', { name: ' Jane ', message: 'Hello\n' }, recruiter)).json().steps[1].view).toEqual({ sentAt });
    expect(await unseen(owner)).toBe(0);
    const counters = await RateLimitCounter.find({ _id: new RegExp(`^${roleProposalsKey(recruiter.id)}:`) }).lean();
    expect(counters.map((counter) => counter.count)).toEqual([1]);

    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    const { proposals } = await received(owner);
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({ name: 'Jane', seen: false });
    expect(proposals[0]).not.toHaveProperty('message');
    expect(new Date(proposals[0].sentAt).getTime()).toBeGreaterThan(new Date(sentAt).getTime());
  });

  it('keeps one proposal when the same one is sent twice at once', async () => {
    const { owner, recruiter } = await sharedJob();
    const answers = await Promise.all([1, 2, 3].map(() => submit(owner, 'meeting', { name: 'Jane' }, recruiter)));
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200]);
    expect(await RoleProposal.countDocuments({ owner: owner.id })).toBe(1);
  });

  it('is to do again for another job, and the owner keeps both, each with its version', async () => {
    const { owner, recruiter, jobId: first } = await sharedJob();
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    const second = await createJob(recruiter, { title: 'Principal Engineer' });
    await share(owner, recruiter, second);
    expect(await stepOf(owner, recruiter)).toEqual({ id: 'meeting', type: 'meeting', status: 'pending', view: { otherJob: true } });

    // Not sent yet: the owner still reads the first, on its own page too, and the second as a share
    expect((await call('GET', `/opportunities/jobs/${first}`, { cookie: owner.cookie })).json()).toMatchObject({
      access: 'journey',
      job: { _id: first, title: 'Staff Engineer' },
      sharedAt: expect.any(String)
    });
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    const titles = (await received(owner)).proposals.map((proposal: any) => proposal.job.title);
    expect(titles).toEqual(['Principal Engineer', 'Staff Engineer']);
    // Back on the first one, which was sent too: nothing to do again
    const { sentAt } = (await received(owner)).proposals[1];
    await share(owner, recruiter, first);
    expect(await stepOf(owner, recruiter)).toMatchObject({ status: 'succeeded', view: { sentAt } });
  });

  it('refuses one written about another job than the journey holds now', async () => {
    const { owner, recruiter, jobId: first } = await sharedJob();
    const second = await createJob(recruiter, { title: 'Principal Engineer' });
    // Picked in another tab, while this one still names the first
    await share(owner, recruiter, second);
    for (const about of [first, null, 'nonsense']) {
      const refused = await submit(owner, 'meeting', { name: 'Jane', job: about }, recruiter);
      expect([refused.status, refused.text]).toEqual([409, 'This hiring journey changed: reload the page']);
    }
    expect(await RoleProposal.countDocuments({ owner: owner.id })).toBe(0);
    expect((await submit(owner, 'meeting', { name: 'Jane', job: second }, recruiter)).status).toBe(200);

    // On a journey that asks for no job, the form names none
    await setJourney(owner, meeting);
    const input = { name: 'Jane', message: 'Hello' };
    expect((await submit(owner, 'meeting', { ...input, job: second }, recruiter)).status).toBe(409);
    expect((await submit(owner, 'meeting', { ...input, job: null }, recruiter)).status).toBe(200);
  });

  it('is to do again once the owner starts asking for a job', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, meeting);
    expect((await submit(owner, 'meeting', { name: 'Jane', message: 'Hello' }, recruiter)).status).toBe(200);
    await setJourney(owner, job, meeting);
    await share(owner, recruiter, await createJob(recruiter));
    expect(await stepOf(owner, recruiter)).toMatchObject({ status: 'pending', view: { otherJob: true } });
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    expect((await received(owner)).proposals).toHaveLength(2);
  });

  it('asks nothing more of a newer version: the owner reads the one the journey holds, or the one sent', async () => {
    const { owner, recruiter, jobId } = await sharedJob();
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    const read = async () => (await call('GET', `/opportunities/jobs/${jobId}`, { cookie: owner.cookie })).json().job.description;
    await JobPosting.updateOne({ _id: jobId }, { description: 'Build *other* things.' });
    expect(await read()).not.toBe('Build *other* things.');
    await share(owner, recruiter, jobId);
    expect(await stepOf(owner, recruiter)).toEqual(
      expect.objectContaining({ status: 'succeeded', view: { sentAt: expect.any(String) } })
    );
    expect(await read()).toBe('Build *other* things.');
    // The proposal keeps it, though nothing was sent: read still once the journey holds another job
    const [proposal] = (await received(owner)).proposals;
    await share(owner, recruiter, await createJob(recruiter, { title: 'Principal Engineer' }));
    expect(await read()).toBe('Build *other* things.');
    expect((await received(owner)).proposals).toEqual([proposal]);
    expect(await RoleProposal.countDocuments({ owner: owner.id })).toBe(1);
  });

  it('tells the owner of a newer version once it is sent again, word for word', async () => {
    const { owner, recruiter, jobId } = await sharedJob();
    const { sentAt } = (await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).json().steps[1].view;
    await call('PUT', '/proposals/seen', { body: { until: sentAt }, cookie: owner.cookie });
    await JobPosting.updateOne({ _id: jobId }, { description: 'Build *other* things.' });
    await share(owner, recruiter, jobId);
    expect(await unseen(owner)).toBe(0);
    const again = (await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).json().steps[1].view.sentAt;
    expect(Date.parse(again)).toBeGreaterThan(Date.parse(sentAt));
    expect(await unseen(owner)).toBe(1);
    // A second press changes nothing, as ever
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).json().steps[1].view.sentAt).toBe(again);
  });

  it('still says it was sent once the job is closed, though the step is shut', async () => {
    const { owner, recruiter, jobId } = await sharedJob();
    const { sentAt } = (await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).json().steps[1].view;
    expect((await call('PUT', `/jobs/${jobId}/status`, { body: { status: 'filled' }, cookie: recruiter.cookie })).status).toBe(200);
    expect((await stepOf(owner, recruiter, 'job')).status).toBe('pending');
    expect(await stepOf(owner, recruiter)).toMatchObject({ status: 'succeeded', view: { sentAt } });
    expect((await submit(owner, 'meeting', { name: 'Jane Doe' }, recruiter)).status).toBe(403);
    // The owner reads how the job stands now
    expect((await received(owner)).proposals[0].job).toMatchObject({ status: 'filled', readable: true });
  });

  it('keeps a booking made before or after it, and tells which job the booking was about', async () => {
    const { owner, recruiter, jobId } = await sharedJob();
    /** What `POST /appointments/book` records once Google took the booking (bookingFields) */
    const book = async () => {
      const { stepId, context } = await openStepOfType(owner.id, recruiter.id, 'meeting', () => new Error('No meeting'));
      await recordStepData(owner.id, recruiter.id, stepId, bookingFields(context!));
    };
    await book();
    expect((await stepOf(owner, recruiter)).view).toEqual({ booked: true });
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).json().steps[1].view).toEqual({
      booked: true,
      sentAt: expect.any(String)
    });
    // Booked again after the proposal: it stays
    await book();
    expect((await stepOf(owner, recruiter)).view).toEqual({ booked: true, sentAt: expect.any(String) });

    // Another job: neither was about it, until it has a booking of its own; the first keeps both
    await share(owner, recruiter, await createJob(recruiter, { title: 'Principal Engineer' }));
    expect(await stepOf(owner, recruiter)).toMatchObject({ status: 'pending', view: { otherJob: true } });
    await book();
    expect((await stepOf(owner, recruiter)).view).toEqual({ booked: true });
    await share(owner, recruiter, jobId);
    expect((await stepOf(owner, recruiter)).view).toEqual({ booked: true, sentAt: expect.any(String) });
  });

  it('keeps a proposal sent while Google was asked to book', async () => {
    const { owner, recruiter } = await sharedJob();
    // What the booking read as it was asked for, before the proposal
    const { stepId, context } = await openStepOfType(owner.id, recruiter.id, 'meeting', () => new Error('No meeting'));
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    await recordStepData(owner.id, recruiter.id, stepId, bookingFields(context!));
    expect((await stepOf(owner, recruiter)).view).toEqual({ booked: true, sentAt: expect.any(String) });
  });

  it('says that nothing is replaced once the journey asks for no job anymore', async () => {
    const { owner, recruiter } = await sharedJob();
    await submit(owner, 'meeting', { name: 'Jane', message: 'First' }, recruiter);
    await setJourney(owner, meeting);
    expect(await stepOf(owner, recruiter)).toMatchObject({
      status: 'succeeded',
      view: { sentAt: expect.any(String), sentApart: true }
    });
    // One sent now is about no job: both stay, and it is the one a later one replaces
    const answer = await submit(owner, 'meeting', { name: 'Jane', message: 'Second', job: null }, recruiter);
    expect(answer.json().steps[0].view).toEqual({ sentAt: expect.any(String) });
    const { proposals } = await received(owner);
    expect(proposals.map(({ message }: { message: string }) => message)).toEqual(['Second', 'First']);
  });

  it('counts a booking recorded before its job was kept whatever the job, and nothing unreadable', async () => {
    const { owner, recruiter } = await sharedJob();
    const store = (data: unknown) =>
      WorkflowInstance.updateOne({ owner: owner.id, visitor: recruiter.id }, { $set: { 'steps.meeting': { data, updatedAt: new Date() } } });
    await store({ bookedAt: new Date() });
    expect(await stepOf(owner, recruiter)).toMatchObject({ status: 'succeeded', view: { booked: true } });
    // Kept with a proposal sent since
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).json().steps[1].view).toEqual({
      booked: true,
      sentAt: expect.any(String)
    });
    for (const data of [null, 'x', { reached: 'x' }, { reached: [null, 'x', { job: 1, sentAt: new Date() }, { job: null }] }]) {
      await store(data);
      expect((await stepOf(owner, recruiter)).status).toBe('pending');
    }
  });

  it('counts at most ROLE_PROPOSALS_PER_DAY a day for an account, whoever they go to', async () => {
    const { owner, recruiter } = await sharedJob();
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    const updated = await RateLimitCounter.updateMany(
      { _id: new RegExp(`^${roleProposalsKey(recruiter.id)}:`) },
      { $set: { count: ROLE_PROPOSALS_PER_DAY.limit } }
    );
    expect(updated.modifiedCount).toBe(1);
    const refused = await submit(owner, 'meeting', { name: 'Jane Doe' }, recruiter);
    expect(refused.status).toBe(429);
    expect(refused.text).toBe('You can send at most 20 proposals a day: try again tomorrow');
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0);
    // Refused, nothing changed; the one sent before still stands
    expect((await received(owner)).proposals[0].name).toBe('Jane');
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
  });

  /** `Jane Doe` sends, and the posting is deleted once the proposal is written */
  const sendWhileDeleted = async (owner: any, recruiter: any, jobId: string) => {
    const updateOne = RoleProposal.updateOne.bind(RoleProposal);
    spyOn(RoleProposal, 'updateOne').mockImplementationOnce((async (...args: Parameters<typeof updateOne>) => {
      const result = await updateOne(...args);
      await JobPosting.deleteOne({ _id: jobId });
      return result;
    }) as never);
    const answer = await submit(owner, 'meeting', { name: 'Jane Doe' }, recruiter);
    expect([answer.status, answer.text]).toEqual([409, 'This hiring journey changed: reload the page']);
    return RoleProposal.findOne({ owner: owner.id }).lean();
  };

  it('leaves the owner nothing of a first proposal whose posting was deleted while it was being sent', async () => {
    const { owner, recruiter, jobId } = await sharedJob();
    expect(await sendWhileDeleted(owner, recruiter, jobId)).toBeNull();
  });

  it('keeps no version of a posting deleted while a proposal about it was being sent again', async () => {
    const { owner, recruiter, jobId } = await sharedJob();
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    const kept = await sendWhileDeleted(owner, recruiter, jobId);
    expect(kept).not.toBeNull();
    expect(kept).not.toHaveProperty('posting');
  });

  it('leaves nothing of a proposal when an account was deleted while it was being sent', async () => {
    const owner = await createUser('owner', { domain: true });
    await setJourney(owner, meeting);
    for (const gone of ['sender', 'owner'] as const) {
      const visitor = await createUser(`visitor-${gone}`, { recruiter: true });
      const updateOne = RoleProposal.updateOne.bind(RoleProposal);
      spyOn(RoleProposal, 'updateOne').mockImplementationOnce((async (...args: Parameters<typeof updateOne>) => {
        const result = await updateOne(...args);
        await User.deleteOne({ _id: gone === 'sender' ? visitor.id : owner.id });
        return result;
      }) as never);
      expect((await submit(owner, 'meeting', { name: 'Jane', message: 'Hello' }, visitor)).status).toBe(409);
      expect(await RoleProposal.countDocuments({ visitor: visitor.id })).toBe(0);
    }
  });

  it('leaves nothing of one sent again while its sender deleted their account, their job with it', async () => {
    const { owner, recruiter, jobId } = await sharedJob();
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    const updateOne = RoleProposal.updateOne.bind(RoleProposal);
    spyOn(RoleProposal, 'updateOne').mockImplementationOnce((async (...args: Parameters<typeof updateOne>) => {
      await RoleProposal.deleteMany({ visitor: recruiter.id });
      await JobPosting.deleteOne({ _id: jobId });
      await User.deleteOne({ _id: recruiter.id });
      return updateOne(...args);
    }) as never);
    expect((await submit(owner, 'meeting', { name: 'Jane Doe' }, recruiter)).status).toBe(409);
    expect(await RoleProposal.countDocuments({ owner: owner.id })).toBe(0);
    expect(await unseen(owner)).toBe(0);
  });

  it('sends the job of a mutual interest of matching, with or without a job step', async () => {
    env.matchingEnabled = true;
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    const jobId = await createJob(recruiter);
    const posting = (await JobPosting.findById(jobId).lean<StoredJobPosting>())!;
    const at = new Date(Date.now() - 60_000);
    await Match.create({
      job: jobId,
      recruiter: recruiter.id,
      candidate: owner.id,
      candidateDecision: { value: 'interested', at },
      recruiterDecision: { value: 'interested', at },
      matchedAt: at,
      revealedAt: at,
      snapshot: { posting: toJobSnapshot(posting), version: posting.updatedAt, score: 88, minScore: 70, criteria: [] }
    });
    await setJourney(owner, job, jobMatch, meeting);
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    expect((await received(owner)).proposals).toMatchObject([{ score: 88, job: { _id: jobId, title: 'Staff Engineer' } }]);
    expect((await stepOf(owner, recruiter)).view).toEqual({ sentAt: expect.any(String) });

    // A meeting alone: the job they met over goes with it, no message needed
    await setJourney(owner, meeting);
    await RoleProposal.deleteMany({ owner: owner.id });
    expect((await submit(owner, 'meeting', { name: 'Jane Doe' }, recruiter)).status).toBe(200);
    expect((await received(owner)).proposals).toMatchObject([{ name: 'Jane Doe', job: { _id: jobId } }]);
  });
});

describe("the owner's list (GET /proposals and the routes beside it)", () => {
  it('needs a session, and answers each account its own', async () => {
    const id = new Types.ObjectId().toString();
    for (const [method, path, body] of [
      ['GET', '/proposals'],
      ['GET', '/proposals/unseen'],
      ['PUT', '/proposals/seen', { until: new Date().toISOString() }],
      ['PUT', '/proposals/emails', { on: false }],
      ['DELETE', `/proposals/${id}`, { until: new Date().toISOString() }]
    ] as const) {
      expect([path, (await call(method, path, { body })).status]).toEqual([path, 401]);
    }
    const { owner, recruiter } = await sharedJob();
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    const [proposal] = (await received(owner)).proposals;
    // Whoever sent it, or any other account: nothing, and nothing to remove
    for (const user of [recruiter, await createUser('someone', { domain: true })]) {
      expect(await received(user)).toEqual({ proposals: [], more: false, emails: { available: false, on: true } });
      expect(await unseen(user)).toBe(0);
      const refused = await remove(user, proposal._id);
      expect([refused.status, refused.text]).toEqual([404, 'This proposal no longer exists']);
      await call('PUT', '/proposals/seen', { body: { until: new Date().toISOString() }, cookie: user.cookie });
    }
    expect(await unseen(owner)).toBe(1);
    expect((await remove(owner, 'not-an-id')).status).toBe(422);
    expect((await call('DELETE', `/proposals/${proposal._id}`, { body: {}, cookie: owner.cookie })).status).toBe(422);
    expect((await call('PUT', '/proposals/seen', { body: { until: 'soon' }, cookie: owner.cookie })).status).toBe(422);

    expect((await remove(owner, proposal._id, proposal.sentAt)).json()).toEqual({ id: proposal._id });
    expect(await received(owner)).toEqual({ proposals: [], more: false, emails: { available: false, on: true } });
    // The recruiter is not told: their step stays done
    expect((await stepOf(owner, recruiter)).status).toBe('succeeded');
  });

  it('marks what it listed as seen, never one sent again since', async () => {
    const { owner, recruiter } = await sharedJob();
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    const { sentAt } = (await received(owner)).proposals[0];
    expect((await submit(owner, 'meeting', { name: 'Jane', message: 'One more thing' }, recruiter)).status).toBe(200);
    expect((await call('PUT', '/proposals/seen', { body: { until: sentAt }, cookie: owner.cookie })).json()).toEqual({ unseen: 1 });
    expect((await received(owner)).proposals[0]).toMatchObject({ message: 'One more thing', seen: false });
  });

  it('never removes one sent again since it was read', async () => {
    const { owner, recruiter } = await sharedJob();
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    const [read] = (await received(owner)).proposals;
    expect((await submit(owner, 'meeting', { name: 'Jane', message: 'One more thing' }, recruiter)).status).toBe(200);
    const refused = await remove(owner, read._id, read.sentAt);
    expect([refused.status, refused.text]).toEqual([
      409,
      'This proposal was sent again since you read it: read it before you remove it'
    ]);
    const [now] = (await received(owner)).proposals;
    expect(now).toMatchObject({ _id: read._id, message: 'One more thing' });
    expect((await remove(owner, now._id, now.sentAt)).status).toBe(200);
    expect((await received(owner)).proposals).toEqual([]);
  });

  it('lists the latest first, and says when there are more than it shows', async () => {
    const owner = await createUser('owner', { domain: true });
    const visitor = await createUser('visitor');
    const now = Date.now();
    await RoleProposal.insertMany(
      Array.from({ length: ROLE_PROPOSAL_LIMITS.listed + 1 }, (_, index) => ({
        owner: owner.id,
        visitor: visitor.id,
        job: new Types.ObjectId(),
        name: `Sender ${index}`,
        sentAt: new Date(now - index * 1000),
        expiresAt: new Date(now + 60_000)
      }))
    );
    const { proposals, more } = await received(owner);
    expect([proposals.length, more]).toEqual([ROLE_PROPOSAL_LIMITS.listed, true]);
    expect(proposals[0].name).toBe('Sender 0');
    // Their postings are gone
    expect(proposals[0].job).toEqual({ deleted: true });
  });

  it('keeps who wrote and what they wrote once the posting is deleted, never the posting', async () => {
    const { owner, recruiter, jobId } = await sharedJob(job, jobMatch, meeting);
    expect((await submit(owner, 'meeting', { name: 'Jane', message: 'Call me' }, recruiter)).status).toBe(200);
    expect((await call('DELETE', `/jobs/${jobId}`, { cookie: recruiter.cookie })).status).toBe(200);
    const [proposal] = (await received(owner)).proposals;
    expect(proposal).toMatchObject({ name: 'Jane', email: recruiter.email, message: 'Call me', job: { deleted: true } });
    expect(proposal).not.toHaveProperty('score');
    expect((await call('GET', `/opportunities/jobs/${jobId}`, { cookie: owner.cookie })).status).toBe(404);
    const stored = (await RoleProposal.findOne({ owner: owner.id }).lean())!;
    expect(JSON.stringify(stored)).not.toContain('Staff Engineer');
  });

  it('reads the job by the rule of a share: never a draft, nor a version that no longer checks out', async () => {
    const { owner, recruiter, jobId } = await sharedJob();
    expect((await submit(owner, 'meeting', { name: 'Jane' }, recruiter)).status).toBe(200);
    // Picked no more: only the proposal leads there
    await share(owner, recruiter, await createJob(recruiter, { title: 'Principal Engineer' }));
    const page = () => call('GET', `/opportunities/jobs/${jobId}`, { cookie: owner.cookie });
    const listed = async () => (await received(owner)).proposals[0].job;
    expect([(await page()).status, (await listed()).readable]).toEqual([200, true]);
    await JobPosting.updateOne({ _id: jobId }, { status: 'draft' });
    expect([(await page()).status, await listed()]).toEqual([404, expect.objectContaining({ title: 'Staff Engineer', readable: false })]);
    await JobPosting.updateOne({ _id: jobId }, { status: 'closed' });
    expect([(await page()).status, (await listed()).readable]).toEqual([200, true]);
    await RoleProposal.updateOne({ owner: owner.id }, { $set: { 'posting.pay.max': 1 } });
    expect([(await page()).status, (await listed()).readable]).toEqual([404, false]);
    // Its proposal removed, the owner no longer reads it
    await RoleProposal.deleteMany({ owner: owner.id });
    expect((await page()).status).toBe(404);
  });

  it('logs nothing of a proposal', async () => {
    const lines: string[] = [];
    for (const level of ['debug', 'info', 'warn', 'error'] as const) {
      spyOn(logger, level).mockImplementation(((...args: unknown[]) => void lines.push(JSON.stringify(args))) as never);
    }
    const { owner, recruiter } = await sharedJob();
    expect((await submit(owner, 'meeting', { name: 'Zanzibar', message: 'x'.repeat(3000) }, recruiter)).status).toBe(422);
    expect((await submit(owner, 'meeting', { name: 'Zanzibar', message: 'Quetzal' }, recruiter)).status).toBe(200);
    await received(owner);
    expect((await remove(owner, String(new Types.ObjectId()))).status).toBe(404);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).not.toMatch(/Zanzibar|Quetzal|Staff Engineer|example\.com/);
  });
});
