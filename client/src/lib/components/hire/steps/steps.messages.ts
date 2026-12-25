import { defineMessages } from 'portfolio-common';

// The texts of the step types of the hiring journey: what index.ts says of each on the Hire page,
// what its component shows the visitor, and its settings form in the owner's editor.
export const m = defineMessages({
	note: {
		read: { en: 'You have read this note.', fr: 'Vous avez lu cette note.' },
		ask: {
			en: 'Read the note, then confirm that you have read it.',
			fr: "Lisez la note, puis confirmez l'avoir lue."
		},
		/** What the step asks, before the visitor starts ("Before you start") */
		asks: {
			en: (ownerName: string) => `Read ${ownerName}'s note, then confirm that you have read it.`,
			fr: (ownerName: string) =>
				`Lisez la note que ${ownerName} a écrite, puis confirmez l'avoir lue.`
		},
		signIn: {
			en: 'Sign in to confirm that you have read this.',
			fr: 'Connectez-vous pour confirmer que vous avez lu ceci.'
		},
		confirm: { en: 'I have read this', fr: "J'ai lu ceci" },
		settings: {
			title: { en: 'Title', fr: 'Titre' },
			titlePlaceholder: { en: 'e.g. Before you book', fr: 'ex. : Avant de réserver' },
			titleHelp: {
				en: "The step's name on your page for recruiters.",
				fr: "Le nom de l'étape sur votre page recruteurs."
			},
			text: { en: 'Note', fr: 'Note' },
			textPlaceholder: {
				en: 'What you are looking for, your conditions…',
				fr: 'Ce que vous recherchez, vos conditions…'
			},
			textHelp: {
				en: 'Recruiters read it and confirm before going further. Markdown is supported.',
				fr: "Les recruteurs la lisent et confirment avant d'aller plus loin. Markdown est pris en charge."
			}
		}
	},

	job: {
		/** The button unfolding the step once a job is picked */
		reopen: { en: 'Change', fr: 'Modifier' },
		/**
		 * What the step asks, before the visitor starts ("Before you start"). The minutes counted are a
		 * pick's: writing a job description on the way takes longer
		 */
		asks: {
			en: (ownerName: string) =>
				`Pick one of your open job descriptions, or write a new one (that takes longer). ${ownerName} gets it once you complete the last step.`,
			fr: (ownerName: string) =>
				`Choisissez l'une de vos offres d'emploi ouvertes, ou rédigez-en une nouvelle (cela prend plus de temps). ${ownerName} la reçoit une fois la dernière étape terminée.`
		},
		jobsFailed: {
			en: 'Could not load your job descriptions.',
			fr: "Impossible de charger vos offres d'emploi."
		},
		imported: { en: 'Job description imported', fr: "Offre d'emploi importée" },
		picked: { en: 'Job picked', fr: 'Offre choisie' },
		signIn: {
			en: 'Sign in to pick the job you are hiring for. Your job descriptions are kept in a free recruiter space: you create it next if your account has none.',
			fr: "Connectez-vous pour choisir l'offre pour laquelle vous recrutez. Vos offres d'emploi sont conservées dans un espace recruteur gratuit : vous le créez ensuite si votre compte n'en a pas."
		},
		noSpace: {
			en: 'Your job descriptions live in a recruiter space. Create yours (it is free) to pick one or write a new one.',
			fr: "Vos offres d'emploi se trouvent dans un espace recruteur. Créez le vôtre (c'est gratuit) pour en choisir une ou en rédiger une nouvelle."
		},
		/** Create was pressed with the age and terms box unticked */
		tickTheBox: {
			en: 'Tick the box to confirm your age and accept the terms before you create your recruiter space.',
			fr: 'Cochez la case pour confirmer votre âge et accepter les conditions avant de créer votre espace recruteur.'
		},
		creatingSpace: { en: 'Creating…', fr: 'Création…' },
		createSpace: { en: 'Create my recruiter space', fr: 'Créer mon espace recruteur' },
		loadingJobs: {
			en: 'Loading your job descriptions…',
			fr: "Chargement de vos offres d'emploi…"
		},
		noJob: {
			en: 'You have no job description yet. Write the one you are hiring for: you come back here to pick it.',
			fr: "Vous n'avez pas encore d'offre d'emploi. Rédigez celle pour laquelle vous recrutez : vous revenez ici pour la choisir."
		},
		yourJobs: { en: 'Your job descriptions', fr: "Vos offres d'emploi" },
		/**
		 * Under a job to pick, the day it first left the draft status (`day`: '3 Nov 2026', shown as a
		 * <time>): a duplicate keeps its source's title, this tells them apart
		 */
		opened: {
			en: (day: string) => `Opened <time>${day}</time>`,
			fr: (day: string) => `Ouverte le <time>${day}</time>`
		},
		notPickable: {
			en: 'Only an open job description can be picked. <status>Change its status</status>',
			fr: 'Seule une offre ouverte peut être choisie. <status>Changer son statut</status>'
		},
		/** Under the jobs to pick: the owner reads the version shared, not later edits */
		ownerSees: {
			en: (ownerName: string) =>
				`${ownerName} reads the job as you share it now, once you complete the last step. If you edit it later, you can share the new version here.`,
			fr: (ownerName: string) =>
				`${ownerName} lira l'offre telle que vous la partagez maintenant, une fois la dernière étape terminée. Si vous la modifiez ensuite, vous pourrez partager la nouvelle version ici.`
		},
		/**
		 * Above the jobs to pick, once one is shared. Where the values go, each rendered by its own
		 * snippet (what a person typed never goes through the tag parser): `<job></job>` "Senior
		 * Engineer · Acme", the version shared; `<time></time>` '3 Nov 2026'; `<owner></owner>` the
		 * portfolio's name
		 */
		sharedOn: {
			en: 'You shared <job></job> on <time></time>: <owner></owner> reads that version.',
			fr: 'Vous avez partagé <job></job> le <time></time> : <owner></owner> lit cette version.'
		},
		/** The same, while nothing gave it to the owner yet (no meeting booked, no proposal sent) */
		sharedNotSent: {
			en: 'You shared <job></job> on <time></time>: <owner></owner> reads that version once you complete the last step.',
			fr: 'Vous avez partagé <job></job> le <time></time> : <owner></owner> lira cette version une fois la dernière étape terminée.'
		},
		/**
		 * The posting differs from the version shared. A posting shared was opened, so its terms are
		 * locked: what changes is its description, or a field no criterion reads
		 */
		changedSince: {
			en: (ownerName: string) =>
				`This job description changed since you shared it: ${ownerName} still reads, and the steps after this one still use, the version shared.`,
			fr: (ownerName: string) =>
				`Cette offre a été modifiée depuis que vous l'avez partagée : ${ownerName} lit toujours, et les étapes suivantes utilisent toujours, la version partagée.`
		},
		/**
		 * The job of a mutual interest (matching), which the step holds while it lasts. Where the values
		 * go, each rendered by its own snippet: `<job></job>` "Senior Engineer · Acme", the version the
		 * owner said yes to; `<owner></owner>` the portfolio's name; `<time></time>` '20 Nov 2026'.
		 * Never a bare "match" (it names the score). Backed by: server/services/workflowSteps/job.ts
		 * (the job of the mutual interest, `matched`; the version said yes to in the invitation,
		 * mutualInterestLines, and in a proposal, heldPosting of meeting.ts; 409 JOB_OF_MUTUAL_INTEREST
		 * for another job)
		 */
		matched: {
			holds: {
				en: 'You and <owner></owner> are both interested in <job></job> (since <time></time>): <owner></owner> reads the version they said yes to, linked in the meeting invitation or in your proposal.',
				fr: "Depuis le <time></time>, l'intérêt est réciproque entre <owner></owner> et vous pour <job></job> : <owner></owner> lit la version sur laquelle il porte, dont le lien figure dans l'invitation au rendez-vous ou dans votre proposition."
			},
			/** The same, when the day both became interested is not known (a date that does not read) */
			holdsUndated: {
				en: 'You and <owner></owner> are both interested in <job></job>: <owner></owner> reads the version they said yes to, linked in the meeting invitation or in your proposal.',
				fr: "L'intérêt est réciproque entre <owner></owner> et vous pour <job></job> : <owner></owner> lit la version sur laquelle il porte, dont le lien figure dans l'invitation au rendez-vous ou dans votre proposition."
			},
			noOther: {
				en: 'This step holds that job while your mutual interest lasts: you cannot share another here.',
				fr: "Cette étape retient cette offre tant que l'intérêt réciproque dure : vous ne pouvez pas en partager une autre ici."
			},
			/**
			 * Not open (on hold: filled, closed or back to draft ends the mutual interest), which the line
			 * above it says (jobStepNote). `<status>`: the link to its page, where its status is changed
			 */
			notOpen: {
				en: 'The steps after this one wait until it is open again. <status>Change its status</status>',
				fr: "Les étapes suivantes attendent qu'elle soit de nouveau ouverte. <status>Changer son statut</status>"
			},
			/** Open, but the recruiter has not accepted the terms of use in force (TermsAcceptance follows) */
			terms: {
				en: 'This page holds your job again once you accept the terms of use in force.',
				fr: "Cette page retient de nouveau votre offre dès que vous acceptez les conditions d'utilisation en vigueur."
			}
		},
		shareNewVersion: { en: 'Share the new version', fr: 'Partager la nouvelle version' },
		sharing: { en: 'Sharing…', fr: 'Partage…' },
		newVersionShared: { en: 'New version shared', fr: 'Nouvelle version partagée' },
		continueWith: { en: 'Continue with this job', fr: 'Continuer avec cette offre' },
		write: { en: 'Write a new job description', fr: 'Rédiger une nouvelle offre' },
		importPdf: { en: 'Import from PDF', fr: 'Importer un PDF' },
		/** `quota`: how many imports the recruiter's plan has left, as jobImportQuotaText says it */
		importHelp: {
			en: (quota: string) =>
				`Import from PDF: Claude reads your job description into the form. ${quota}.`,
			fr: (quota: string) =>
				`Importer un PDF : Claude lit votre offre et remplit le formulaire. ${quota}.`
		}
	},

	jobMatch: {
		/**
		 * What the step asks, before the visitor starts ("Before you start"): with the minimum its
		 * settings show visitors, then without one. Next to a note step, the score is « résultat ».
		 * Neutral, like every text of this step: the job is scored against the owner's criteria,
		 * never "what they are looking for" (having a portfolio says nothing about looking for a job,
		 * as the landing's FAQ says)
		 */
		asks: {
			en: (ownerName: string, minScore: number) =>
				`Your job is scored out of 100 against ${ownerName}'s criteria: you see your score, never what they ask for. At least ${minScore} opens the next step.`,
			fr: (ownerName: string, minScore: number) =>
				`Votre offre est notée sur 100 selon les critères de ${ownerName} : vous voyez son résultat, jamais ce qui est demandé. Il faut au moins ${minScore} pour ouvrir l'étape suivante.`
		},
		asksNoMin: {
			en: (ownerName: string) =>
				`Your job is scored out of 100 against ${ownerName}'s criteria: you see your score, never what they ask for.`,
			fr: (ownerName: string) =>
				`Votre offre est notée sur 100 selon les critères de ${ownerName} : vous voyez son résultat, jamais ce qui est demandé.`
		},
		ask: {
			en: (ownerName: string) =>
				`The job you pick is scored out of 100 against ${ownerName}'s criteria.`,
			fr: (ownerName: string) =>
				`L'offre que vous choisissez est notée sur 100 selon les critères de ${ownerName}.`
		},
		askMin: {
			en: (ownerName: string, minScore: number) =>
				`The job you pick is scored out of 100 against ${ownerName}'s criteria: at least ${minScore} opens the next step.`,
			fr: (ownerName: string, minScore: number) =>
				`L'offre que vous choisissez est notée sur 100 selon les critères de ${ownerName} : il faut au moins ${minScore} pour ouvrir l'étape suivante.`
		},
		/** Before and after the score, for screen readers: "Score: 62 out of 100" */
		score: { en: 'Score:', fr: 'Note :' },
		outOf100: { en: 'out of 100', fr: 'sur 100' },
		closeEnough: {
			en: (title: string, ownerName: string) =>
				`${title} matches ${ownerName}'s criteria closely enough.`,
			fr: (title: string, ownerName: string) =>
				`${title} correspond assez aux critères de ${ownerName}.`
		},
		notCloseEnough: {
			en: (title: string, ownerName: string) =>
				`${title} does not match ${ownerName}'s criteria closely enough.`,
			fr: (title: string, ownerName: string) =>
				`${title} ne correspond pas assez aux critères de ${ownerName}.`
		},
		asksFor: {
			en: (ownerName: string, minScore: number) =>
				`${ownerName} asks for at least ${minScore} out of 100.`,
			fr: (ownerName: string, minScore: number) =>
				`${ownerName} demande au moins ${minScore} sur 100.`
		},
		minimum: {
			en: (minScore: number) => `Minimum ${minScore}`,
			fr: (minScore: number) => `Minimum ${minScore}`
		},
		criteria: {
			en: (ownerName: string) => `How your job does on what matters to ${ownerName}`,
			fr: (ownerName: string) => `Votre offre face à ce qui compte pour ${ownerName}`
		},
		dealBreakerMissed: {
			en: (ownerName: string) =>
				`A job that does not match a deal-breaker of ${ownerName}'s scores 0, whatever the rest.`,
			fr: (ownerName: string) =>
				`Une offre qui ne correspond pas à un critère éliminatoire pour ${ownerName} obtient 0, quel que soit le reste.`
		},
		/**
		 * Under the minimum, with the criteria shown. The job was opened to be picked: its terms are
		 * locked, a new version of them is a new job description (Duplicate)
		 */
		raiseWithDetails: {
			en: 'What your job description does not state counts as not matching. Its pay and conditions have been locked since it was opened, but a new job description that states more can score higher: duplicate this one, complete the copy and open it, then pick it above.',
			fr: "Ce que votre offre ne précise pas compte comme ne correspondant pas. Sa rémunération et ses conditions sont verrouillées depuis son ouverture, mais une nouvelle offre qui en précise davantage peut obtenir une meilleure note : dupliquez celle-ci, complétez la copie et ouvrez-la, puis choisissez-la à l'étape ci-dessus."
		},
		/** The same, the owner not sharing the criteria */
		raiseWithoutDetails: {
			en: (ownerName: string) =>
				`${ownerName} does not share their criteria here. A job description that says more (seniority, skills, remote days, travel…) can score higher: what it leaves out counts as not matching. Its pay and conditions have been locked since it was opened: duplicate it, complete the copy and open it, then pick it above.`,
			fr: (ownerName: string) =>
				`${ownerName} ne partage pas ses critères ici. Une offre qui en dit plus (niveau d'expérience, compétences, jours de télétravail, déplacements…) peut obtenir une meilleure note : ce qu'elle ne précise pas compte comme ne correspondant pas. Sa rémunération et ses conditions sont verrouillées depuis son ouverture : dupliquez-la, complétez la copie et ouvrez-la, puis choisissez-la à l'étape ci-dessus.`
		},
		pickAnother: {
			en: 'You can also pick another job in the step above.',
			fr: "Vous pouvez aussi choisir une autre offre à l'étape ci-dessus."
		},
		/**
		 * The job of a mutual interest (matching): its score is the one it had when both became
		 * interested (`frozenAt`, '20 Nov 2026' in a <time>), frozen while their mutual interest lasts.
		 * Backed by: server/services/workflowSteps/jobMatch.ts (`frozen`: the mutual interest's score,
		 * minimum and outcomes, whatever the owner's criteria became since)
		 */
		frozen: {
			on: {
				en: (day: string) => `Score when you were both interested, on <time>${day}</time>`,
				fr: (day: string) => `Note au moment de l'intérêt réciproque, le <time>${day}</time>`
			},
			undated: {
				en: 'Score when you were both interested',
				fr: "Note au moment de l'intérêt réciproque"
			},
			holds: {
				en: 'This score no longer changes while your mutual interest lasts.',
				fr: "Cette note ne change plus tant que l'intérêt réciproque dure."
			},
			/**
			 * A frozen score under its minimum (only a record not written by a mutual interest can hold
			 * one: the step fails closed): nothing here changes it. Backed by:
			 * server/services/workflowSteps/jobMatch.ts (`failed` under the frozen minimum),
			 * server/services/matches.ts endMatch (the job step is then to do, as anyone's)
			 */
			under: {
				en: 'This score, kept from when you were both interested, is under the minimum: to share another job here, end your mutual interest first.',
				fr: "Cette note, gardée depuis l'intérêt réciproque, est sous le minimum : pour partager une autre offre ici, mettez d'abord fin à l'intérêt réciproque."
			}
		},
		/** A new job description copied from the one scored (its terms are locked) */
		duplicate: { en: 'Duplicate this job description', fr: 'Dupliquer cette offre' },
		checkAgain: { en: 'Check again', fr: 'Vérifier de nouveau' },
		settings: {
			minScore: { en: 'Minimum score', fr: 'Note minimale' },
			/** `min`: the lowest minimum, which stops no job */
			minScoreHelp: {
				en: (min: number) =>
					`A job that scores less cannot go further. ${min} lets every job through.`,
				fr: (min: number) =>
					`Une offre moins bien notée ne peut pas aller plus loin. ${min} laisse passer toutes les offres.`
			},
			showDetails: {
				en: 'Show recruiters how their job does on each criterion',
				fr: 'Montrer aux recruteurs le résultat de leur offre sur chaque critère'
			},
			showDetailsHelp: {
				en: "They see each criterion's name and whether their job matches it, never what you ask for or how much it matters. Without it, they see their score and your minimum only.",
				fr: 'Ils voient le nom de chaque critère et si leur offre y correspond, jamais ce que vous demandez ni son importance. Sinon, ils ne voient que leur note et votre minimum.'
			},
			noCriterion: {
				en: 'Your perfect job has no criterion yet: every job scores 100 until you rate some in the Perfect job tab.',
				fr: "Votre poste idéal n'a encore aucun critère : toutes les offres obtiennent 100 tant que vous n'en avez renseigné aucun dans l'onglet Poste idéal."
			},
			scoredOn: {
				en: (count: number) =>
					`Scored on the ${count === 1 ? 'criterion' : `${count} criteria`} of your perfect job (the Perfect job tab).`,
				fr: (count: number) =>
					`Notée sur ${count === 1 ? 'le critère' : `les ${count} critères`} de votre poste idéal (onglet Poste idéal).`
			}
		}
	},

	meeting: {
		/** What the step asks, before the visitor starts ("Before you start") */
		asks: {
			en: 'Pick a time slot and give your name and email address, or send your proposal without one.',
			fr: 'Choisissez un créneau et indiquez votre nom et votre adresse e-mail, ou envoyez votre proposition sans créneau.'
		},
		/** What the Hire page says under its title when the journey leads to a meeting (StepGoal) */
		goal: {
			alone: {
				en: 'Pick a time slot that suits you, or send your proposal without one.',
				fr: 'Choisissez un créneau qui vous convient, ou envoyez votre proposition sans créneau.'
			},
			after: {
				en: 'Then pick a time slot, or send your proposal without one.',
				fr: 'Choisissez ensuite un créneau, ou envoyez votre proposition sans créneau.'
			},
			/**
			 * What happens once a meeting is booked or a proposal sent ("Before you start"), and that the
			 * owner learns who the recruiter is only then.
			 * Backed by: POST /appointments/book (server/plugins/appointments.ts), which invites the name
			 * and address typed in the booking form and puts the job picked in the invitation
			 * (`describe` of server/services/workflowSteps/job.ts); the submit of the meeting step
			 * (server/services/workflowSteps/meeting.ts), which keeps the name typed and the job, read
			 * with the account's address on the owner's page (GET /proposals); before either, nothing
			 * shows the owner who went through their steps: no route lists a journey's visitors
			 * (WorkflowInstance is read only for the visitor's own progress,
			 * server/services/workflows.ts), and a posting's DTO never names its recruiter
			 * (server/services/jobPostings.ts)
			 */
			next: {
				en: (ownerName: string) =>
					`Once you book, you receive a calendar invitation by email, and the meeting goes into ${ownerName}'s calendar. If you send your proposal instead, ${ownerName} reads it on Portfolio. Only then do they get your name and email address.`,
				fr: (ownerName: string) =>
					`Une fois le créneau réservé, vous recevez une invitation par e-mail, et ${ownerName} retrouve le rendez-vous dans son agenda. Si vous envoyez plutôt votre proposition, ${ownerName} la lit sur Portfolio. Ce n'est qu'à ce moment-là que votre nom et votre adresse e-mail lui parviennent.`
			}
		},
		/**
		 * The same while nobody can book: the owner's calendar has no meeting type, only a proposal is
		 * left (`closed` of index.ts)
		 */
		closed: {
			/** The step's name, in place of "Book a meeting" */
			name: { en: 'Send your proposal', fr: 'Envoyer votre proposition' },
			asks: {
				en: 'Give your name and a few words, then send.',
				fr: 'Indiquez votre nom et quelques mots, puis envoyez.'
			},
			goal: {
				alone: {
					en: 'Send your proposal: your name and a few words about the role.',
					fr: 'Envoyez votre proposition : votre nom et quelques mots sur le poste.'
				},
				after: {
					en: 'Then send your proposal.',
					fr: 'Envoyez ensuite votre proposition.'
				},
				/** Backed by: as `goal.next` above, for a proposal */
				next: {
					en: (ownerName: string) =>
						`Once you send it, ${ownerName} reads your proposal on Portfolio and can answer you by email: only then do they get your name and email address.`,
					fr: (ownerName: string) =>
						`Une fois votre proposition envoyée, ${ownerName} la lit sur Portfolio et peut vous répondre par e-mail : ce n'est qu'à ce moment-là que votre nom et votre adresse e-mail lui parviennent.`
				}
			}
		},
		/** The two ways to do the step, while the owner's calendar can be booked */
		ways: {
			legend: { en: 'How would you like to go on?', fr: 'Comment souhaitez-vous continuer ?' },
			book: { en: 'Book a time', fr: 'Réserver un créneau' },
			bookHelp: {
				en: (ownerName: string) => `A free slot of ${ownerName}'s calendar.`,
				fr: (ownerName: string) => `Un créneau libre de l'agenda de ${ownerName}.`
			},
			send: { en: 'Send my proposal without a time', fr: 'Envoyer ma proposition sans créneau' },
			sendHelp: {
				en: 'No time to pick now: you can agree on one later.',
				fr: 'Aucun horaire à choisir maintenant : vous pourrez en convenir plus tard.'
			}
		}
	},

	/** The proposal of the meeting step (SendProposal.svelte) */
	proposal: {
		signIn: {
			en: (ownerName: string) =>
				`Sign in to send your proposal: ${ownerName} can answer at your account's email address.`,
			fr: (ownerName: string) =>
				`Connectez-vous pour envoyer votre proposition : ${ownerName} pourra répondre à l'adresse e-mail de votre compte.`
		},
		/** After signIn: signed out, the page cannot tell. Backed by: the step's view (meeting.ts) */
		signInAgain: {
			en: 'Already sent one? Sign in to find it.',
			fr: 'Vous en avez déjà envoyé une ? Connectez-vous pour la retrouver.'
		},
		/**
		 * What the owner gets. Where the values go, each rendered by its own snippet (what a person typed
		 * never goes through the tag parser): `<owner></owner>` the portfolio's name; `<job></job>`
		 * "Senior Engineer · Acme"; `<email></email>` the account's address. Backed by: GET /proposals
		 * (server/services/roleProposals.ts: the name, the message, the job's version, its score, and the
		 * sender's address read from their account)
		 */
		aboutJob: {
			en: '<owner></owner> gets <job></job>, your name and your email address, <email></email>.',
			fr: '<owner></owner> reçoit <job></job>, votre nom et votre adresse e-mail, <email></email>.'
		},
		/** The same, on a journey that scores the job */
		aboutScoredJob: {
			en: '<owner></owner> gets <job></job> with its score out of 100, your name and your email address, <email></email>.',
			fr: '<owner></owner> reçoit <job></job> avec sa note sur 100, votre nom et votre adresse e-mail, <email></email>.'
		},
		/** The same, on a journey that asked for no job */
		about: {
			en: '<owner></owner> gets your message, your name and your email address, <email></email>.',
			fr: '<owner></owner> reçoit votre message, votre nom et votre adresse e-mail, <email></email>.'
		},
		otherAddress: {
			en: 'Prefer another address? Put it in your message.',
			fr: 'Vous préférez une autre adresse ? Indiquez-la dans votre message.'
		},
		name: { en: 'Your name *', fr: 'Votre nom *' },
		namePlaceholder: { en: 'Jane Doe', fr: 'Camille Martin' },
		message: { en: 'Your message *', fr: 'Votre message *' },
		messageOptional: { en: 'Your message (optional)', fr: 'Votre message (facultatif)' },
		/** Placeholders: without a job, the message is all the proposal says */
		messagePlaceholder: {
			en: 'The role, the company, the pay range, and when you could talk.',
			fr: "Le poste, l'entreprise, la fourchette de rémunération, et vos disponibilités."
		},
		messageJobPlaceholder: {
			en: 'For example, when you could talk.',
			fr: 'Par exemple, vos disponibilités pour en parler.'
		},
		/** Send was pressed with the age and terms box unticked */
		tickTheBox: {
			en: 'Tick the box to confirm your age and accept the terms before you send your proposal.',
			fr: "Cochez la case pour confirmer votre âge et accepter les conditions avant d'envoyer votre proposition."
		},
		send: { en: 'Send my proposal', fr: 'Envoyer ma proposition' },
		sending: { en: 'Sending…', fr: 'Envoi…' },
		/** Sent: `<time></time>` '25 Dec 2026' */
		sent: { en: 'Proposal sent', fr: 'Proposition envoyée' },
		sentOn: {
			en: 'Sent on <time></time>: <owner></owner> reads it on Portfolio, and can answer at <email></email>.',
			fr: 'Envoyée le <time></time> : <owner></owner> la lit sur Portfolio, et peut répondre à <email></email>.'
		},
		/**
		 * Whether the owner gets an email about it depends on the site and on them
		 * (server/services/proposalEmails.ts): neither promised nor told to the sender
		 */
		letThemKnow: {
			en: 'If you are already in touch, let them know it is there.',
			fr: "Si vous êtes déjà en contact, prévenez que votre proposition s'y trouve."
		},
		/** The same proposal, changed: it takes the place of the one sent (sendRoleProposal) */
		change: { en: 'Change it and send it again', fr: "La modifier et l'envoyer de nouveau" },
		/** Above the form changing a proposal: what is sent takes the place of the one sent on `day` */
		replaces: {
			en: (day: string) => `This replaces the proposal you sent on ${day}, its message included.`,
			fr: (day: string) => `Cet envoi remplace la proposition envoyée le ${day}, message compris.`
		},
		/**
		 * In place of the two above when the one sent was about a job the journey no longer asks for:
		 * one per job (sendRoleProposal), so nothing takes its place
		 */
		another: { en: 'Send another proposal', fr: 'Envoyer une autre proposition' },
		addsTo: {
			en: (day: string) =>
				`This does not replace the proposal you sent on ${day}, which was about a job.`,
			fr: (day: string) =>
				`Cet envoi ne remplace pas la proposition envoyée le ${day}, qui portait sur une offre.`
		},
		bookToo: { en: 'Book a time too', fr: 'Réserver aussi un créneau' },
		/**
		 * The page offered to book, and the owner's calendar turned out to take no bookings: when the
		 * dates or the times were asked for, or the slot itself
		 */
		nothingBooked: {
			en: (ownerName: string) =>
				`${ownerName}'s calendar does not take bookings right now: nothing was booked. You can send your proposal instead.`,
			fr: (ownerName: string) =>
				`L'agenda de ${ownerName} n'accepte pas de réservations pour le moment : aucun créneau n'a été réservé. Vous pouvez envoyer votre proposition à la place.`
		},
		/** The same, to a visitor who had sent their proposal already */
		nothingBookedSent: {
			en: (ownerName: string) =>
				`${ownerName}'s calendar does not take bookings right now: nothing was booked. Your proposal stays sent.`,
			fr: (ownerName: string) =>
				`L'agenda de ${ownerName} n'accepte pas de réservations pour le moment : aucun créneau n'a été réservé. Votre proposition reste envoyée.`
		},
		/** The same, to a visitor who had booked a meeting before: that one is not in doubt */
		nothingElseBooked: {
			en: (ownerName: string) =>
				`${ownerName}'s calendar does not take bookings right now: no other time was booked. Nothing changes for the meeting you booked before.`,
			fr: (ownerName: string) =>
				`L'agenda de ${ownerName} n'accepte pas de réservations pour le moment : aucun autre créneau n'a été réservé. Rien ne change pour le rendez-vous que vous aviez réservé.`
		},
		/** The owner's preview: `<received>`: the link to the proposals they received */
		own: {
			en: 'Recruiters send you their proposal here: their name, a few words, and the job they shared when your steps ask for one. You read it on your page <received>Proposals received</received>.',
			fr: "Les recruteurs vous envoient ici leur proposition : leur nom, quelques mots, et l'offre partagée quand vos étapes en demandent une. Vous la lisez sur votre page <received>Propositions reçues</received>."
		}
	},

	/**
	 * What a visitor needs at hand for the steps (StepNeed), each said once in "Before you start".
	 * The job description: every posting states its pay range (validateJobPosting); the PDF
	 * import is offered only where the API has it on (GET /jobs/import), which a visitor signed out
	 * cannot know
	 */
	needs: {
		googleAccount: {
			en: 'A Google account, to sign in',
			fr: 'Un compte Google, pour vous connecter'
		},
		jobDescription: {
			en: 'The job description and its pay range, or its PDF where import is offered',
			fr: "L'offre d'emploi et sa fourchette de rémunération, ou son PDF lorsque l'import est proposé"
		}
	}
});
