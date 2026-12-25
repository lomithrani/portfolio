import { describe, it, expect, vi } from 'vitest';
import { render } from 'svelte/server';
import { withLocale } from 'portfolio-common';
import type { Readiness } from '#services/candidateSetup.ts';
import type { DiscoveryStatus } from '#services/matching.ts';

// The owner's calendar is optional in the admin's tabs as they render: "Get started" never counts it
// (unless Google refused the access given), the Share tab sends recruiters to the page for
// recruiters without it, and the Appointments tab says so whatever the calendar's state. The counts
// are candidateSetup.test.ts's, the texts to copy shareKit.test.ts's

vi.mock('#services', () => ({ portfolioApi: {}, portfolioTextApi: {} }));
vi.mock('$app/state', () => ({
	page: { url: new URL('https://portfolio.example/jane.doe/admin?tab=start') }
}));

const { default: StartTab } = await import('./StartTab.svelte');
const { default: ShareTab } = await import('./ShareTab.svelte');
const { default: AppointmentsTab } = await import('./AppointmentsTab.svelte');

/** The markup's text, as a reader gets it: tags dropped, spaces collapsed */
const textOf = (body: string) =>
	body
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&#39;/g, "'")
		.replace(/&quot;/g, '"')
		.replace(/&amp;/g, '&')
		.replace(/[\s\u00a0\u202f]+/g, ' ')
		.replace(/ ([.,])/g, '$1')
		.trim();

const NO_CALENDAR = { configured: true, connected: false, reconnect: false, enabledSchedules: 0 };
const OPEN_CALENDAR = { configured: true, connected: true, reconnect: false, enabledSchedules: 1 };
const REFUSED = { configured: true, connected: false, reconnect: true, enabledSchedules: 1 };
const NO_GOOGLE = { ...NO_CALENDAR, configured: false };

const GATE = {
	saved: true,
	types: ['note', 'job', 'job-match', 'meeting'],
	blocked: false,
	gate: true,
	meeting: true
};
const MEETING = { saved: true, types: ['meeting'], blocked: false, gate: false, meeting: true };

const readiness = (
	calendar: Readiness['calendar'],
	journey: Readiness['journey'] = GATE
): Readiness => ({
	domain: 'jane.doe',
	experiences: 2,
	perfectJob: {
		criteria: 4,
		essentials: { pay: true, workMode: true, place: true, contractTypes: true }
	},
	journey,
	calendar
});

const VISIBLE: DiscoveryStatus = {
	state: 'off',
	enabledAt: null,
	consentExpiresAt: null,
	missing: ['calendar', 'schedule'],
	minScore: 70,
	card: { headline: null, hiddenExperiences: [] }
};

const start = (setup: Readiness, discovery: DiscoveryStatus | null = null) => {
	const { body } = render(StartTab, {
		props: {
			domainName: 'jane.doe',
			readiness: setup,
			status: 'ready',
			loadError: '',
			reload: () => {},
			openTab: () => {},
			journeyChanged: () => false,
			journeySaved: () => true,
			onJourneySaved: async () => {},
			discovery
		}
	});
	/** An item of the checklist: its state and its text */
	const item = (id: string) => {
		const from = body.indexOf(`data-item="${id}"`);
		const markup = body.slice(from, body.indexOf('</li>', from));
		return {
			state: /data-state="([^"]*)"/.exec(markup)?.[1],
			markup,
			text: textOf(markup.slice(markup.indexOf('>') + 1))
		};
	};
	return { text: textOf(body), item };
};

const share = (setup: Readiness) => {
	const { body } = render(ShareTab, {
		props: {
			domainName: 'jane.doe',
			readiness: setup,
			failure: null,
			reload: () => {},
			shown: true,
			openTab: () => {}
		}
	});
	return textOf(body);
};

const RECEIVED = 'href="/opportunities/received"';

describe('"Get started"', () => {
	it('shows the calendar as optional, and what recruiters do without it', () => {
		const { text, item } = start(readiness(NO_CALENDAR));
		expect(text).toContain('3 of 3 done');
		const calendar = item('calendar');
		expect(calendar.state).toBe('optional');
		expect(calendar.text).toContain('Your calendar (optional) Optional');
		expect(calendar.text).toContain(
			'It lets recruiters book a time that is free in your calendar, which avoids conflicts'
		);
		expect(calendar.text).toContain(
			'Without an open calendar, recruiters go through your steps and send you their proposal, which you read on your page Proposals received.'
		);
		expect(calendar.markup).toContain(RECEIVED);
		expect(calendar.text).toContain('Open my calendar settings');
		// Only while matching is available, which still asks for it
		expect(calendar.text).not.toContain('Needed to be found by recruiters');
		expect(start(readiness(NO_CALENDAR), VISIBLE).item('calendar').text).toContain(
			'Needed to be found by recruiters.'
		);
		// Its number is not one of the checklist's: the link follows the three counted
		expect(item('share').text).toMatch(/^4 Your link/);
		expect(item('journey').text).toContain(
			'Until your calendar is open, recruiters go through your steps, then send you their proposal without booking a time.'
		);
	});

	it('says it in French too', () => {
		withLocale('fr', () => {
			const { item } = start(readiness(NO_CALENDAR, MEETING), VISIBLE);
			expect(item('calendar').text).toContain('Votre agenda (facultatif) Facultatif');
			expect(item('calendar').text).toContain(
				'Sans agenda ouvert, les recruteurs suivent vos étapes et vous envoient leur proposition, que vous lisez sur votre page Propositions reçues.'
			);
			expect(item('calendar').text).toContain('Nécessaire pour être visible des recruteurs.');
			expect(item('journey').text).toContain(
				"Tant que votre agenda n'est pas ouvert, les recruteurs vous envoient leur proposition sans réserver de créneau."
			);
		});
	});

	it('has the calendar done once open, and says nothing more of it', () => {
		const { text, item } = start(readiness(OPEN_CALENDAR), VISIBLE);
		expect(text).toContain('3 of 3 done');
		expect(item('calendar').state).toBe('done');
		expect(item('calendar').text).not.toMatch(/Optional|proposal|Needed/);
		expect(item('journey').text).not.toContain('Until your calendar is open');
	});

	it('has the calendar to do once Google refused the access given', () => {
		const { text, item } = start(readiness(REFUSED));
		expect(text).toContain('3 of 4 done');
		expect(item('calendar').state).toBe('toDo');
		expect(item('calendar').text).toMatch(/^4 Your calendar \(to do\) Google refused the access/);
		expect(item('share').text).toMatch(/^5 Your link/);
	});

	it('offers nothing to set on a site that takes no calendar, where proposals are sent', () => {
		const { text, item } = start(readiness(NO_GOOGLE), VISIBLE);
		expect(text).toContain('3 of 3 done');
		expect(item('calendar').state).toBe('unavailable');
		expect(item('calendar').text).toContain('Online booking is not available on this site for now');
		expect(item('calendar').text).toContain('send you their proposal');
		expect(item('calendar').text).not.toMatch(/Open my calendar settings|Needed/);
	});

	it('promises no proposal where the steps never lead to the one that takes it', () => {
		const nowhere = { saved: true, types: [], blocked: false, gate: false, meeting: false };
		const blocked = { ...nowhere, types: ['gone', 'meeting'], blocked: true };
		for (const journey of [nowhere, blocked]) {
			const { item } = start(readiness(NO_CALENDAR, journey));
			expect(item('calendar').text).not.toContain('proposal');
			expect(item('journey').text).not.toContain('Until your calendar is open');
			expect(item('journey').text).toMatch(/send you their proposal\. (Ask|Remove)/);
		}
	});
});

describe('the Share tab', () => {
	it('sends recruiters to the page for recruiters without a calendar, and offers to open one', () => {
		const text = share(readiness(NO_CALENDAR));
		expect(text).toContain(
			'says they can send you their proposal there. Your calendar is not open'
		);
		expect(text).toContain('Open my calendar settings');
		expect(text).not.toContain('gives only your portfolio');
		// Nothing the owner can open on this site
		const site = share(readiness(NO_GOOGLE));
		expect(site).toContain('Online booking is not available on this site for now');
		expect(site).not.toContain('Open my calendar settings');
	});

	it('asks for the job in the reply where the steps do not, and leads to them', () => {
		const text = share(readiness(NO_CALENDAR, MEETING));
		expect(text).toContain('and gives your portfolio. Your page for recruiters does not ask');
		expect(text).toContain('Set my steps');
		expect(text).not.toMatch(/Open my calendar settings|gives only your portfolio/);
	});
});

describe('the Appointments tab', () => {
	it('says the calendar is optional and where proposals are read, before it is known', () => {
		const { body } = render(AppointmentsTab, { props: {} });
		expect(textOf(body)).toContain(
			'This is optional: when your steps end with a meeting, recruiters can send you their proposal there without booking a time, calendar connected or not. You read what they send on your page Proposals received.'
		);
		expect(body).toContain(RECEIVED);
	});
});
