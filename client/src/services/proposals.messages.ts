// Texts built by `proposals.ts`: what a job's line and the subject of a reply say on the "Proposals
// received" page, and the account menu's badge of the proposals not seen yet. No email is ever sent
// about a proposal: the badge and that page are all there is. A proposal is « une proposition » in
// French (feminine), a job description « une offre d'emploi » (feminine too)
import { defineMessages, plural } from 'portfolio-common';

export const m = defineMessages({
	/** Beside "Proposals received", shown (the label below is what is read out) */
	unseenBadge: {
		en: (count: number) => `${count} new`,
		fr: (count: number) => plural(count, `${count} nouvelle`, `${count} nouvelles`)
	},
	/** For screen readers, in place of the badge: '1 new proposal' */
	unseenLabel: {
		en: (count: number) => `${count} new ${plural(count, 'proposal', 'proposals')}`,
		fr: (count: number) =>
			plural(count, `${count} nouvelle proposition`, `${count} nouvelles propositions`)
	},
	/** The subject of the owner's answer, written from their own mail app (`title`: the job's) */
	replySubject: { en: 'Your proposal', fr: 'Votre proposition' },
	replySubjectJob: {
		en: (title: string) => `Your proposal: ${title}`,
		fr: (title: string) => `Votre proposition : ${title}`
	},
	/**
	 * In place of the job, once its recruiter deleted it. Backed by: dropProposedVersions of
	 * server/services/roleProposals.ts
	 */
	jobDeleted: {
		en: 'Their job description was deleted since.',
		fr: "Son offre d'emploi a été supprimée depuis."
	},
	/** A draft is its recruiter's alone. Backed by: readable of server/services/roleProposals.ts */
	jobDraft: {
		en: 'The recruiter took this job description back to draft: you can no longer open it.',
		fr: "Le recruteur a remis cette offre d'emploi en brouillon : vous ne pouvez plus l'ouvrir."
	},
	/** The version sent no longer passes the rules job descriptions are kept under */
	jobUnreadable: {
		en: 'This job description can no longer be opened.',
		fr: "Cette offre d'emploi ne peut plus être ouverte."
	}
});
