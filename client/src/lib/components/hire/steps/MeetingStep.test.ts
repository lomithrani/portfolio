import { afterEach, describe, it, expect } from 'vitest';
import { render } from 'svelte/server';
import { LEGAL_VERSION, LOCALES, withLocale } from 'portfolio-common';
import { authenticationStore, sessionCheckedStore } from '#services/stores/index.ts';
import type { Journey, JourneyStep } from '#services/workflow.ts';
import MeetingStep from './MeetingStep.svelte';

// The meeting step as it first renders, for each visitor and calendar: a time booked, or a proposal
// sent without one. What a press does is in client/tests/hire-journey.test.ts

/** What a reader gets: tags dropped, spaces collapsed */
const readable = (html: string) =>
	html
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&#39;/g, "'")
		.replace(/[\s\u00a0\u202f]+/g, ' ')
		.replace(/ ([.,:)])/g, '$1')
		.trim();

const meeting = (view?: object): JourneyStep => ({
	id: 'meeting',
	type: 'meeting',
	status: view ? 'succeeded' : 'pending',
	...(view ? { view } : {})
});
const job: JourneyStep = {
	id: 'job',
	type: 'job',
	status: 'succeeded',
	view: {
		job: {
			_id: 'a'.repeat(24),
			title: 'Staff <b>Engineer</b>',
			company: 'Acme',
			status: 'open',
			sharedAt: '2026-12-20T10:00:00.000Z'
		}
	}
};

const html = (
	journey: Journey,
	{
		bookable = null,
		provisional = false
	}: { bookable?: boolean | null; provisional?: boolean } = {}
) =>
	render(MeetingStep, {
		props: {
			step: journey.steps[journey.steps.length - 1],
			journey,
			domainName: 'louis',
			ownerName: 'Louis',
			address: new URL('https://portfolio.example/louis/hire'),
			provisional,
			submit: async () => ({ ok: true as const }),
			reload: () => {},
			locked: () => {},
			succeeded: () => {},
			bookable,
			schedulesFound: () => {}
		}
	}).body;

const signIn = (termsVersion?: string) => {
	authenticationStore.set({
		user: {
			_id: 'b'.repeat(24),
			name: 'Rita',
			surname: 'Recruiter',
			email: 'rita@example.com',
			...(termsVersion ? { termsVersion } : {})
		},
		expires: Math.floor(Date.now() / 1000) + 3600
	});
	sessionCheckedStore.set(true);
};
afterEach(() => {
	authenticationStore.set({ user: undefined, expires: undefined });
	sessionCheckedStore.set(false);
});

describe('MeetingStep', () => {
	it('asks who sends a proposal to sign in, and says why', () => {
		sessionCheckedStore.set(true);
		const text = readable(html({ steps: [meeting()] }, { bookable: false }));
		expect(text).toContain(
			"Sign in to send your proposal: Louis can answer at your account's email address."
		);
		expect(text).toContain('Sign in with Google');
		expect(text).toContain('Already sent one? Sign in to find it.');
		expect(text).not.toMatch(/book|calendar|time slot/i);
	});

	it('says everything the owner gets before it is sent, the message optional with a job', () => {
		signIn(LEGAL_VERSION);
		const page = html({ steps: [job, meeting()] }, { bookable: false });
		expect(readable(page)).toContain(
			'Louis gets Staff &lt;b>Engineer&lt;/b> · Acme, your name and your email address, rita@example.com. Prefer another address? Put it in your message.'
		);
		expect(page).toContain('value="Rita Recruiter"');
		expect(readable(page)).toContain('Your message (optional)');
		// The score too, on a journey that scores the job
		const jobMatch: JourneyStep = { id: 'job-match', type: 'job-match', status: 'succeeded' };
		expect(readable(html({ steps: [job, jobMatch, meeting()] }, { bookable: false }))).toContain(
			'Acme with its score out of 100, your name and your email address, rita@example.com.'
		);
		// Nothing was sent: nothing to go back to
		expect(readable(page)).not.toContain('Cancel');
		// The address is read, never typed: no field for it
		expect(page).not.toMatch(/type="email"/);
		// The terms are accepted: no box
		expect(page).not.toContain('type="checkbox"');
	});

	it('asks for a message without a job, and for the terms in force when they are not accepted', () => {
		signIn();
		const page = html({ steps: [meeting()] }, { bookable: false });
		expect(readable(page)).toContain('Your message *');
		expect(page).toContain('type="checkbox"');
	});

	it('offers both ways while the calendar can be booked, or while that is not known', () => {
		signIn(LEGAL_VERSION);
		for (const bookable of [true, null]) {
			const page = html({ steps: [meeting()] }, { bookable });
			expect(readable(page)).toContain('How would you like to go on?');
			expect(page.match(/type="radio"/g)).toHaveLength(2);
			// The booking first
			expect(page).toMatch(/<input[^>]*value="book"[^>]*checked/);
			expect(page).not.toContain('data-send-proposal');
		}
	});

	it('says what was sent, to let its owner know, and how to change it', () => {
		signIn(LEGAL_VERSION);
		const sent = meeting({ sentAt: '2026-12-24T10:00:00.000Z' });
		const text = readable(html({ steps: [job, sent] }, { bookable: false }));
		// With the job it is about
		expect(text).toContain('Proposal sent Staff &lt;b>Engineer&lt;/b> · Acme Sent on');
		expect(text).toContain(
			'Sent on 24 Dec 2026: Louis reads it on Portfolio, and can answer at rita@example.com.'
		);
		// Whether an email tells its owner is not the sender's to know
		expect(text).toContain('If you are already in touch, let them know it is there.');
		expect(text).not.toMatch(/email(?!\.)/i);
		expect(text).toContain('Change it and send it again');
		expect(text).not.toContain('Book a time too');
		expect(readable(html({ steps: [job, sent] }, { bookable: true }))).toContain('Book a time too');
	});

	it('offers another proposal, not a change, once the owner asks for no job anymore', () => {
		signIn(LEGAL_VERSION);
		const sent = meeting({ sentAt: '2026-12-24T10:00:00.000Z', sentApart: true });
		const text = readable(html({ steps: [sent] }, { bookable: false }));
		expect(text).toContain('Proposal sent Sent on 24 Dec 2026');
		expect(text).toContain('Send another proposal');
		expect(text).not.toContain('Change it and send it again');
		expect(
			withLocale('fr', () => readable(html({ steps: [sent] }, { bookable: false })))
		).toContain('Envoyer une autre proposition');
	});

	it('is for this job: what was sent about another one leaves the form to fill in', () => {
		signIn(LEGAL_VERSION);
		const step = { ...meeting({ otherJob: true }), status: 'pending' as const };
		const page = html({ steps: [job, step] }, { bookable: false });
		expect(page).toContain('data-send-proposal');
		expect(page).not.toContain('data-proposal-sent');
	});

	it('gives the owner no form on their own page, but where they read what is sent', () => {
		signIn(LEGAL_VERSION);
		const page = html({ steps: [job, meeting()], own: true }, { bookable: false });
		expect(page).toContain('data-proposal-preview');
		expect(page).toContain('href="/opportunities/received"');
		expect(page).not.toMatch(/<(form|input|textarea)/);
	});

	it('holds its place until the visitor is known, without a word nor a control', () => {
		for (const provisional of [true, false]) {
			if (provisional) signIn(LEGAL_VERSION);
			else sessionCheckedStore.set(false);
			const page = html({ steps: [meeting()] }, { bookable: false, provisional });
			expect(page).toMatch(/class="placeholder[^"]*noscript:hidden/);
			expect(page).not.toMatch(/<(form|button|input|textarea)/);
			expect(readable(page)).toBe('');
		}
	});

	it('speaks of no booking in either language while nobody can book', () => {
		for (const locale of LOCALES) {
			signIn();
			const views = [undefined, { sentAt: '2026-12-24T10:00:00.000Z' }];
			for (const view of views) {
				const text = withLocale(locale, () =>
					readable(html({ steps: [job, meeting(view)] }, { bookable: false }))
				);
				expect(text).not.toMatch(/\bbook|calendar|time slot|réserv|agenda|créneau/i);
			}
		}
	});
});
