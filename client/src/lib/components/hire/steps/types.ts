import type { Component } from 'svelte';
import type { Journey, JourneyStep, NoteState } from '#services/workflow.ts';

// What a step type of the hiring journey is in the client. One entry per type in index.ts, under
// the name of its manifest in portfolio-common (docs/WORKFLOW_STEPS.md, "Adding a step"). The
// Hire page owns the order, the locks, the focus and the calls to the journey's routes; a step
// only shows what a visitor does on it, and the owner's editor its settings.

/** How a submit ended: `status` and `value` are the API's answer (a failed fetch: no status) */
export type SubmitResult = { ok: true } | { ok: false; status: number | undefined; value: unknown };

/** What the Hire page gives the component of a step it shows unfolded */
export interface StepProps {
	step: JourneyStep;
	journey: Journey;
	domainName: string;
	/** How the owner is named (the portfolio's title, else its name) */
	ownerName: string;
	/** The address last navigated to (page.url is stale after a shallow goto) */
	address: URL;
	/**
	 * Sends `input` to the step (POST .../steps/:stepId). On success the page shows the journey
	 * returned and moves on to the next step
	 */
	submit(input: unknown): Promise<SubmitResult>;
	/** The journey may be out of date (the owner changed it): the page loads it again */
	reload(): void;
	/**
	 * The API refused a request of this step with 401 ('signed-out'; 'expired' when the session was
	 * cleared already, by a request of the account's own) or 403 ('locked')
	 */
	locked(reason: 'signed-out' | 'expired' | 'locked'): void;
	/** The step succeeded without a submit (a meeting was booked): `view` is what it now says */
	succeeded(view: object): void;
	/**
	 * The journey shown is anyone signed out's (the server's render) while the browser loads the
	 * signed-in visitor's own: the step must not act on it, nor say what is or is not done
	 */
	provisional: boolean;
	/**
	 * Whether the owner's calendar offers a meeting type to book (GET
	 * /appointments/domains/:domainName/schedules, asked by the server's render and again in the
	 * browser); null while it is not known
	 */
	bookable: boolean | null;
	/** How many meeting types a step found when it asked for them: the page follows it */
	schedulesFound(count: number): void;
}

/** What the owner's editor gives the settings form of a step */
export interface SettingsProps {
	/** The step's settings as edited (possibly incomplete, or not what the type expects) */
	config: object;
	onChange(config: object): void;
	/** What is wrong with the settings, and the one it is about (the manifest's parseConfig) */
	problem?: { field?: string; message: string };
	/** The journey is being saved */
	disabled: boolean;
	/** Unique in the page: prefix of the form's element ids */
	idPrefix: string;
}

/**
 * For a step a journey leads to (an `access` step): what the Hire page says of it under its title
 * (the page's title is the same for every journey: "Propose a role to <owner>")
 */
export interface StepGoal {
	/** Under the title when the step is the whole journey */
	alone: string;
	/** Under the title after "<owner> asks recruiters to complete N steps first." */
	after: string;
	/** What happens once the visitor did it ("Before you start", on the Hire page) */
	next(ownerName: string): string;
	/**
	 * The step books a meeting in the owner's calendar, or sends them a proposal without one. While
	 * the calendar offers no meeting type (`bookable` false) only the proposal is left: the Hire page
	 * then reads what the type says for it (`closed`), so nothing promises a meeting nobody can book
	 */
	booking?: true;
}

/**
 * What a visitor needs at hand for a step, beyond what the step asks on the page. Each one is said
 * once in "Before you start", however many steps need it (its text: `needs` in steps.messages.ts)
 */
export type StepNeed = 'googleAccount' | 'jobDescription';

/**
 * What a step takes from a visitor, said before they start (the Hire page's "Before you start"
 * card, rendered on the server from the journey as anyone signed out gets it: only the settings
 * the type's `visitorConfig` makes public)
 */
export interface StepEffort {
	/** What the step asks of the visitor, in a sentence */
	asks(step: JourneyStep, ownerName: string): string;
	/** About how many minutes it takes (0: nothing to do, the step is worked out for them) */
	minutes: number;
	/** What to have at hand for it; nothing when unset */
	needs?: readonly StepNeed[];
}

export interface ClientStep {
	/** The step as the visitor acts on it */
	Visitor: Component<StepProps>;
	/** The settings form of the owner's editor, for a type that has settings */
	Settings?: Component<SettingsProps>;
	/**
	 * The name of its own a step has, from its settings (the owner's in the editor, what visitors
	 * get of them on the Hire page); the type's label is used when it has none
	 */
	title?(step: { config?: unknown }): string | undefined;
	/**
	 * The line under the step's name: what it asks (`open`), or what the visitor did there (`done`;
	 * `shut`, for an `access` type, when a step before it no longer holds since)
	 */
	note(step: JourneyStep, state: NoteState, journey?: Journey): string;
	/**
	 * The line under the step's name for a visitor who did not pass it, for a type that can fail
	 * (the job match: the score, and the one needed); "Not passed." when unset. The step's Visitor
	 * is shown to them, to say why
	 */
	failedNote?(step: JourneyStep): string;
	/** The address asks for this step: it shows unfolded even when it is done */
	wantsOpen?(step: JourneyStep, address: URL): boolean;
	/** What the button unfolding the step says once it is done; "Open" when unset (or undefined) */
	reopenLabel?(step: JourneyStep): string | undefined;
	/**
	 * The owner's preview shows the step itself (its Visitor, with `journey.own` set) instead of
	 * what it asks of recruiters. Only for a step that then offers the owner nothing to submit:
	 * the API refuses the owner on their own journey
	 */
	ownerPreview?: true;
	/** What the step takes: what it asks, how long, what to have at hand (every type has one) */
	effort: StepEffort;
	/** Required for an `access` type (registry.test.ts): what the Hire page says it leads to */
	goal?: StepGoal;
	/**
	 * What the Hire page says of the step in place of the above while nobody can book (`bookable`
	 * false), for a type that books meetings: `clientStep(type, closed)` applies it. `name`: how
	 * the step is then called, in place of its type's label
	 */
	closed?: { name: string; note: ClientStep['note']; effort: StepEffort; goal: StepGoal };
	/** How the step is called when it is not by its type's label (`closed`) */
	name?: string;
}
