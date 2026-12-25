import { expect, test, type Page } from '@playwright/test';
import {
	JWT_SECRET,
	blockGoogle,
	candidateSession,
	gotoHydrated,
	ownerSession,
	signIn,
	toasts,
	type OwnerSession
} from './support/owner';
import { stubApi, type StubAnswer } from './support/api';

// The owner's side of the proposals recruiters send from a page for recruiters without booking a
// time: "Proposals received" (/opportunities/received) and its count in the account menu. Signed in
// as the owner of 'e2e-shared' (seeded by `bun run --cwd server seed:e2e`; the tests may read it,
// never change it), whose account and proposals are answered in the browser (GET /isLogged, PUT
// /me/mode, /proposals*): nothing is sent, marked seen or removed for real. A proposal that goes
// through the API, from the recruiter to the owner, is in hire-journey.test.ts. None of it depends
// on matching: it runs the same with MATCHING on or off.

test.skip(!JWT_SECRET, 'Set JWT_SECRET to the API’s secret to sign in as the e2e owner');

const DOMAIN = 'e2e-shared';
const LIST = '/opportunities/received';
const JOB_ID = '65e2e00000000000000000bb';

/** What the stubs read of a proposal; the page reads the rest */
type ProposalAnswer = { sentAt: string; seen: boolean; [field: string]: unknown };

/** Proposals as GET /proposals answers them, the latest first */
const rita = {
	_id: '65e2e00000000000000000e1',
	name: 'Rita Recruiter',
	email: 'rita@acme.example',
	message: 'Hello,\nare you free <b>on Tuesday</b>?',
	job: {
		deleted: false,
		_id: JOB_ID,
		title: 'Senior Data Engineer',
		company: 'E2E Corp',
		status: 'closed',
		readable: true
	},
	score: 86,
	sentAt: '2026-11-20T10:00:00.000Z',
	seen: false
};
const paul = {
	_id: '65e2e00000000000000000e2',
	name: 'Paul Martin',
	email: 'paul@acme.example',
	message: 'About the job we talked about.',
	job: { deleted: true },
	sentAt: '2026-11-19T10:00:00.000Z',
	seen: false
};
const nina = {
	_id: '65e2e00000000000000000e3',
	name: 'Nina Petit',
	email: 'nina@acme.example',
	job: {
		deleted: false,
		_id: '65e2e00000000000000000cc',
		title: 'Platform Engineer',
		status: 'draft',
		readable: false
	},
	sentAt: '2026-11-18T10:00:00.000Z',
	seen: true
};

let owner: OwnerSession;

test.beforeAll(async () => {
	owner = await ownerSession(DOMAIN);
});

test.beforeEach(async ({ page }) => {
	await blockGoogle(page);
});

/** The e2e-shared owner's account, answered in the browser: it stays as seeded */
const signInAsOwner = async (page: Page) => {
	// The space recorded is the account's from then on, as the API keeps it
	let user: Record<string, unknown> = {
		_id: owner.ownerId,
		email: 'e2e.shared@example.com',
		domain: DOMAIN
	};
	await stubApi(page, 'GET', '/isLogged', () => ({
		json: { logged: true, user, expires: owner.exp }
	}));
	await stubApi(page, 'PUT', '/me/mode', (request) => {
		user = { ...user, activeMode: request.postDataJSON().mode };
		return { json: { user } };
	});
	await signIn(page, owner);
};

/**
 * The owner's proposals, answered in the browser as the API does: the list, how many are new, and
 * their being marked seen up to a date. Returns what the page asked
 */
const stubProposals = async (
	page: Page,
	proposals: ProposalAnswer[],
	emails = { available: false, on: true }
) => {
	const inbox = { proposals: [...proposals], more: false, emails };
	const unseen = () => ({ json: { unseen: inbox.proposals.filter(({ seen }) => !seen).length } });
	const lists = await stubApi(page, 'GET', '/proposals', () => ({ json: inbox }));
	const counts = await stubApi(page, 'GET', '/proposals/unseen', unseen);
	const marks = await stubApi(page, 'PUT', '/proposals/seen', (request) => {
		const { until } = request.postDataJSON();
		inbox.proposals = inbox.proposals.map((proposal) =>
			proposal.sentAt <= until ? { ...proposal, seen: true } : proposal
		);
		return unseen();
	});
	return { inbox, lists, counts, marks };
};

const trigger = (page: Page) => page.locator('[data-account-menu]');
const menuItem = (page: Page) => page.getByRole('menuitem', { name: /^Proposals received/ });
const card = (page: Page, proposal: { _id: string }) =>
	page.locator(`[data-proposal="${proposal._id}"]`);
/** The page comes back in view (another tab or window was in front) */
const backInView = (page: Page) =>
	page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

/** How far the page scrolls sideways (the window or the page's own scroller) */
const sidewaysScroll = (page: Page) =>
	page.evaluate(() => {
		const root = document.scrollingElement;
		const main = document.getElementById('page');
		return Math.max(
			root ? root.scrollWidth - root.clientWidth : 0,
			main ? main.scrollWidth - main.clientWidth : 0
		);
	});

test('the account menu counts the new proposals and leads to them, marked seen as they show', async ({
	page
}) => {
	await signInAsOwner(page);
	const { inbox, lists, marks } = await stubProposals(page, [rita, paul, nina]);
	await gotoHydrated(page, '/legal');

	// Said on the trigger, then on the item
	await expect(trigger(page)).toHaveAttribute('aria-label', /, 2 new proposals$/);
	await expect(page.locator('[data-unseen-dot]')).toBeVisible();
	await trigger(page).click();
	await expect(page.locator('[data-unseen-proposals]')).toContainText('2 new');
	await menuItem(page).click();

	await expect(page).toHaveURL(new RegExp(`${LIST}$`));
	await expect(page).toHaveTitle('Proposals received | Portfolio');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Proposals');
	await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /\bnoindex\b/);
	// What the page is, how long it keeps them, and that no email announces one
	await expect(page.getByText(/without booking a time/)).toBeVisible();
	await expect(page.getByText(/kept for 12 months at most/)).toContainText(
		'No email tells you when one arrives.'
	);
	await expect(page.locator('[data-proposal-emails]')).toHaveCount(0);

	await expect(page.locator('[data-proposal] h2')).toHaveText([rita.name, paul.name, nina.name]);
	const first = card(page, rita);
	await expect(first.locator('[data-proposal-email]')).toHaveText(rita.email);
	await expect(first.locator('time')).toHaveText(/^20\sNov\s2026$/);
	await expect(first.getByText('Scored 86 out of 100')).toBeVisible();
	await expect(
		first.getByRole('link', { name: 'Senior Data Engineer · E2E Corp' })
	).toHaveAttribute('href', `/opportunities/${JOB_ID}`);
	await expect(first.locator('[data-proposal-job]')).toContainText('Closed');
	// The message as text, with its line breaks
	const message = first.locator('[data-proposal-message]');
	await expect(message).toHaveText(rita.message);
	await expect(message).toHaveCSS('white-space', 'pre-line');
	await expect(first.locator('b')).toHaveCount(0);
	await expect(first.getByRole('link', { name: 'Reply by email: Rita Recruiter' })).toHaveAttribute(
		'href',
		'mailto:rita@acme.example?subject=Your%20proposal%3A%20Senior%20Data%20Engineer'
	);
	// A job deleted since, and one back to draft: no link to either
	await expect(card(page, paul).locator('[data-proposal-job]')).toHaveText(
		'Their job description was deleted since.'
	);
	await expect(card(page, nina).locator('[data-proposal-job]')).toContainText('Platform Engineer');
	await expect(card(page, nina).locator('[data-proposal-job-note]')).toContainText(
		'back to draft: you can no longer open it'
	);
	await expect(card(page, nina).locator('a[href^="/opportunities/"]')).toHaveCount(0);

	// Marked seen once, up to the latest one listed: the badge goes, "New" stays until read again
	await expect(page.locator('[data-unseen-dot]')).toHaveCount(0);
	await expect(trigger(page)).toHaveAttribute('aria-label', /, Candidate space$/);
	expect(marks.map((request) => request.postDataJSON())).toEqual([{ until: rita.sentAt }]);
	await expect(first.locator('[data-proposal-new]')).toHaveText('New');
	await expect(card(page, nina).locator('[data-proposal-new]')).toHaveCount(0);
	expect(lists).toHaveLength(1);

	// One more arrives: counted when the page comes back in view, listed by the menu's link
	const omar = { ...paul, _id: '65e2e00000000000000000e4', name: 'Omar Diaz' };
	inbox.proposals = [{ ...omar, sentAt: '2026-11-21T10:00:00.000Z' }, ...inbox.proposals];
	await backInView(page);
	await expect(trigger(page)).toHaveAttribute('aria-label', /, 1 new proposal$/);
	await trigger(page).click();
	await menuItem(page).click();
	await expect(card(page, omar).locator('[data-proposal-new]')).toBeVisible();
	await expect(first.locator('[data-proposal-new]')).toHaveCount(0);
	await expect(page.locator('[data-unseen-dot]')).toHaveCount(0);
	expect(marks).toHaveLength(2);
});

test('the emails about new ones are turned off and on, where the site sends them', async ({
	page
}) => {
	await signInAsOwner(page);
	const { inbox, lists } = await stubProposals(page, [rita], { available: true, on: true });
	const changes = await stubApi(page, 'PUT', '/proposals/emails', (request, index) => {
		if (index === 0) return { status: 500, text: 'Internal Server Error' };
		inbox.emails = { available: true, on: request.postDataJSON().on };
		return { json: { emails: inbox.emails } };
	});
	await gotoHydrated(page, LIST);

	const box = page.locator('[data-proposal-emails]');
	const choice = page.getByRole('checkbox', { name: /^Email me about new proposals/ });
	await expect(choice).toBeChecked();
	await expect(box).toContainText('Sent to e2e.shared@example.com.');
	await expect(page.getByText('No email tells you')).toHaveCount(0);

	// Not saved: it goes back, and says so
	await choice.focus();
	await page.keyboard.press('Space');
	await expect(box.getByRole('alert')).toHaveText(
		'Could not save your choice. Try again in a moment.'
	);
	await expect(choice).toBeChecked();
	await expect(choice).toBeFocused();

	await page.keyboard.press('Space');
	await expect(toasts(page)).toContainText('You will no longer be emailed about new proposals');
	await expect(choice).not.toBeChecked();
	await expect(choice).toBeFocused();
	await expect(box.getByRole('alert')).toHaveCount(0);
	expect(changes.map((request) => request.postDataJSON())).toEqual([{ on: false }, { on: false }]);

	// Read again, on this page and after a reload
	await trigger(page).click();
	await menuItem(page).click();
	await expect.poll(() => lists.length).toBe(2);
	await expect(choice).not.toBeChecked();
	await gotoHydrated(page, LIST);
	await expect(choice).not.toBeChecked();
	await box.getByText('Email me about new proposals').click();
	await expect(toasts(page)).toContainText('You will be emailed about new proposals');
	await expect(choice).toBeChecked();
});

test('removing one is asked first, and the focus never leaves the list', async ({ page }) => {
	await signInAsOwner(page);
	await stubProposals(page, [paul, nina]);
	let answer: StubAnswer = { status: 500, json: { message: 'Internal Server Error' } };
	const removals = await stubApi(page, 'DELETE', '/proposals/*', () => answer);
	await gotoHydrated(page, LIST);

	const remove = page.getByRole('button', { name: 'Remove: Paul Martin' });
	const dialog = page.getByRole('alertdialog', { name: 'Remove the proposal from Paul Martin?' });
	await remove.click();
	await expect(dialog).toContainText('you cannot undo this');
	await expect(dialog).toContainText('The person who sent it is not told.');
	// Cancelled: nothing asked, the focus back on the button
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(remove).toBeFocused();
	expect(removals).toHaveLength(0);

	// A failure stays in the dialog, to try again
	await remove.click();
	await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
	await expect(dialog.getByRole('alert')).toHaveText('Could not remove it. Try again in a moment.');
	await expect(card(page, paul)).toHaveCount(1);
	answer = { json: { id: paul._id } };
	await dialog.getByRole('button', { name: 'Try again' }).click();
	await expect(dialog).toHaveCount(0);
	await expect(card(page, paul)).toHaveCount(0);
	await expect(toasts(page).getByText('Proposal removed', { exact: true })).toBeVisible();
	await expect(card(page, nina).getByRole('heading')).toBeFocused();
	expect(new URL(removals[1].url()).pathname).toBe(`/proposals/${paul._id}`);
	// As the list showed it: one sent again since is not removed unread
	expect(removals[1].postDataJSON()).toEqual({ until: paul.sentAt });

	// The last one, removed from another tab already: the empty list says what comes next
	answer = { status: 404, text: 'This proposal no longer exists' };
	await page.getByRole('button', { name: 'Remove: Nina Petit' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click();
	await expect(toasts(page).getByText('This proposal was no longer there.')).toBeVisible();
	await expect(page.getByRole('heading', { name: 'No proposals right now' })).toBeFocused();
	await expect(page.getByRole('link', { name: 'See your page for recruiters' })).toHaveAttribute(
		'href',
		`/${DOMAIN}/hire`
	);
	await expect(page.getByRole('link', { name: 'Share your link' })).toHaveAttribute(
		'href',
		`/${DOMAIN}/admin?tab=share`
	);
});

test('one its sender changed meanwhile is not removed: the new one shows in its place', async ({
	page
}) => {
	await signInAsOwner(page);
	const { inbox, marks } = await stubProposals(page, [paul, nina]);
	await stubApi(page, 'DELETE', '/proposals/*', () => ({
		status: 409,
		text: 'This proposal was sent again since you read it: read it before you remove it'
	}));
	await gotoHydrated(page, LIST);
	// Read, and marked seen, before its sender changes it
	await expect(card(page, paul)).toContainText('About the job we talked about.');
	await expect.poll(() => marks.length).toBe(1);
	inbox.proposals = [
		{ ...paul, message: 'We raised the range.', sentAt: '2026-12-01T10:00:00.000Z', seen: false },
		nina
	];
	await page.getByRole('button', { name: 'Remove: Paul Martin' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click();
	await expect(page.getByRole('alertdialog')).toHaveCount(0);
	await expect(toasts(page)).toContainText(
		'Not removed: it was changed and sent again meanwhile. Here is the new one.'
	);
	await expect(card(page, paul)).toContainText('We raised the range.');
	await expect(card(page, paul).locator('[data-proposal-new]')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Remove: Paul Martin' })).toBeFocused();
});

test('one changed meanwhile that cannot be read again is never shown as the new one', async ({
	page
}) => {
	await signInAsOwner(page);
	await stubProposals(page, [paul]);
	let down = false;
	await stubApi(page, 'GET', '/proposals', () =>
		down ? { status: 503, text: 'Unavailable' } : undefined
	);
	await stubApi(page, 'DELETE', '/proposals/*', () => {
		down = true;
		return { status: 409, text: 'This proposal was sent again since you read it' };
	});
	await gotoHydrated(page, LIST);
	await page.getByRole('button', { name: 'Remove: Paul Martin' }).click();
	await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click();
	await expect(toasts(page)).toContainText('Reload the page to read the new one.');
	await expect(toasts(page)).not.toContainText('Here is the new one');
	await expect(card(page, paul)).toHaveCount(1);
});

test('loading, a failure to try again, and more than the page lists', async ({ page }) => {
	await signInAsOwner(page);
	await stubProposals(page, []);
	let release = () => {};
	const held = new Promise<void>((resolve) => (release = resolve));
	let answer: StubAnswer = { status: 500, json: { message: 'Internal Server Error' } };
	await stubApi(page, 'GET', '/proposals', async () => {
		await held;
		return answer;
	});
	await gotoHydrated(page, LIST);

	const main = page.locator('#page');
	await expect(main.getByRole('status')).toHaveText('Loading the proposals you received…');
	release();
	const failed = page.getByRole('heading', { name: 'Could not load the proposals you received' });
	await expect(failed).toBeVisible();
	// It fails again: the focus stays with what the page says
	await main.getByRole('button', { name: 'Try again' }).click();
	await expect(failed).toBeFocused();

	// An answer that is not a list is a failure too, never an empty list
	answer = { json: { proposals: [{ ...rita, email: null }], more: false } };
	await main.getByRole('button', { name: 'Try again' }).click();
	await expect(failed).toBeFocused();
	await expect(page.getByRole('heading', { name: 'No proposals right now' })).toHaveCount(0);

	answer = { json: { proposals: [nina], more: true } };
	await main.getByRole('button', { name: 'Try again' }).click();
	await expect(card(page, nina).getByRole('heading')).toBeFocused();
	await expect(page.locator('[data-proposals-more]')).toHaveText(
		'Only the latest 100 proposals are listed. Remove some to see the older ones.'
	);
});

test('the account menu always leads to the proposals, but on an API without them', async ({
	page
}) => {
	await signInAsOwner(page);
	// Matching off, as in production, and nothing new
	await stubApi(page, 'GET', '/me/notifications', () => ({ status: 404, text: 'NOT_FOUND' }));
	let answer: StubAnswer = { json: { unseen: 0 } };
	const counts = await stubApi(page, 'GET', '/proposals/unseen', () => answer);
	await gotoHydrated(page, '/legal');
	await expect.poll(() => counts.length).toBe(1);
	await trigger(page).click();
	await expect(menuItem(page)).toBeVisible();
	await expect(page.locator('[data-unseen-proposals]')).toHaveCount(0);
	await expect(page.locator('[data-unseen-dot]')).toHaveCount(0);

	// The web pages deployed before the API: nothing shows, and nothing is asked again
	answer = { status: 404, text: 'NOT_FOUND' };
	await gotoHydrated(page, '/legal/terms');
	await expect.poll(() => counts.length).toBe(2);
	await trigger(page).click();
	await expect(page.getByRole('menuitem', { name: 'Share your link' })).toBeVisible();
	await expect(menuItem(page)).toHaveCount(0);
	await expect(page.locator('[data-unseen-dot]')).toHaveCount(0);
	await backInView(page);
	await expect(menuItem(page)).toHaveCount(0);
	expect(counts).toHaveLength(2);
	// Still signed in
	await expect(trigger(page)).toBeVisible();
});

test('fits a phone, in French, whatever was typed', async ({ page }) => {
	await signInAsOwner(page);
	const long = 'Anticonstitutionnellement'.repeat(5);
	await stubProposals(
		page,
		[
			{
				...rita,
				name: `Marie-Christine ${long}`,
				email: `${long}@${long}.example`.toLowerCase(),
				message: `${long}\n${'https://www.entreprise.example/offres/'.repeat(6)}`,
				job: { ...rita.job, title: `Ingénieur ${long}`, company: long, status: 'on_hold' }
			},
			paul,
			nina
		],
		{ available: true, on: true }
	);
	await gotoHydrated(page, `${LIST}?lang=fr`);

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Propositions');
	await expect(trigger(page)).toHaveAttribute('aria-label', /^Menu du compte/);
	await expect(card(page, rita).locator('[data-proposal-new]')).toHaveText('Nouvelle');
	await expect(card(page, paul).locator('[data-proposal-job]')).toHaveText(
		"Son offre d'emploi a été supprimée depuis."
	);
	await expect(page.getByRole('link', { name: /^Répondre par e-mail/ })).toHaveCount(3);
	await expect(page.locator('[data-proposal-emails]')).toContainText(
		'Recevoir un e-mail pour les nouvelles propositions'
	);
	for (const width of [390, 320]) {
		await page.setViewportSize({ width, height: 844 });
		expect(await sidewaysScroll(page), `at ${width} px`).toBe(0);
	}
	await page.getByRole('button', { name: /^Retirer\s: Paul Martin$/ }).click();
	await expect(page.getByRole('alertdialog')).toContainText("n'en est pas informée");
	expect(await sidewaysScroll(page), 'with the dialog open').toBe(0);
});

test('signed out, it asks to sign in, and asks for nothing', async ({ page }) => {
	const { lists, counts } = await stubProposals(page, [rita]);
	await gotoHydrated(page, LIST);

	await expect(
		page.getByRole('heading', { name: 'Sign in to see the proposals you received' })
	).toBeVisible();
	await expect(
		page.locator('#page').getByRole('button', { name: 'Sign in with Google' })
	).toBeVisible();
	await expect(page.getByText(rita.name)).toHaveCount(0);
	expect([...lists, ...counts]).toEqual([]);
});

test('a session the API no longer knows asks to sign in again', async ({ page }) => {
	await signInAsOwner(page);
	await stubProposals(page, [rita]);
	await stubApi(page, 'GET', '/proposals', () => ({ status: 401, text: 'Unauthorized' }));
	await gotoHydrated(page, LIST);

	await expect(
		page.getByRole('heading', { name: 'Sign in to see the proposals you received' })
	).toBeVisible();
	await expect(toasts(page)).toContainText('Your session has ended.');
});

test('an account without a portfolio reads that proposals come through one', async ({ page }) => {
	// The e2e candidate: no portfolio (it reads only: nothing to answer)
	await signIn(page, await candidateSession());
	const { lists, counts } = await stubProposals(page, [rita]);
	await gotoHydrated(page, LIST);

	await expect(
		page.getByRole('heading', { name: 'Proposals come through a portfolio' })
	).toBeVisible();
	await expect(page.getByRole('link', { name: 'Create your portfolio' })).toHaveAttribute(
		'href',
		'/#create'
	);
	// Nor in its menu, and nothing is asked
	await trigger(page).click();
	await expect(page.getByRole('menuitem', { name: 'Account & privacy' })).toBeVisible();
	await expect(menuItem(page)).toHaveCount(0);
	expect([...lists, ...counts]).toEqual([]);
});
