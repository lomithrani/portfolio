import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { withLocale } from 'portfolio-common';
import { readProposals, type ReceivedProposal as Proposal } from '#services/proposals.ts';
import ReceivedProposal from './ReceivedProposal.svelte';

// A proposal as its owner reads it, as it renders: who sent it, its job and what became of it, the
// message as text, and the two things the owner can do

const JOB_ID = '65e2e0000000000000000102';

const answer = {
	_id: '65e2e00000000000000000e1',
	name: 'Rita Recruiter',
	email: 'rita@acme.example',
	message: 'Hello,\nare you free <b>on Tuesday</b>?',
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

/** The card of the answer with `change`, read as the page reads it */
const html = (change: Record<string, unknown> = {}) => {
	const read = readProposals({ proposals: [{ ...answer, ...change }], more: false });
	const proposal = read?.proposals[0] as Proposal;
	return render(ReceivedProposal, { props: { proposal, onRemove: () => {} } }).body;
};

/** The markup's text, as a reader gets it: tags dropped, spaces collapsed */
const textOf = (body: string) =>
	body
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&#39;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&amp;/g, '&')
		.replace(/\s+/g, ' ')
		.trim();

const jobLink = `href="/opportunities/${JOB_ID}"`;

describe('ReceivedProposal', () => {
	it('shows who sent it, when, its job, its score, the message and how to answer', () => {
		const body = html();
		const shown = textOf(body);
		expect(shown).toContain('Rita Recruiter New rita@acme.example');
		expect(shown).toMatch(/Received 20 Nov 2026/);
		expect(shown).toContain('Senior Data Engineer · E2E Corp');
		expect(shown).toContain('Scored 86 out of 100 against your criteria when it was sent');
		expect(body).toContain(jobLink);
		// Open: nothing to say of its status
		expect(shown).not.toContain('Status');
		expect(body).toContain('aria-label="Reply by email: Rita Recruiter"');
		expect(body).toContain('href="mailto:rita@acme.example?subject=');
		expect(body).toContain('aria-label="Remove: Rita Recruiter"');
	});

	it('shows what was typed as text, line breaks included, never as HTML', () => {
		const body = html({ name: '<i>Rita</i>' });
		expect(body).not.toMatch(/<b>|<i>/);
		expect(textOf(body)).toContain('<i>Rita');
		expect(body).toContain('Hello,\nare you free &lt;b>');
		expect(body).toMatch(/whitespace-pre-line/);
	});

	it('says what became of the job: another status, a draft, deleted', () => {
		const closed = html({ job: { ...answer.job, status: 'closed' } });
		expect(textOf(closed)).toContain('Closed');
		expect(closed).toContain(jobLink);

		const draft = html({ job: { ...answer.job, status: 'draft', readable: false } });
		expect(textOf(draft)).toContain('Senior Data Engineer · E2E Corp');
		expect(textOf(draft)).toContain('took this job description back to draft');
		expect(draft).not.toContain(jobLink);

		const deleted = html({ job: { deleted: true }, score: undefined });
		expect(textOf(deleted)).toContain('Their job description was deleted since.');
		expect(textOf(deleted)).not.toContain('Scored');
		expect(deleted).not.toContain('/opportunities/');
	});

	it('shows a proposal seen already, without a job or a message', () => {
		const shown = html({ seen: true, job: undefined, score: undefined, message: undefined });
		expect(shown).not.toContain('data-proposal-new');
		expect(shown).not.toContain('data-proposal-job');
		expect(shown).not.toContain('data-proposal-message');
		expect(textOf(shown)).toContain('Reply by email');
	});

	it('reads in French', () => {
		withLocale('fr', () => {
			const shown = textOf(html({ job: { deleted: true } })).replace(/[\u00a0\u202f]/g, ' ');
			expect(shown).toContain('Nouvelle');
			expect(shown).toContain('Reçue le 20 nov. 2026');
			expect(shown).toContain("Son offre d'emploi a été supprimée depuis.");
			expect(shown).toContain('Répondre par e-mail');
			expect(shown).toContain('Retirer');
		});
	});
});
