import { Types } from 'mongoose';
import type { JobSnapshot, MatchDecision, MatchEndReason } from 'portfolio-common';
import { env } from '../env';
import { JobPosting, WorkflowInstance } from '../models/database';
import type { JobPosting as StoredJobPosting } from '../models/database/jobPosting';
import { ResourceNotFoundError } from '../errors';
import { JOB_NOT_FOUND, toJobPostingDto } from './jobPostings';
import type { JobPostingDto } from './jobPostings';
import { countFeedRead, proposedJobPosting } from './matchFeeds';
import type { OpportunityScore } from './matchFeeds';
import { candidateDecisionOn, mutualInterestOn } from './mutualInterests';
import type { MutualInterest } from './mutualInterests';
import { proposedVersion } from './roleProposals';
import { journeySteps } from './workflows';
import { jobStep, legacyPick, matchOfShare, pickedJobId, storedShare } from './workflowSteps/job';
import type { StoredShare } from './workflowSteps/job';

// Who may read a job posting outside the recruiter space: the page the meeting invitation of a
// hiring journey links (the web client's /opportunities/:id, plugins/opportunities.ts). One rule,
// here, for every way a posting reaches a candidate. Today:
// - 'recruiter': the posting's own recruiter, whatever its status (draft included): the client
//   sends them on to their page of it in the recruiter space;
// - 'journey': a portfolio owner on whose journey the recruiter picked it, as the current pick of
//   a job step of the journey they have now (a later pick, a step removed or a posting deleted
//   ends it), whatever its status but draft (a draft is its recruiter's alone). They read the
//   version the recruiter shared there (the job step keeps it: an edit of the posting reaches them
//   once shared again), with the posting's status and dates; a pick stored before versions were
//   kept (legacyPick: the job's id and when, nothing else) shows the posting as it is now, which
//   invitations sent before link, and a version that no longer checks out shows nothing (the
//   404 below), as the job step holds nothing with it. Or a portfolio owner the recruiter sent a
//   proposal about it (services/roleProposals.ts: without booking a time): the version sent, by the
//   same rule as a share, while they keep the proposal; a share the journey still holds comes first;
// - 'match' (matching, Path 2, while MATCHING is on): the candidate of a mutual interest on the
//   job, going on or ended (until it expires: services/mutualInterests.ts), whatever the job's
//   status (its draft is not what they read). They read the version they said yes to, with the
//   posting's status and dates, and when the posting was edited since (`match.changedAt`). Once
//   it ended, a share of the job on their journey since ('journey') comes first: the recruiter
//   shares a job as anyone does then, and the invitation of a later meeting names that version;
// - 'feed' (matching, Path 2, while MATCHING is on): a candidate to whom the job is proposed now,
//   as their feed shows it (services/matchFeeds.ts: live in matching, meeting their criteria and
//   their minimum, its recruiter not having passed them before they first answered), whatever
//   they answered of it (their `decision`). They read the posting as it is now, as their feed
//   scores it, with its score (`jobMatch`) and whether its recruiter is interested in them.
// Anyone else, like an unknown id, gets the 404 of a posting that does not exist, never a 403:
// an id says nothing about the postings behind it. While MATCHING is on, every read that ends
// neither as the posting's recruiter, nor on a journey's pick, nor on a mutual interest is counted
// against the feeds' reads (MATCHING_FEED_READS: 429 over it), whatever the id names (an unknown
// id, a draft, a posting not proposed, one proposed): whether the page answers 404 or 429 then
// depends on the reader's own count alone, never on the postings behind the id. What is returned
// never names the recruiter.

/** Why the caller may read the posting */
export type JobAccess = 'recruiter' | 'journey' | 'match' | 'feed';

/** GET /opportunities/jobs/:id: the posting and why the caller reads it */
export interface SharedJobPostingDto {
  /**
   * For `access: 'journey'`, the version the recruiter shared, for `access: 'match'` the version
   * the candidate said yes to (its `updatedAt`: the version's date), with the posting's id, status
   * and other dates
   */
  job: JobPostingDto;
  access: JobAccess;
  /** `access: 'journey'`: when the recruiter shared the version `job` is (unset: the posting now) */
  sharedAt?: Date;
  /** `access: 'match'`: the mutual interest, with when the posting was edited since and when it ended */
  match?: {
    _id: string;
    matchedAt: Date;
    changedAt: Date | null;
    endedAt: Date | null;
    endReason: MatchEndReason | null;
  };
  /** `access: 'feed'`: what the candidate said of the job, while they are not both interested */
  decision?: MatchDecision;
  /** `access: 'feed'`: how the job does against the candidate's criteria, as their feed says it */
  jobMatch?: OpportunityScore;
  /** `access: 'feed'`: the job's recruiter said they are interested in the candidate */
  interested?: boolean;
}

const isObjectId = (value: string) => Types.ObjectId.isValid(value) && /^[0-9a-fA-F]{24}$/.test(value);

/**
 * The pick of the posting `jobId` (the stored posting's own id, as the job step stores it: lower
 * case, whatever the URL had) by its recruiter on a job step of `ownerId`'s journey: the job steps
 * of the journey the owner has now, and what they stored for that recruiter (their progress is
 * kept under each step's id, services/workflows.ts). With the version shared (`share`), or without
 * one for a pick stored before versions were kept; undefined when none picks it, or none of its
 * picks is either
 */
async function pickOnJourney(
  ownerId: string,
  recruiterId: Types.ObjectId,
  jobId: string
): Promise<{ share?: StoredShare } | undefined> {
  const instance = await WorkflowInstance.findOne({ owner: ownerId, visitor: recruiterId }, { steps: 1 }).lean();
  if (!instance?.steps) return undefined;
  // A Map in the schema, a plain object once read with lean(): looked up as a Map, so a step id is
  // never read off an object's prototype
  const progress = new Map(Object.entries(instance.steps));
  const steps = await journeySteps(ownerId);
  const picks = steps.flatMap((step) => {
    const data: unknown = step.type === jobStep.type ? progress.get(step.id)?.data : undefined;
    // What a mutual interest stored is read through it ('match'), never as a pick
    return pickedJobId(data) === jobId && !matchOfShare(data) ? [{ data }] : [];
  });
  // The pick that keeps a version, when one does
  const share = picks.map(({ data }) => storedShare(data)).find((kept) => kept !== undefined);
  if (share) return { share };
  return picks.some(({ data }) => legacyPick(data)) ? {} : undefined;
}

/** The version of the posting `jobId` a proposal sent `ownerId` is about, as a share of it */
async function proposedPick(ownerId: string, jobId: string): Promise<{ share: StoredShare } | undefined> {
  const sent = await proposedVersion(ownerId, jobId);
  return sent && { share: { job: sent._id, sharedAt: sent.sharedAt, version: sent.version, posting: sent.posting } };
}

/**
 * The posting `jobId` as `userId` may read it, and why (JobAccess); 404 (JOB_NOT_FOUND) to anyone
 * else, like an id no posting has
 */
export async function readableJobPosting(userId: string, jobId: string): Promise<SharedJobPostingDto> {
  const notFound = () => new ResourceNotFoundError(JOB_NOT_FOUND);
  if (!isObjectId(userId) || !isObjectId(jobId)) throw notFound();
  // A feed's work for one job (the pair read, scored, decided on) is counted with the feeds' reads,
  // so that the page is not a way to poll many jobs (or one) without their limit; and so is every
  // other read that ends in the 404, so that the count never tells a posting from an unknown id
  const countRead = () => (env.matchingEnabled ? countFeedRead(userId) : Promise.resolve());
  const job = await JobPosting.findById(jobId).lean<StoredJobPosting>();
  if (!job) {
    await countRead();
    throw notFound();
  }
  if (String(job.recruiter) === userId) return { job: toJobPostingDto(job), access: 'recruiter' };
  const interest = await mutualInterestOn(String(job._id), userId);
  const asMatch = (matched: MutualInterest & { posting: JobSnapshot }): SharedJobPostingDto => {
    const { _id, status, createdAt, publishedAt } = toJobPostingDto(job);
    return {
      job: { ...matched.posting, _id, status, createdAt, updatedAt: matched.version, ...(publishedAt ? { publishedAt } : {}) },
      access: 'match',
      match: {
        _id: matched._id,
        matchedAt: matched.matchedAt,
        changedAt: matched.changedAt ?? null,
        endedAt: matched.endedAt ?? null,
        endReason: matched.endReason ?? null
      }
    };
  };
  const matched = interest?.posting ? { ...interest, posting: interest.posting } : undefined;
  // While it lasts, the mutual interest is how they are in touch about the job
  if (matched && !matched.endedAt) return asMatch(matched);
  // Ended, a share of the job on the journey since is what the owner reads now (the version the
  // invitation of a later meeting names); else what they said yes to, until it expires
  const jobKey = String(job._id);
  const pick =
    job.status === 'draft'
      ? undefined
      : ((await pickOnJourney(userId, job.recruiter, jobKey)) ?? (await proposedPick(userId, jobKey)));
  if (matched && !pick) return asMatch(matched);
  if (job.status === 'draft') {
    await countRead();
    throw notFound();
  }
  if (!pick) {
    if (!env.matchingEnabled) throw notFound();
    await countRead();
    const proposed = await proposedJobPosting(userId, job);
    if (proposed) {
      const decision = await candidateDecisionOn(String(job._id), userId);
      const { job: posting, jobMatch, interested } = proposed;
      return { job: posting, access: 'feed', jobMatch, interested, ...(decision ? { decision } : {}) };
    }
    throw notFound();
  }
  const posting = toJobPostingDto(job);
  const { share } = pick;
  if (!share) return { job: posting, access: 'journey' };
  const { _id, status, createdAt, publishedAt } = posting;
  return {
    job: {
      ...share.posting,
      _id,
      status,
      createdAt,
      updatedAt: share.version,
      ...(publishedAt ? { publishedAt } : {})
    },
    access: 'journey',
    sharedAt: share.sharedAt
  };
}
