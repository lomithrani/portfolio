import { get, writable } from 'svelte/store';
import { JOB_STATUSES, type JobStatus } from 'portfolio-common';
import { portfolioTextApi } from '#services';
import { errorStatus } from './apiErrors';
import { isNetworkFailure } from './recruiter';
import { isScore } from './workflow';
import { m } from './proposals.messages';

// The proposals recruiters sent a portfolio's owner from its page for recruiters without booking a
// time (server/services/roleProposals.ts): the list of the "Proposals received" page
// (/opportunities/received), how many of them its owner has not seen, for the account menu's
// badge, and whether the API emails them about new ones (server/services/proposalEmails.ts: not on
// every site, and theirs to turn off). Nothing of matching (Path 2): these routes answer whatever
// MATCHING says, and this store is apart from notifications.ts', whose route is a 404 while matching
// is off. The routes go through portfolioTextApi: a name, a message or a title
// that looks like a date comes back as written. Nothing is stored in the browser.

const withCredentials = { fetch: { credentials: 'include' } } as const;

// --- What the API answers --------------------------------------------------------------------

/** The job a proposal is about, or that its recruiter deleted it since */
export type ProposedJob =
	| { deleted: true }
	| {
			deleted: false;
			_id: string;
			/** The version sent's */
			title: string;
			company?: string;
			/** The job description's, now */
			status: JobStatus;
			/** Its private page (/opportunities/:id) opens for the owner */
			readable: boolean;
	  };

/** A proposal as its owner reads it */
export interface ReceivedProposal {
	_id: string;
	/** As its sender typed it: shown as text */
	name: string;
	/** The address of the account that sent it: never typed */
	email: string;
	/** As its sender typed it: shown as text, with its line breaks */
	message?: string;
	/** Absent when the owner's journey asked for no job */
	job?: ProposedJob;
	/** The job's score out of 100 when the proposal was sent, on a journey that scores it */
	score?: number;
	/** ISO date */
	sentAt: string;
	/** The list showed it already */
	seen: boolean;
}

/** The emails that tell the owner of a new proposal */
export interface ProposalEmails {
	/** This site sends them */
	available: boolean;
	/** The owner wants them (until they turn them off) */
	on: boolean;
}

export interface ReceivedProposals {
	/** The latest first */
	proposals: ReceivedProposal[];
	/** There are older ones, not listed */
	more: boolean;
	emails: ProposalEmails;
}

const fields = (value: unknown): Record<string, unknown> =>
	value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const text = (value: unknown): string | undefined =>
	typeof value === 'string' && value.trim() ? value : undefined;

const objectId = (value: unknown): string | undefined =>
	typeof value === 'string' && /^[0-9a-f]{24}$/i.test(value) ? value : undefined;

const instant = (value: unknown): string | undefined => {
	const date = typeof value === 'string' ? new Date(value) : undefined;
	return date && !Number.isNaN(date.getTime()) ? date.toISOString() : undefined;
};

const readJob = (value: unknown): ProposedJob | undefined => {
	const source = fields(value);
	if (source.deleted === true) return { deleted: true };
	const _id = objectId(source._id);
	const title = text(source.title);
	const status = JOB_STATUSES.find((known) => known === source.status);
	if (source.deleted !== false || !_id || !title || !status) return undefined;
	const company = text(source.company);
	return {
		deleted: false,
		_id,
		title,
		...(company ? { company } : {}),
		status,
		readable: source.readable === true
	};
};

const readProposal = (value: unknown): ReceivedProposal | undefined => {
	const source = fields(value);
	const _id = objectId(source._id);
	const name = text(source.name);
	const email = text(source.email);
	const sentAt = instant(source.sentAt);
	if (!_id || !name || !email || !sentAt) return undefined;
	const message = text(source.message);
	const job = readJob(source.job);
	// A job that does not read is not one the owner can be shown: who wrote and what stays
	return {
		_id,
		name,
		email,
		...(message ? { message } : {}),
		...(job ? { job } : {}),
		...(job && !job.deleted && isScore(source.score) ? { score: source.score } : {}),
		sentAt,
		seen: source.seen === true
	};
};

/** What the API says of the emails; none are sent when it says nothing readable (an older API) */
export const readProposalEmails = (value: unknown): ProposalEmails => {
	const { available, on } = fields(value);
	return { available: available === true && typeof on === 'boolean', on: on !== false };
};

/**
 * The answer of GET /proposals; undefined for one that is not what the API promises. One proposal
 * that does not read makes the whole answer one to try again: left out without a word, it would be
 * marked seen with the others, and its sender never answered
 */
export const readProposals = (value: unknown): ReceivedProposals | undefined => {
	const { proposals, more, emails } = fields(value);
	if (!Array.isArray(proposals)) return undefined;
	const read = proposals.flatMap((entry) => readProposal(entry) ?? []);
	if (read.length !== proposals.length) return undefined;
	return { proposals: read, more: more === true, emails: readProposalEmails(emails) };
};

/** The count of GET /proposals/unseen and PUT /proposals/seen; undefined for what is not one */
export const readUnseen = (value: unknown): number | undefined => {
	const { unseen } = fields(value);
	return typeof unseen === 'number' && Number.isInteger(unseen) && unseen >= 0 ? unseen : undefined;
};

// --- The list --------------------------------------------------------------------------------

/** Why a read or a removal failed: the session ended, no answer, anything else */
export type ProposalFailure = 'signed-out' | 'network' | 'error';

const failureOf = (error: { status: unknown; value?: unknown }): ProposalFailure => {
	if (isNetworkFailure(error.value)) return 'network';
	return errorStatus(error) === 401 ? 'signed-out' : 'error';
};

export type ProposalsLoad =
	({ ok: true } & ReceivedProposals) | { ok: false; failure: ProposalFailure };

/** GET /proposals: what recruiters sent the signed-in account */
export const loadProposals = async (): Promise<ProposalsLoad> => {
	try {
		const { data, error } = await portfolioTextApi.proposals.get(withCredentials);
		if (error) return { ok: false, failure: failureOf(error) };
		const received = readProposals(data);
		return received ? { ok: true, ...received } : { ok: false, failure: 'error' };
	} catch {
		return { ok: false, failure: 'network' };
	}
};

/**
 * `gone`: it was removed already, in another tab or once it had been kept as long as it can be.
 * `sent-again`: its sender changed it since the list was read, which the API does not remove unread
 */
export type ProposalRemoval =
	{ ok: true } | { ok: false; failure: ProposalFailure | 'gone' | 'sent-again' };

/** DELETE /proposals/:id: the owner removes one from their list, for good, as the list showed it */
export const removeProposal = async ({
	_id: id,
	sentAt: until
}: Pick<ReceivedProposal, '_id' | 'sentAt'>): Promise<ProposalRemoval> => {
	try {
		const { error } = await portfolioTextApi.proposals({ id }).delete({ until }, withCredentials);
		if (!error) return { ok: true };
		const status = errorStatus(error);
		if (status === 404) return { ok: false, failure: 'gone' };
		if (status === 409) return { ok: false, failure: 'sent-again' };
		return { ok: false, failure: failureOf(error) };
	} catch {
		return { ok: false, failure: 'network' };
	}
};

export type ProposalEmailsChange =
	{ ok: true; emails: ProposalEmails } | { ok: false; failure: ProposalFailure };

/** PUT /proposals/emails: the owner turns the emails about new proposals on or off */
export const setProposalEmails = async (on: boolean): Promise<ProposalEmailsChange> => {
	try {
		const { data, error } = await portfolioTextApi.proposals.emails.put({ on }, withCredentials);
		if (error) return { ok: false, failure: failureOf(error) };
		const emails = readProposalEmails(fields(data).emails);
		// Not what was asked: not saved
		return emails.on === on ? { ok: true, emails } : { ok: false, failure: 'error' };
	} catch {
		return { ok: false, failure: 'network' };
	}
};

/**
 * What to mark seen once `proposals` are shown (PUT /proposals/seen's `until`): the latest sentAt
 * listed, so that one sent, or sent again, since the list was read stays new. null when none of
 * them is new
 */
export const seenUntil = (proposals: readonly ReceivedProposal[]): string | null => {
	if (proposals.every(({ seen }) => seen)) return null;
	return proposals.reduce((latest, { sentAt }) => (sentAt > latest ? sentAt : latest), '');
};

// --- How many are new ------------------------------------------------------------------------

export interface ProposalsState {
	/**
	 * The API answered the 404 of a route that does not exist (an older API than this page, while
	 * the two are deployed): nothing of proposals shows, and nothing is asked again
	 */
	off: boolean;
	/** The proposals the owner's list has not shown yet */
	unseen: number;
}

export const initialProposals: ProposalsState = { off: false, unseen: 0 };

export const proposalsStore = writable<ProposalsState>(initialProposals);

/**
 * The state once GET /proposals/unseen answered (Eden's error, null when it did, and its data): its
 * count; off (404); nothing new once signed out (401, which never signs the page out: the session
 * check does); what was known after anything else
 */
export const nextProposals = (
	state: ProposalsState,
	error: { status: unknown } | null | undefined,
	data: unknown
): ProposalsState => {
	if (!error) return { off: false, unseen: readUnseen(data) ?? state.unseen };
	switch (errorStatus(error)) {
		case 404:
			return { off: true, unseen: 0 };
		case 401:
			return { ...state, unseen: 0 };
		default:
			return state;
	}
};

// The latest read: the answer of an older one (or of one before a sign-out) is dropped
let latest = 0;
// The account the count is of (another account signed in starts from none)
let countedFor: string | undefined;

/** Reads GET /proposals/unseen into proposalsStore. Never fails: without an answer nothing changes */
export const refreshProposals = async (): Promise<void> => {
	const id = ++latest;
	try {
		const { data, error } = await portfolioTextApi.proposals.unseen.get(withCredentials);
		if (id === latest) proposalsStore.update((state) => nextProposals(state, error, data));
	} catch {
		// Read again when the page comes back in view
	}
};

/** Signed out: nothing is new anymore, and the answers of reads on their way are dropped */
export const resetProposals = (): void => {
	latest++;
	countedFor = undefined;
	proposalsStore.update((state) => ({ ...state, unseen: 0 }));
};

/**
 * Reads the count of the portfolio owner `userId` now, and again each time the page comes back in
 * view (a recruiter may have written meanwhile), unless the API was found without these routes.
 * Returns what stops it. Each page's header starts it: the count known stays meanwhile, unless it
 * is another account's
 */
export const startProposals = (userId: string): (() => void) => {
	if (countedFor !== userId) {
		resetProposals();
		countedFor = userId;
	}
	const read = () => {
		if (!get(proposalsStore).off) void refreshProposals();
	};
	read();
	const onVisible = () => {
		if (document.visibilityState === 'visible') read();
	};
	document.addEventListener('visibilitychange', onVisible);
	return () => document.removeEventListener('visibilitychange', onVisible);
};

/**
 * PUT /proposals/seen: the proposals sent up to `until` were shown to their owner, they no longer
 * count in the badge. Those that could not be marked count until a later showing marks them
 */
export const markProposalsSeen = async (until: string): Promise<void> => {
	const account = countedFor;
	try {
		const { data, error } = await portfolioTextApi.proposals.seen.put({ until }, withCredentials);
		const unseen = error ? undefined : readUnseen(data);
		// Another account signed in meanwhile: this count is not its own
		if (unseen === undefined || countedFor !== account) return;
		// Newer than any read on its way, which may have counted before
		latest++;
		proposalsStore.update((state) => ({ ...state, unseen }));
	} catch {
		// Marked by a later showing
	}
};

// --- Texts and links -------------------------------------------------------------------------

/** The badge's visible text: '1 new' */
export const unseenProposalsBadge = (count: number): string => m.unseenBadge(count);

/** What the badge says to screen readers: '1 new proposal' */
export const unseenProposalsLabel = (count: number): string => m.unseenLabel(count);

/** The job's name on its line: 'Senior Data Engineer · E2E Corp' */
export const proposedJobTitle = ({
	title,
	company
}: {
	title: string;
	company?: string;
}): string => (company ? `${title} · ${company}` : title);

/** Why a proposal's job has no link; null when it can be opened */
export const proposedJobNote = (job: ProposedJob): string | null => {
	if (job.deleted) return m.jobDeleted;
	if (job.readable) return null;
	return job.status === 'draft' ? m.jobDraft : m.jobUnreadable;
};

/**
 * The mailto: link of an answer to a proposal: its sender's address, and a subject naming the job.
 * Each part is encoded, so that nothing in the address or the title (typed by the sender) adds a
 * recipient or a header; the @ stays, which some mail apps do not read encoded
 */
export const replyHref = ({ email, job }: Pick<ReceivedProposal, 'email' | 'job'>): string => {
	const subject = job && !job.deleted ? m.replySubjectJob(job.title) : m.replySubject;
	const address = email.split('@').map(encodeURIComponent).join('@');
	// A subject keeps plain spaces (French punctuation comes with no-break ones: defineMessages)
	return `mailto:${address}?subject=${encodeURIComponent(subject.replace(/[\u00a0\u202f]/g, ' '))}`;
};
