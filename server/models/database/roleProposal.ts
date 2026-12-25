import { Schema, model } from 'mongoose';
import type { InferSchemaType, Types } from 'mongoose';

// What a recruiter sent a portfolio's owner from the page for recruiters
// without booking a time (the meeting step's submit,
// services/workflowSteps/meeting.ts; portfolio-common's parseRoleProposal has
// its rules). The one trace of a journey the owner can list (GET /proposals):
// a job shared on a journey reaches them through the meeting's invitation, or
// through this. One per owner, recruiter and job (unique index; a journey
// without a job step has one without a job): sent again, it replaces the one
// before and is new to the owner again.
//
// Personal data of the recruiter (the name and message they chose to send;
// their address is read from their account, never kept here): read by the
// owner only, never logged; removed by the owner, with either account
// (services/accountDeletion.ts), and ROLE_PROPOSAL_LIMITS.retentionMonths
// after it was last sent (the TTL index on `expiresAt`). The version of the
// posting never outlives it (plugins/jobs.ts): the name and message stay.
export const roleProposalSchema = new Schema({
  /** The portfolio's owner it was sent to */
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  /** The signed-in account that sent it (a recruiter), which the owner answers at its address */
  visitor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  /** The posting it is about; null when the journey asks for none (then the message says it all) */
  job: { type: Schema.Types.ObjectId, ref: 'JobPosting', default: null },
  /**
   * The latest version of it the recruiter shared on the journey (portfolio-common's JobSnapshot), which
   * the owner reads even once the recruiter picked another job there (services/jobAccess.ts); unset
   * once the posting is deleted
   */
  posting: { type: Schema.Types.Mixed },
  /** That version's date: the posting's `updatedAt` when it was shared */
  version: { type: Date },
  /** When that version was shared on the journey */
  sharedAt: { type: Date },
  /** The job's score out of 100 on the journey, when it scores jobs */
  score: { type: Number },
  name: { type: String, required: true },
  message: { type: String },
  /** The latest time it was sent, or changed and sent again */
  sentAt: { type: Date, required: true },
  /** When the owner's list showed it; unset until then, and again once it is sent again */
  seenAt: { type: Date },
  /** When its owner was emailed about it; unset once they looked at their list since */
  toldAt: { type: Date },
  /**
   * The email about it still to be sent to its owner (services/proposalEmails.ts); unset once it was,
   * or has no reason to be. `dueAt`: when it is next tried; `attempts`: the tries so far; `counted`: it
   * is in the owner's emails of the day; `key`: what makes Brevo send it once; `origin`: the web app the
   * proposal was sent from, which the email links to
   */
  notice: {
    type: new Schema({
      dueAt: { type: Date, required: true },
      attempts: { type: Number, required: true },
      counted: { type: Boolean },
      key: { type: String, required: true },
      origin: { type: String }
    }, { _id: false }),
    default: undefined
  },
  expiresAt: { type: Date, required: true }
}, { versionKey: false, minimize: false });

roleProposalSchema.index({ owner: 1, visitor: 1, job: 1 }, { unique: true });
roleProposalSchema.index({ owner: 1, sentAt: -1 });
// An account's deletion, and a posting's
roleProposalSchema.index({ visitor: 1 });
roleProposalSchema.index({ job: 1 });
roleProposalSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
// The few whose owner is still to be emailed
roleProposalSchema.index({ 'notice.dueAt': 1 }, { partialFilterExpression: { 'notice.dueAt': { $exists: true } } });

export type RoleProposal = InferSchemaType<typeof roleProposalSchema> & { _id: Types.ObjectId };
export const RoleProposal = model('RoleProposal', roleProposalSchema);
