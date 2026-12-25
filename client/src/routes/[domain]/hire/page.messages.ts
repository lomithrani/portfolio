import { defineMessages } from 'portfolio-common';

export const m = defineMessages({
	/**
	 * The page's title and heading, whatever the journey leads to. Neutral (the page is the
	 * owner's page for recruiters): having a portfolio says nothing about looking for a job
	 */
	title: {
		en: (ownerName: string) => `Propose a role to ${ownerName}`,
		fr: (ownerName: string) => `Proposer un poste à ${ownerName}`
	},
	/** For screen readers, while the journey loads in the browser (the server could not render it) */
	loading: { en: 'Loading the steps…', fr: 'Chargement des étapes…' },
	/** Without JavaScript: the steps are said, not gone through */
	noScript: {
		en: 'Turn on JavaScript in your browser to go through the steps.',
		fr: 'Activez JavaScript dans votre navigateur pour suivre les étapes.'
	},
	journeyFailed: {
		en: 'Could not load this hiring journey. Try again in a moment.',
		fr: 'Impossible de charger ce parcours de recrutement. Réessayez dans un instant.'
	},
	/** Toasts of a step the journey stopped: the session ended, or an earlier step does not hold */
	locked: {
		signIn: { en: 'Sign in to continue', fr: 'Connectez-vous pour continuer' },
		stepsFirst: { en: 'Complete the steps first', fr: "Terminez d'abord les étapes" },
		why: {
			en: (ownerName: string) =>
				`${ownerName} asks recruiters to complete the earlier steps first.`,
			fr: (ownerName: string) =>
				`${ownerName} demande aux recruteurs de terminer d'abord les étapes précédentes.`
		}
	},
	/**
	 * A toast for the recruiter of a mutual interest of matching, when the journey read again no
	 * longer leads it here (the owner ended it, its job did, or matching was turned off) while the
	 * page showed it: instead of the toasts above. Never a bare "match". Backed by:
	 * server/services/mutualInterests.ts activeMutualInterest (none once ended or with MATCHING off),
	 * server/services/workflowSteps/job.ts (the job step then to do, as anyone's)
	 */
	matchEnded: {
		title: {
			en: 'This page no longer holds your job',
			fr: 'Cette page ne retient plus votre offre'
		},
		text: {
			en: (ownerName: string) =>
				`Your mutual interest with ${ownerName} no longer leads here: you go through the steps as anyone does.`,
			fr: (ownerName: string) =>
				`Votre intérêt réciproque avec ${ownerName} ne mène plus ici : vous passez par les étapes comme n'importe qui.`
		}
	},
	/** The owner's preview */
	own: {
		en: 'This is your page for recruiters, as they see it. Its steps never stop you. <admin>Change the steps</admin>',
		fr: 'Voici votre page recruteurs, telle que les recruteurs la voient. Ses étapes ne vous arrêtent jamais. <admin>Modifier les étapes</admin>'
	},
	/**
	 * The owner's preview, while their calendar offers no meeting type to book (`closed`): what
	 * recruiters do then, where the owner reads it (`<received>`) and where the calendar is opened
	 * (`<calendar>`). `steps`: there are steps before the last one
	 */
	calendarClosed: {
		alone: {
			en: 'Recruiters send you their proposal: you read it on your page <received>Proposals received</received>. To let them book a time too, <calendar>open your calendar</calendar>.',
			fr: "Les recruteurs vous envoient leur proposition : vous la lisez sur votre page <received>Propositions reçues</received>. Pour qu'ils puissent aussi réserver un créneau, <calendar>ouvrez votre agenda</calendar>."
		},
		steps: {
			en: 'Recruiters go through your steps, then send you their proposal: you read it on your page <received>Proposals received</received>. To let them book a time too, <calendar>open your calendar</calendar>.',
			fr: "Les recruteurs suivent vos étapes, puis vous envoient leur proposition : vous la lisez sur votre page <received>Propositions reçues</received>. Pour qu'ils puissent aussi réserver un créneau, <calendar>ouvrez votre agenda</calendar>."
		}
	},
	/** The owner's preview: their Share tab (reply and LinkedIn texts), under "Copy your link" */
	moreWays: { en: 'More ways to share', fr: 'Plus de façons de partager' },
	journey: { en: 'Hiring journey', fr: 'Parcours de recrutement' },
	/** Before a step's name, for screen readers: "Step 2: Pick a job (done)" */
	step: {
		en: (number: number) => `Step ${number}:`,
		fr: (number: number) => `Étape ${number} :`
	},
	state: {
		done: { en: '(done)', fr: '(terminée)' },
		locked: { en: '(locked)', fr: '(verrouillée)' },
		failed: { en: '(not passed)', fr: '(non validée)' }
	},
	open: { en: 'Open', fr: 'Ouvrir' }
});
