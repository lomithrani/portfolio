import { defineMessages } from 'portfolio-common';

// A proposal as its owner reads it (ReceivedProposal.svelte): who sent it, about which job, what
// they wrote, and what the owner can do. A proposal is feminine in French, a job description too
export const m = defineMessages({
	/** A proposal not shown before */
	new: { en: 'New', fr: 'Nouvelle' },
	/** `<time>` is where the card puts the day */
	received: { en: 'Received <time></time>', fr: 'Reçue le <time></time>' },
	/** The job's score, on a journey that scores it (a proposal keeps the one it was sent with) */
	score: {
		en: (score: number) => `Scored ${score} out of 100 against your criteria when it was sent`,
		fr: (score: number) => `Notée ${score} sur 100 selon vos critères à la date de l'envoi`
	},
	reply: { en: 'Reply by email', fr: 'Répondre par e-mail' },
	/**
	 * The names of the two controls (`name`: the sender's): the visible label first, then who, so
	 * that each proposal's link and button tell apart in a list of links or by voice
	 */
	replyNamed: {
		en: (name: string) => `Reply by email: ${name}`,
		fr: (name: string) => `Répondre par e-mail : ${name}`
	},
	removeNamed: {
		en: (name: string) => `Remove: ${name}`,
		fr: (name: string) => `Retirer : ${name}`
	}
});
