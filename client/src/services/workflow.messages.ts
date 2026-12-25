import { defineMessages } from 'portfolio-common';

/** The steps' phrases in a sentence: "a, b, then c", `then` being the language's word before the last */
const inOrder = (phrases: readonly string[], then: string): string =>
	phrases.length === 1
		? phrases[0]
		: `${phrases.slice(0, -1).join(', ')}, ${then} ${phrases.at(-1)}`;

// The texts of workflow.ts: the owner's journey editor, the Hire page and its steps.
export const m = defineMessages({
	// --- The owner's editor ---
	addStep: {
		journeyFull: {
			en: (max: number) => `A journey has at most ${max} steps.`,
			fr: (max: number) => `Un parcours compte au plus ${max} étapes.`
		},
		usedOnce: {
			en: 'Already in your journey: it can be used only once.',
			fr: "Déjà dans votre parcours : elle ne peut servir qu'une fois."
		},
		usedMax: {
			en: (max: number) => `Already ${max} times in your journey.`,
			fr: (max: number) => `Déjà ${max} fois dans votre parcours.`
		}
	},
	/** The name of a step whose type this version does not have */
	unknownStepName: { en: 'Unavailable step', fr: 'Étape indisponible' },
	summary: {
		empty: {
			en: 'Your page for recruiters offers nothing: recruiters are asked to reach out directly.',
			fr: 'Votre page recruteurs ne propose rien : les recruteurs sont invités à prendre contact directement.'
		},
		/** A step named with its own title: the type's label, lowercased, then the title */
		titled: {
			en: (phrase: string, title: string) => `${phrase} (“${title}”)`,
			fr: (phrase: string, title: string) => `${phrase} (« ${title} »)`
		},
		/** `phrase`: what recruiters do on the only step ("book a meeting or send you their proposal") */
		one: {
			en: (phrase: string) => `Recruiters can ${phrase} right away.`,
			fr: (phrase: string) => `Les recruteurs peuvent ${phrase} tout de suite.`
		},
		/** `phrases`: what recruiters do on each step, in order (two at least) */
		many: {
			en: (phrases: readonly string[]) =>
				`Recruiters ${phrases.slice(0, -1).join(', ')}, then ${phrases.at(-1)}.`,
			fr: (phrases: readonly string[]) =>
				`Pour les recruteurs : ${phrases.slice(0, -1).join(', ')}, puis ${phrases.at(-1)}.`
		}
	},

	// --- The visitor's journey ---
	/**
	 * The Hire page's description (journeyDescription): its meta description and a shared link's.
	 * A preview shows it under the page's title ("Propose a role to Jane"), so it starts with what
	 * the title does not say. `phrases`: the labels of the steps, lowercased, in order (one at
	 * least); through plural(): `minutes`, about how long they take
	 */
	description: {
		steps: {
			one: {
				en: (ownerName: string, phrases: readonly string[]) =>
					`On ${ownerName}'s page for recruiters: ${inOrder(phrases, 'then')}, in about a minute.`,
				fr: (ownerName: string, phrases: readonly string[]) =>
					`Sur la page recruteurs de ${ownerName} : ${inOrder(phrases, 'puis')}, en une minute environ.`
			},
			other: {
				en: (ownerName: string, phrases: readonly string[], minutes: number) =>
					`On ${ownerName}'s page for recruiters: ${inOrder(phrases, 'then')}, in about ${minutes} minutes.`,
				fr: (ownerName: string, phrases: readonly string[], minutes: number) =>
					`Sur la page recruteurs de ${ownerName} : ${inOrder(phrases, 'puis')}, en ${minutes} minutes environ.`
			}
		},
		/** A journey without steps: nothing to go through */
		none: {
			en: (ownerName: string) =>
				`${ownerName}'s page for recruiters. They do not take meeting requests online right now.`,
			fr: (ownerName: string) =>
				`La page recruteurs de ${ownerName}. ${ownerName} ne prend pas de demandes de rendez-vous en ligne pour le moment.`
		},
		/** The journey is not known yet (it is loaded in the browser) */
		unknown: {
			en: (ownerName: string) =>
				`${ownerName}'s page for recruiters, with the steps they ask you to follow.`,
			fr: (ownerName: string) => `La page recruteurs de ${ownerName}, avec les étapes à suivre.`
		}
	},
	intro: {
		/** The journey leads nowhere: the owner removed every step, or keeps none that reaches them */
		noGoal: {
			en: (ownerName: string) => `${ownerName} does not take meeting requests online right now.`,
			fr: (ownerName: string) =>
				`${ownerName} ne prend pas de demandes de rendez-vous en ligne pour le moment.`
		},
		/** `before`: how many steps come first (one at least); `after`: what the goal's type says then */
		stepsFirst: {
			en: (ownerName: string, before: number, after: string) =>
				`${ownerName} asks recruiters to complete ${before === 1 ? 'one step' : `${before} steps`} first. ${after}`,
			fr: (ownerName: string, before: number, after: string) =>
				`${ownerName} demande aux recruteurs de terminer d'abord ${before === 1 ? 'une étape' : `${before} étapes`}. ${after}`
		}
	},
	stepUnavailable: { en: 'This step is not available.', fr: "Cette étape n'est pas disponible." },
	completeStepAbove: {
		en: 'Complete the step above first.',
		fr: "Terminez d'abord l'étape ci-dessus."
	},
	completeStepsAbove: {
		en: 'Complete the steps above first.',
		fr: "Terminez d'abord les étapes ci-dessus."
	},
	notPassed: { en: 'Not passed.', fr: 'Non validée.' },
	submit: {
		failed: {
			en: 'Could not save this step. Try again in a moment.',
			fr: "Impossible d'enregistrer cette étape. Réessayez dans un instant."
		},
		signedOut: {
			en: 'Your session expired. Sign in again to continue.',
			fr: 'Votre session a expiré. Reconnectez-vous pour continuer.'
		},
		ownJourney: {
			en: 'This is your own portfolio: its journey is for recruiters.',
			fr: "C'est votre propre portfolio : son parcours est destiné aux recruteurs."
		},
		noPortfolio: { en: 'This portfolio no longer exists.', fr: "Ce portfolio n'existe plus." },
		journeyChanged: {
			en: 'This hiring journey changed.',
			fr: 'Ce parcours de recrutement a changé.'
		}
	},

	// --- Job step ---
	job: {
		/** `status`: the posting's status as its label says it ("Closed") */
		notOpen: {
			en: (title: string, status: string) =>
				`${title} is ${status.toLowerCase()} now: pick an open job description.`,
			fr: (title: string, status: string) =>
				`${title} a maintenant le statut « ${status} » : choisissez une offre ouverte.`
		},
		ask: {
			en: 'Pick the job you are hiring for, or write it.',
			fr: "Choisissez l'offre pour laquelle vous recrutez, ou rédigez-la."
		},
		/** `job`: "Senior Engineer · Acme", the version shared; the posting changed since */
		outdated: {
			en: (job: string) => `${job}: changed since you shared it.`,
			fr: (job: string) => `${job} : modifiée depuis que vous l'avez partagée.`
		},
		/**
		 * `job`: "Senior Engineer · Acme", shared here while the last step is still to do. Backed by:
		 * server/services/workflowSteps/meeting.ts (a booking or a proposal gives it to the owner; no
		 * route lists what a journey's visitors shared before)
		 */
		notSent: {
			en: (job: string) => `${job}: not sent yet.`,
			fr: (job: string) => `${job} : pas encore envoyée.`
		},
		/** A job picked before the version shared was kept: picked again, it is shared */
		shareAgain: {
			en: (title: string) => `Pick ${title} again to share it and go on.`,
			fr: (title: string) => `Choisissez à nouveau ${title} pour la partager et continuer.`
		},
		/**
		 * `job`: "Senior Engineer · Acme", the version the owner said yes to: the job the owner and the
		 * recruiter are both interested in (matching), which the step holds while their mutual interest
		 * lasts. Never a bare "match" (it names the score)
		 */
		matched: {
			en: (job: string) => `${job}: the job you are both interested in.`,
			fr: (job: string) => `${job} : l'offre de votre intérêt réciproque.`
		},
		/**
		 * The job of a mutual interest, not open (on hold: filled, closed or back to draft ends the
		 * mutual interest). `status`: its label ("On hold"). The step takes no other job meanwhile
		 */
		matchedNotOpen: {
			en: (title: string, status: string) =>
				`${title} is ${status.toLowerCase()} now: this page holds it again once you open it again.`,
			fr: (title: string, status: string) =>
				`${title} a maintenant le statut « ${status} » : cette page la retient de nouveau dès que vous la rouvrez.`
		},
		/** Shared and open, but the recruiter has not accepted the terms of use in force */
		acceptTerms: {
			en: (title: string) => `Accept the terms of use in force to go on with ${title}.`,
			fr: (title: string) =>
				`Acceptez les conditions d'utilisation en vigueur pour continuer avec ${title}.`
		},
		pick: {
			signedOut: {
				en: 'Your session expired. Sign in again to pick a job.',
				fr: 'Votre session a expiré. Reconnectez-vous pour choisir une offre.'
			},
			noSpace: {
				en: 'Create your recruiter space to pick a job.',
				fr: 'Créez votre espace recruteur pour choisir une offre.'
			},
			terms: {
				en: 'Accept the terms of use in force to pick a job.',
				fr: "Acceptez les conditions d'utilisation en vigueur pour choisir une offre."
			},
			gone: {
				en: 'This job description no longer exists. Pick another one.',
				fr: "Cette offre n'existe plus. Choisissez-en une autre."
			},
			notOpen: {
				en: 'Only an open job description can be picked. Set its status to Open first.',
				fr: "Seule une offre ouverte peut être choisie. Passez d'abord son statut à « Ouverte »."
			},
			/**
			 * 409 JOB_OF_MUTUAL_INTEREST: a mutual interest with the owner was made since the page
			 * loaded, and its job holds the step (the page loads the journey again)
			 */
			mutualInterest: {
				en: 'This step now holds the job you are both interested in: you cannot share another while your mutual interest lasts.',
				fr: "Cette étape retient désormais l'offre de votre intérêt réciproque : vous ne pouvez pas en partager une autre tant qu'il dure."
			},
			journeyChanged: {
				en: 'This hiring journey changed: it no longer asks for a job here.',
				fr: "Ce parcours de recrutement a changé : il ne demande plus d'offre ici."
			},
			/** 429: the journey scores each job shared, at most `limit` a day per recruiter */
			tooMany: {
				en: (limit: number) =>
					`Each job shared here is scored, so you can share at most ${limit} a day on this page. Try again tomorrow.`,
				fr: (limit: number) =>
					`Chaque offre partagée ici est notée : vous pouvez en partager au plus ${limit} par jour sur cette page. Réessayez demain.`
			},
			failed: {
				en: 'Could not pick this job. Try again in a moment.',
				fr: 'Impossible de choisir cette offre. Réessayez dans un instant.'
			}
		}
	},

	// --- After a mutual interest (matching) ---
	/**
	 * What is left of the journey for the recruiter of a mutual interest (mutualInterestNext: the
	 * Hire page's banner). No email is promised (decision 10: in-app only)
	 */
	match: {
		/**
		 * The job step waits for the job of the mutual interest, not open (on hold: filled, closed or
		 * back to draft ends the mutual interest). `status`: its label ("On hold"). Backed by:
		 * server/services/workflowSteps/job.ts matchedJob (it holds while the posting is open and the
		 * recruiter accepted the terms in force; 409 JOB_OF_MUTUAL_INTEREST for another job)
		 */
		jobNotOpen: {
			en: (status: string) =>
				`Your job is ${status.toLowerCase()} now: this page holds it again once you open it again from its page, and takes no other job meanwhile.`,
			fr: (status: string) =>
				`Votre offre a maintenant le statut « ${status} » : cette page la retient de nouveau dès que vous la rouvrez depuis sa page, et n'en prend pas d'autre d'ici là.`
		},
		/**
		 * The job step waits for the job of the mutual interest, open: the recruiter has not accepted
		 * the terms of use in force. Backed by: server/services/workflowSteps/job.ts matchedJob
		 */
		jobTerms: {
			en: 'Accept the terms of use in force: this page holds your job again once you do, and takes no other job meanwhile.',
			fr: "Acceptez les conditions d'utilisation en vigueur : cette page retient de nouveau votre offre dès que c'est fait, et n'en prend pas d'autre d'ici là."
		},
		/**
		 * `phrases`: the steps still to do before the last one (booking a meeting, or sending a
		 * proposal), lowercased, in order (one at least)
		 */
		left: {
			en: (phrases: readonly string[]) => `Still to do first: ${inOrder(phrases, 'then')}.`,
			fr: (phrases: readonly string[]) => `Reste d'abord à faire : ${inOrder(phrases, 'puis')}.`
		},
		bookNow: {
			en: 'Nothing else is asked of you: pick a time slot below, or send your proposal without one.',
			fr: "Rien d'autre ne vous est demandé : choisissez un créneau ci-dessous, ou envoyez votre proposition sans créneau."
		},
		/** Nobody can book now (no meeting type in the owner's calendar) */
		sendNow: {
			en: 'Nothing else is asked of you: send your proposal below.',
			fr: "Rien d'autre ne vous est demandé : envoyez votre proposition ci-dessous."
		}
	},

	// --- Meeting step (book a time, or send a proposal without one) ---
	meeting: {
		booked: {
			en: 'You booked a meeting. You can book another slot.',
			fr: 'Vous avez réservé un rendez-vous. Vous pouvez réserver un autre créneau.'
		},
		/** Nobody can book anymore: the meeting booked before stays booked */
		bookedOnly: { en: 'You booked a meeting.', fr: 'Vous avez réservé un rendez-vous.' },
		/** `day`: '25 Dec 2026' */
		sent: {
			en: (day: string) => `You sent your proposal on ${day}.`,
			fr: (day: string) => `Vous avez envoyé votre proposition le ${day}.`
		},
		/** The job shared now is not what a meeting was booked, or a proposal sent, about (maybe no job) */
		otherJob: {
			en: 'What you booked or sent before was not about this job: it is not sent yet.',
			fr: "Votre réservation ou votre proposition précédente ne portait pas sur cette offre : celle-ci n'est pas encore envoyée."
		},
		ask: {
			en: 'Pick a time slot that suits you, or send your proposal without one.',
			fr: 'Choisissez un créneau qui vous convient, ou envoyez votre proposition sans créneau.'
		},
		askClosed: {
			en: 'Give your name and a few words, then send.',
			fr: 'Indiquez votre nom et quelques mots, puis envoyez.'
		},
		terms: {
			en: 'Accept the terms of use in force to send your proposal.',
			fr: "Acceptez les conditions d'utilisation en vigueur pour envoyer votre proposition."
		}
	},

	// --- Job match step ---
	jobMatch: {
		passed: {
			en: (title: string, score: number) => `${title} scores ${score} out of 100.`,
			fr: (title: string, score: number) => `${title} obtient ${score} sur 100.`
		},
		/** The job of a mutual interest: the score it had when both became interested, frozen */
		frozen: {
			en: (title: string, score: number) =>
				`${title} scored ${score} out of 100 when you were both interested.`,
			fr: (title: string, score: number) =>
				`${title} a obtenu ${score} sur 100 au moment de l'intérêt réciproque.`
		},
		under: {
			en: (title: string, score: number, minScore: number) =>
				`${title} scores ${score} out of 100: at least ${minScore} is needed.`,
			fr: (title: string, score: number, minScore: number) =>
				`${title} obtient ${score} sur 100 : il faut au moins ${minScore}.`
		},
		ask: {
			en: 'The job you picked is scored out of 100.',
			fr: "L'offre que vous avez choisie est notée sur 100."
		},
		askMin: {
			en: (minScore: number) =>
				`The job you picked is scored out of 100: at least ${minScore} is needed.`,
			fr: (minScore: number) =>
				`L'offre que vous avez choisie est notée sur 100 : il faut au moins ${minScore}.`
		},
		outcome: {
			unknown: {
				en: 'Could not be computed right now: not counted',
				fr: 'Impossible à calculer pour le moment : non pris en compte'
			},
			notStated: {
				en: 'Not stated in your job description',
				fr: 'Non précisé dans votre offre'
			},
			/** The same, read by the candidate (a job proposed to them) */
			notStatedForCandidate: {
				en: 'Not stated in the job description',
				fr: "Non précisé dans l'offre"
			},
			match: { en: 'Matches', fr: 'Correspond' },
			partial: { en: 'Partly matches', fr: 'Correspond en partie' },
			miss: { en: 'Does not match', fr: 'Ne correspond pas' }
		}
	}
});
