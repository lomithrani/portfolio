// The hiring journey (GET/PUT /workflow, GET /workflow/domains/:domainName,
// POST /workflow/domains/:domainName/steps/:stepId) against a real MongoDB
// (MONGO_URL, which must be local or come from TEST_MONGO_URL). Each test
// creates its own users, domains and postings, named with a suffix unique to
// that test, and removes them after: tests pass in any order (--randomize).
// The booking routes the journey gates are covered by
// tests/appointments.test.ts (they need its fake Google).
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, mock } from 'bun:test';
import mongoose, { Types } from 'mongoose';
import { SignJWT } from 'jose';
import {
  DEFAULT_JOB_MATCH_MIN_SCORE,
  JOURNEY_TEMPLATES,
  LOCALES,
  NOTE_STEP_LIMITS,
  WORKFLOW_LIMITS,
  journeyTemplate,
  stepManifests,
  withLocale
} from 'portfolio-common';
import { env } from '../env';
import { createApp } from '../app';
import { ConflictError, JourneyStepLockedError, MissingAuthCookieError, ResourceNotFoundError } from '../errors';
import { Domain, JobPosting, Match, PerfectJob, RateLimitCounter, User, Workflow, WorkflowInstance } from '../models/database';
import type { JobPosting as StoredJobPosting } from '../models/database/jobPosting';
import { toJobSnapshot } from '../services/jobPostings';
import { handOffToJourney } from '../services/matches';
import { runWithLocale } from '../services/locale';
import { activeMutualInterest } from '../services/mutualInterests';
import { assertStepOpen, openStepOfType, recordStepData } from '../services/workflows';
import { serverStep, serverStepTypes } from '../services/workflowSteps';
import { JOB_SHARES_PER_DAY, jobSharesKey } from '../services/workflowSteps/job';
import { JOB_OF_MUTUAL_INTEREST } from '../protocol';
import { CONSENT, authCookie, openRecruiterSpace } from './helpers';
import { assertDisposableDatabase } from './testDatabase';

/** Names unique to one test: everything it creates carries its suffix */
const testNames = () => {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const id = (name: string) => `wf-${name}-${suffix}`;
  return { suffix, id, email: (name: string) => `${id(name)}@example.com` };
};

let app: ReturnType<typeof createApp>;
let t: ReturnType<typeof testNames>;

const call = async (method: string, path: string, { body, cookie }: { body?: unknown; cookie?: string } = {}) => {
  const headers: Record<string, string> = {};
  if (cookie) headers.Cookie = cookie;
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
  cookie: string;
  domain?: string;
}

const createUser = async (
  name: string,
  { recruiter = false, domain = false }: { recruiter?: boolean; domain?: boolean } = {}
): Promise<TestUser> => {
  const user = await User.create({ email: t.email(name), googleId: t.id(`sub-${name}`), name });
  const id = user._id.toString();
  if (recruiter) expect(await openRecruiterSpace(id)).toBe(true);
  let domainName: string | undefined;
  if (domain) {
    domainName = t.id(name);
    await Domain.create({ name: domainName, admin: user._id, experiences: [] });
  }
  return { id, cookie: await authCookie(id), domain: domainName };
};

/** A job posting of `recruiter`, stored directly (the job routes are covered by tests/jobs.test.ts) */
const createJob = async (recruiter: TestUser, fields: Record<string, unknown> = {}) => {
  const job = await JobPosting.create({
    recruiter: recruiter.id,
    title: 'Staff Engineer',
    description: 'Build things.',
    company: 'Acme',
    status: 'open',
    location: { country: 'FR', city: 'Lyon', workMode: 'hybrid', remoteDaysPerWeek: 2 },
    contract: { type: 'cdi' },
    workingTime: { arrangement: 'weekly_hours', hoursPerWeek: 35 },
    pay: { min: 50000, max: 60000, currency: 'EUR', period: 'year' },
    ...fields
  });
  return job._id.toString();
};

// ── Steps, as the owner's editor sends them ─────────────────

interface Step {
  id: string;
  type: string;
  config: Record<string, unknown>;
}

const job = (id = 'job'): Step => ({ id, type: 'job', config: {} });
const meeting = (id = 'meeting'): Step => ({ id, type: 'meeting', config: {} });
const note = (id = 'note', title = 'Before you book', text = 'I am looking for a **remote** role.'): Step => ({
  id,
  type: 'note',
  config: { title, text }
});
const jobMatch = (minScore: unknown = 70, showDetails: unknown = false, id = 'job-match'): Step => ({
  id,
  type: 'job-match',
  config: { minScore, showDetails }
});
const journey = (...steps: Step[]) => ({ steps });
/** The owner's journey as GET and PUT /workflow answer once they saved `steps` */
const savedJourney = (...steps: Step[]) => ({ steps, saved: true });

/** The owner saves `criteria` as their perfect job */
const setPerfectJob = async (owner: TestUser, criteria: Record<string, unknown>) => {
  const saved = await call('PUT', '/perfect-job', { body: { criteria }, cookie: owner.cookie });
  expect(saved.status).toBe(200);
};

/** The owner saves `steps` as their journey */
const setJourney = async (owner: TestUser, ...steps: Step[]) => {
  const saved = await call('PUT', '/workflow', { body: journey(...steps), cookie: owner.cookie });
  expect(saved.status).toBe(200);
  return saved.json();
};

const stepPath = (domain: string | undefined, stepId: string) => `/workflow/domains/${domain}/steps/${stepId}`;

/** `visitor` (none: anonymous) submits `input` on a step of the portfolio `domain` */
const submit = (domain: string | undefined, stepId: string, input: unknown, visitor?: TestUser) =>
  call('POST', stepPath(domain, stepId), { body: { input }, cookie: visitor?.cookie });

/** The journey of the portfolio `domain`, as `visitor` (none: anonymous) gets it */
const journeyOf = async (domain: string | undefined, visitor?: TestUser) => {
  const answer = await call('GET', `/workflow/domains/${domain}`, { cookie: visitor?.cookie });
  expect(answer.status).toBe(200);
  return answer.json();
};

const statuses = (shown: { steps: { id: string; status: string }[] }) =>
  shown.steps.map((step) => `${step.id}:${step.status}`);

const removeTestData = async (suffix: string) => {
  const named = new RegExp(`-${suffix}(@|$)`);
  const users = (await User.find({ email: named }, '_id').lean()).map((user) => user._id);
  // The jobs shared counted between them (keyed by a hash of the owner and the recruiter)
  const ids = users.map(String);
  const shareKeys = ids.flatMap((ownerId) => ids.map((visitorId) => jobSharesKey(ownerId, visitorId)));
  if (shareKeys.length) await RateLimitCounter.deleteMany({ _id: new RegExp(`^(${shareKeys.join('|')}):`) });
  await WorkflowInstance.deleteMany({ $or: [{ owner: { $in: users } }, { visitor: { $in: users } }] });
  await Match.deleteMany({ $or: [{ candidate: { $in: users } }, { recruiter: { $in: users } }] });
  await Workflow.deleteMany({ user: { $in: users } });
  await PerfectJob.deleteMany({ user: { $in: users } });
  await JobPosting.deleteMany({ recruiter: { $in: users } });
  await Domain.deleteMany({ $or: [{ admin: { $in: users } }, { name: named }] });
  await User.deleteMany({ _id: { $in: users } });
};

let connected = false;

beforeAll(async () => {
  assertDisposableDatabase(env.MONGO_URL);
  await mongoose.connect(env.MONGO_URL, { serverSelectionTimeoutMS: 5000 });
  connected = true;
  // The unique indexes the routes rely on (one journey per owner, one progress per visitor)
  await Promise.all([User.init(), Domain.init(), Workflow.init(), WorkflowInstance.init(), PerfectJob.init()]);
});

afterAll(async () => {
  if (connected) await mongoose.disconnect();
});

beforeEach(() => {
  t = testNames();
  app = createApp();
});

const savedMatching = env.matchingEnabled;

afterEach(async () => {
  mock.restore();
  env.matchingEnabled = savedMatching;
  if (connected) await removeTestData(t.suffix);
});

describe('the step types', () => {
  it('has the same types in the API as in portfolio-common', () => {
    const manifests = stepManifests().map((manifest) => manifest.type);
    expect([...serverStepTypes()].sort()).toEqual([...manifests].sort());
    for (const type of manifests) {
      expect(serverStep(type)?.type).toBe(type);
      expect(type).toMatch(WORKFLOW_LIMITS.stepType);
    }
    // Not a type, even though every object has one
    for (const type of ['constructor', 'toString', '__proto__', 'quiz']) expect(serverStep(type)).toBeUndefined();
  });
});

describe("the owner's journey (GET, PUT /workflow)", () => {
  it('needs a session', async () => {
    expect((await call('GET', '/workflow')).status).toBe(401);
    expect((await call('PUT', '/workflow', { body: journey(meeting()) })).status).toBe(401);
  });

  it('starts with the meeting step only, then keeps the steps saved, in their order', async () => {
    const owner = await createUser('owner', { domain: true });
    // Not saved: the default journey, which reading does not store
    expect((await call('GET', '/workflow', { cookie: owner.cookie })).json()).toEqual({ ...journey(meeting()), saved: false });
    expect(await Workflow.countDocuments({ user: owner.id })).toBe(0);

    const steps = [note('why'), job(), note('terms', 'My conditions', 'Four days a week.'), meeting()];
    expect(await setJourney(owner, ...steps)).toEqual(savedJourney(...steps));
    expect((await call('GET', '/workflow', { cookie: owner.cookie })).json()).toEqual(savedJourney(...steps));

    // The same steps in another order: a note after the job, then both before it
    const reordered = [job(), steps[2], steps[0], meeting()];
    expect(await setJourney(owner, ...reordered)).toEqual(savedJourney(...reordered));
    const moved = [steps[2], steps[0], job(), meeting()];
    expect(await setJourney(owner, ...moved)).toEqual(savedJourney(...moved));
    expect((await call('GET', '/workflow', { cookie: owner.cookie })).json()).toEqual(savedJourney(...moved));

    // Replaced, never added to: one journey per account. An empty journey is one too, and so
    // is the default journey once saved
    expect(await setJourney(owner)).toEqual(savedJourney());
    expect((await call('GET', '/workflow', { cookie: owner.cookie })).json()).toEqual(savedJourney());
    expect(await setJourney(owner, meeting())).toEqual(savedJourney(meeting()));
    expect((await call('GET', '/workflow', { cookie: owner.cookie })).json()).toEqual(savedJourney(meeting()));
    expect(await Workflow.countDocuments({ user: owner.id })).toBe(1);
  });

  it('saves each journey template as it is built, in English and in French', async () => {
    const owner = await createUser('owner', { domain: true });
    for (const locale of LOCALES) {
      for (const name of JOURNEY_TEMPLATES) {
        const steps = withLocale(locale, () => journeyTemplate(name));
        const saved = await call('PUT', '/workflow', { body: { steps }, cookie: owner.cookie });
        expect(saved.status).toBe(200);
        // Nothing normalised away: the template is already what the API stores
        expect(saved.json()).toEqual({ steps, saved: true });
      }
    }
    const gate = journeyTemplate('gate');
    expect(gate.map((step) => step.type)).toEqual(['note', 'job', 'job-match', 'meeting']);
    expect(gate[2].config).toEqual({ minScore: DEFAULT_JOB_MATCH_MIN_SCORE, showDetails: true });
  });

  it("stores each step's settings as its type normalises them", async () => {
    const owner = await createUser('owner');
    const saved = await call('PUT', '/workflow', {
      cookie: owner.cookie,
      body: {
        steps: [
          { id: 'note', type: 'note', config: { title: '  Before you book ', text: ' Remote only.\n', colour: 'red' } },
          // No settings sent, and settings the type does not have
          { id: 'job', type: 'job' },
          { id: 'meeting', type: 'meeting', config: { anything: { nested: true } }, extra: 1 }
        ]
      }
    });
    expect(saved.status).toBe(200);
    const stored = journey(note('note', 'Before you book', 'Remote only.'), job(), meeting());
    expect(saved.json()).toEqual({ ...stored, saved: true });
    const document = await Workflow.collection.findOne({ user: new Types.ObjectId(owner.id) });
    // `config: {}` is stored, not dropped
    expect(document?.steps).toEqual(stored.steps);
  });

  it('refuses a type used more often than it allows', async () => {
    const owner = await createUser('owner');
    const refused = await call('PUT', '/workflow', {
      body: journey(note(), meeting(), meeting('meeting-2')),
      cookie: owner.cookie
    });
    expect(refused.status).toBe(422);
    expect(refused.json()).toEqual({
      type: 'validation',
      on: 'body',
      property: 'steps.2',
      message: '“Book a meeting” can be used only once.'
    });
    const twoJobs = await call('PUT', '/workflow', { body: journey(job(), job('job-2'), meeting()), cookie: owner.cookie });
    expect(twoJobs.status).toBe(422);
    expect(twoJobs.json().property).toBe('steps.1');

    // Any number of notes
    const notes = Array.from({ length: WORKFLOW_LIMITS.steps - 1 }, (_, index) => note(`note-${index}`));
    await setJourney(owner, ...notes, meeting());
    expect(await Workflow.countDocuments({ user: owner.id })).toBe(1);
  });

  it('refuses settings their type refuses, naming the step and the setting', async () => {
    const owner = await createUser('owner');
    const refused = async (...steps: Step[]) => {
      const answer = await call('PUT', '/workflow', { body: journey(...steps), cookie: owner.cookie });
      expect(answer.status).toBe(422);
      return answer.json();
    };

    expect(await refused(job(), note('note', '   '), meeting())).toEqual({
      type: 'validation',
      on: 'body',
      property: 'steps.1.config.title',
      message: 'Give the note a title.'
    });
    expect(await refused(note('note', 'x'.repeat(NOTE_STEP_LIMITS.title + 1)), meeting())).toMatchObject({
      property: 'steps.0.config.title'
    });
    expect(await refused(note('a'), note('b', 'Terms', ''), meeting())).toMatchObject({
      property: 'steps.1.config.text',
      message: 'Write the note recruiters will read.'
    });
    expect(await refused(note('note', 'Terms', 'x'.repeat(NOTE_STEP_LIMITS.text + 1)), meeting())).toMatchObject({
      property: 'steps.0.config.text'
    });
    // Settings that are not an object at all
    const notAnObject = await call('PUT', '/workflow', {
      body: { steps: [{ id: 'note', type: 'note', config: 'Before you book' }, meeting()] },
      cookie: owner.cookie
    });
    expect(notAnObject.status).toBe(422);
    // Whatever the type: a step without settings does not take a string or a list for them
    for (const config of ['Before you book', ['a'], 5, true]) {
      const answer = await call('PUT', '/workflow', {
        body: { steps: [{ id: 'meeting', type: 'meeting', config }] },
        cookie: owner.cookie
      });
      expect({ config, status: answer.status, body: answer.json() }).toEqual({
        config,
        status: 422,
        body: { type: 'validation', on: 'body', property: 'steps.0', message: 'The settings of a step must be an object.' }
      });
    }
    expect(await Workflow.countDocuments({ user: owner.id })).toBe(0);
  });

  it('keeps the minimum score of a job match, and refuses one that is not a score', async () => {
    const owner = await createUser('owner');
    const saved = await call('PUT', '/workflow', {
      body: {
        steps: [job(), { id: 'job-match', type: 'job-match', config: { minScore: 60, showDetails: 'yes', other: 1 } }, meeting()]
      },
      cookie: owner.cookie
    });
    expect(saved.status).toBe(200);
    // Only what the type knows is stored; details are shown only when asked with `true`
    expect(saved.json().steps[1]).toEqual({ id: 'job-match', type: 'job-match', config: { minScore: 60, showDetails: false } });
    expect((await setJourney(owner, job(), jobMatch(0, true), meeting())).steps[1].config).toEqual({
      minScore: 0,
      showDetails: true
    });

    for (const minScore of [-1, 101, 70.5, '70', null, [70], {}]) {
      const answer = await call('PUT', '/workflow', { body: journey(job(), jobMatch(minScore), meeting()), cookie: owner.cookie });
      expect({ minScore, status: answer.status, body: answer.json() }).toEqual({
        minScore,
        status: 422,
        body: {
          type: 'validation',
          on: 'body',
          property: 'steps.1.config.minScore',
          message: 'The minimum score is a whole number from 0 to 100.'
        }
      });
    }
  });

  it('refuses a job match without a job step before it', async () => {
    const owner = await createUser('owner');
    const refused = async (...steps: Step[]) => {
      const answer = await call('PUT', '/workflow', { body: journey(...steps), cookie: owner.cookie });
      expect(answer.status).toBe(422);
      return answer.json();
    };
    expect(await refused(jobMatch(), meeting())).toEqual({
      type: 'validation',
      on: 'body',
      property: 'steps.0',
      message:
        '“Get the job scored” works on what recruiters did in “Select or create a job”: add that step before it.'
    });
    expect(await refused(note(), jobMatch(), job(), meeting())).toEqual({
      type: 'validation',
      on: 'body',
      property: 'steps.1',
      message:
        '“Get the job scored” works on what recruiters did in “Select or create a job”: move it below that step.'
    });
    // Once per journey, like the job it scores
    expect(await refused(job(), jobMatch(), jobMatch(50, false, 'again'), meeting())).toMatchObject({
      property: 'steps.2',
      message: '“Get the job scored” can be used only once.'
    });
    await setJourney(owner, job(), note(), jobMatch(), meeting());
  });

  it('refuses a requirement that opens nothing, unknown types and journeys that are not one', async () => {
    const owner = await createUser('owner');
    const refused = async (body: unknown) => {
      const answer = await call('PUT', '/workflow', { body, cookie: owner.cookie });
      expect({ body, status: answer.status }).toEqual({ body, status: 422 });
      return answer.json();
    };

    expect(await refused(journey(job()))).toMatchObject({
      property: 'steps.0',
      message: expect.stringContaining('Book a meeting')
    });
    // With a step it could open above it, the way out is to move it
    expect(await refused(journey(meeting(), job()))).toEqual({
      type: 'validation',
      on: 'body',
      property: 'steps.1',
      message: '“Select or create a job” must come before a step it opens: move it above “Book a meeting”.'
    });
    expect(await refused(journey(note(), meeting(), note('after')))).toMatchObject({ property: 'steps.2' });

    // A type this version does not have
    expect(await refused(journey({ id: 'quiz', type: 'quiz', config: {} }, meeting()))).toEqual({
      type: 'validation',
      on: 'body',
      property: 'steps.0',
      message: 'This step is not available anymore: remove it.'
    });
    // Nor a property every object has
    expect(await refused(journey(meeting(), { id: 'x', type: 'constructor', config: {} }))).toMatchObject({
      property: 'steps.1'
    });
    await refused(journey({ id: 'x', type: 'Meeting', config: {} }));
    await refused({ steps: [{ id: 'meeting' }] });
    await refused({ steps: [{ type: 'meeting' }] });

    expect(await refused(journey(note('same'), note('same'), meeting()))).toMatchObject({
      message: 'Two steps have the same id.'
    });
    const tooMany = Array.from({ length: WORKFLOW_LIMITS.steps }, (_, index) => note(`note-${index}`));
    await refused(journey(...tooMany, meeting()));
    await refused({});
    await refused({ steps: 'meeting' });
    expect(await Workflow.countDocuments({ user: owner.id })).toBe(0);
  });

  it('refuses step ids that could not be keys of the progress', async () => {
    const owner = await createUser('owner');
    for (const id of ['__proto__', 'a.b', '$set', 'steps.note', 'a b', 'Note', '', '-a', 'x'.repeat(41), 'é']) {
      const answer = await call('PUT', '/workflow', { body: journey(meeting(id)), cookie: owner.cookie });
      expect({ id, status: answer.status, property: answer.json().property }).toEqual({
        id,
        status: 422,
        property: 'steps.0.id'
      });
    }
    const notAString = await call('PUT', '/workflow', {
      body: { steps: [{ id: { $ne: '' }, type: 'meeting' }] },
      cookie: owner.cookie
    });
    expect(notAString.status).toBe(422);
    expect(await Workflow.countDocuments({ user: owner.id })).toBe(0);
    expect(Object.hasOwn(Object.prototype, 'meeting')).toBe(false);
  });

  it('saves one journey when two first saves race', async () => {
    const owner = await createUser('owner');
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => call('PUT', '/workflow', { body: journey(job(), meeting()), cookie: owner.cookie }))
    );
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 200, 200]);
    expect(await Workflow.countDocuments({ user: owner.id })).toBe(1);
  });
});

describe("a portfolio's journey (GET /workflow/domains/:domainName)", () => {
  it('shows the steps to anyone, and 404 for an unknown portfolio', async () => {
    const owner = await createUser('owner', { domain: true });
    expect(await journeyOf(owner.domain)).toEqual({ steps: [{ id: 'meeting', type: 'meeting', status: 'pending' }] });

    await setJourney(owner, job(), meeting());
    // Names are matched ignoring case, as the portfolio pages do
    expect(await journeyOf(owner.domain!.toUpperCase())).toEqual({
      steps: [
        { id: 'job', type: 'job', status: 'pending' },
        { id: 'meeting', type: 'meeting', status: 'pending' }
      ]
    });

    const unknown = await call('GET', `/workflow/domains/${t.id('nope')}`);
    expect(unknown.status).toBe(404);
    expect(unknown.text).toBe('Domain not found');
  });

  it("shows a note's text to visitors, and no settings of the other steps", async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, note(), job(), meeting());

    const expected = {
      steps: [
        {
          id: 'note',
          type: 'note',
          status: 'pending',
          config: { title: 'Before you book', text: 'I am looking for a **remote** role.' }
        },
        { id: 'job', type: 'job', status: 'pending' },
        { id: 'meeting', type: 'meeting', status: 'pending' }
      ]
    };
    expect(await journeyOf(owner.domain)).toEqual(expected);
    expect(await journeyOf(owner.domain, recruiter)).toEqual(expected);
    expect(await journeyOf(owner.domain, owner)).toEqual({ ...expected, own: true });
  });

  it('tells the owner it is theirs, and ignores a cookie that is not a session', async () => {
    const owner = await createUser('owner', { domain: true });
    expect(await journeyOf(owner.domain, owner)).toEqual({
      steps: [{ id: 'meeting', type: 'meeting', status: 'pending' }],
      own: true
    });
    // Only a session signed with JWT_SECRET counts: not the owner's id, nor a JWT naming them
    // signed with another key
    const otherKey = new TextEncoder().encode('another-secret');
    const foreignJwt = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(owner.id).setExpirationTime('1h').sign(otherKey);
    const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: owner.id, exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.`;
    for (const cookie of ['auth=not-a-jwt', `auth=${owner.id}`, `auth=${foreignJwt}`, `auth=${unsigned}`]) {
      const forged = await call('GET', `/workflow/domains/${owner.domain}`, { cookie });
      expect({ cookie, status: forged.status, own: forged.json().own }).toEqual({ cookie, status: 200, own: undefined });
    }
  });

  it("ignores a forged cookie on a visitor's progress too", async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter');
    await setJourney(owner, note(), meeting());
    expect((await submit(owner.domain, 'note', { acknowledged: true }, recruiter)).status).toBe(200);
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['note:succeeded', 'meeting:pending']);

    const otherKey = new TextEncoder().encode('another-secret');
    const foreignJwt = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(recruiter.id).setExpirationTime('1h').sign(otherKey);
    for (const cookie of [`auth=${recruiter.id}`, `auth=${foreignJwt}`]) {
      const forged = await call('GET', `/workflow/domains/${owner.domain}`, { cookie });
      expect(statuses(forged.json())).toEqual(['note:pending', 'meeting:pending']);
      // Nor does it submit anything
      const posted = await call('POST', stepPath(owner.domain, 'note'), { body: { input: { acknowledged: true } }, cookie });
      expect(posted.status).toBe(401);
    }
  });

  it("follows the visitor's job: succeeded while it is theirs and open", async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), meeting());
    const jobId = await createJob(recruiter);
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);

    const meetingStep = { id: 'meeting', type: 'meeting', status: 'pending' };
    const sharedAt = expect.any(String);
    expect(await journeyOf(owner.domain, recruiter)).toEqual({
      steps: [
        {
          id: 'job',
          type: 'job',
          status: 'succeeded',
          view: { job: { _id: jobId, title: 'Staff Engineer', company: 'Acme', status: 'open', sharedAt } }
        },
        meetingStep
      ]
    });
    // Anyone else sees no progress: not the anonymous visitor, the owner or another recruiter
    const other = await createUser('other', { recruiter: true });
    for (const viewer of [undefined, owner, other]) {
      expect((await journeyOf(owner.domain, viewer)).steps).toEqual([{ id: 'job', type: 'job', status: 'pending' }, meetingStep]);
    }

    await JobPosting.updateOne({ _id: jobId }, { status: 'filled' });
    expect(await journeyOf(owner.domain, recruiter)).toEqual({
      steps: [
        {
          id: 'job',
          type: 'job',
          status: 'pending',
          view: { job: { _id: jobId, title: 'Staff Engineer', company: 'Acme', status: 'filled', sharedAt } }
        },
        meetingStep
      ]
    });

    await JobPosting.deleteOne({ _id: jobId });
    expect(await journeyOf(owner.domain, recruiter)).toEqual({
      steps: [{ id: 'job', type: 'job', status: 'pending' }, meetingStep]
    });
  });

  it("scores the visitor's job against the owner's perfect job, and stops the journey under the minimum", async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), jobMatch(70), meeting());
    // The posting of createJob: hybrid, 2 remote days, CDI, 50-60k a year
    await setPerfectJob(owner, {
      workMode: { importance: 5, modes: ['remote', 'hybrid'], minRemoteDays: 2 },
      contractTypes: { importance: 3, types: ['cdi'] },
      pay: { importance: 2, perYear: 80000 }
    });

    // The minimum is told to anyone; nothing else of the step's settings, nothing of the criteria
    const match = { id: 'job-match', type: 'job-match', status: 'pending', config: { minScore: 70 } };
    const meetingStep = { id: 'meeting', type: 'meeting', status: 'pending' };
    for (const viewer of [undefined, owner, recruiter]) {
      expect((await journeyOf(owner.domain, viewer)).steps).toEqual([{ id: 'job', type: 'job', status: 'pending' }, match, meetingStep]);
    }

    const jobId = await createJob(recruiter);
    const picked = await submit(owner.domain, 'job', { jobId }, recruiter);
    expect(picked.status).toBe(200);
    // Work mode and contract match (8 of 10); the pay asked is more than 10% over the top of the range
    const scored = { score: 80, minScore: 70, job: { _id: jobId, title: 'Staff Engineer' } };
    expect(picked.json().steps[1]).toEqual({ ...match, status: 'succeeded', view: scored });
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['job:succeeded', 'job-match:succeeded', 'meeting:pending']);
    await assertStepOpen(owner.id, recruiter.id, 'meeting');

    // Nobody else gets the score: not the anonymous visitor, the owner or another recruiter
    const other = await createUser('other', { recruiter: true });
    for (const viewer of [undefined, owner, other]) {
      expect((await journeyOf(owner.domain, viewer)).steps[1]).toEqual(match);
    }

    // The score is computed at each read: the owner asks for more, the same job does not pass
    await setJourney(owner, job(), jobMatch(90), meeting());
    const failed = await journeyOf(owner.domain, recruiter);
    expect(failed.steps[1]).toEqual({
      ...match,
      status: 'failed',
      config: { minScore: 90 },
      view: { ...scored, minScore: 90 }
    });
    await expect(assertStepOpen(owner.id, recruiter.id, 'meeting')).rejects.toBeInstanceOf(JourneyStepLockedError);

    // The version shared is scored, not the posting as it is now (written here directly: once
    // opened, the API refuses this edit, a recruiter duplicates the posting)...
    await JobPosting.updateOne({ _id: jobId }, { pay: { min: 80000, max: 90000, currency: 'EUR', period: 'year' } });
    const kept = await journeyOf(owner.domain, recruiter);
    expect(kept.steps[1]).toMatchObject({ status: 'failed', view: { score: 80 } });
    // ...until the recruiter shares it again: the step says it changed since
    expect(kept.steps[0].view.job.outdated).toBe(true);
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).json().steps[1]).toMatchObject({
      status: 'succeeded',
      view: { score: 100 }
    });

    // A range saved wider than 1.5 times its bottom before that cap is shared, and scored, as the
    // range brought down to it: 50-75 k€, the ask up to 10% over its top (8 of 10, and 0.3 of 2)
    for (const max of [200000, 75000]) {
      await JobPosting.updateOne({ _id: jobId }, { pay: { min: 50000, max, currency: 'EUR', period: 'year' } });
      expect((await submit(owner.domain, 'job', { jobId }, recruiter)).json().steps[1]).toMatchObject({
        status: 'failed',
        view: { score: 86 }
      });
    }
    const instance = await WorkflowInstance.findOne({ owner: owner.id, visitor: recruiter.id }).lean();
    expect(instance?.steps?.job.data.posting.pay).toEqual({ min: 50000, max: 75000, currency: 'EUR', period: 'year' });

    // A deal-breaker the job does not match at all: 0, whatever the rest
    await setPerfectJob(owner, {
      workMode: { importance: 5, modes: ['remote', 'hybrid'] },
      contractTypes: { importance: 1, dealBreaker: true, types: ['freelance'] }
    });
    expect((await journeyOf(owner.domain, recruiter)).steps[1]).toMatchObject({ status: 'failed', view: { score: 0 } });

    // A posting that is not open anymore: the job step is to do again, and the score of the
    // version shared still shows
    await JobPosting.updateOne({ _id: jobId }, { status: 'closed' });
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['job:pending', 'job-match:failed', 'meeting:pending']);
    // No posting, nothing to score
    await JobPosting.deleteOne({ _id: jobId });
    expect((await journeyOf(owner.domain, recruiter)).steps[1]).toEqual({ ...match, config: { minScore: 90 } });
  });

  it('passes any job while the owner rated no criterion, and shows the criteria only when the owner says so', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), jobMatch(100, true), meeting());
    const jobId = await createJob(recruiter);
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);
    // Nothing is asked: every job scores 100
    expect((await journeyOf(owner.domain, recruiter)).steps[1]).toMatchObject({
      status: 'succeeded',
      view: { score: 100, minScore: 100, criteria: [] }
    });

    await setPerfectJob(owner, {
      seniority: { importance: 4, levels: ['senior', 'lead'] },
      workMode: { importance: 5, modes: ['remote', 'hybrid'], minRemoteDays: 4 },
      contractTypes: { importance: 3, dealBreaker: true, types: ['freelance'] },
      // Under the bottom of the posting's range (50000): it matches, and no number of the posting is the ask
      pay: { importance: 2, perYear: 48000 }
    });
    const shown = (await journeyOf(owner.domain, recruiter)).steps[1];
    expect(shown.status).toBe('failed');
    // The name of each criterion and how the job does on it: never what is asked or its weight
    expect(shown.view).toEqual({
      score: 0,
      minScore: 100,
      job: { _id: jobId, title: 'Staff Engineer' },
      criteria: [
        { criterion: 'seniority', outcome: 'miss', notStated: true },
        { criterion: 'workMode', outcome: 'partial' },
        { criterion: 'contractTypes', outcome: 'miss', dealBreaker: true },
        { criterion: 'pay', outcome: 'match' }
      ]
    });
    expect(JSON.stringify(shown)).not.toMatch(/importance|48000|freelance|lead|levels|modes/);

    await setJourney(owner, job(), jobMatch(100, false), meeting());
    expect((await journeyOf(owner.domain, recruiter)).steps[1].view).toEqual({
      score: 0,
      minScore: 100,
      job: { _id: jobId, title: 'Staff Engineer' }
    });
  });

  it('fails closed on a job match whose stored minimum is not a score', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), jobMatch(0), meeting());
    await setPerfectJob(owner, { contractTypes: { importance: 3, types: ['freelance'] } });
    const jobId = await createJob(recruiter);
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);
    expect((await journeyOf(owner.domain, recruiter)).steps[1]).toMatchObject({ status: 'succeeded', view: { score: 0 } });

    // Written by hand (or by an older version): the highest minimum, not none
    await Workflow.updateOne({ user: owner.id }, { $set: { 'steps.1.config': { minScore: 'none' } } });
    expect((await journeyOf(owner.domain, recruiter)).steps[1]).toMatchObject({
      status: 'failed',
      config: { minScore: 100 },
      view: { score: 0, minScore: 100 }
    });
  });

  it('takes no submission on a job match', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), jobMatch(0), meeting());
    const jobId = await createJob(recruiter);
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);
    const answer = await submit(owner.domain, 'job-match', { score: 100 }, recruiter);
    expect({ status: answer.status, text: answer.text }).toEqual({ status: 409, text: 'Nothing can be submitted on this step' });
  });

  it('stops at a stored step whose type is gone, instead of skipping it', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, note(), meeting());
    expect((await submit(owner.domain, 'note', { acknowledged: true }, recruiter)).status).toBe(200);
    await openStepOfType(owner.id, recruiter.id, 'meeting', () => new Error('no meeting step'));

    // As a version that had a `quiz` step stored it: written to the collection, not through the API
    const stored = [note(), { id: 'quiz', type: 'quiz', config: { questions: 3 } }, meeting()];
    await Workflow.collection.updateOne({ user: new Types.ObjectId(owner.id) }, { $set: { steps: stored } });

    // The owner still has it (to remove it), and cannot save it again
    expect((await call('GET', '/workflow', { cookie: owner.cookie })).json()).toEqual({ steps: stored, saved: true });
    const saved = await call('PUT', '/workflow', { body: { steps: stored }, cookie: owner.cookie });
    expect(saved.status).toBe(422);
    expect(saved.json()).toMatchObject({ property: 'steps.1', message: 'This step is not available anymore: remove it.' });

    // Visitors see it, without its settings, and never get past it
    expect(await journeyOf(owner.domain, recruiter)).toEqual({
      steps: [
        { id: 'note', type: 'note', status: 'succeeded', config: note().config },
        { id: 'quiz', type: 'quiz', status: 'pending' },
        { id: 'meeting', type: 'meeting', status: 'pending' }
      ]
    });
    const submitted = await submit(owner.domain, 'quiz', { answers: [1, 2, 3] }, recruiter);
    expect(submitted.status).toBe(409);
    expect(submitted.text).toBe('Nothing can be submitted on this step');
    await expect(assertStepOpen(owner.id, recruiter.id, 'meeting')).rejects.toBeInstanceOf(JourneyStepLockedError);
    await expect(
      openStepOfType(owner.id, recruiter.id, 'meeting', () => new Error('no meeting step'))
    ).rejects.toBeInstanceOf(JourneyStepLockedError);
    // Even with something stored under its id
    await recordStepData(owner.id, recruiter.id, 'quiz', { passed: true });
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['note:succeeded', 'quiz:pending', 'meeting:pending']);

    // Removed by the owner: the journey goes on
    await setJourney(owner, note(), meeting());
    await assertStepOpen(owner.id, recruiter.id, 'meeting');
  });

  it('stops at a stored step that is not one (no id, no type), and answers for a journey without steps', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    // Written by hand, or by a version that stored steps without ids: never through PUT /workflow
    await Workflow.collection.insertOne({
      user: new Types.ObjectId(owner.id),
      steps: [{ type: 'note', config: note().config }, null, { id: 'a.b', type: 'note' }, { id: 'meeting', type: 'meeting' }]
    });

    // Each one blocks under an id of its own: none is shown as a step a visitor could complete
    expect(await journeyOf(owner.domain, recruiter)).toEqual({
      steps: [
        { id: 'invalid-0', type: '', status: 'pending' },
        { id: 'invalid-1', type: '', status: 'pending' },
        { id: 'invalid-2', type: '', status: 'pending' },
        { id: 'meeting', type: 'meeting', status: 'pending' }
      ]
    });
    expect((await submit(owner.domain, 'invalid-0', { acknowledged: true }, recruiter)).status).toBe(409);
    expect((await submit(owner.domain, 'undefined', { acknowledged: true }, recruiter)).status).toBe(409);
    await expect(assertStepOpen(owner.id, recruiter.id, 'meeting')).rejects.toBeInstanceOf(JourneyStepLockedError);
    // The owner can replace it
    await setJourney(owner, meeting());
    await assertStepOpen(owner.id, recruiter.id, 'meeting');

    await Workflow.collection.updateOne({ user: new Types.ObjectId(owner.id) }, { $unset: { steps: '' } });
    expect(await journeyOf(owner.domain, recruiter)).toEqual({ steps: [] });
    expect((await call('GET', '/workflow', { cookie: owner.cookie })).json()).toEqual({ steps: [], saved: true });
    await setJourney(owner, meeting());
  });
});

describe('submitting a step (POST /workflow/domains/:domainName/steps/:stepId)', () => {
  it('confirms a note, once the visitor says they read it', async () => {
    const owner = await createUser('owner', { domain: true });
    const visitor = await createUser('visitor');
    await setJourney(owner, note(), meeting());

    for (const input of [undefined, null, {}, { acknowledged: false }, { acknowledged: 'true' }, true, [true], 'yes']) {
      const refused = await submit(owner.domain, 'note', input, visitor);
      expect({ input, status: refused.status }).toEqual({ input, status: 422 });
    }
    expect((await submit(owner.domain, 'note', { acknowledged: 1 }, visitor)).json()).toEqual({
      type: 'validation',
      on: 'body',
      property: 'input.acknowledged',
      message: 'Confirm that you have read the note'
    });
    // A request without a JSON body
    expect((await call('POST', stepPath(owner.domain, 'note'), { cookie: visitor.cookie })).status).toBe(422);
    expect(await WorkflowInstance.countDocuments({ owner: owner.id })).toBe(0);

    const confirmed = await submit(owner.domain, 'note', { acknowledged: true, more: 'ignored' }, visitor);
    expect(confirmed.status).toBe(200);
    expect(confirmed.json()).toEqual({
      steps: [
        { id: 'note', type: 'note', status: 'succeeded', config: note().config },
        { id: 'meeting', type: 'meeting', status: 'pending' }
      ]
    });
    const instances = await WorkflowInstance.find({ owner: owner.id }).lean();
    expect(instances).toHaveLength(1);
    expect(String(instances[0].visitor)).toBe(visitor.id);
    expect(Object.keys(instances[0].steps ?? {})).toEqual(['note']);
    expect(instances[0].steps?.note.data).toEqual({ acknowledgedAt: expect.any(Date) });
    expect(instances[0].steps?.note.updatedAt).toBeInstanceOf(Date);
  });

  it('records the open job the recruiter picks, and the one picked after it', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), meeting());
    const first = await createJob(recruiter);
    const second = await createJob(recruiter, { title: 'Platform Lead', company: undefined });

    const picked = await submit(owner.domain, 'job', { jobId: first }, recruiter);
    expect(picked.status).toBe(200);
    expect(picked.json()).toEqual({
      steps: [
        {
          id: 'job',
          type: 'job',
          status: 'succeeded',
          view: {
            job: { _id: first, title: 'Staff Engineer', company: 'Acme', status: 'open', sharedAt: expect.any(String) }
          }
        },
        { id: 'meeting', type: 'meeting', status: 'pending' }
      ]
    });

    expect((await submit(owner.domain, 'job', { jobId: second }, recruiter)).json().steps[0].view).toEqual({
      job: { _id: second, title: 'Platform Lead', status: 'open', sharedAt: expect.any(String) }
    });
    const instances = await WorkflowInstance.find({ owner: owner.id }).lean();
    expect(instances).toHaveLength(1);
    expect(String(instances[0].visitor)).toBe(recruiter.id);
    // The version shared: the posting without its status, normalised (never its recruiter), and
    // the posting's date when it was shared
    const stored = await JobPosting.findById(second).lean();
    expect(instances[0].steps?.job.data).toEqual({
      job: second,
      selectedAt: expect.any(Date),
      version: stored?.updatedAt,
      posting: {
        title: 'Platform Lead',
        description: 'Build things.',
        location: { country: 'FR', city: 'Lyon', workMode: 'hybrid', remoteDaysPerWeek: 2 },
        contract: { type: 'cdi' },
        workingTime: { arrangement: 'weekly_hours', hoursPerWeek: 35 },
        pay: { min: 50000, max: 60000, currency: 'EUR', period: 'year' }
      }
    });
  });

  it('keeps the version shared: an edit since shows on the step, and reaches the journey once shared again', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), meeting());
    const jobId = await createJob(recruiter);
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);
    const view = async () => (await journeyOf(owner.domain, recruiter)).steps[0].view.job;
    const sharedAt = (await view()).sharedAt;
    expect(new Date(sharedAt).getTime()).not.toBeNaN();

    // A status change is not a change the step asks to share
    await JobPosting.updateOne({ _id: jobId }, { status: 'on_hold' });
    await JobPosting.updateOne({ _id: jobId }, { status: 'open' });
    expect(await view()).not.toHaveProperty('outdated');

    // Anything else the owner reads of it is, a field no criterion reads included (its benefits),
    // compared as it is now: back as it was shared, nothing is to share again
    await JobPosting.updateOne({ _id: jobId }, { benefits: ['Lunch'] });
    expect(await view()).toEqual({ _id: jobId, title: 'Staff Engineer', company: 'Acme', status: 'open', sharedAt, outdated: true });
    await JobPosting.updateOne({ _id: jobId }, { $unset: { benefits: '' } });
    expect(await view()).not.toHaveProperty('outdated');

    // Its description, or a field the job match reads (written here directly: once opened, the API
    // locks those): the title the owner reads, and the invitation names, stay the version's
    await JobPosting.updateOne({ _id: jobId }, { description: 'Build other things.' });
    expect(await view()).toEqual({ _id: jobId, title: 'Staff Engineer', company: 'Acme', status: 'open', sharedAt, outdated: true });
    await JobPosting.updateOne({ _id: jobId }, { description: 'Build things.', title: 'Principal Engineer', company: 'Other' });
    expect(await view()).toMatchObject({ title: 'Staff Engineer', company: 'Acme', outdated: true });
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['job:succeeded', 'meeting:pending']);
    const step = await openStepOfType(owner.id, recruiter.id, 'meeting', () => new ResourceNotFoundError('No such step'));
    expect(await step.invitationLines()).toEqual(['Job: Staff Engineer — Acme']);

    // Shared again: the new version, and nothing left to share
    const again = (await submit(owner.domain, 'job', { jobId }, recruiter)).json().steps[0].view.job;
    expect(again).toEqual({ _id: jobId, title: 'Principal Engineer', company: 'Other', status: 'open', sharedAt: expect.any(String) });
    expect(new Date(again.sharedAt).getTime()).toBeGreaterThanOrEqual(new Date(sharedAt).getTime());
    expect(await step.invitationLines()).toEqual(['Job: Staff Engineer — Acme']);
    expect(await (await openStepOfType(owner.id, recruiter.id, 'meeting', () => new ResourceNotFoundError('No such step'))).invitationLines()).toEqual([
      'Job: Principal Engineer — Other'
    ]);
  });

  it('holds nothing for a pick stored without a valid version: the recruiter shares the job again', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), jobMatch(0), meeting());
    const jobId = await createJob(recruiter);
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['job:succeeded', 'job-match:succeeded', 'meeting:pending']);
    const { posting } = (await WorkflowInstance.findOne({ owner: owner.id, visitor: recruiter.id }).lean())!.steps!.job.data;
    const noStep = () => new ResourceNotFoundError('No such step');

    const store = (data: unknown) =>
      WorkflowInstance.updateOne({ owner: owner.id, visitor: recruiter.id }, { $set: { 'steps.job': { data, updatedAt: new Date() } } });
    const stored = [
      // Stored before versions were kept
      { job: jobId, selectedAt: new Date() },
      // Not a posting this version would save
      { job: jobId, selectedAt: new Date(), version: new Date(), posting: { ...posting, title: 42 } },
      { job: jobId, selectedAt: new Date(), version: new Date(), posting: { ...posting, pay: { ...posting.pay, max: 1 } } },
      { job: jobId, selectedAt: new Date(), version: new Date(), posting: { title: 'Staff Engineer' } },
      { job: jobId, selectedAt: new Date(), version: new Date(), posting: 'Staff Engineer' },
      // Without the dates of a share
      { job: jobId, selectedAt: 'yesterday', version: new Date(), posting },
      { job: jobId, selectedAt: new Date(), posting }
    ];
    for (const data of stored) {
      await store(data);
      const shown = await journeyOf(owner.domain, recruiter);
      // Pending, the job still shown (to pick again), nothing scored, nothing in the invitation
      expect({ data, statuses: statuses(shown) }).toEqual({ data, statuses: ['job:pending', 'job-match:pending', 'meeting:pending'] });
      expect(shown.steps[0].view).toEqual({ job: { _id: jobId, title: 'Staff Engineer', company: 'Acme', status: 'open' } });
      expect(shown.steps[1]).not.toHaveProperty('view');
      await expect(openStepOfType(owner.id, recruiter.id, 'meeting', noStep)).rejects.toBeInstanceOf(JourneyStepLockedError);
    }

    // Shared again: it holds
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['job:succeeded', 'job-match:succeeded', 'meeting:pending']);
  });

  it('refuses to share a posting saved under rules it no longer passes (422), and stores nothing', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), meeting());
    // A start date this version refuses, stored directly
    const jobId = await createJob(recruiter, { contract: { type: 'cdi', startDate: '1999-01-01' } });
    const refused = await submit(owner.domain, 'job', { jobId }, recruiter);
    expect(refused.status).toBe(422);
    expect(refused.json()).toMatchObject({
      property: 'input.jobId',
      message:
        'This job description cannot be shared as it is: correct it in your recruiter space, or duplicate it if what needs correcting is locked, then pick the corrected one here'
    });
    expect(await WorkflowInstance.countDocuments({ owner: owner.id })).toBe(0);
  });

  it(`caps the jobs shared on a journey that scores them at ${JOB_SHARES_PER_DAY.limit} a day per owner and recruiter (429)`, async () => {
    const owner = await createUser('owner', { domain: true });
    const third = await createUser('third', { domain: true });
    const other = await createUser('other', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    const second = await createUser('second', { recruiter: true });
    await setJourney(owner, job(), jobMatch(0), meeting());
    await setJourney(third, job(), jobMatch(0), meeting());
    await setJourney(other, job(), meeting());
    const jobs = await Promise.all([1, 2, 3].map((n) => createJob(recruiter, { title: `Engineer ${n}` })));
    const stored = async () =>
      (await WorkflowInstance.findOne({ owner: owner.id, visitor: recruiter.id }).lean())?.steps?.job.data;

    // Another job than the one kept, the one shared before it included, is a new score: counted
    for (let n = 0; n < JOB_SHARES_PER_DAY.limit; n++) {
      expect((await submit(owner.domain, 'job', { jobId: jobs[n % jobs.length] }, recruiter)).status).toBe(200);
    }
    const last = jobs[(JOB_SHARES_PER_DAY.limit - 1) % jobs.length];
    const kept = await stored();
    expect(kept.job).toBe(last);
    // The job kept, picked again unchanged, is nothing new: not counted, kept as it was shared,
    // also once the day's shares are taken
    for (let n = 0; n <= JOB_SHARES_PER_DAY.limit; n++) {
      expect((await submit(owner.domain, 'job', { jobId: last }, recruiter)).status).toBe(200);
    }
    expect(await stored()).toEqual(kept);
    const refused = await submit(owner.domain, 'job', { jobId: jobs[2] }, recruiter);
    expect(refused.status).toBe(429);
    expect(refused.text).toBe('You can share at most 5 jobs a day on this page, where each one is scored: try again tomorrow');
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    // Nothing stored: the last share holds
    expect(await stored()).toEqual(kept);
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['job:succeeded', 'job-match:succeeded', 'meeting:pending']);

    // Per owner: the same recruiter shares on another journey that scores them
    expect((await submit(third.domain, 'job', { jobId: jobs[2] }, recruiter)).status).toBe(200);

    // And per recruiter: another recruiter has a count of their own, which a refusal before the
    // share (a job that is not open) does not take from
    const closed = await createJob(second, { status: 'closed' });
    for (let n = 0; n < JOB_SHARES_PER_DAY.limit; n++) {
      expect((await submit(owner.domain, 'job', { jobId: closed }, second)).status).toBe(409);
    }
    const opens = await Promise.all(
      Array.from({ length: JOB_SHARES_PER_DAY.limit }, (_, n) => createJob(second, { title: `Lead ${n}` }))
    );
    for (const jobId of opens) {
      expect((await submit(owner.domain, 'job', { jobId }, second)).status).toBe(200);
    }
    // A journey that scores nothing counts nothing
    for (let n = 0; n <= JOB_SHARES_PER_DAY.limit; n++) {
      expect((await submit(other.domain, 'job', { jobId: jobs[n % jobs.length] }, recruiter)).status).toBe(200);
    }
  });

  it('drops the versions of a posting its recruiter deletes, on every journey, and nothing else', async () => {
    const owner = await createUser('owner', { domain: true });
    const other = await createUser('other', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    const second = await createUser('second', { recruiter: true });
    await setJourney(owner, note(), job(), meeting());
    await setJourney(other, job(), meeting());
    const gone = await createJob(recruiter, { title: 'Gone Engineer' });
    const staying = await createJob(recruiter);
    const theirs = await createJob(second);
    expect((await submit(owner.domain, 'note', { acknowledged: true }, recruiter)).status).toBe(200);
    expect((await submit(owner.domain, 'job', { jobId: gone }, recruiter)).status).toBe(200);
    expect((await submit(other.domain, 'job', { jobId: gone }, recruiter)).status).toBe(200);
    expect((await submit(owner.domain, 'note', { acknowledged: true }, second)).status).toBe(200);
    expect((await submit(owner.domain, 'job', { jobId: theirs }, second)).status).toBe(200);
    const progress = async (journeyOwner: TestUser, visitor: TestUser) =>
      (await WorkflowInstance.findOne({ owner: journeyOwner.id, visitor: visitor.id }).lean())?.steps ?? {};
    const secondBefore = await progress(owner, second);

    expect((await call('DELETE', `/jobs/${gone}`, { cookie: recruiter.cookie })).status).toBe(200);
    // On both journeys the job step's version is gone (the step is to do again), the note's
    // confirmation stays, and nothing of another recruiter changes
    expect(Object.keys(await progress(owner, recruiter))).toEqual(['note']);
    expect(await progress(other, recruiter)).toEqual({});
    expect(JSON.stringify(await WorkflowInstance.find({ visitor: recruiter.id }).lean())).not.toContain('Gone Engineer');
    expect(await progress(owner, second)).toEqual(secondBefore);
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['note:succeeded', 'job:pending', 'meeting:pending']);
    expect((await journeyOf(other.domain, recruiter)).steps[0]).toEqual({ id: 'job', type: 'job', status: 'pending' });

    // Another posting of theirs, shared since, stays when one they did not share is deleted
    expect((await submit(other.domain, 'job', { jobId: staying }, recruiter)).status).toBe(200);
    const unshared = await createJob(recruiter, { title: 'Never shared' });
    expect((await call('DELETE', `/jobs/${unshared}`, { cookie: recruiter.cookie })).status).toBe(200);
    expect((await progress(other, recruiter)).job?.data.job).toBe(staying);
  });

  it("refuses an account without a recruiter space, another recruiter's job, a job that is not open and what is not a job id", async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    const candidate = await createUser('candidate', { domain: true });
    const other = await createUser('other', { recruiter: true });
    await setJourney(owner, job(), meeting());

    const noSpace = await submit(owner.domain, 'job', { jobId: await createJob(recruiter) }, candidate);
    expect(noSpace.status).toBe(403);
    expect(noSpace.text).toBe('Create your recruiter space first');

    const notTheirs = await submit(owner.domain, 'job', { jobId: await createJob(other) }, recruiter);
    expect(notTheirs.status).toBe(404);
    expect(notTheirs.text).toBe('Job posting not found');
    expect((await submit(owner.domain, 'job', { jobId: new Types.ObjectId().toString() }, recruiter)).status).toBe(404);

    for (const status of ['draft', 'on_hold', 'filled', 'closed']) {
      const answer = await submit(owner.domain, 'job', { jobId: await createJob(recruiter, { status }) }, recruiter);
      expect({ status, answer: answer.status, text: answer.text }).toEqual({
        status,
        answer: 409,
        text: 'Only an open job description can be picked'
      });
    }

    const open = await createJob(recruiter);
    for (const input of [undefined, {}, { jobId: 'nope' }, { jobId: { $ne: null } }, { jobId: [open] }, open, { job: open }]) {
      const answer = await submit(owner.domain, 'job', input, recruiter);
      expect({ input, status: answer.status, property: answer.json().property }).toEqual({
        input,
        status: 422,
        property: 'input.jobId'
      });
    }
    expect(await WorkflowInstance.countDocuments({ owner: owner.id })).toBe(0);
  });

  it('refuses the pick of a recruiter without the terms in force (422 on consent), until accepted again', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), meeting());
    const jobId = await createJob(recruiter);
    // Accepted before the terms in force changed
    await User.updateOne({ _id: recruiter.id }, { $set: { 'legalAcceptances.0.version': '2025-01-01' } });

    const refused = await submit(owner.domain, 'job', { jobId }, recruiter);
    expect(refused.status).toBe(422);
    expect(refused.json()).toMatchObject({ property: 'consent' });
    expect(await WorkflowInstance.countDocuments({ owner: owner.id })).toBe(0);

    expect((await call('PUT', '/me/consent', { body: { ...CONSENT, source: 'recruiter' }, cookie: recruiter.cookie })).status).toBe(200);
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).json().steps[0].status).toBe('succeeded');
  });

  it('holds a pick only while its recruiter has the terms in force: after a change, the meeting locks until accepted again', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), meeting());
    const jobId = await createJob(recruiter);
    const noStep = () => new ResourceNotFoundError('No such step');
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);
    expect((await openStepOfType(owner.id, recruiter.id, 'meeting', noStep)).stepId).toBe('meeting');

    // The terms changed since the pick: the recruiter's latest acceptance is of an older version
    await User.updateOne({ _id: recruiter.id }, { $set: { 'legalAcceptances.0.version': '2025-01-01' } });
    const stale = await journeyOf(owner.domain, recruiter);
    expect(statuses(stale)).toEqual(['job:pending', 'meeting:pending']);
    // The pick is kept and shown: accepting the terms again is all it takes
    expect(stale.steps[0].view).toEqual({
      job: { _id: jobId, title: 'Staff Engineer', company: 'Acme', status: 'open', sharedAt: expect.any(String) }
    });
    // What POST /appointments/book asks (403)
    await expect(openStepOfType(owner.id, recruiter.id, 'meeting', noStep)).rejects.toBeInstanceOf(JourneyStepLockedError);

    expect((await call('PUT', '/me/consent', { body: { ...CONSENT, source: 'recruiter' }, cookie: recruiter.cookie })).status).toBe(200);
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['job:succeeded', 'meeting:pending']);
    expect((await openStepOfType(owner.id, recruiter.id, 'meeting', noStep)).stepId).toBe('meeting');
  });

  it('scores nothing for a recruiter without the terms in force, until accepted again', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), jobMatch(0, true), meeting());
    await setPerfectJob(owner, { contractTypes: { importance: 3, types: ['cdi'] } });
    const jobId = await createJob(recruiter);
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);
    expect((await journeyOf(owner.domain, recruiter)).steps[1]).toMatchObject({ status: 'succeeded', view: { score: 100 } });

    // The terms changed since the pick: no score, no criteria, nothing derived from the perfect job
    await User.updateOne({ _id: recruiter.id }, { $set: { 'legalAcceptances.0.version': '2025-01-01' } });
    const stale = await journeyOf(owner.domain, recruiter);
    expect(statuses(stale)).toEqual(['job:pending', 'job-match:pending', 'meeting:pending']);
    expect(stale.steps[1]).toEqual({ id: 'job-match', type: 'job-match', status: 'pending', config: { minScore: 0 } });

    expect((await call('PUT', '/me/consent', { body: { ...CONSENT, source: 'recruiter' }, cookie: recruiter.cookie })).status).toBe(200);
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['job:succeeded', 'job-match:succeeded', 'meeting:pending']);
  });

  it('needs a session, a portfolio, a step of the journey, and a step that takes something', async () => {
    const owner = await createUser('owner', { domain: true });
    const visitor = await createUser('visitor');
    await setJourney(owner, note(), meeting());

    const anonymous = await submit(owner.domain, 'note', { acknowledged: true });
    expect(anonymous.status).toBe(401);

    const unknownPortfolio = await submit(t.id('nope'), 'note', { acknowledged: true }, visitor);
    expect(unknownPortfolio.status).toBe(404);
    expect(unknownPortfolio.text).toBe('Domain not found');

    // A step the journey does not have (anymore): the page is out of date
    const unknownStep = await submit(owner.domain, 'note-2', { acknowledged: true }, visitor);
    expect(unknownStep.status).toBe(409);
    expect(unknownStep.text).toBe('This hiring journey changed: reload the page');
    // `constructor` is an id like any other, not a step every journey has
    expect((await submit(owner.domain, 'constructor', { acknowledged: true }, visitor)).status).toBe(409);

    // What is not a step id never reaches the journey
    for (const stepId of ['__proto__', 'a.b', '$set', 'Note', 'x'.repeat(41)]) {
      const answer = await submit(owner.domain, encodeURIComponent(stepId), { acknowledged: true }, visitor);
      expect({ stepId, status: answer.status }).toEqual({ stepId, status: 422 });
    }
    expect(await WorkflowInstance.countDocuments({ owner: owner.id })).toBe(0);

    // A meeting is booked through the booking routes, never said to be: what is submitted on its
    // step is a proposal (tests/roleProposals.test.ts)
    expect((await submit(owner.domain, 'note', { acknowledged: true }, visitor)).status).toBe(200);
    const meetingSubmitted = await submit(owner.domain, 'meeting', { bookedAt: new Date() }, visitor);
    expect(meetingSubmitted.status).toBe(422);
    expect(meetingSubmitted.json()).toMatchObject({ property: 'input.name' });
    expect(statuses(await journeyOf(owner.domain, visitor))).toEqual(['note:succeeded', 'meeting:pending']);
  });

  it('refuses the owner on their own journey', async () => {
    const owner = await createUser('owner', { domain: true, recruiter: true });
    await setJourney(owner, note(), job(), meeting());
    for (const [stepId, input] of [
      ['note', { acknowledged: true }],
      ['job', { jobId: await createJob(owner) }],
      ['meeting', {}],
      ['gone', {}]
    ] as const) {
      const own = await submit(owner.domain, stepId, input, owner);
      expect({ stepId, status: own.status, text: own.text }).toEqual({
        stepId,
        status: 403,
        text: 'You cannot go through your own hiring journey'
      });
    }
    expect(await WorkflowInstance.countDocuments({ owner: owner.id })).toBe(0);
  });

  it('refuses a step while a step before it did not succeed', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, note('why'), job(), note('terms'), meeting());
    const jobId = await createJob(recruiter);

    const locked = async (stepId: string, input: unknown) => {
      const answer = await submit(owner.domain, stepId, input, recruiter);
      expect({ stepId, status: answer.status, text: answer.text }).toEqual({
        stepId,
        status: 403,
        text: 'Complete the earlier steps of the hiring journey first'
      });
    };
    await locked('job', { jobId });
    await locked('terms', { acknowledged: true });
    // Locked before the step looks at what is submitted
    await locked('job', { jobId: 'nope' });
    await locked('meeting', {});
    expect(await WorkflowInstance.countDocuments({ owner: owner.id })).toBe(0);

    expect((await submit(owner.domain, 'why', { acknowledged: true }, recruiter)).status).toBe(200);
    await locked('terms', { acknowledged: true });
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);
    const done = await submit(owner.domain, 'terms', { acknowledged: true }, recruiter);
    expect(statuses(done.json())).toEqual(['why:succeeded', 'job:succeeded', 'terms:succeeded', 'meeting:pending']);

    // The job is closed since: the steps after it are locked again, what was done on them is kept
    await JobPosting.updateOne({ _id: jobId }, { status: 'closed' });
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual([
      'why:succeeded',
      'job:pending',
      'terms:succeeded',
      'meeting:pending'
    ]);
    await locked('terms', { acknowledged: true });
    await expect(assertStepOpen(owner.id, recruiter.id, 'meeting')).rejects.toBeInstanceOf(JourneyStepLockedError);
  });

  it("keeps a visitor's progress when the steps are reordered", async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, note('why'), job(), note('terms'), meeting());
    const jobId = await createJob(recruiter);
    expect((await submit(owner.domain, 'why', { acknowledged: true }, recruiter)).status).toBe(200);
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);

    // Reordered, and a note reworded: the same ids
    await setJourney(owner, note('terms', 'Conditions', 'Reworded.'), job(), note('why'), meeting());
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual([
      'terms:pending',
      'job:succeeded',
      'why:succeeded',
      'meeting:pending'
    ]);
    // Done already, but behind a step that is not
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(403);
    await expect(assertStepOpen(owner.id, recruiter.id, 'meeting')).rejects.toBeInstanceOf(JourneyStepLockedError);

    expect((await submit(owner.domain, 'terms', { acknowledged: true }, recruiter)).status).toBe(200);
    await assertStepOpen(owner.id, recruiter.id, 'meeting');
  });

  it("drops a visitor's progress on a step the owner removes", async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    const bystander = await createUser('bystander', { domain: true });
    await setJourney(owner, note('why'), note('terms'), meeting());
    await setJourney(bystander, note('why'), meeting());
    for (const [domain, stepId] of [[owner.domain, 'why'], [owner.domain, 'terms'], [bystander.domain, 'why']] as const) {
      expect((await submit(domain, stepId, { acknowledged: true }, recruiter)).status).toBe(200);
    }

    // `why` removed; a step added later takes its id (as the editor names new steps)
    await setJourney(owner, note('terms'), meeting());
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['terms:succeeded', 'meeting:pending']);
    await setJourney(owner, note('why', 'Something else', 'Not read yet.'), note('terms'), meeting());
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['why:pending', 'terms:succeeded', 'meeting:pending']);
    const instance = await WorkflowInstance.findOne({ owner: owner.id, visitor: recruiter.id }).lean();
    expect(Object.keys(instance?.steps ?? {})).toEqual(['terms']);
    // Another owner's journey is untouched
    expect(statuses(await journeyOf(bystander.domain, recruiter))).toEqual(['why:succeeded', 'meeting:pending']);

    // The same id for another type: what the note stored means nothing to the job step
    await setJourney(owner, { id: 'terms', type: 'job', config: {} }, meeting());
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['terms:pending', 'meeting:pending']);
    const after = await WorkflowInstance.findOne({ owner: owner.id, visitor: recruiter.id }).lean();
    expect(Object.keys(after?.steps ?? {})).toEqual([]);
  });

  it('starts a step from nothing even when progress was left under its id', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, note('terms'), meeting());
    expect((await submit(owner.domain, 'terms', { acknowledged: true }, recruiter)).status).toBe(200);

    // What a submit that raced the removal of `why` leaves behind (or a save whose clean-up
    // failed): progress under an id the journey does not have
    await WorkflowInstance.collection.updateOne(
      { owner: new Types.ObjectId(owner.id), visitor: new Types.ObjectId(recruiter.id) },
      { $set: { 'steps.why': { data: { acknowledgedAt: new Date() }, updatedAt: new Date() } } }
    );

    await setJourney(owner, note('why', 'New', 'Not read yet.'), note('terms'), meeting());
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['why:pending', 'terms:succeeded', 'meeting:pending']);
    await expect(assertStepOpen(owner.id, recruiter.id, 'meeting')).rejects.toBeInstanceOf(JourneyStepLockedError);
  });
});

describe('the engine behind the routes of a step (services/workflows.ts)', () => {
  const noStep = () => new ResourceNotFoundError('No such step');

  it('opens the step to anyone when it comes first, and to the owner wherever it is', async () => {
    const owner = await createUser('owner', { domain: true });
    const visitor = await createUser('visitor');

    // The default journey
    for (const caller of [undefined, visitor.id, owner.id, 'not-an-id']) {
      await assertStepOpen(owner.id, caller, 'meeting');
      expect((await openStepOfType(owner.id, caller, 'meeting', noStep)).stepId).toBe('meeting');
    }

    await setJourney(owner, note(), meeting());
    await assertStepOpen(owner.id, undefined, 'note');
    await assertStepOpen(owner.id, owner.id, 'meeting');
    expect(await (await openStepOfType(owner.id, owner.id, 'meeting', noStep)).invitationLines('https://web.example')).toEqual([]);
    await expect(assertStepOpen(owner.id, undefined, 'meeting')).rejects.toBeInstanceOf(MissingAuthCookieError);
    await expect(assertStepOpen(owner.id, 'not-an-id', 'meeting')).rejects.toBeInstanceOf(MissingAuthCookieError);
    await expect(assertStepOpen(owner.id, visitor.id, 'meeting')).rejects.toBeInstanceOf(JourneyStepLockedError);
    await expect(openStepOfType(owner.id, undefined, 'meeting', noStep)).rejects.toBeInstanceOf(MissingAuthCookieError);
    await expect(openStepOfType(owner.id, visitor.id, 'meeting', noStep)).rejects.toBeInstanceOf(JourneyStepLockedError);

    // A step the journey does not have
    await expect(assertStepOpen(owner.id, visitor.id, 'job')).rejects.toBeInstanceOf(ConflictError);
    await expect(openStepOfType(owner.id, visitor.id, 'job', noStep)).rejects.toBeInstanceOf(ResourceNotFoundError);
    await expect(openStepOfType(owner.id, owner.id, 'constructor', noStep)).rejects.toBeInstanceOf(ResourceNotFoundError);
  });

  it('describes for the invitation what the visitor did on the steps before, in order', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, note('why'), job(), note('terms'), meeting());
    const jobId = await createJob(recruiter, { company: undefined });
    expect((await submit(owner.domain, 'why', { acknowledged: true }, recruiter)).status).toBe(200);
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);
    expect((await submit(owner.domain, 'terms', { acknowledged: true }, recruiter)).status).toBe(200);

    const step = await openStepOfType(owner.id, recruiter.id, 'meeting', noStep);
    expect(step.stepId).toBe('meeting');
    // Notes say nothing; the job says what the meeting is about, and links its private page
    // (the web client's /opportunities/:id, tests/opportunities.test.ts)
    expect(await step.invitationLines()).toEqual(['Job: Staff Engineer']);
    expect(await step.invitationLines('https://web.example')).toEqual([
      'Job: Staff Engineer',
      `https://web.example/opportunities/${jobId}`
    ]);
  });

  it('says the score of the job in the invitation', async () => {
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), jobMatch(50), meeting());
    await setPerfectJob(owner, {
      contractTypes: { importance: 3, types: ['cdi'] },
      workMode: { importance: 1, modes: ['remote'] }
    });
    const jobId = await createJob(recruiter, { company: undefined });
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);
    const step = await openStepOfType(owner.id, recruiter.id, 'meeting', noStep);
    expect(await step.invitationLines()).toEqual(['Job: Staff Engineer', 'Job match: 75/100']);
  });

  it('picks the first open step when a journey has several of the type', async () => {
    const owner = await createUser('owner', { domain: true });
    const visitor = await createUser('visitor');
    // Not a journey the API saves today (a meeting can be used once): written to the collection
    const stored = [meeting('first-call'), note(), meeting('second-call')];
    await Workflow.collection.insertOne({ user: new Types.ObjectId(owner.id), steps: stored });

    expect((await openStepOfType(owner.id, undefined, 'meeting', noStep)).stepId).toBe('first-call');
    expect((await openStepOfType(owner.id, visitor.id, 'meeting', noStep)).stepId).toBe('first-call');

    await Workflow.collection.updateOne(
      { user: new Types.ObjectId(owner.id) },
      { $set: { steps: [note(), meeting('first-call'), meeting('second-call')] } }
    );
    await expect(openStepOfType(owner.id, visitor.id, 'meeting', noStep)).rejects.toBeInstanceOf(JourneyStepLockedError);
    expect((await submit(owner.domain, 'note', { acknowledged: true }, visitor)).status).toBe(200);
    expect((await openStepOfType(owner.id, visitor.id, 'meeting', noStep)).stepId).toBe('first-call');
    // Booked: the first is done, and still the one a new booking goes to
    await recordStepData(owner.id, visitor.id, 'first-call', { bookedAt: new Date() });
    expect(statuses(await journeyOf(owner.domain, visitor))).toEqual([
      'note:succeeded',
      'first-call:succeeded',
      'second-call:pending'
    ]);
    expect((await openStepOfType(owner.id, visitor.id, 'meeting', noStep)).stepId).toBe('first-call');
  });

  it('records what a step stored only for a visitor already in the journey', async () => {
    const owner = await createUser('owner', { domain: true });
    const visitor = await createUser('visitor');
    await setJourney(owner, note(), meeting());

    // No trace of who books on an open page, nor of the owner
    for (const caller of [undefined, owner.id, visitor.id, 'not-an-id']) {
      await recordStepData(owner.id, caller, 'meeting', { bookedAt: new Date() });
    }
    expect(await WorkflowInstance.countDocuments({ owner: owner.id })).toBe(0);

    expect((await submit(owner.domain, 'note', { acknowledged: true }, visitor)).status).toBe(200);
    await recordStepData(owner.id, visitor.id, 'meeting', { bookedAt: new Date() });
    expect(statuses(await journeyOf(owner.domain, visitor))).toEqual(['note:succeeded', 'meeting:succeeded']);
    // What is not a step id is never made a field path
    for (const stepId of ['a.b', '$set', '__proto__', 'note.data']) {
      await expect(recordStepData(owner.id, visitor.id, stepId, {})).rejects.toThrow('Not a step id');
    }
    const instance = await WorkflowInstance.findOne({ owner: owner.id, visitor: visitor.id }).lean();
    expect(Object.keys(instance?.steps ?? {}).sort()).toEqual(['meeting', 'note']);
  });
});

describe('a mutual interest of matching (Path 2) in the journey', () => {
  const noStep = () => new ResourceNotFoundError('No such step');

  /**
   * The owner and the recruiter both interested in `jobId` (matching), as services/matches.ts
   * stores it: what the owner said yes to, their score of it then (88) and their minimum then (70),
   * the portfolio revealed; `fields` changes it (an end, no reveal)
   */
  const storeMutualInterest = async (owner: TestUser, recruiter: TestUser, jobId: string, fields: Record<string, unknown> = {}) => {
    const posting = (await JobPosting.findById(jobId).lean<StoredJobPosting>())!;
    const at = new Date(Date.now() - 60_000);
    const match = await Match.create({
      job: jobId,
      recruiter: recruiter.id,
      candidate: owner.id,
      candidateDecision: { value: 'interested', at },
      recruiterDecision: { value: 'interested', at },
      matchedAt: at,
      revealedAt: at,
      snapshot: {
        posting: toJobSnapshot(posting),
        version: posting.updatedAt,
        score: 88,
        minScore: 70,
        criteria: [
          { criterion: 'contractTypes', outcome: 'match' },
          { criterion: 'workMode', outcome: 'partial' }
        ]
      },
      ...fields
    });
    return { id: String(match._id), at };
  };

  it("leads its recruiter into the owner's journey: the job step holds its job, the job match is frozen, the note is theirs to confirm", async () => {
    env.matchingEnabled = true;
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    // A minimum the score then would not meet now: frozen, it holds
    await setJourney(owner, note(), job(), jobMatch(90, true), meeting());
    await setPerfectJob(owner, { contractTypes: { importance: 3, types: ['cdd'] } });
    const jobId = await createJob(recruiter);
    const another = await createJob(recruiter, { title: 'Another job' });
    const { id, at } = await storeMutualInterest(owner, recruiter, jobId);

    // Nothing stored in the journey yet: held from the mutual interest itself
    const shown = await journeyOf(owner.domain, recruiter);
    expect(shown.match).toEqual({ _id: id, job: { _id: jobId, title: 'Staff Engineer', company: 'Acme' }, matchedAt: at.toISOString() });
    expect(statuses(shown)).toEqual(['note:pending', 'job:succeeded', 'job-match:succeeded', 'meeting:pending']);
    expect(shown.steps[1].view).toEqual({
      job: { _id: jobId, title: 'Staff Engineer', company: 'Acme', status: 'open', sharedAt: at.toISOString() },
      matched: true
    });
    expect(shown.steps[2].view).toEqual({
      score: 88,
      minScore: 70,
      job: { _id: jobId, title: 'Staff Engineer' },
      criteria: [
        { criterion: 'contractTypes', outcome: 'match' },
        { criterion: 'workMode', outcome: 'partial' }
      ],
      matched: true,
      frozenAt: at.toISOString()
    });
    // The meeting once the note is confirmed
    await expect(assertStepOpen(owner.id, recruiter.id, 'meeting')).rejects.toBeInstanceOf(JourneyStepLockedError);
    expect((await submit(owner.domain, 'note', { acknowledged: true }, recruiter)).status).toBe(200);
    // No other job while it lasts
    const refused = await submit(owner.domain, 'job', { jobId: another }, recruiter);
    expect(refused.status).toBe(409);
    expect(refused.text).toBe(JOB_OF_MUTUAL_INTEREST);
    // The invitation says how they met
    const step = await openStepOfType(owner.id, recruiter.id, 'meeting', noStep);
    expect(await step.invitationLines('https://web.example')).toEqual([
      'Job: Staff Engineer — Acme',
      'Mutual interest on Portfolio',
      `https://web.example/opportunities/${jobId}`,
      'Job match: 88/100'
    ]);
    // In the language of the request that books (services/locale.ts keeps it across its awaits)
    const french = await runWithLocale('fr', () => step.invitationLines());
    expect(french.map((line) => line.replace(/\s/g, ' '))).toEqual([
      'Offre : Staff Engineer — Acme',
      'Intérêt réciproque sur Portfolio',
      'Correspondance avec le poste idéal : 88/100'
    ]);
    // Another visitor, someone signed out and the owner read nothing of it
    const someone = await createUser('someone', { recruiter: true });
    for (const visitor of [someone, undefined, owner]) {
      const theirs = await journeyOf(owner.domain, visitor);
      expect(theirs).not.toHaveProperty('match');
      expect(theirs.steps[1]).not.toHaveProperty('view');
    }
  });

  it('records the hand-off in the visitor progress, which a mutual interest that no longer leads there holds nothing with', async () => {
    env.matchingEnabled = true;
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), jobMatch(70), meeting());
    const jobId = await createJob(recruiter);
    const { id, at } = await storeMutualInterest(owner, recruiter, jobId);

    await handOffToJourney((await activeMutualInterest(owner.id, recruiter.id))!);
    const progress = (await WorkflowInstance.findOne({ owner: owner.id, visitor: recruiter.id }).lean())!.steps!;
    expect(progress.job.data).toMatchObject({ job: jobId, selectedAt: at, match: id, posting: { title: 'Staff Engineer' } });
    expect(progress['job-match'].data).toEqual({ via: 'mutual_match', match: id, job: jobId, frozenAt: at });
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['job:succeeded', 'job-match:succeeded', 'meeting:pending']);

    // Ended (left here as an end interrupted midway would leave it: services/matches.ts and
    // services/jobMatching.ts remove it): what it stored holds nothing
    await Match.updateOne({ _id: id }, { $set: { endedAt: new Date(), endReason: 'job_closed' } });
    const ended = await journeyOf(owner.domain, recruiter);
    expect(statuses(ended)).toEqual(['job:pending', 'job-match:pending', 'meeting:pending']);
    expect(ended).not.toHaveProperty('match');
    expect(ended.steps[0]).not.toHaveProperty('view');
    // Not revealed (terms of introduction that came first): it leads nowhere yet
    await Match.updateOne({ _id: id }, { $unset: { endedAt: 1, endReason: 1, revealedAt: 1 } });
    expect(statuses(await journeyOf(owner.domain, recruiter))).toEqual(['job:pending', 'job-match:pending', 'meeting:pending']);
    // While MATCHING is off, none is read
    await Match.updateOne({ _id: id }, { $set: { revealedAt: at } });
    env.matchingEnabled = false;
    const off = await journeyOf(owner.domain, recruiter);
    expect(off).not.toHaveProperty('match');
    expect(statuses(off)).toEqual(['job:pending', 'job-match:pending', 'meeting:pending']);
    // The recruiter shares a job as anyone does: their own pick replaces what the mutual interest
    // stored, scored now (the owner rated nothing: every job scores 100)
    expect((await submit(owner.domain, 'job', { jobId }, recruiter)).status).toBe(200);
    const shared = await journeyOf(owner.domain, recruiter);
    expect(statuses(shared)).toEqual(['job:succeeded', 'job-match:succeeded', 'meeting:pending']);
    expect(shared.steps[1].view).toMatchObject({ score: 100 });
    expect(shared.steps[1].view).not.toHaveProperty('matched');
    const picked = (await WorkflowInstance.findOne({ owner: owner.id, visitor: recruiter.id }).lean())!.steps!;
    expect(picked.job.data).not.toHaveProperty('match');
  });

  it('names its job in the invitation on a journey without a job step, and records the meeting booked there', async () => {
    env.matchingEnabled = true;
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    // The owner took the job step out since the mutual interest was made
    await setJourney(owner, note(), meeting());
    const jobId = await createJob(recruiter);
    const { id } = await storeMutualInterest(owner, recruiter, jobId);

    await handOffToJourney((await activeMutualInterest(owner.id, recruiter.id))!);
    // Their progress alone: nothing to fill, but the meeting they book is recorded there
    const instance = await WorkflowInstance.findOne({ owner: owner.id, visitor: recruiter.id }).lean();
    expect(instance).not.toBeNull();
    expect(Object.keys(instance!.steps ?? {})).toEqual([]);
    const shown = await journeyOf(owner.domain, recruiter);
    expect(shown.match).toMatchObject({ _id: id, job: { _id: jobId } });
    expect(statuses(shown)).toEqual(['note:pending', 'meeting:pending']);
    expect((await submit(owner.domain, 'note', { acknowledged: true }, recruiter)).status).toBe(200);
    const step = await openStepOfType(owner.id, recruiter.id, 'meeting', noStep);
    expect(await step.invitationLines('https://web.example')).toEqual([
      'Job: Staff Engineer — Acme',
      'Mutual interest on Portfolio',
      `https://web.example/opportunities/${jobId}`
    ]);
    await recordStepData(owner.id, recruiter.id, step.stepId, { bookedAt: new Date() });
    const booked = (await WorkflowInstance.findOne({ owner: owner.id, visitor: recruiter.id }).lean())!.steps!;
    expect(booked.meeting.data).toEqual({ bookedAt: expect.any(Date) });
    // Ended, the invitation names nothing of it
    await Match.updateOne({ _id: id }, { $set: { endedAt: new Date(), endReason: 'candidate' } });
    expect(await (await openStepOfType(owner.id, recruiter.id, 'meeting', noStep)).invitationLines()).toEqual([]);
  });

  it('holds the job of the latest mutual interest when the owner and the recruiter have two', async () => {
    env.matchingEnabled = true;
    const owner = await createUser('owner', { domain: true });
    const recruiter = await createUser('recruiter', { recruiter: true });
    await setJourney(owner, job(), jobMatch(70), meeting());
    const first = await createJob(recruiter, { title: 'First job' });
    const second = await createJob(recruiter, { title: 'Second job' });
    await storeMutualInterest(owner, recruiter, first, { matchedAt: new Date(Date.now() - 120_000) });
    const latest = await storeMutualInterest(owner, recruiter, second);

    const shown = await journeyOf(owner.domain, recruiter);
    expect(shown.match._id).toBe(latest.id);
    expect(shown.steps[0].view.job.title).toBe('Second job');
    // Ended, the one before it leads there again
    await Match.updateOne({ _id: latest.id }, { $set: { endedAt: new Date(), endReason: 'recruiter' } });
    expect((await journeyOf(owner.domain, recruiter)).steps[0].view.job.title).toBe('First job');
  });
});
