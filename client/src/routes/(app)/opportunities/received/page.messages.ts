import { defineMessages } from 'portfolio-common';

// "Proposals received": what recruiters sent a portfolio's owner from its page for recruiters
// without booking a time. Whether an email tells the owner of a new one depends on the site and on
// the owner (components/proposals/ProposalEmails.svelte); no text here says that a sender is told
// anything. A proposal is feminine in French
export const m = defineMessages({
	/** The browser tab's title */
	pageTitle: { en: 'Proposals received | Portfolio', fr: 'Propositions reçues | Portfolio' },
	/**
	 * Above the list. Backed by: server/services/workflowSteps/meeting.ts (a time booked, or a
	 * proposal sent, in the last step of the journey)
	 */
	intro: {
		en: 'What recruiters sent you from your page for recruiters without booking a time. The meetings they booked are in your calendar, not here.',
		fr: "Ce que des recruteurs vous ont envoyé depuis votre page recruteurs sans réserver de créneau. Les rendez-vous qu'ils ont réservés sont dans votre agenda, pas ici."
	},
	/**
	 * `months`: ROLE_PROPOSAL_LIMITS.retentionMonths. Backed by: roleProposalExpiry of
	 * portfolio-common (the TTL index of server/models/database/roleProposal.ts), AccountMenu.svelte
	 */
	kept: {
		en: (months: number) =>
			`Each one is kept for ${months} months at most. Your account menu shows how many are new.`,
		fr: (months: number) =>
			`Chacune est conservée ${months} mois au maximum. Le menu de votre compte indique combien sont nouvelles.`
	},
	/** On a site that sends no email. Backed by: proposalEmailsEnabled of server/services/proposalEmails.ts */
	noEmail: {
		en: 'No email tells you when one arrives.',
		fr: 'Aucun e-mail ne vous prévient de leur arrivée.'
	},
	loading: {
		en: 'Loading the proposals you received…',
		fr: 'Chargement des propositions reçues…'
	},
	loadFailed: {
		title: {
			en: 'Could not load the proposals you received',
			fr: 'Impossible de charger les propositions reçues'
		},
		/** Not the network (that one says so): the API answered with an error, or something unreadable */
		text: {
			en: 'Something went wrong on our side. Try again in a moment.',
			fr: 'Un problème est survenu de notre côté. Réessayez dans un instant.'
		}
	},
	/** `listed`: ROLE_PROPOSAL_LIMITS.listed, the most the API lists */
	more: {
		en: (listed: number) =>
			`Only the latest ${listed} proposals are listed. Remove some to see the older ones.`,
		fr: (listed: number) =>
			`Seules les ${listed} dernières propositions sont affichées. Retirez-en pour voir les plus anciennes.`
	},
	/** Nothing in the list: none sent yet, or all of them removed */
	empty: {
		title: { en: 'No proposals right now', fr: 'Aucune proposition pour le moment' },
		text: {
			en: 'When a recruiter sends you one from your page for recruiters, it shows here.',
			fr: "Quand un recruteur vous en envoie une depuis votre page recruteurs, elle s'affiche ici."
		},
		see: { en: 'See your page for recruiters', fr: 'Voir votre page recruteurs' },
		/** The admin's Share tab */
		share: { en: 'Share your link', fr: 'Partager votre lien' }
	},

	/** Signed out: the page is private */
	signedOut: {
		title: {
			en: 'Sign in to see the proposals you received',
			fr: 'Connectez-vous pour voir les propositions reçues'
		},
		text: {
			en: 'This page is private: only you can see it, once signed in.',
			fr: 'Cette page est privée : vous seul pouvez la voir, une fois connecté.'
		}
	},
	sessionExpired: {
		en: 'Your session has ended. Sign in again to see the proposals you received.',
		fr: 'Votre session a expiré. Reconnectez-vous pour voir les propositions reçues.'
	},
	/** An account without a portfolio has no page for recruiters to send one from */
	noPortfolio: {
		title: {
			en: 'Proposals come through a portfolio',
			fr: 'Les propositions passent par un portfolio'
		},
		text: {
			en: 'Recruiters send them from the page for recruiters of a portfolio. Create yours to receive some.',
			fr: "Les recruteurs les envoient depuis la page recruteurs d'un portfolio. Créez le vôtre pour en recevoir."
		},
		create: { en: 'Create your portfolio', fr: 'Créer votre portfolio' }
	},

	/** Removing one: asked first (`name`: its sender's) */
	removeDialog: {
		title: {
			en: (name: string) => `Remove the proposal from ${name}?`,
			fr: (name: string) => `Retirer la proposition de ${name} ?`
		},
		/** Backed by: removeRoleProposal of server/services/roleProposals.ts (deleted, nobody told) */
		description: {
			en: 'It is deleted from your list for good: you cannot undo this. The person who sent it is not told.',
			fr: "Elle est supprimée définitivement de votre liste : vous ne pourrez pas revenir en arrière. La personne qui l'a envoyée n'en est pas informée."
		},
		busy: { en: 'Removing…', fr: 'Retrait en cours…' },
		done: { en: 'Proposal removed', fr: 'Proposition retirée' },
		/** Removed meanwhile in another tab, or kept as long as it can be */
		gone: {
			en: 'This proposal was no longer there.',
			fr: "Cette proposition n'existait déjà plus."
		},
		/** Changed by its sender since the list was read. Backed by: removeRoleProposal (409) */
		sentAgain: {
			en: 'Not removed: it was changed and sent again meanwhile. Here is the new one.',
			fr: 'Pas retirée : elle a été modifiée et renvoyée entre-temps. Voici la nouvelle.'
		},
		/** The same, when the list could not be read again: it still shows the former one */
		sentAgainUnread: {
			en: 'Not removed: it was changed and sent again meanwhile. Reload the page to read the new one.',
			fr: 'Pas retirée : elle a été modifiée et renvoyée entre-temps. Rechargez la page pour lire la nouvelle.'
		},
		failed: {
			en: 'Could not remove it. Try again in a moment.',
			fr: 'Impossible de la retirer. Réessayez dans un instant.'
		}
	}
});
