import { defineMessages } from 'portfolio-common';

export const m = defineMessages({
	pageTitle: {
		en: 'New job description | Recruiter',
		fr: "Nouvelle offre d'emploi | Recruteur"
	},
	heading: { en: 'New job description', fr: "Nouvelle offre d'emploi" },
	/** Under the heading, when the form starts from an import */
	introImported: {
		en: 'Read from your PDF. Complete it, then create the posting.',
		fr: "Lue depuis votre PDF. Complétez-la, puis créez l'offre."
	},
	/** Under the heading (`open`: the status "Open" as portfolio-common names it) */
	intro: {
		en: (open: string) =>
			`Describe the job: once its status is ${open}, you can pick it on a candidate's page for recruiters.`,
		fr: (open: string) =>
			`Décrivez le poste : dès que le statut de l'offre est « ${open} », vous pouvez la choisir sur la page recruteurs d'un candidat.`
	},
	/** The same, opened from a hiring journey: `journeyNote`, under it, says what comes next */
	introJourney: {
		en: 'Describe the job, then create it.',
		fr: "Décrivez le poste, puis créez l'offre."
	},
	/**
	 * Under the heading, when the form starts from a copy (`title`: the posting copied; `draft`: it
	 * starts as a draft, not open as from a hiring journey)
	 */
	introDuplicate: {
		en: (title: string, draft: boolean) =>
			`A copy of “${title}”${draft ? ', as a new draft' : ''}: change what you need, then create it. The job description it copies stays as it is.`,
		fr: (title: string, draft: boolean) =>
			`Une copie de « ${title} »${draft ? ', en nouveau brouillon' : ''} : modifiez ce qu'il faut, puis créez l'offre. L'offre d'emploi copiée reste telle qu'elle est.`
	},
	/**
	 * Under the heading, when the posting a copy was started from was deleted since: the copy, kept
	 * in this browser, goes on from a blank form
	 */
	introOrphanCopy: {
		en: 'The job description this copy was made from no longer exists: your unsaved copy is restored from this browser. Change what you need, then create it.',
		fr: "L'offre d'emploi dont cette copie a été faite n'existe plus : votre copie non enregistrée est restaurée depuis ce navigateur. Modifiez ce qu'il faut, puis créez l'offre."
	},
	/** ?duplicate= names no posting of this recruiter (or is not a posting id) */
	duplicateNotFound: {
		title: {
			en: 'Job description to copy not found',
			fr: "Offre d'emploi à copier introuvable"
		},
		text: {
			en: 'It may have been deleted, or it belongs to another recruiter account. Your job descriptions are listed in your recruiter space: duplicate one from its page.',
			fr: "Elle a peut-être été supprimée, ou elle appartient à un autre compte recruteur. Vos offres d'emploi sont listées dans votre espace recruteur : dupliquez-en une depuis sa page."
		}
	},
	duplicateFailed: {
		en: 'Could not load the job description to copy',
		fr: "Impossible de charger l'offre d'emploi à copier"
	},
	duplicateFailedText: {
		en: 'The server could not be reached, or it failed. Check your connection and try again.',
		fr: 'Le serveur est injoignable, ou il a rencontré une erreur. Vérifiez votre connexion et réessayez.'
	},
	backToJourney: {
		en: 'Back to the hiring journey',
		fr: 'Retour au parcours de recrutement'
	},
	/**
	 * Opened from a portfolio's hiring journey: the posting starts open (its status can be changed).
	 * `<portfolio>` shows the portfolio's name and `<status>` the status "Open" as portfolio-common
	 * names it, in place of the words written here. Backed by: `backToJourney` of +page.svelte and the
	 * job step (`isPickable` of services/workflow.ts, server/services/workflowSteps/job.ts)
	 */
	journeyNote: {
		en: 'Once it is created, you go back to the hiring journey of <portfolio>the portfolio</portfolio> to share it. It can be shared while its status is <status>Open</status>.',
		fr: "Une fois l'offre créée, vous revenez au parcours de recrutement de <portfolio>ce portfolio</portfolio> pour la partager. Elle peut l'être tant que son statut est <status>Ouverte</status>."
	},
	/** ?import=1 without an import kept in this browser */
	importMissing: {
		en: 'The imported job description is no longer in this browser: it was saved or discarded. Start from this blank form, or import the PDF again from <jobs>your job descriptions</jobs>.',
		fr: "L'offre d'emploi importée n'est plus dans ce navigateur : elle a été enregistrée ou abandonnée. Partez de ce formulaire vide, ou importez de nouveau le PDF depuis <jobs>vos offres d'emploi</jobs>."
	},
	signInText: {
		en: 'Sign in to write job descriptions.',
		fr: "Connectez-vous pour rédiger des offres d'emploi."
	},

	// --- Toasts -------------------------------------------------------------------------------

	created: { en: 'Job description created', fr: "Offre d'emploi créée" },
	/** `open`: the status "Open" as portfolio-common names it */
	createdDraft: {
		en: (open: string) =>
			`It is a draft: set its status to ${open} to pick it on a candidate's page for recruiters.`,
		fr: (open: string) =>
			`Elle est enregistrée comme brouillon : passez son statut à « ${open} » pour la choisir sur la page recruteurs d'un candidat.`
	},
	/** Created with another status than draft */
	createdNotDraft: {
		en: "Pick it on a candidate's page for recruiters to show it to them: only an open job description can be picked.",
		fr: "Choisissez-la sur la page recruteurs d'un candidat pour la lui présenter : seule une offre d'emploi ouverte peut être choisie."
	},
	/** Created open and proposed to candidates (matching): sent for review first */
	createdInMatching: {
		en: 'Sent for review: a reviewer reads it before it is proposed to candidates. Its page says where it stands.',
		fr: "Envoyée en relecture : elle est relue avant d'être proposée aux candidats. Sa page indique où elle en est."
	},
	openIt: { en: 'Open it', fr: "Ouvrir l'offre" },
	/** Created from a hiring journey, with the status Open */
	pickIt: {
		en: 'Pick it to continue the hiring journey.',
		fr: 'Choisissez-la pour continuer le parcours de recrutement.'
	},
	/** Created from a hiring journey, with another status (`open`: the status "Open") */
	notOpenYet: {
		en: (open: string) =>
			`It is not open yet: set its status to ${open} to pick it in the hiring journey.`,
		fr: (open: string) =>
			`Elle n'est pas encore ouverte : passez son statut à « ${open} » pour la choisir dans le parcours de recrutement.`
	},
	backToTheJourney: { en: 'Back to the journey', fr: 'Retour au parcours' },
	importDiscarded: { en: 'Import discarded', fr: 'Import abandonné' },
	blankForm: {
		en: 'You are starting from a blank form.',
		fr: "Vous repartez d'un formulaire vide."
	}
});
