import { defineMessages } from 'portfolio-common';

// The switch of "Proposals received" that turns the emails about new proposals on or off, on a site
// that sends them (GET /proposals' `emails`). Backed by: server/services/proposalEmails.ts
export const m = defineMessages({
	label: {
		en: 'Email me about new proposals',
		fr: 'Recevoir un e-mail pour les nouvelles propositions'
	},
	/** `<email></email>`: the account's address */
	details: {
		en: 'Sent to <email></email>. It names the job and its score, when there are any, never who sent it.',
		fr: "Envoyé à <email></email>. Il indique l'offre et sa note, s'il y en a, jamais qui vous écrit."
	},
	turnedOn: {
		en: 'You will be emailed about new proposals',
		fr: 'Vous recevrez un e-mail pour les nouvelles propositions'
	},
	turnedOff: {
		en: 'You will no longer be emailed about new proposals',
		fr: "Vous ne recevrez plus d'e-mail pour les nouvelles propositions"
	},
	failed: {
		en: 'Could not save your choice. Try again in a moment.',
		fr: "Impossible d'enregistrer votre choix. Réessayez dans un instant."
	}
});
