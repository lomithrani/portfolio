import { defineMessages, plural } from 'portfolio-common';

export const m = defineMessages({
	title: { en: 'Get started', fr: 'Pour commencer' },
	/** Shown whatever is done, every item included: it never says that something is left */
	intro: {
		en: 'What to set before you share your link. Each item can wait, in any order: your link works from now on.',
		fr: "Ce qu'il faut régler avant de partager votre lien. Chaque point peut attendre, dans l'ordre que vous voulez : votre lien fonctionne dès maintenant."
	},
	loading: { en: 'Loading your checklist…', fr: 'Chargement de votre liste…' },
	/** The checklist, for screen readers */
	list: { en: 'Checklist', fr: 'Liste à régler' },
	progress: {
		en: (done: number, total: number) => `${done} of ${total} done`,
		fr: (done: number, total: number) => `${done} sur ${total} ${plural(done, 'réglé', 'réglés')}`
	},
	/** After an item's title, in brackets, for screen readers */
	state: {
		done: { en: 'done', fr: 'réglé' },
		toDo: { en: 'to do', fr: 'à faire' },
		optional: { en: 'optional', fr: 'facultatif' },
		unavailable: { en: 'not available', fr: 'indisponible' }
	},
	/** The badge beside the title of what the link does not wait for: the calendar, discovery */
	optional: { en: 'Optional', fr: 'Facultatif' },

	resume: {
		title: { en: 'Your experiences', fr: 'Vos expériences' },
		toDo: {
			en: 'Import your résumé or add your experiences: they are what recruiters read first.',
			fr: "Importez votre CV ou ajoutez vos expériences : c'est ce que les recruteurs lisent en premier."
		},
		done: {
			en: (count: number) =>
				`${count} ${plural(count, 'experience', 'experiences')} on your portfolio.`,
			fr: (count: number) =>
				`${count} ${plural(count, 'expérience', 'expériences')} sur votre portfolio.`
		},
		open: { en: 'Open my experiences', fr: 'Ouvrir mes expériences' },
		/** While the portfolio has no experience and the résumé import is offered */
		upload: { en: 'Upload my résumé (PDF)', fr: 'Importer mon CV (PDF)' },
		importNotice: {
			en: 'To be read, your PDF is sent to Anthropic, in the United States, which does not use it to train its models. Details in the <privacy>privacy policy</privacy>.',
			fr: "Pour être lu, votre PDF est envoyé à Anthropic, aux États-Unis, qui ne l'utilise pas pour entraîner ses modèles. Détails dans la <privacy>politique de confidentialité</privacy>."
		}
	},

	perfectJob: {
		title: { en: 'What you want', fr: 'Ce que vous voulez' },
		/**
		 * Backed by: server/services/workflowSteps/jobMatch.ts (a visitor's view: their score, the
		 * step's minimum and, with showDetails, each criterion's name and outcome, never what is
		 * asked; a job is scored only by that step, which the default journey has not),
		 * server/plugins/perfectJob.ts (the perfect job is read by its owner only)
		 */
		toDo: {
			en: 'Rate the pay first, then what else matters to you. Recruiters never see what you ask for: only how their job does against your criteria, and the minimum you set, when your steps score it.',
			fr: "Notez d'abord la rémunération, puis ce qui compte aussi pour vous. Les recruteurs ne voient jamais ce que vous demandez : seulement le résultat de leur offre face à vos critères, et le minimum que vous fixez, lorsque vos étapes la notent."
		},
		done: {
			en: (count: number) =>
				`The pay is rated, with ${count} ${plural(count, 'criterion', 'criteria')} in all.`,
			fr: (count: number) =>
				`La rémunération est notée, avec ${count} ${plural(count, 'critère', 'critères')} en tout.`
		},
		/** `essentials`: the essentials not rated yet, lowercased, as one list (Intl.ListFormat) */
		suggest: {
			en: (essentials: string) => `You could also rate ${essentials}.`,
			fr: (essentials: string) => `Vous pouvez aussi noter ${essentials}.`
		},
		essentials: {
			pay: { en: 'the pay', fr: 'la rémunération' },
			workMode: { en: 'the work mode', fr: 'le mode de travail' },
			place: { en: 'where you work', fr: 'le lieu de travail' },
			contractTypes: { en: 'the contract', fr: 'le contrat' }
		},
		open: { en: 'Set my perfect job', fr: 'Définir mon poste idéal' }
	},

	journey: {
		title: { en: 'Your steps', fr: 'Vos étapes' },
		/** The journey is the default one: a meeting alone, never chosen */
		toDo: {
			en: 'You have not chosen your steps yet: today your page for recruiters asks nothing before the meeting.',
			fr: "Vous n'avez pas encore choisi vos étapes : aujourd'hui, votre page recruteurs ne demande rien avant le rendez-vous."
		},
		/** After `toDo`, above the gate journey and "Keep the meeting alone" */
		choose: {
			en: 'Ask for the job first, or keep the meeting alone.',
			fr: "Demandez d'abord l'offre, ou gardez le rendez-vous seul."
		},
		/** A journey the owner saved: the meeting alone */
		meetingAlone: {
			en: 'Your page for recruiters asks nothing before the meeting.',
			fr: 'Votre page recruteurs ne demande rien avant le rendez-vous.'
		},
		/** After `meetingAlone`, above the gate journey */
		askFirst: { en: 'To ask for the job first:', fr: "Pour demander d'abord l'offre :" },
		/**
		 * The steps lead to a meeting, but the calendar is not open: no time can be booked, a proposal
		 * can be sent (said only on a site that takes Google Calendar connections). Backed by:
		 * server/services/workflowSteps/meeting.ts, server/services/roleProposals.ts
		 */
		calendarFirst: {
			en: 'Until your calendar is open, recruiters send you their proposal without booking a time.',
			fr: "Tant que votre agenda n'est pas ouvert, les recruteurs vous envoient leur proposition sans réserver de créneau."
		},
		/** `calendarFirst`, for steps before the meeting: recruiters go through them all the same */
		calendarFirstSteps: {
			en: 'Until your calendar is open, recruiters go through your steps, then send you their proposal without booking a time.',
			fr: "Tant que votre agenda n'est pas ouvert, les recruteurs suivent vos étapes, puis vous envoient leur proposition sans réserver de créneau."
		},
		/**
		 * A step before the meeting is not available anymore (a journey saved by an older version):
		 * it can never be passed, and a proposal is sent on the meeting step too
		 */
		blocked: {
			en: 'A step of yours is not available anymore: recruiters cannot get past it, to book a meeting or to send you their proposal. Remove it from your steps, or ask for the job first.',
			fr: "L'une de vos étapes n'est plus disponible : les recruteurs ne peuvent pas la franchir, ni pour réserver un rendez-vous, ni pour vous envoyer leur proposition. Retirez-la de vos étapes, ou demandez d'abord l'offre."
		},
		/** A journey was saved, but it leads to no meeting: the step a proposal is sent on too */
		noMeeting: {
			en: 'Your steps lead to no meeting: recruiters can neither book one nor send you their proposal. Ask for the job first, or add a meeting step.',
			fr: "Vos étapes ne mènent à aucun rendez-vous : les recruteurs ne peuvent ni en réserver, ni vous envoyer leur proposition. Demandez d'abord l'offre, ou ajoutez une étape de rendez-vous."
		},
		gate: {
			title: { en: 'Ask for the job first', fr: "Demander d'abord l'offre" },
			text: {
				en: (minScore: number) =>
					`Recruiters read your note, share one of their job descriptions, and see it scored against what you want, criterion by criterion. They book a meeting, or send you their proposal, only once it scores at least ${minScore} out of 100.`,
				fr: (minScore: number) =>
					`Les recruteurs lisent votre note, présentent l'une de leurs offres d'emploi et voient son résultat au regard de ce que vous voulez, critère par critère. Ils ne peuvent réserver un rendez-vous, ou vous envoyer leur proposition, que si l'offre obtient au moins ${minScore} sur 100.`
			},
			/** Before the steps of the gate journey, for screen readers */
			steps: { en: 'Its steps', fr: 'Ses étapes' },
			/** A step of it with a name of its own (the note): its type, then its name */
			named: {
				en: (label: string, title: string) => `${label}: ${title}`,
				fr: (label: string, title: string) => `${label} : ${title}`
			},
			editNote: { en: 'Change the note first', fr: "Modifier d'abord la note" },
			emptyPerfectJob: {
				en: 'Your perfect job has no criterion yet: every job would score 100. Say what you want first.',
				fr: "Votre poste idéal n'a encore aucun critère : toute offre obtiendrait 100. Dites d'abord ce que vous voulez."
			},
			use: { en: 'Use these steps', fr: 'Utiliser ces étapes' },
			using: { en: 'Saving your steps…', fr: 'Enregistrement de vos étapes…' }
		},
		/** A button beside "Use these steps", in a narrow card on phones: keep it short */
		keepMeeting: { en: 'Keep the meeting alone', fr: 'Garder le rendez-vous seul' },
		/** The journey leads to a meeting without asking for a job first */
		noGate: {
			en: 'No job is asked for first. To ask for it:',
			fr: "Aucune offre n'est demandée avant. Pour la demander d'abord :"
		},
		/** A job is asked for before the meeting, but no job match scores it before the meeting */
		notScored: {
			en: 'A job is asked for, but it is not scored against what you want before the meeting. To score it first:',
			fr: "Une offre est demandée, mais elle n'est pas notée au regard de ce que vous voulez avant le rendez-vous. Pour la noter d'abord :"
		},
		open: { en: 'Change my steps', fr: 'Modifier mes étapes' },
		/** Asked before replacing a journey the owner saved, or one they are changing */
		replace: {
			title: { en: 'Replace your steps?', fr: 'Remplacer vos étapes ?' },
			description: {
				en: (summary: string) =>
					`Your current steps are replaced. ${summary} What recruiters did on a step that goes is lost with it.`,
				fr: (summary: string) =>
					`Vos étapes actuelles sont remplacées. ${summary} Ce que les recruteurs ont fait sur une étape retirée est perdu avec elle.`
			},
			unsaved: {
				en: 'The changes you have not saved in the Hiring journey tab are lost too.',
				fr: "Les modifications non enregistrées de l'onglet Parcours de recrutement sont perdues aussi."
			},
			confirm: { en: 'Replace my steps', fr: 'Remplacer mes étapes' }
		},
		saved: { en: 'Steps saved', fr: 'Étapes enregistrées' },
		saveFailed: {
			en: 'Could not save your steps. Try again.',
			fr: "Impossible d'enregistrer vos étapes. Réessayez."
		},
		sessionExpired: {
			en: 'Your session expired. Sign in again in another tab, then try again.',
			fr: 'Votre session a expiré. Reconnectez-vous dans un autre onglet, puis réessayez.'
		}
	},

	/**
	 * Optional: the link does not wait for it. What it adds is a time booked, among those free in
	 * the calendar (server/services/slotComputation.ts)
	 */
	calendar: {
		title: { en: 'Your calendar', fr: 'Votre agenda' },
		unavailable: {
			en: 'Online booking is not available on this site for now.',
			fr: "La réservation en ligne n'est pas disponible sur ce site pour le moment."
		},
		reconnect: {
			en: 'Google refused the access to your calendar: connect it again, so recruiters can book.',
			fr: "Google a refusé l'accès à votre agenda : connectez-le de nouveau, pour que les recruteurs puissent réserver."
		},
		connect: {
			en: 'It lets recruiters book a time that is free in your calendar, which avoids conflicts: connect Google Calendar, then create an appointment schedule in the Appointments tab (its length and your hours).',
			fr: "Il permet aux recruteurs d'y réserver un créneau libre, ce qui évite les conflits : connectez Google Agenda, puis créez un agenda de rendez-vous dans l'onglet Rendez-vous (sa durée et vos horaires)."
		},
		schedule: {
			en: 'Connected. In the Appointments tab, create an appointment schedule (its length and your hours), or turn one on and give it your hours, so recruiters can book a slot.',
			fr: "Connecté. Dans l'onglet Rendez-vous, créez un agenda de rendez-vous (sa durée et vos horaires), ou activez-en un et donnez-lui vos horaires, pour que les recruteurs puissent réserver un créneau."
		},
		done: {
			en: (count: number) =>
				`Recruiters can book: ${count} ${plural(count, 'appointment schedule', 'appointment schedules')} turned on.`,
			fr: (count: number) =>
				`Les recruteurs peuvent réserver : ${count} ${plural(count, 'agenda de rendez-vous activé', 'agendas de rendez-vous activés')}.`
		},
		/** The calendar is open, but the steps never lead recruiters to the meeting */
		noMeeting: {
			en: (count: number) =>
				`${count} ${plural(count, 'appointment schedule', 'appointment schedules')} turned on, but your steps never lead recruiters to a meeting: they cannot book one.`,
			fr: (count: number) =>
				`${count} ${plural(count, 'agenda de rendez-vous activé', 'agendas de rendez-vous activés')}, mais vos étapes ne mènent jamais les recruteurs à un rendez-vous : ils ne peuvent pas en réserver.`
		},
		/**
		 * After what the item says, while the calendar is not open and the steps lead to the meeting:
		 * what recruiters do meanwhile. The link opens "Proposals received", in the account menu too.
		 * Backed by: server/services/roleProposals.ts (a proposal needs no calendar, and is kept for
		 * the owner to read)
		 */
		without: {
			en: 'Without an open calendar, recruiters go through your steps and send you their proposal, which you read on your page <proposals>Proposals received</proposals>.',
			fr: 'Sans agenda ouvert, les recruteurs suivent vos étapes et vous envoient leur proposition, que vous lisez sur votre page <proposals>Propositions reçues</proposals>.'
		},
		/**
		 * While matching is available. Backed by: portfolio-common's discoveryRequirements (a calendar
		 * connected and a meeting type recruiters can book)
		 */
		needed: {
			en: 'Needed to be found by recruiters.',
			fr: 'Nécessaire pour être visible des recruteurs.'
		},
		open: { en: 'Open my calendar settings', fr: "Ouvrir mes réglages d'agenda" }
	},

	share: {
		title: { en: 'Your link', fr: 'Votre lien' },
		text: {
			en: 'Send it to the recruiters who write to you, or put it on your profiles: it opens your portfolio, from which recruiters reach your page for recruiters.',
			fr: "Envoyez-le aux recruteurs qui vous écrivent, ou ajoutez-le à vos profils : il ouvre votre portfolio, d'où les recruteurs rejoignent votre page recruteurs."
		},
		see: { en: 'See your page for recruiters', fr: 'Voir votre page recruteurs' },
		/** The Share tab: a reply to recruiters, a LinkedIn text (as the page for recruiters calls it) */
		more: { en: 'More ways to share', fr: 'Plus de façons de partager' }
	},

	/**
	 * Being proposed to recruiters (Path 2), shown only while matching is available (GET /discovery
	 * answered): `optional`, never counted in the checklist the link needs. Its settings are in the
	 * Perfect job tab (#discovery)
	 */
	discovery: {
		title: { en: 'Be found by recruiters', fr: 'Être visible des recruteurs' },
		/**
		 * Backed by: server/services/matchFeeds.ts (the anonymous card proposed for the open jobs that
		 * meet the candidate's criteria), server/services/matches.ts (the portfolio revealed once both
		 * are interested)
		 */
		off: {
			en: 'Let Portfolio propose your anonymous card to the recruiters whose open jobs meet your criteria. Your name and your portfolio stay hidden until you are both interested.',
			fr: "Laissez Portfolio proposer votre fiche anonyme aux recruteurs dont les offres ouvertes répondent à vos critères. Votre nom et votre portfolio restent masqués jusqu'à un intérêt réciproque."
		},
		/** `since`: '12 Nov 2026' */
		on: {
			en: (since: string) => `Your anonymous card has been proposed to recruiters since ${since}.`,
			fr: (since: string) => `Votre fiche anonyme est proposée aux recruteurs depuis le ${since}.`
		},
		/** `until`: the day the consent ends, within DISCOVERY_CONSENT_RENEWAL_DAYS */
		renew: {
			en: (until: string) => `Your consent ends on ${until}: confirm it again to stay visible.`,
			fr: (until: string) =>
				`Votre consentement prend fin le ${until} : confirmez-le de nouveau pour rester visible.`
		},
		paused: {
			en: 'Paused: something is missing, so no recruiter sees your card.',
			fr: 'En pause : il manque quelque chose, aucun recruteur ne voit donc votre fiche.'
		},
		/** Paused, and the consent in its last DISCOVERY_CONSENT_RENEWAL_DAYS days: `until` the day */
		pausedRenew: {
			en: (until: string) =>
				`Paused: something is missing, so no recruiter sees your card. Your consent also ends on ${until}: confirm it again to stay visible.`,
			fr: (until: string) =>
				`En pause : il manque quelque chose, aucun recruteur ne voit donc votre fiche. Votre consentement prend aussi fin le ${until} : confirmez-le de nouveau pour rester visible.`
		},
		lapsed: {
			en: 'Your consent ended: give it again so that recruiters see your card.',
			fr: 'Votre consentement a pris fin : donnez-le de nouveau pour que les recruteurs voient votre fiche.'
		},
		open: { en: 'Open the settings', fr: 'Ouvrir les réglages' },
		/**
		 * While on or paused, named as the menu names it. Backed by: routes/(app)/opportunities (the
		 * candidate's inbox: the jobs proposed or why there are none, the mutual interests)
		 */
		opportunities: {
			en: 'Open your opportunities',
			fr: 'Ouvrir vos opportunités'
		}
	}
});
