import { Types } from 'mongoose';
import { JOB_STATUSES, ROLE_PROPOSAL_LIMITS, roleProposalExpiry } from 'portfolio-common';
import type { JobSnapshot, JobStatus, RoleProposalInput } from 'portfolio-common';
import { JobPosting, RoleProposal, User } from '../models/database';
import type { RoleProposal as StoredProposal } from '../models/database/roleProposal';
import { ConflictError, ResourceNotFoundError, TooManyRequestsError } from '../errors';
import { storedJobSnapshot } from './jobPostings';
import { kickProposalEmails, newProposalNotice, proposalEmailsOf } from './proposalEmails';
import type { ProposalEmailsDto } from './proposalEmails';
import { rateLimitKey, takeRateLimit } from './rateLimit';
import type { RateLimit } from './rateLimit';
import { JOURNEY_CHANGED } from './workflowSteps/types';
import { m } from './roleProposals.messages';

// The proposals recruiters send a portfolio's owner without booking a time
// (models/database/roleProposal.ts). Sent from the meeting step of the hiring
// journey (services/workflowSteps/meeting.ts, once the steps before it
// succeeded), read and removed by the owner (plugins/roleProposals.ts).
// Nothing here logs what a proposal holds. The owner finds them on their
// "Proposals received" page, and the account menu counts the ones they have
// not seen; an email tells them there is a new one, on a site that sends it
// (services/proposalEmails.ts).

type Id = Types.ObjectId | string;

/** Proposals an account can send per UTC day, whoever they go to (changed and sent again included) */
export const ROLE_PROPOSALS_PER_DAY: RateLimit = {
  limit: ROLE_PROPOSAL_LIMITS.perDay,
  windowMs: 24 * 60 * 60_000
};

/** The counter of what `visitorId` sent (keyed by a hash: rateLimitKey) */
export const roleProposalsKey = (visitorId: string) => rateLimitKey('role-proposal', visitorId);

/** The version of a posting a proposal is about: the one its recruiter shared with the owner */
export interface ProposedJob {
  /** The posting's id */
  _id: string;
  posting: JobSnapshot;
  /** The version's date */
  version: Date;
  sharedAt: Date;
}

/**
 * Keeps what `visitorId` sends `ownerId`, in place of what they sent about the same job before (it
 * is then new to the owner again), and returns when. The same content sent again (a second press, a
 * retry after a lost answer) changes and counts nothing, unless a newer version of the job was shared
 * since (updateProposedVersion): sent again, the owner is told of it. 429 over ROLE_PROPOSALS_PER_DAY;
 * 409 JOURNEY_CHANGED for a posting deleted meanwhile. `proposal` is what parseRoleProposal returned.
 * The owner is emailed about it a little later, unless they were about the one before and have not
 * looked at their list since (services/proposalEmails.ts). `webOrigin`: the web app it was sent from, which that email links to
 */
export async function sendRoleProposal(
  { ownerId, visitorId }: { ownerId: Id; visitorId: string },
  proposal: RoleProposalInput,
  { job, score, webOrigin }: { job?: ProposedJob; score?: number; webOrigin?: string } = {}
): Promise<Date> {
  const { name, message } = proposal;
  const about = { owner: ownerId, visitor: visitorId, job: job?._id ?? null };
  const before = await RoleProposal.findOne(about, { name: 1, message: 1, version: 1, sharedAt: 1, sentAt: 1 }).lean<StoredProposal>();
  if (
    before?.name === name &&
    (before.message ?? undefined) === message &&
    before.version?.getTime() === job?.version.getTime() &&
    !(before.sharedAt && before.sharedAt > before.sentAt)
  ) {
    return before.sentAt;
  }
  const { retryAfterSeconds } = await takeRateLimit(roleProposalsKey(visitorId), ROLE_PROPOSALS_PER_DAY);
  if (retryAfterSeconds !== null) {
    throw new TooManyRequestsError(() => m.tooMany(ROLE_PROPOSALS_PER_DAY.limit), retryAfterSeconds);
  }
  const sentAt = new Date();
  const notice = newProposalNotice(sentAt, webOrigin);
  // What the one before had and this one has not (a message, a score) goes with it.
  // Unique (owner, visitor, job): MongoDB retries the upsert itself when two first sends race
  const kept = {
    ...(job ? { posting: job.posting, version: job.version, sharedAt: job.sharedAt } : {}),
    ...(score === undefined ? {} : { score }),
    name,
    ...(message ? { message } : {}),
    sentAt,
    expiresAt: roleProposalExpiry(sentAt),
    ...(notice ? { notice } : {})
  };
  const dropped = [...VERSION_FIELDS, 'message', 'seenAt'].filter((field) => !(field in kept));
  await RoleProposal.updateOne(
    about,
    { $set: kept, $unset: Object.fromEntries(dropped.map((field) => [field, ''])) },
    { upsert: true }
  );
  // Nothing outlives either account, deleted while it was being sent (services/accountDeletion.ts
  // removes the User, then what it left): whichever of the two comes last sees the other. Read before
  // the posting, which goes with its recruiter's account
  if ((await User.countDocuments({ _id: { $in: [ownerId, visitorId] } })) < 2) {
    await RoleProposal.deleteOne(about);
    throw new ConflictError(JOURNEY_CHANGED);
  }
  // Nor does a version its posting, deleted before its versions could be dropped. A first proposal
  // about it, which is refused, is not left with the owner either
  if (job && !(await JobPosting.exists({ _id: job._id }))) {
    if (before) await dropProposedVersions(job._id);
    else await RoleProposal.deleteOne(about);
    throw new ConflictError(JOURNEY_CHANGED);
  }
  if (notice) kickProposalEmails();
  return sentAt;
}

/**
 * `visitorId` shared a newer version of a job on `ownerId`'s journey: the proposal they sent about it,
 * if any, keeps that one, so that the owner still reads it once the journey holds another job. Not new
 * to the owner again: nothing was sent
 */
export async function updateProposedVersion(
  { ownerId, visitorId }: { ownerId: Id; visitorId: string },
  { _id, posting, version, sharedAt }: ProposedJob
): Promise<void> {
  await RoleProposal.updateOne({ owner: ownerId, visitor: visitorId, job: _id }, { $set: { posting, version, sharedAt } });
}

/** A proposal as its owner reads it */
export interface RoleProposalDto {
  _id: string;
  /** Who sent it, as they gave their name */
  name: string;
  /** Where to answer: the address of the account that sent it, which Google verified */
  email: string;
  message?: string;
  /** The job it is about; absent when the owner's journey asked for none */
  job?: ProposedJobDto;
  /** Its score out of 100 against the owner's perfect job when it was sent, on a journey that scores */
  score?: number;
  sentAt: Date;
  /** The owner's list showed it already */
  seen: boolean;
}

/** The job a proposal is about, or that its recruiter deleted it since */
export type ProposedJobDto =
  | { deleted: true }
  | {
      deleted: false;
      _id: string;
      /** The version sent's */
      title: string;
      company?: string;
      /** The posting's, now */
      status: JobStatus;
      /** The owner can read it on its private page (GET /opportunities/jobs/:id) */
      readable: boolean;
    };

/** GET /proposals */
export interface RoleProposalsDto {
  /** The latest first, ROLE_PROPOSAL_LIMITS.listed at most */
  proposals: RoleProposalDto[];
  /** There are older ones, not listed */
  more: boolean;
  /** The emails that tell the owner of a new one */
  emails: ProposalEmailsDto;
}

const plainText = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined);

const jobStatus = (value: unknown): JobStatus | undefined => JOB_STATUSES.find((status) => status === value);

const toJobDto = (stored: StoredProposal, statuses: ReadonlyMap<string, unknown>): ProposedJobDto | undefined => {
  if (!stored.job) return undefined;
  const _id = String(stored.job);
  const { title, company } = (stored.posting ?? {}) as { title?: unknown; company?: unknown };
  const named = plainText(title);
  const hiring = plainText(company);
  const status = jobStatus(statuses.get(_id));
  if (!named || !status) return { deleted: true };
  // Read as a share is (services/jobAccess.ts): never a draft, and only a version that still checks
  // out, as a job step checks the one it keeps
  const readable = status !== 'draft' && storedJobSnapshot(stored.posting) !== undefined;
  return { deleted: false, _id, title: named, ...(hiring ? { company: hiring } : {}), status, readable };
};

/** What recruiters sent `ownerId`, the latest first */
export async function roleProposalsReceived(ownerId: Id): Promise<RoleProposalsDto> {
  const stored = await RoleProposal.find({ owner: ownerId })
    .sort({ sentAt: -1, _id: -1 })
    .limit(ROLE_PROPOSAL_LIMITS.listed + 1)
    .lean<StoredProposal[]>();
  const listed = stored.slice(0, ROLE_PROPOSAL_LIMITS.listed);
  const jobIds = listed.flatMap(({ job }) => (job ? [job] : []));
  const [emailed, senders, postings] = await Promise.all([
    proposalEmailsOf(String(ownerId)),
    User.find({ _id: { $in: listed.map(({ visitor }) => visitor) } }, { email: 1 }).lean(),
    JobPosting.find({ _id: { $in: jobIds } }, { status: 1 }).lean()
  ]);
  const emails = new Map(senders.map((sender) => [String(sender._id), sender.email]));
  const statuses = new Map(postings.map((posting) => [String(posting._id), posting.status as unknown]));
  const proposals = listed.flatMap((proposal): RoleProposalDto[] => {
    const email = emails.get(String(proposal.visitor));
    // Its account is being deleted, or was while it was sent: nobody to answer
    if (!email) return [];
    const job = toJobDto(proposal, statuses);
    return [
      {
        _id: String(proposal._id),
        name: proposal.name,
        email,
        ...(proposal.message ? { message: proposal.message } : {}),
        ...(job ? { job } : {}),
        ...(typeof proposal.score === 'number' ? { score: proposal.score } : {}),
        sentAt: proposal.sentAt,
        seen: proposal.seenAt != null
      }
    ];
  });
  return { proposals, more: stored.length > listed.length, emails: emailed };
}

/** How many of them the owner's list has not shown yet */
export const unseenRoleProposals = (ownerId: Id): Promise<number> =>
  RoleProposal.countDocuments({ owner: ownerId, seenAt: null });

/**
 * The owner's list showed what was sent up to `until` (the latest one it listed): one sent again
 * since it was read is still new. The older ones it did not list (over ROLE_PROPOSAL_LIMITS.listed)
 * are seen too: the page says there are some, and a badge that counted them could not be cleared.
 * What they were emailed about before is over: a proposal changed after this look is worth an email
 */
export async function markRoleProposalsSeen(ownerId: Id, until: Date): Promise<void> {
  await RoleProposal.updateMany(
    { owner: ownerId, seenAt: null, sentAt: { $lte: until } },
    { $set: { seenAt: new Date() } }
  );
  await RoleProposal.updateMany({ owner: ownerId, toldAt: { $exists: true } }, { $unset: { toldAt: '' } });
}

/**
 * The owner removes one from their list, for good, as they read it: `until` is its `sentAt` there. 409
 * once it was sent again since (never one they have not read); 404 when it is not theirs, or gone
 */
export async function removeRoleProposal(ownerId: Id, id: string, until: Date): Promise<void> {
  const theirs = { _id: id, owner: ownerId };
  const { deletedCount } = await RoleProposal.deleteOne({ ...theirs, sentAt: { $lte: until } });
  if (deletedCount > 0) return;
  if (await RoleProposal.exists(theirs)) throw new ConflictError(() => m.sentAgain);
  throw new ResourceNotFoundError(() => m.notFound);
}

/**
 * The version of the posting `jobId` its recruiter sent `ownerId`, read back: what the owner reads
 * on the job's private page once no job step of their journey holds a share of it anymore
 */
export async function proposedVersion(ownerId: Id, jobId: Id): Promise<ProposedJob | undefined> {
  const stored = await RoleProposal.findOne(
    { owner: ownerId, job: jobId },
    { posting: 1, version: 1, sharedAt: 1 }
  ).lean<StoredProposal>();
  const posting = storedJobSnapshot(stored?.posting);
  if (!stored?.version || !stored.sharedAt || !posting) return undefined;
  return { _id: String(jobId), posting, version: stored.version, sharedAt: stored.sharedAt };
}

/**
 * The jobs recruiters sent `ownerId` (`among`: of these only): they are in touch about them, and the
 * owner knows who sent them (services/matchFeeds.ts)
 */
export async function jobsProposedTo(ownerId: Id, among?: Id): Promise<string[]> {
  const jobs = await RoleProposal.distinct('job', { owner: ownerId, job: among ?? { $ne: null } });
  return jobs.map(String);
}

/** What a proposal keeps of a posting */
const VERSION_FIELDS = ['posting', 'version', 'sharedAt', 'score'];

/**
 * The posting `jobId` was deleted by its recruiter: no version of it outlives it. Who wrote about it
 * and what they wrote stays with the owner, who may be answering them
 */
export async function dropProposedVersions(jobId: Id): Promise<void> {
  await RoleProposal.updateMany({ job: jobId }, { $unset: Object.fromEntries(VERSION_FIELDS.map((field) => [field, ''])) });
}
