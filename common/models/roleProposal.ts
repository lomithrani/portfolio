// A role proposal: what a recruiter sends a portfolio's owner from the page for recruiters without
// booking a time (the meeting step of the hiring journey, POST /workflow/domains/:domainName/
// steps/:stepId): their name and a few words, with the job they shared on the journey when it asks
// for one. The owner reads it on their "Proposals received" page (GET /proposals) and answers at
// the address of the account that sent it, which Google verified: it is never typed, so no answer
// is lost to a typo or sent to someone else. So a meeting is never what stands between a recruiter
// and the owner: the calendar may not be open, no time may suit, or the recruiter may not want to
// pick one yet. The rules are shared by the form (which shows them) and the API (which enforces
// them). Not matching's proposals (common/models/matching.ts: a job proposed to a candidate).
import { cleanIssueText } from './issueText';
import { roleProposalMessages as m } from './roleProposal.messages';

export const ROLE_PROPOSAL_LIMITS = {
	/** Characters: the name and the message (as the booking form's) */
	name: 200,
	message: 2000,
	/** Proposals (changed and sent again included) an account can send per UTC day, whoever they go to */
	perDay: 20,
	/** How long the owner keeps one after it was last sent; they can remove it before */
	retentionMonths: 12,
	/** The most the owner's list shows at once, the latest first */
	listed: 100
} as const;

export interface RoleProposalInput {
	name: string;
	message?: string;
}

export type RoleProposalField = keyof RoleProposalInput;

export type RoleProposalResult =
	| { ok: true; proposal: RoleProposalInput }
	| { ok: false; field: RoleProposalField; message: string };

/** Nothing invisible, one kind of line break, trimmed: what the owner reads is what was typed */
const text = (value: unknown) => (typeof value === 'string' ? cleanIssueText(value) : '');

/**
 * The proposal as it is kept (cleaned, the name on one line), or the first rule it breaks, checked
 * on the text the owner would read. `messageRequired`: the journey asks for no job before, so the
 * message is all the proposal says
 */
export function parseRoleProposal(
	input: { name?: unknown; message?: unknown } | null | undefined,
	{ messageRequired = false }: { messageRequired?: boolean } = {}
): RoleProposalResult {
	const name = text(input?.name).replace(/\s+/g, ' ');
	const message = text(input?.message);
	if (!name) return { ok: false, field: 'name', message: m.nameRequired };
	if (name.length > ROLE_PROPOSAL_LIMITS.name) {
		return {
			ok: false,
			field: 'name',
			message: m.textTooLong(ROLE_PROPOSAL_LIMITS.name)
		};
	}
	if (!message && messageRequired) {
		return { ok: false, field: 'message', message: m.messageRequired };
	}
	if (message.length > ROLE_PROPOSAL_LIMITS.message) {
		return {
			ok: false,
			field: 'message',
			message: m.textTooLong(ROLE_PROPOSAL_LIMITS.message)
		};
	}
	return { ok: true, proposal: { name, ...(message ? { message } : {}) } };
}

/** When a proposal sent at `sentAt` is removed (MongoDB's TTL index on its `expiresAt`) */
export const roleProposalExpiry = (sentAt: Date): Date => {
	const expiry = new Date(sentAt);
	expiry.setUTCMonth(expiry.getUTCMonth() + ROLE_PROPOSAL_LIMITS.retentionMonths);
	return expiry;
};
