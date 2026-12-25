import { parseRoleProposal } from 'portfolio-common';
import { ConflictError, FieldValidationError } from '../../errors';
import { userAcceptedCurrentTerms } from '../legal';
import { sendRoleProposal } from '../roleProposals';
import type { ProposedJob } from '../roleProposals';
import { matchOfShare, pickedJobId, pickedSnapshot, storedShare } from './job';
import { m } from './steps.messages';
import type { ServerStep, StepContext } from './types';
import { JOURNEY_CHANGED, inputFields, storedDate } from './types';

// Meeting step: the visitor books a slot in the owner's calendar, or sends the
// owner their proposal without one. The booking is not submitted here: the
// booking routes (plugins/appointments.ts) check that the step is open, and
// record the booking on it (bookingFields) once Google took it. What is
// submitted is the proposal (services/roleProposals.ts): the visitor's name
// and a few words, with the version of the job they shared on the journey and
// its score. So the owner's calendar never stands between a recruiter and
// them: it may not be open, no time may suit, or the recruiter may not want to
// pick one yet. Until one or the other, the owner sees nothing of who went
// through their steps.
//
// Either counts for the job it was about: a recruiter who picks another job
// afterwards has not given that one to the owner yet, and the step is to do
// again; back on the first one, it is done. A newer version of the same job
// needs nothing more: the owner reads the one the journey holds
// (services/jobAccess.ts). Changing the journey keeps both.

/** What reached the owner about a job: a time booked, a proposal sent, or both */
interface ReachedOwner {
  /** The posting's id; null on a journey that asked for none */
  job: string | null;
  /** The last booking about it */
  bookedAt?: Date;
  /** When the proposal about it was last sent */
  sentAt?: Date;
}

export interface MeetingStepData {
  /** A booking recorded before what it was about was kept: it counts whatever the job */
  bookedAt?: Date;
  /**
   * What reached the owner, once per job, the latest last. Kept here, not read from the proposals
   * the owner has: one they remove stays sent, its sender is not told (removeRoleProposal). Under a
   * name of its own, never `job` at the top: what a job step stores is told by it (pickedJobId)
   */
  reached?: ReachedOwner[];
}

/** Jobs remembered on the step, the latest: far more than a recruiter brings one owner */
const REACHED_KEPT = 50;

/** What the visitor is told of their own progress on the job the journey holds now */
export interface MeetingStepView {
  /** They booked a meeting about it */
  booked?: true;
  /** When they sent their proposal about it */
  sentAt?: Date;
  /**
   * With `sentAt`: that proposal was about a job the journey no longer asks for. One sent now is not
   * in its place: the owner keeps both
   */
  sentApart?: true;
  /**
   * What they booked or sent was not about this job (another one, or none, before the owner asked for
   * a job): nothing of this one reached the owner
   */
  otherJob?: true;
}

type MeetingContext = StepContext<Record<string, never>, MeetingStepData>;

/** What the job step before the meeting stored, on a journey that has one */
const jobStepBefore = ({ earlier }: MeetingContext) => earlier.findLast((step) => step.type === 'job');

/** The id of the job the journey holds: a mutual interest's of matching, else the one shared */
const heldJob = (ctx: MeetingContext): string | undefined => {
  if (ctx.mutualInterest) return ctx.mutualInterest.job;
  const data = jobStepBefore(ctx)?.data;
  return matchOfShare(data) ? undefined : pickedJobId(data);
};

/** That job as the owner reads it: the version said yes to, else the one shared; none once it does not hold */
const heldPosting = async (ctx: MeetingContext): Promise<ProposedJob | undefined> => {
  const { mutualInterest, visitorId } = ctx;
  if (mutualInterest) {
    const { job, posting, version, matchedAt } = mutualInterest;
    return posting && { _id: job, posting, version, sharedAt: matchedAt };
  }
  const data = jobStepBefore(ctx)?.data;
  const shared = await pickedSnapshot(visitorId, data);
  const share = storedShare(data);
  return shared && share && { _id: shared._id, posting: shared.posting, version: share.version, sharedAt: share.sharedAt };
};

/** The job's score, as the job match before the meeting just told it to the visitor */
const scoreBefore = ({ earlier }: MeetingContext): number | undefined => {
  const view = earlier.findLast((step) => step.type === 'job-match')?.view as { score?: unknown } | undefined;
  return typeof view?.score === 'number' ? view.score : undefined;
};

/** What the step stored of what reached the owner, read back */
const reachedBefore = (data: MeetingStepData | undefined): ReachedOwner[] => {
  const stored: unknown = data?.reached;
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((entry: unknown): ReachedOwner[] => {
    const { job, bookedAt, sentAt } = inputFields(entry) ?? {};
    if (job !== null && typeof job !== 'string') return [];
    const booked = storedDate(bookedAt);
    const sent = storedDate(sentAt);
    return booked || sent ? [{ job, ...(booked ? { bookedAt: booked } : {}), ...(sent ? { sentAt: sent } : {}) }] : [];
  });
};

/** The same with what was just done about `job` */
const reachedWith = (data: MeetingStepData | undefined, job: string | null, done: Omit<ReachedOwner, 'job'>): ReachedOwner[] => {
  const before = reachedBefore(data);
  const former = before.find((entry) => entry.job === job);
  return [...before.filter((entry) => entry !== former), { ...former, job, ...done }].slice(-REACHED_KEPT);
};

/**
 * What a booking records on the step (plugins/appointments.ts): when, and the job the journey held as
 * it was asked for. Given what the step stores as it is recorded (recordStepData): Google takes a
 * while, and a proposal sent meanwhile stays
 */
export const bookingFields = (ctx: StepContext<object, unknown>) => {
  const job = heldJob(ctx as MeetingContext) ?? null;
  return (data: unknown): MeetingStepData => ({
    reached: reachedWith(data as MeetingStepData | undefined, job, { bookedAt: new Date() })
  });
};

export const meetingStep: ServerStep<Record<string, never>, MeetingStepData, MeetingStepView> = {
  type: 'meeting',
  evaluate: async (ctx) => {
    const held = heldJob(ctx);
    const reached = reachedBefore(ctx.data);
    // About the job held now: anything is once the journey holds none, the latest first
    const counting = (held ? reached.filter(({ job }) => job === held) : reached).toReversed();
    const booked = storedDate(ctx.data?.bookedAt) !== undefined || counting.some(({ bookedAt }) => bookedAt);
    // The one a proposal sent now would replace, else the latest that counts
    const replaced = reached.find(({ job }) => job === (held ?? null))?.sentAt;
    const sentAt = replaced ?? counting.find((entry) => entry.sentAt)?.sentAt;
    if (!booked && !sentAt) {
      return { status: 'pending', ...(reached.length > 0 ? { view: { otherJob: true as const } } : {}) };
    }
    return {
      status: 'succeeded',
      view: {
        ...(booked ? { booked: true as const } : {}),
        ...(sentAt ? { sentAt } : {}),
        ...(sentAt && !replaced ? { sentApart: true as const } : {})
      }
    };
  },
  /**
   * Sends the owner a proposal (`{ name, message?, job? }`), about the job the journey holds when it
   * has one, else with a message (422 on `input.<field>`: portfolio-common's parseRoleProposal).
   * `job`: the id of the job the form said it is about, null for none. Sent again, it replaces the
   * one about the same job. The terms in force are accepted first, as for all a recruiter does (422
   * on `consent`: PUT /me/consent records them). 409 JOURNEY_CHANGED should the journey no longer
   * hold the job since the engine checked it, or hold another than the form said (picked in another
   * tab: what was written was not about it); 429 over ROLE_PROPOSALS_PER_DAY
   */
  submit: async (ctx) => {
    const { visitorId } = ctx;
    const input = inputFields(ctx.input);
    const job = await heldPosting(ctx);
    const about = job?._id ?? null;
    if (!job && (ctx.mutualInterest || jobStepBefore(ctx))) throw new ConflictError(JOURNEY_CHANGED);
    if (input?.job !== undefined && input.job !== about) throw new ConflictError(JOURNEY_CHANGED);
    const parsed = parseRoleProposal(input, { messageRequired: !job });
    if (!parsed.ok) throw new FieldValidationError(`input.${parsed.field}`, parsed.message);
    if (!(await userAcceptedCurrentTerms(visitorId))) {
      throw new FieldValidationError('consent', () => m.meeting.termsRequired);
    }
    const score = job && scoreBefore(ctx);
    const sentAt = await sendRoleProposal(ctx, parsed.proposal, {
      ...(job ? { job } : {}),
      ...(score === undefined ? {} : { score }),
      webOrigin: ctx.webOrigin
    });
    const bookedAt = storedDate(ctx.data?.bookedAt);
    return {
      ...(bookedAt ? { bookedAt } : {}),
      reached: reachedWith(ctx.data, about, { sentAt })
    };
  }
};
