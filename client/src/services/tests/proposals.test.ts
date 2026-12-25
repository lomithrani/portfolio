import { get } from 'svelte/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withLocale } from 'portfolio-common';

// The owner's side of the proposals recruiters send without booking a time (services/proposals.ts),
// with the API answered here: how each answer is read, the count of the account menu's badge, and
// the link of an answer

// vi.mock factories are hoisted: they cannot reference outer variables (but vi.hoisted ones)
const api = vi.hoisted(() => ({
	list: vi.fn(),
	unseen: vi.fn(),
	seen: vi.fn(),
	emails: vi.fn(),
	remove: vi.fn()
}));

vi.mock('#services', () => ({
	portfolioTextApi: {
		proposals: Object.assign(
			({ id }: { id: string }) => ({ delete: (body: unknown) => api.remove(id, body) }),
			{
				get: api.list,
				unseen: { get: api.unseen },
				seen: { put: api.seen },
				emails: { put: api.emails }
			}
		)
	}
}));

import { m as menu } from '#components/AccountMenu.messages.ts';
import {
	initialProposals,
	loadProposals,
	markProposalsSeen,
	nextProposals,
	proposalsStore,
	proposedJobNote,
	proposedJobTitle,
	readProposalEmails,
	readProposals,
	readUnseen,
	refreshProposals,
	removeProposal,
	replyHref,
	resetProposals,
	seenUntil,
	setProposalEmails,
	startProposals,
	unseenProposalsBadge,
	unseenProposalsLabel,
	type ProposedJob
} from '../proposals';

const JOB_ID = '65e2e0000000000000000102';
const PROPOSAL_ID = '65e2e00000000000000000e1';

/** A proposal as GET /proposals answers it */
const answer = {
	_id: PROPOSAL_ID,
	name: 'Rita Recruiter',
	email: 'rita@acme.example',
	message: 'Hello,\nare you free on Tuesday?',
	job: {
		deleted: false,
		_id: JOB_ID,
		title: 'Senior Data Engineer',
		company: 'E2E Corp',
		status: 'open',
		readable: true
	},
	score: 86,
	sentAt: '2026-11-20T10:00:00.000Z',
	seen: false
};

/** An API that says nothing of the emails (older than this page): none is sent */
const noEmails = { available: false, on: true };

const answered = (data: unknown) => ({ data, error: null, response: new Response('{}') });

/** Eden's answer of a failure */
const failure = (status: number, value: unknown = '') => ({
	data: null,
	error: { status, value },
	response: new Response(null, { status })
});

beforeEach(() => {
	for (const call of Object.values(api)) call.mockReset();
	resetProposals();
	proposalsStore.set(initialProposals);
});

describe('readProposals', () => {
	it('reads what each proposal says, and only that', () => {
		const careless = { ...answer, visitor: '65e2e0000000000000000001', expiresAt: 'x' };
		expect(readProposals({ proposals: [careless], more: true })).toEqual({
			proposals: [answer],
			more: true,
			emails: noEmails
		});
		expect(readProposals({ proposals: [] })).toEqual({
			proposals: [],
			more: false,
			emails: noEmails
		});
	});

	it('keeps a name, a message or a title that looks like a date as text', () => {
		const dated = {
			...answer,
			name: '2027-01-01',
			message: '2027-01-02',
			job: { ...answer.job, title: '2027-01-03' }
		};
		expect(readProposals({ proposals: [dated], more: false })?.proposals[0]).toMatchObject({
			name: '2027-01-01',
			message: '2027-01-02',
			job: { title: '2027-01-03' }
		});
	});

	it('reads a proposal without a job, without a message, and about a job deleted since', () => {
		const { _id, name, email, message, job, score, sentAt, seen } = answer;
		const alone = { _id, name, email, message, sentAt, seen };
		expect(readProposals({ proposals: [alone], more: false })?.proposals).toEqual([alone]);
		const silent = { _id, name, email, job, score, sentAt, seen };
		expect(readProposals({ proposals: [silent], more: false })?.proposals).toEqual([silent]);
		// Its score, of a job description nobody can read anymore, says nothing
		expect(
			readProposals({ proposals: [{ ...answer, job: { deleted: true } }], more: false })
				?.proposals[0]
		).toEqual({ ...alone, job: { deleted: true } });
	});

	it('fails closed: an answer that is not one, or one proposal that does not read', () => {
		for (const value of [undefined, null, 'x', {}, { proposals: 'x' }, { proposals: [null] }]) {
			expect(readProposals(value)).toBeUndefined();
		}
		// Left out without a word, it would be marked seen with the others
		for (const broken of [
			{ ...answer, _id: 'nope' },
			{ ...answer, name: ' ' },
			{ ...answer, email: 12 },
			{ ...answer, sentAt: 'yesterday' }
		]) {
			expect(readProposals({ proposals: [answer, broken], more: false })).toBeUndefined();
		}
	});

	it('leaves out a job or a score that does not read, never who wrote', () => {
		for (const job of [{}, { ...answer.job, _id: '../x' }, { ...answer.job, status: 'hiring' }]) {
			const read = readProposals({ proposals: [{ ...answer, job }], more: false })?.proposals[0];
			expect(read).toMatchObject({ name: answer.name, email: answer.email });
			expect(read).not.toHaveProperty('job');
			expect(read).not.toHaveProperty('score');
		}
		const read = readProposals({ proposals: [{ ...answer, score: 140 }], more: false });
		expect(read?.proposals[0]).not.toHaveProperty('score');
		// A link only when the API says that the page opens
		const closed = { ...answer, job: { ...answer.job, readable: 'yes' } };
		expect(readProposals({ proposals: [closed], more: false })?.proposals[0].job).toMatchObject({
			readable: false
		});
	});
});

describe('loadProposals and removeProposal', () => {
	it('read the list, and say why it could not be read', async () => {
		api.list.mockResolvedValue(answered({ proposals: [answer], more: false }));
		expect(await loadProposals()).toEqual({
			ok: true,
			proposals: [answer],
			more: false,
			emails: noEmails
		});
		api.list.mockResolvedValue(answered({ items: [] }));
		expect(await loadProposals()).toEqual({ ok: false, failure: 'error' });
		api.list.mockResolvedValue(failure(401));
		expect(await loadProposals()).toEqual({ ok: false, failure: 'signed-out' });
		// Eden's answer of a request that got none
		api.list.mockResolvedValue(failure(503, new TypeError('Failed to fetch')));
		expect(await loadProposals()).toEqual({ ok: false, failure: 'network' });
		api.list.mockRejectedValue(new TypeError('Failed to fetch'));
		expect(await loadProposals()).toEqual({ ok: false, failure: 'network' });
	});

	it('remove one, and tell one gone already from a failure', async () => {
		api.remove.mockResolvedValue(answered({ id: PROPOSAL_ID }));
		expect(await removeProposal(answer)).toEqual({ ok: true });
		expect(api.remove).toHaveBeenCalledWith(PROPOSAL_ID, { until: answer.sentAt });
		api.remove.mockResolvedValue(failure(409, 'This proposal was sent again since you read it'));
		expect(await removeProposal(answer)).toEqual({ ok: false, failure: 'sent-again' });
		api.remove.mockResolvedValue(failure(404, 'This proposal no longer exists'));
		expect(await removeProposal(answer)).toEqual({ ok: false, failure: 'gone' });
		api.remove.mockResolvedValue(failure(401));
		expect(await removeProposal(answer)).toEqual({ ok: false, failure: 'signed-out' });
		api.remove.mockResolvedValue(failure(500));
		expect(await removeProposal(answer)).toEqual({ ok: false, failure: 'error' });
	});
});

describe('the emails about new proposals', () => {
	it('are what the API says, and none when it says nothing readable', () => {
		const emails = { available: true, on: false };
		expect(readProposals({ proposals: [], more: false, emails })?.emails).toEqual(emails);
		for (const unreadable of [undefined, null, 'on', [], { available: 'yes', on: true }]) {
			expect(readProposalEmails(unreadable)).toEqual(noEmails);
		}
		// Sent, but not whether the owner wants them: no switch that could say the contrary
		expect(readProposalEmails({ available: true })).toEqual(noEmails);
	});

	it('are turned on or off, or it says why not', async () => {
		const emails = { available: true, on: false };
		api.emails.mockResolvedValue(answered({ emails }));
		expect(await setProposalEmails(false)).toEqual({ ok: true, emails });
		expect(api.emails).toHaveBeenCalledWith({ on: false }, { fetch: { credentials: 'include' } });
		// Not what was asked
		expect(await setProposalEmails(true)).toEqual({ ok: false, failure: 'error' });
		api.emails.mockResolvedValue(answered(null));
		expect(await setProposalEmails(false)).toEqual({ ok: false, failure: 'error' });
		api.emails.mockResolvedValue(failure(401));
		expect(await setProposalEmails(false)).toEqual({ ok: false, failure: 'signed-out' });
		api.emails.mockResolvedValue(failure(404));
		expect(await setProposalEmails(false)).toEqual({ ok: false, failure: 'error' });
		api.emails.mockRejectedValue(new TypeError('Failed to fetch'));
		expect(await setProposalEmails(false)).toEqual({ ok: false, failure: 'network' });
	});
});

describe('seenUntil', () => {
	const at = (sentAt: string, seen: boolean) => ({ ...answer, sentAt, seen }) as never;

	it('is the latest one listed, in whatever order, while one of them is new', () => {
		expect(
			seenUntil([
				at('2026-11-20T10:00:00.000Z', true),
				at('2026-11-21T09:00:00.000Z', true),
				at('2026-11-19T10:00:00.000Z', false)
			])
		).toBe('2026-11-21T09:00:00.000Z');
	});

	it('is nothing to mark when none is new, or none is listed', () => {
		expect(seenUntil([at('2026-11-20T10:00:00.000Z', true)])).toBeNull();
		expect(seenUntil([])).toBeNull();
	});
});

describe('the count of new proposals', () => {
	it('reads a whole number of proposals, and nothing else', () => {
		expect(readUnseen({ unseen: 2 })).toBe(2);
		for (const unseen of [-1, 1.5, '2', null, undefined]) {
			expect(readUnseen({ unseen })).toBeUndefined();
		}
		expect(readUnseen(null)).toBeUndefined();
	});

	it('goes off with an older API, to none once signed out, and stays after a failure', () => {
		const known = { off: false, unseen: 3 };
		expect(nextProposals(known, null, { unseen: 1 })).toEqual({ off: false, unseen: 1 });
		expect(nextProposals(known, null, 'x')).toEqual(known);
		expect(nextProposals(known, { status: 404 }, null)).toEqual({ off: true, unseen: 0 });
		expect(nextProposals(known, { status: 401 }, null)).toEqual({ off: false, unseen: 0 });
		expect(nextProposals(known, { status: 503 }, null)).toEqual(known);
	});

	it('drops the answer of a read before a sign-out, and never fails', async () => {
		let release: (value: unknown) => void = () => {};
		api.unseen.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
		const read = refreshProposals();
		resetProposals();
		release(answered({ unseen: 4 }));
		await read;
		expect(get(proposalsStore)).toEqual(initialProposals);

		api.unseen.mockRejectedValueOnce(new TypeError('Failed to fetch'));
		await refreshProposals();
		expect(get(proposalsStore)).toEqual(initialProposals);
	});

	describe('started by the header', () => {
		const listeners = new Set<() => void>();
		const visible = () => listeners.forEach((listener) => listener());

		beforeEach(() => {
			listeners.clear();
			// No DOM in these tests: what startProposals listens to
			vi.stubGlobal('document', {
				visibilityState: 'visible',
				addEventListener: (_: string, listener: () => void) => listeners.add(listener),
				removeEventListener: (_: string, listener: () => void) => listeners.delete(listener)
			});
			return () => vi.unstubAllGlobals();
		});

		it('reads at once and when the page comes back in view, until stopped', async () => {
			api.unseen.mockResolvedValue(answered({ unseen: 1 }));
			const stop = startProposals('ada');
			await vi.waitFor(() => expect(get(proposalsStore).unseen).toBe(1));
			api.unseen.mockResolvedValue(answered({ unseen: 2 }));
			visible();
			await vi.waitFor(() => expect(get(proposalsStore).unseen).toBe(2));
			stop();
			visible();
			expect(api.unseen).toHaveBeenCalledTimes(2);
		});

		it('never shows another account its count', async () => {
			api.unseen.mockResolvedValue(answered({ unseen: 5 }));
			startProposals('ada')();
			await vi.waitFor(() => expect(get(proposalsStore).unseen).toBe(5));
			// The same account on another page keeps it meanwhile
			api.unseen.mockReturnValue(new Promise(() => {}));
			startProposals('ada')();
			expect(get(proposalsStore).unseen).toBe(5);
			startProposals('bob')();
			expect(get(proposalsStore).unseen).toBe(0);
		});

		it('asks nothing more once the API was found without these routes', async () => {
			api.unseen.mockResolvedValue(failure(404, 'NOT_FOUND'));
			startProposals('ada');
			await vi.waitFor(() => expect(get(proposalsStore).off).toBe(true));
			visible();
			startProposals('bob');
			expect(api.unseen).toHaveBeenCalledTimes(1);
			expect(get(proposalsStore)).toEqual({ off: true, unseen: 0 });
		});

		it('marks what was shown, whatever a read asked before answers', async () => {
			api.unseen.mockResolvedValue(answered({ unseen: 2 }));
			startProposals('ada');
			await vi.waitFor(() => expect(get(proposalsStore).unseen).toBe(2));

			let release: (value: unknown) => void = () => {};
			api.unseen.mockReturnValue(new Promise((resolve) => (release = resolve)));
			const counted = refreshProposals();
			api.seen.mockResolvedValue(answered({ unseen: 0 }));
			await markProposalsSeen(answer.sentAt);
			expect(api.seen).toHaveBeenCalledWith({ until: answer.sentAt }, expect.anything());
			expect(get(proposalsStore).unseen).toBe(0);
			release(answered({ unseen: 2 }));
			await counted;
			expect(get(proposalsStore).unseen).toBe(0);

			// One that could not be marked changes nothing
			proposalsStore.set({ off: false, unseen: 1 });
			api.seen.mockResolvedValue(failure(500));
			await markProposalsSeen(answer.sentAt);
			api.seen.mockRejectedValue(new TypeError('Failed to fetch'));
			await markProposalsSeen(answer.sentAt);
			expect(get(proposalsStore).unseen).toBe(1);
		});

		it('never gives an account the count of the one that marked its own', async () => {
			api.unseen.mockResolvedValue(answered({ unseen: 1 }));
			startProposals('ada');
			let release: (value: unknown) => void = () => {};
			api.seen.mockReturnValue(new Promise((resolve) => (release = resolve)));
			const marked = markProposalsSeen(answer.sentAt);
			startProposals('bob');
			await vi.waitFor(() => expect(get(proposalsStore).unseen).toBe(1));
			release(answered({ unseen: 7 }));
			await marked;
			expect(get(proposalsStore).unseen).toBe(1);
		});
	});

	it('is said in both languages, feminine in French', () => {
		expect([unseenProposalsBadge(1), unseenProposalsLabel(1)]).toEqual(['1 new', '1 new proposal']);
		expect(unseenProposalsLabel(2)).toBe('2 new proposals');
		withLocale('fr', () => {
			expect([unseenProposalsBadge(1), unseenProposalsBadge(2)]).toEqual([
				'1 nouvelle',
				'2 nouvelles'
			]);
			expect(unseenProposalsLabel(2)).toBe('2 nouvelles propositions');
		});
	});

	it("goes in the account menu's name, after matching's own", () => {
		expect(menu.trigger.none('Mia', 0, false, 0)).toBe('Account menu: Mia');
		expect(menu.trigger.candidate('Mia', 0, false, 1)).toBe(
			'Account menu: Mia, Candidate space, 1 new proposal'
		);
		expect(menu.trigger.recruiter('Mia', 1, true, 2)).toBe(
			'Account menu: Mia, Recruiter space, 1 new mutual interest, 2 new proposals, new mutual interests in your recruiter space'
		);
		expect(withLocale('fr', () => menu.trigger.candidate('Mia', 0, false, 2))).toMatch(
			/, espace candidat, 2 nouvelles propositions$/
		);
	});
});

describe('a proposal’s job and the answer to it', () => {
	const job = answer.job as ProposedJob & { deleted: false };

	it('names the job with its company, when it has one', () => {
		expect(proposedJobTitle(job)).toBe('Senior Data Engineer · E2E Corp');
		expect(proposedJobTitle({ title: 'Data Engineer' })).toBe('Data Engineer');
	});

	it('says why a job has no link', () => {
		expect(proposedJobNote(job)).toBeNull();
		expect(proposedJobNote({ ...job, status: 'closed' })).toBeNull();
		expect(proposedJobNote({ deleted: true })).toBe('Their job description was deleted since.');
		expect(proposedJobNote({ ...job, status: 'draft', readable: false })).toMatch(/back to draft/);
		expect(proposedJobNote({ ...job, readable: false })).toMatch(/can no longer be opened/);
		expect(withLocale('fr', () => proposedJobNote({ deleted: true }))).toBe(
			"Son offre d'emploi a été supprimée depuis."
		);
	});

	it('writes to the sender about their job, and to nobody else', () => {
		expect(replyHref({ email: answer.email, job })).toBe(
			'mailto:rita@acme.example?subject=Your%20proposal%3A%20Senior%20Data%20Engineer'
		);
		expect(replyHref({ email: answer.email })).toBe(
			'mailto:rita@acme.example?subject=Your%20proposal'
		);
		expect(replyHref({ email: answer.email, job: { deleted: true } })).toBe(
			'mailto:rita@acme.example?subject=Your%20proposal'
		);
		// Neither the address nor the title adds a recipient or a header
		const forged = replyHref({
			email: 'rita?bcc=eve&x,eve@acme.example',
			job: { ...job, title: 'Engineer&bcc=eve@evil.example\r\nBcc: x' }
		});
		expect(forged).toBe(
			'mailto:rita%3Fbcc%3Deve%26x%2Ceve@acme.example?subject=Your%20proposal%3A%20Engineer%26bcc%3Deve%40evil.example%0D%0ABcc%3A%20x'
		);
		// In French too, with plain spaces
		expect(withLocale('fr', () => replyHref({ email: answer.email, job }))).toBe(
			'mailto:rita@acme.example?subject=Votre%20proposition%20%3A%20Senior%20Data%20Engineer'
		);
	});
});
