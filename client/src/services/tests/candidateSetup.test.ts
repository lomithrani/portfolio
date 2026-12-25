import { describe, it, expect, vi, beforeEach } from 'vitest';

// vi.mock factories are hoisted: they cannot reference outer variables (but vi.hoisted ones)
const { mockReadinessGet } = vi.hoisted(() => ({ mockReadinessGet: vi.fn() }));

vi.mock('#services', () => ({
	portfolioTextApi: { me: { readiness: { get: mockReadinessGet } } }
}));

import {
	ADMIN_TABS,
	adminTab,
	adminTabSearch,
	copyText,
	defaultAdminTab,
	linkText,
	loadReadiness,
	missingEssentials,
	portfolioLink,
	readReadiness,
	setupItems,
	setupProgress,
	termsProgress,
	type Readiness
} from '../candidateSetup';

/** A portfolio just claimed: nothing set up, on a site that takes Google Calendar connections */
const NEW: Readiness = {
	domain: 'jane.doe',
	experiences: 0,
	perfectJob: {
		criteria: 0,
		essentials: { pay: false, workMode: false, place: false, contractTypes: false }
	},
	journey: { saved: false, types: ['meeting'], blocked: false, gate: false, meeting: true },
	calendar: { configured: true, connected: false, reconnect: false, enabledSchedules: 0 }
};

/** Everything set up: experiences, the pay rated, the gate journey, a calendar to book in */
const READY: Readiness = {
	domain: 'jane.doe',
	experiences: 3,
	perfectJob: {
		criteria: 4,
		essentials: { pay: true, workMode: true, place: true, contractTypes: true }
	},
	journey: {
		saved: true,
		types: ['note', 'job', 'job-match', 'meeting'],
		blocked: false,
		gate: true,
		meeting: true
	},
	calendar: { configured: true, connected: true, reconnect: false, enabledSchedules: 1 }
};

const done = (readiness: Readiness) =>
	Object.fromEntries(setupItems(readiness).map((item) => [item.id, item.done]));

describe('reading GET /me/readiness', () => {
	it('reads what the API answers', () => {
		expect(readReadiness(structuredClone(READY))).toEqual(READY);
		expect(readReadiness(structuredClone(NEW))).toEqual(NEW);
	});

	it('reads a missing or mistyped field as not set, and refuses what is not an answer', () => {
		expect(readReadiness(null)).toBeNull();
		expect(readReadiness('ready')).toBeNull();
		expect(readReadiness([])).toBeNull();
		expect(
			readReadiness({
				domain: 42,
				experiences: -1,
				perfectJob: { criteria: 2.5, essentials: { pay: 'yes' } },
				journey: { saved: 1, types: ['note', 7, 'meeting'], blocked: 'yes' },
				calendar: 'connected'
			})
		).toEqual({
			domain: null,
			experiences: 0,
			perfectJob: {
				criteria: 0,
				essentials: { pay: false, workMode: false, place: false, contractTypes: false }
			},
			journey: {
				saved: false,
				types: ['note', 'meeting'],
				blocked: false,
				gate: false,
				meeting: false
			},
			calendar: { configured: false, connected: false, reconnect: false, enabledSchedules: 0 }
		});
	});
});

describe('the checklist', () => {
	it('lists its items in order, none done for a new portfolio', () => {
		expect(setupItems(NEW).map((item) => item.id)).toEqual([
			'resume',
			'perfectJob',
			'journey',
			'calendar'
		]);
		expect(done(NEW)).toEqual({
			resume: false,
			perfectJob: false,
			journey: false,
			calendar: false
		});
		expect(setupProgress(NEW)).toEqual({ done: 0, total: 3, complete: false });
		expect(setupProgress(READY)).toEqual({ done: 3, total: 3, complete: true });
	});

	it('counts the experiences once there is one', () => {
		expect(done({ ...NEW, experiences: 1 }).resume).toBe(true);
	});

	it('asks for the pay first, and suggests the other essentials', () => {
		const contracts = {
			...NEW,
			perfectJob: { criteria: 1, essentials: { ...NEW.perfectJob.essentials, contractTypes: true } }
		};
		expect(done(contracts).perfectJob).toBe(false);
		expect(missingEssentials(contracts)).toEqual(['pay', 'workMode', 'place']);

		const pay = {
			...NEW,
			perfectJob: { criteria: 1, essentials: { ...NEW.perfectJob.essentials, pay: true } }
		};
		expect(done(pay).perfectJob).toBe(true);
		expect(missingEssentials(pay)).toEqual(['workMode', 'place', 'contractTypes']);
		expect(missingEssentials(READY)).toEqual([]);
	});

	it('counts the journey once the owner chose one that leads to a meeting', () => {
		// The default journey (a meeting alone, never saved)
		expect(done(NEW).journey).toBe(false);
		// The meeting alone, chosen
		expect(done({ ...NEW, journey: { ...NEW.journey, saved: true } }).journey).toBe(true);
		expect(done({ ...NEW, journey: READY.journey }).journey).toBe(true);
		// Saved, but it leads nowhere a recruiter can book
		expect(
			done({
				...NEW,
				journey: { saved: true, types: ['note'], blocked: false, gate: false, meeting: false }
			}).journey
		).toBe(false);
		// A step before the meeting is not available anymore: recruiters never reach it
		expect(
			done({
				...NEW,
				journey: {
					saved: true,
					types: ['interview', 'meeting'],
					blocked: true,
					gate: false,
					meeting: false
				}
			}).journey
		).toBe(false);
	});

	it('has the calendar done once connected with a meeting type open', () => {
		const calendar = (changes: Partial<Readiness['calendar']>) =>
			done({ ...NEW, calendar: { ...READY.calendar, ...changes } }).calendar;
		expect(calendar({})).toBe(true);
		expect(calendar({ enabledSchedules: 0 })).toBe(false);
		expect(calendar({ connected: false })).toBe(false);
		expect(calendar({ connected: false, reconnect: true })).toBe(false);
	});

	it('never waits for the calendar: it is optional, open or not', () => {
		const item = (readiness: Readiness) =>
			setupItems(readiness).find((item) => item.id === 'calendar');
		// Never connected, or connected without hours to book: offered, never counted
		for (const calendar of [
			NEW.calendar,
			{ ...NEW.calendar, connected: true },
			{ ...READY.calendar, enabledSchedules: 0 }
		]) {
			const site = { ...READY, calendar };
			expect(item(site)).toEqual({ id: 'calendar', done: false, available: true, counted: false });
			expect(setupProgress(site)).toEqual({ done: 3, total: 3, complete: true });
			expect(termsProgress(site)).toEqual({ done: 2, total: 2, complete: true });
		}
		// Open, it adds nothing to the count either
		expect(item(READY)).toEqual({ id: 'calendar', done: true, available: true, counted: false });
	});

	it('counts the calendar as to do once Google refused the access the owner had given', () => {
		const broken = {
			...READY,
			calendar: { ...READY.calendar, connected: false, reconnect: true }
		};
		expect(setupItems(broken).find((item) => item.id === 'calendar')).toEqual({
			id: 'calendar',
			done: false,
			available: true,
			counted: true
		});
		expect(setupProgress(broken)).toEqual({ done: 3, total: 4, complete: false });
		expect(termsProgress(broken)).toEqual({ done: 2, total: 3, complete: false });
	});

	it('has nothing to offer for the calendar on a site that takes no Google Calendar', () => {
		for (const reconnect of [false, true]) {
			const site = { ...READY, calendar: { ...NEW.calendar, configured: false, reconnect } };
			const calendar = setupItems(site).find((item) => item.id === 'calendar');
			expect(calendar).toEqual({
				id: 'calendar',
				done: false,
				available: false,
				counted: false
			});
			expect(setupProgress(site)).toEqual({ done: 3, total: 3, complete: true });
			expect(termsProgress(site)).toEqual({ done: 2, total: 2, complete: true });
		}
	});

	it('says how far the terms are, the experiences apart', () => {
		expect(termsProgress(NEW)).toEqual({ done: 0, total: 2, complete: false });
		expect(termsProgress({ ...READY, experiences: 0 })).toEqual({
			done: 2,
			total: 2,
			complete: true
		});
		expect(setupProgress({ ...READY, experiences: 0 })).toEqual({
			done: 2,
			total: 3,
			complete: false
		});
	});
});

describe('the admin page’s tabs', () => {
	it('reads the tab an address names, and nothing else', () => {
		for (const tab of ADMIN_TABS) expect(adminTab(tab)).toBe(tab);
		// The account menu's "Share your link" opens the Share tab
		expect(adminTab('share')).toBe('share');
		expect(adminTab('Start')).toBeUndefined();
		expect(adminTab('sharing')).toBeUndefined();
		expect(adminTab('')).toBeUndefined();
		expect(adminTab(null)).toBeUndefined();
		expect(adminTab(undefined)).toBeUndefined();
	});

	it('opens on "Get started" until the checklist is complete', () => {
		expect(defaultAdminTab(NEW)).toBe('start');
		expect(defaultAdminTab({ ...READY, experiences: 0 })).toBe('start');
		expect(defaultAdminTab(READY)).toBe('appearance');
		// Everything but the calendar, which is optional
		expect(defaultAdminTab({ ...READY, calendar: NEW.calendar })).toBe('appearance');
		// Its access refused since: the checklist says what broke
		expect(
			defaultAdminTab({
				...READY,
				calendar: { ...READY.calendar, connected: false, reconnect: true }
			})
		).toBe('start');
		// Not read: the tab says why
		expect(defaultAdminTab(null)).toBe('start');
	});

	it('keeps the tab shown in the address, with its other parameters', () => {
		expect(adminTabSearch('', 'start')).toBe('tab=start');
		expect(adminTabSearch('?tab=start', 'workflows')).toBe('tab=workflows');
		// The other parameters stay, in their order; the tab comes last
		expect(adminTabSearch('?lang=fr&tab=perfect-job', 'workflows')).toBe('lang=fr&tab=workflows');
		expect(adminTabSearch('?tab=start&lang=fr&a=1', 'share')).toBe('lang=fr&a=1&tab=share');
		expect(adminTabSearch('?lang=fr', 'appointments')).toBe('lang=fr&tab=appointments');
		// Already there: the address stays
		expect(adminTabSearch('?tab=share', 'share')).toBeNull();
		expect(adminTabSearch('?lang=fr&tab=share', 'share')).toBeNull();
		// Named twice (the first one opens the page): written once
		expect(adminTabSearch('?tab=start&tab=share', 'share')).toBe('tab=share');
		expect(adminTabSearch('?tab=share&tab=share', 'share')).toBe('tab=share');
		// An unknown one is replaced
		expect(adminTabSearch('?tab=sharing', 'share')).toBe('tab=share');
	});
});

describe('the link', () => {
	it('is the portfolio’s address on this site', () => {
		expect(portfolioLink('https://portfolio.example', 'jane.doe')).toBe(
			'https://portfolio.example/jane.doe'
		);
		expect(portfolioLink('http://localhost:4173/', 'e2e-owner')).toBe(
			'http://localhost:4173/e2e-owner'
		);
		expect(linkText('https://portfolio.example/jane.doe')).toBe('portfolio.example/jane.doe');
	});

	it('is copied, or says it could not be', async () => {
		const writeText = vi.fn(async () => {});
		expect(await copyText('https://portfolio.example/jane.doe', { writeText })).toBe(true);
		expect(writeText).toHaveBeenCalledWith('https://portfolio.example/jane.doe');

		const refused = vi.fn(async () => {
			throw new DOMException('Not allowed', 'NotAllowedError');
		});
		expect(await copyText('x', { writeText: refused })).toBe(false);
		// No clipboard (an insecure page), or one without writeText
		expect(await copyText('x', null)).toBe(false);
		expect(await copyText('x', {} as Pick<Clipboard, 'writeText'>)).toBe(false);
	});

	it('is copied with the browser’s clipboard when none is given', async () => {
		const writeText = vi.fn(async () => {});
		vi.stubGlobal('navigator', { clipboard: { writeText } });
		try {
			expect(await copyText('https://portfolio.example/jane.doe')).toBe(true);
			expect(writeText).toHaveBeenCalledWith('https://portfolio.example/jane.doe');
			vi.stubGlobal('navigator', {});
			expect(await copyText('x')).toBe(false);
		} finally {
			vi.unstubAllGlobals();
		}
	});
});

describe('loadReadiness', () => {
	beforeEach(() => mockReadinessGet.mockReset());

	it('reads the readiness for the signed-in account, with its cookie', async () => {
		mockReadinessGet.mockResolvedValue({ data: READY, error: null });
		const signal = new AbortController().signal;
		expect(await loadReadiness(signal)).toEqual({ ok: true, readiness: READY });
		expect(mockReadinessGet).toHaveBeenCalledWith({
			fetch: { credentials: 'include', signal }
		});
	});

	it('reports an expired session, and leaves signing out to the caller', async () => {
		mockReadinessGet.mockResolvedValue({
			data: null,
			error: { status: 401, value: 'Unauthorized' }
		});
		expect(await loadReadiness()).toEqual({ ok: false, reason: 'session-expired' });
	});

	it('tells a request that got no answer from an answer that is an error', async () => {
		// Eden Treaty turns a fetch that failed into a 503 whose value is the fetch error
		mockReadinessGet.mockResolvedValue({
			data: null,
			error: { status: 503, value: new TypeError('Failed to fetch') }
		});
		expect(await loadReadiness()).toEqual({ ok: false, reason: 'network' });
		mockReadinessGet.mockRejectedValue(new TypeError('Failed to fetch'));
		expect(await loadReadiness()).toEqual({ ok: false, reason: 'network' });

		mockReadinessGet.mockResolvedValue({
			data: null,
			error: { status: 500, value: 'Internal error' }
		});
		expect(await loadReadiness()).toEqual({ ok: false, reason: 'error' });
		mockReadinessGet.mockResolvedValue({
			data: null,
			error: { status: 503, value: 'Service Unavailable' }
		});
		expect(await loadReadiness()).toEqual({ ok: false, reason: 'error' });
	});

	it('takes an answer that is not a readiness as an error', async () => {
		for (const data of [null, 'ready', [READY], 42]) {
			mockReadinessGet.mockResolvedValue({ data, error: null });
			expect(await loadReadiness(), JSON.stringify(data)).toEqual({ ok: false, reason: 'error' });
		}
		// A readiness with fields missing reads as nothing set (readReadiness)
		mockReadinessGet.mockResolvedValue({ data: { domain: 'jane.doe' }, error: null });
		const result = await loadReadiness();
		expect(result.ok && result.readiness.experiences).toBe(0);
	});
});
