import { JOB_OF_MUTUAL_INTEREST } from '../apiBodies';
import { describe, it, expect } from 'vitest';
import {
	DEFAULT_JOB_MATCH_MIN_SCORE,
	DEFAULT_WORKFLOW_STEPS,
	JOURNEY_TEMPLATES,
	LOCALES,
	NOTE_STEP_LIMITS,
	WORKFLOW_LIMITS,
	journeyTemplate,
	parseWorkflow,
	stepManifest,
	withLocale,
	type NoteStepConfig,
	type WorkflowStep,
	type WorkflowStepStatus
} from 'portfolio-common';
import { networkError } from '../recruiter';
import {
	activeStepIndex,
	addStep,
	addStepProblem,
	anonymousJourney,
	asksForAnotherJob,
	goalStepIndex,
	initialJobChoice,
	isBareJourney,
	isPickable,
	jobLine,
	jobMatch,
	jobMatchMinScore,
	jobMatchNote,
	jobMatchOutcomeText,
	jobMatchSettings,
	jobStepNote,
	journeyDescription,
	journeyEffort,
	journeyIntro,
	journeyMatch,
	journeyReturnDomain,
	journeySummary,
	meetingNote,
	meetingProgress,
	moveStep,
	mutualInterestJob,
	mutualInterestNext,
	noteContent,
	outdatedShare,
	passesJobMatch,
	pickJobFailure,
	pickedJob,
	proposalFailure,
	proposalJob,
	reachedOwner,
	removeStep,
	requestedJob,
	requestedJobId,
	sameSteps,
	savedWorkflowProblem,
	sortJobChoices,
	stepName,
	stepNote,
	stepStates,
	submitFailure,
	withStepConfig,
	type Journey,
	type JourneyStep,
	type NoteState
} from '../workflow';
import { m } from '../workflow.messages';

const JOB = {
	_id: 'a'.repeat(24),
	title: 'Staff Engineer',
	company: 'Acme',
	status: 'open'
} as const;

const NOTE = { title: 'Before you book', text: 'Remote only.' };

const editorSteps = (...types: string[]): WorkflowStep[] =>
	types.reduce<WorkflowStep[]>((steps, type) => addStep(steps, type), []);
const ids = (steps: readonly { id: string }[]) => steps.map((step) => step.id);

/** A job step then a meeting step, with these statuses */
const journey = (
	statuses: [WorkflowStepStatus, WorkflowStepStatus],
	extra: Partial<Journey> = {}
): Journey => ({
	steps: [
		{ id: 'job', type: 'job', status: statuses[0] },
		{ id: 'meeting', type: 'meeting', status: statuses[1] }
	],
	...extra
});
const withStatuses = (...statuses: WorkflowStepStatus[]): Journey => ({
	steps: statuses.map((status, index) => ({ id: `note-${index}`, type: 'note', status }))
});

describe('the step types (portfolio-common)', () => {
	it('starts every portfolio with booking only', () => {
		expect(DEFAULT_WORKFLOW_STEPS).toEqual([{ id: 'meeting', type: 'meeting', config: {} }]);
		expect(parseWorkflow(DEFAULT_WORKFLOW_STEPS)).toMatchObject({ ok: true });
	});

	it('builds each journey template as a journey the API accepts, in English and in French', () => {
		for (const locale of LOCALES) {
			withLocale(locale, () => {
				for (const name of JOURNEY_TEMPLATES) {
					const steps = journeyTemplate(name);
					// Already as parseWorkflow stores it: nothing is trimmed or dropped on save
					expect(parseWorkflow(steps)).toEqual({ ok: true, steps });
				}
				const [note] = journeyTemplate('gate');
				const { title, text } = note.config as NoteStepConfig;
				expect(title.length).toBeLessThanOrEqual(NOTE_STEP_LIMITS.title);
				expect(text.length).toBeLessThanOrEqual(NOTE_STEP_LIMITS.text);
			});
		}
	});

	it('makes the gate a note, a job, its match and a meeting, and the open journey the default one', () => {
		const gate = journeyTemplate('gate');
		expect(gate.map(({ id, type }) => [id, type])).toEqual([
			['note', 'note'],
			['job', 'job'],
			['job-match', 'job-match'],
			['meeting', 'meeting']
		]);
		expect(gate[2].config).toEqual({
			minScore: DEFAULT_JOB_MATCH_MIN_SCORE,
			showDetails: true
		});
		// The ids the editor gives the first step of each type
		expect(ids(editorSteps('note', 'job', 'job-match', 'meeting'))).toEqual(ids(gate));
		expect(journeyTemplate('open')).toEqual(DEFAULT_WORKFLOW_STEPS);
		// A new journey each time: changing one changes neither the next nor the default
		(journeyTemplate('open')[0].config as Record<string, unknown>).changed = true;
		expect(journeyTemplate('open')).toEqual(DEFAULT_WORKFLOW_STEPS);
		expect(DEFAULT_WORKFLOW_STEPS[0].config).toEqual({});
	});

	it("writes the gate's note in the language in use when it is built, unless it is given", () => {
		const noteOf = (steps: WorkflowStep[]) => steps[0].config as NoteStepConfig;
		const english = noteOf(journeyTemplate('gate'));
		const french = withLocale('fr', () => noteOf(journeyTemplate('gate')));
		expect(english.title).toBe('Before we talk');
		expect(english.text).toContain('with its pay range');
		expect(french.title).toBe("Avant d'échanger");
		expect(french.text).toContain('fourchette de rémunération');
		expect(
			noteOf(journeyTemplate('gate', { noteTitle: 'My terms', noteText: 'Remote only.' }))
		).toEqual({ title: 'My terms', text: 'Remote only.' });
		expect(noteOf(journeyTemplate('gate', { noteTitle: 'My terms' }))).toEqual({
			title: 'My terms',
			text: english.text
		});
	});

	it('accepts an empty journey, and requirements before a step they open', () => {
		expect(parseWorkflow([])).toEqual({ ok: true, steps: [] });
		expect(
			parseWorkflow([
				{ id: 'job', type: 'job' },
				{ id: 'meeting', type: 'meeting' }
			])
		).toMatchObject({ ok: true });
	});

	it('names the step, and the setting, a journey is refused for', () => {
		expect(parseWorkflow([{ id: 'job', type: 'job' }])).toEqual({
			ok: false,
			problem: {
				message:
					'“Select or create a job” must come before a step it opens: add “Book a meeting” after it.',
				stepId: 'job'
			}
		});
		expect(
			parseWorkflow([
				{ id: 'note', type: 'note', config: { title: 'Read me', text: ' ' } },
				{ id: 'meeting', type: 'meeting' }
			])
		).toEqual({
			ok: false,
			problem: { message: 'Write the note recruiters will read.', stepId: 'note', field: 'text' }
		});
	});
});

describe("the owner's editor", () => {
	it('adds a step that only opens others before the step the journey leads to', () => {
		const steps = editorSteps('meeting', 'job', 'note');
		expect(steps.map((step) => step.type)).toEqual(['job', 'note', 'meeting']);
		expect(steps[1]).toEqual({ id: 'note', type: 'note', config: { title: '', text: '' } });
		// Without a step to lead to yet, and for a step the journey leads to: last
		expect(ids(editorSteps('job', 'note'))).toEqual(['job', 'note']);
		expect(ids(editorSteps('note', 'meeting'))).toEqual(['note', 'meeting']);
	});

	it('gives each step an id no other has, nor a step removed since the journey was saved', () => {
		expect(ids(editorSteps('note', 'note', 'note'))).toEqual(['note', 'note-2', 'note-3']);
		const saved = editorSteps('note', 'meeting');
		const emptied = removeStep(saved, 'note');
		expect(ids(addStep(emptied, 'note', saved))).toEqual(['note-2', 'meeting']);
		expect(ids(addStep(emptied, 'note'))).toEqual(['note', 'meeting']);
	});

	it('does not change the steps it is given', () => {
		const steps = editorSteps('job', 'meeting');
		const before = structuredClone(steps);
		addStep(steps, 'note');
		removeStep(steps, 'job');
		moveStep(steps, 'job', 1);
		withStepConfig(steps, 'job', { any: 1 });
		expect(steps).toEqual(before);
	});

	it('removes a step by its id', () => {
		const steps = editorSteps('note', 'note', 'meeting');
		expect(ids(removeStep(steps, 'note'))).toEqual(['note-2', 'meeting']);
		expect(ids(removeStep(steps, 'unknown'))).toEqual(['note', 'note-2', 'meeting']);
	});

	it('moves a step one place up or down, and leaves it at either end', () => {
		const steps = editorSteps('note', 'job', 'meeting');
		expect(ids(steps)).toEqual(['note', 'job', 'meeting']);
		expect(ids(moveStep(steps, 'job', -1))).toEqual(['job', 'note', 'meeting']);
		expect(ids(moveStep(steps, 'job', 1))).toEqual(['note', 'meeting', 'job']);
		expect(ids(moveStep(steps, 'note', -1))).toEqual(['note', 'job', 'meeting']);
		expect(ids(moveStep(steps, 'meeting', 1))).toEqual(['note', 'job', 'meeting']);
		expect(ids(moveStep(steps, 'unknown', 1))).toEqual(['note', 'job', 'meeting']);
		// The steps themselves are kept: the editor follows the one it moved
		expect(moveStep(steps, 'job', -1)[0]).toBe(steps[1]);
	});

	it('replaces the settings of one step', () => {
		const steps = withStepConfig(editorSteps('note', 'note', 'meeting'), 'note-2', NOTE);
		expect(steps.map((step) => step.config)).toEqual([{ title: '', text: '' }, NOTE, {}]);
	});

	it('says why a step type cannot be added', () => {
		const job = stepManifest('job')!;
		const note = stepManifest('note')!;
		expect(addStepProblem([], job)).toBeNull();
		expect(addStepProblem(editorSteps('job', 'meeting'), job)).toBe(
			'Already in your journey: it can be used only once.'
		);
		expect(addStepProblem(editorSteps('note', 'note', 'meeting'), note)).toBeNull();
		expect(addStepProblem([], { type: 'pair', max: 2 })).toBeNull();
		expect(addStepProblem([{ type: 'pair' }, { type: 'pair' }], { type: 'pair', max: 2 })).toBe(
			'Already 2 times in your journey.'
		);
		const full = Array.from({ length: WORKFLOW_LIMITS.steps }, () => ({ type: 'note' }));
		expect(addStepProblem(full, note)).toBe('A journey has at most 12 steps.');
		expect(addStepProblem(full.slice(1), note)).toBeNull();
	});

	it('compares journeys step by step, settings included', () => {
		const steps = withStepConfig(editorSteps('note', 'job', 'meeting'), 'note', NOTE);
		expect(sameSteps(steps, structuredClone(steps))).toBe(true);
		expect(
			sameSteps(steps, withStepConfig(steps, 'note', { text: NOTE.text, title: NOTE.title }))
		).toBe(true);
		expect(sameSteps(steps, moveStep(steps, 'job', -1))).toBe(false);
		expect(sameSteps(steps, removeStep(steps, 'note'))).toBe(false);
		expect(sameSteps(steps, withStepConfig(steps, 'note', { ...NOTE, text: 'Hybrid.' }))).toBe(
			false
		);
		expect(sameSteps(steps, withStepConfig(steps, 'note', { title: NOTE.title }))).toBe(false);
		expect(sameSteps([], [])).toBe(true);
	});

	it('names a step with its own name, else its type’s label', () => {
		expect(stepName({ type: 'job' })).toBe('Select or create a job');
		expect(stepName({ type: 'note' }, 'Before you book')).toBe('Before you book');
		expect(stepName({ type: 'note' }, '')).toBe('Read a note');
		expect(stepName({ type: 'removed-since' })).toBe('Unavailable step');
	});

	it('sums the journey up in one sentence', () => {
		const title = (step: { config?: unknown }) => noteContent(step.config).title || undefined;
		expect(journeySummary(editorSteps('job', 'meeting'))).toBe(
			'Recruiters select or create a job, then book a meeting or send you their proposal.'
		);
		expect(journeySummary(editorSteps('meeting'))).toBe(
			'Recruiters can book a meeting or send you their proposal right away.'
		);
		expect(journeySummary([])).toBe(
			'Your page for recruiters offers nothing: recruiters are asked to reach out directly.'
		);
		const steps = withStepConfig(editorSteps('note', 'note', 'job', 'meeting'), 'note', NOTE);
		expect(journeySummary(steps, title)).toBe(
			'Recruiters read a note (“Before you book”), read a note, select or create a job, then book a meeting or send you their proposal.'
		);
	});

	it('finds the step and the setting the API refused', () => {
		const sent = [{ id: 'note' }, { id: 'note-2' }, { id: 'meeting' }];
		const body = (property: string) => ({
			type: 'validation',
			on: 'body',
			property,
			message: 'Give the note a title.'
		});
		expect(savedWorkflowProblem(body('steps.1.config.title'), sent)).toEqual({
			message: 'Give the note a title.',
			stepId: 'note-2',
			field: 'title'
		});
		expect(savedWorkflowProblem(body('steps.2'), sent)).toEqual({
			message: 'Give the note a title.',
			stepId: 'meeting'
		});
		expect(savedWorkflowProblem(body('steps'), sent)).toEqual({
			message: 'Give the note a title.'
		});
		// A step the page did not send: the message alone
		expect(savedWorkflowProblem(body('steps.7.config.title'), sent)).toEqual({
			message: 'Give the note a title.'
		});
		// Not about the steps (the request's shape, another error): nothing to show at a step
		expect(savedWorkflowProblem(body('/steps/0/id'), sent)).toBeNull();
		expect(savedWorkflowProblem('Unprocessable', sent)).toBeNull();
		expect(savedWorkflowProblem(null, sent)).toBeNull();
	});
});

describe("the visitor's journey", () => {
	it('opens the first step that did not succeed, and locks the ones after it', () => {
		expect(stepStates(journey(['pending', 'pending']))).toEqual(['open', 'locked']);
		expect(stepStates(journey(['succeeded', 'pending']))).toEqual(['done', 'open']);
		expect(stepStates(journey(['succeeded', 'succeeded']))).toEqual(['done', 'done']);
		// A meeting booked before the job was closed: locked until another job is picked
		expect(stepStates(journey(['pending', 'succeeded']))).toEqual(['open', 'locked']);
		expect(stepStates(withStatuses('succeeded', 'pending', 'succeeded', 'pending'))).toEqual([
			'done',
			'open',
			'locked',
			'locked'
		]);
		expect(stepStates({ steps: [] })).toEqual([]);
	});

	it('stops at a step that was not passed', () => {
		const stopped = withStatuses('succeeded', 'failed', 'pending');
		expect(stepStates(stopped)).toEqual(['done', 'failed', 'locked']);
		expect(activeStepIndex(stopped)).toBe(1);
		expect(stepNote(stopped, 1, 'failed', () => 'unused')).toBe('Not passed.');
		// A type that can fail says why
		expect(
			stepNote(
				stopped,
				1,
				'failed',
				() => 'unused',
				(step) => `${step.id} needs more`
			)
		).toBe('note-1 needs more');
	});

	it('locks nothing for the owner, who lands on the step the journey leads to', () => {
		const own = journey(['pending', 'pending'], { own: true });
		expect(stepStates(own)).toEqual(['open', 'open']);
		expect(activeStepIndex(own)).toBe(1);
		expect(activeStepIndex({ own: true, steps: [] })).toBe(-1);
	});

	it('unfolds the step to do, else the last one', () => {
		expect(activeStepIndex(journey(['pending', 'pending']))).toBe(0);
		expect(activeStepIndex(journey(['succeeded', 'pending']))).toBe(1);
		expect(activeStepIndex(journey(['succeeded', 'succeeded']))).toBe(1);
		expect(activeStepIndex(withStatuses('succeeded', 'pending', 'succeeded'))).toBe(1);
	});

	it('finds the step a journey leads to', () => {
		expect(goalStepIndex(journey(['pending', 'pending']).steps)).toBe(1);
		expect(goalStepIndex(DEFAULT_WORKFLOW_STEPS)).toBe(0);
		expect(goalStepIndex([{ type: 'note' }, { type: 'removed-since' }])).toBe(-1);
		expect(goalStepIndex([])).toBe(-1);
	});

	it('is that step alone when the journey is nothing else', () => {
		const meeting = { id: 'meeting', type: 'meeting', status: 'pending' } as const;
		expect(isBareJourney({ steps: [meeting] })).toBe(true);
		expect(isBareJourney({ steps: [meeting], own: true })).toBe(true);
		expect(isBareJourney(journey(['pending', 'pending']))).toBe(false);
		expect(isBareJourney({ steps: [{ ...meeting, type: 'removed-since' }] })).toBe(false);
		expect(isBareJourney({ steps: [] })).toBe(false);
	});

	it('says what the journey asks under the title', () => {
		const texts = { alone: 'Pick a time slot.', after: 'Then pick a time slot.' };
		expect(journeyIntro('Louis', { before: 0, ...texts })).toBe('Pick a time slot.');
		expect(journeyIntro('Louis', { before: 1, ...texts })).toBe(
			'Louis asks recruiters to complete one step first. Then pick a time slot.'
		);
		expect(journeyIntro('Louis', { before: 3, ...texts })).toBe(
			'Louis asks recruiters to complete 3 steps first. Then pick a time slot.'
		);
		expect(journeyIntro('Louis', undefined)).toBe(
			'Louis does not take meeting requests online right now.'
		);
	});

	it("keeps of the server's journey what anyone signed out gets", () => {
		const answer = {
			steps: [
				{ id: 'note', type: 'note', status: 'pending', config: NOTE },
				{ id: 'job', type: 'job', status: 'pending', view: { job: JOB } },
				{ id: 'meeting', type: 'meeting', status: 'succeeded' }
			],
			own: true
		};
		// A view and `own` are a signed-in caller's: never kept, nor written into the page
		expect(anonymousJourney(answer)).toEqual({
			steps: [
				{ id: 'note', type: 'note', status: 'pending', config: NOTE },
				{ id: 'job', type: 'job', status: 'pending' },
				{ id: 'meeting', type: 'meeting', status: 'succeeded' }
			]
		});
		expect(anonymousJourney({ steps: [] })).toEqual({ steps: [] });
		// Anything else is no journey: the browser loads it
		for (const junk of [
			null,
			undefined,
			'Domain not found',
			{},
			{ steps: 'note' },
			{ steps: [{ id: 'note', type: 'note', status: 'skipped' }] },
			{ steps: [{ id: 1, type: 'note', status: 'pending' }] },
			{ steps: [null] }
		]) {
			expect(anonymousJourney(junk)).toBeNull();
		}
	});

	it('adds up what the steps take, each need said once', () => {
		expect(
			journeyEffort([
				{ minutes: 1, needs: ['account'] },
				{ minutes: 5, needs: ['account', 'job'] },
				{ minutes: 0 },
				undefined,
				{ minutes: 2 }
			])
		).toEqual({ minutes: 8, needs: ['account', 'job'] });
		// One minute at least
		expect(journeyEffort([{ minutes: 0 }])).toEqual({ minutes: 1, needs: [] });
		expect(journeyEffort([])).toEqual({ minutes: 1, needs: [] });
	});

	it('describes the page with what its journey asks', () => {
		const gate = [{ type: 'note' }, { type: 'job' }, { type: 'job-match' }, { type: 'meeting' }];
		expect(journeyDescription('Louis', gate, 8)).toBe(
			"On Louis's page for recruiters: read a note, select or create a job, get the job scored, then book a meeting, in about 8 minutes."
		);
		expect(journeyDescription('Louis', DEFAULT_WORKFLOW_STEPS, 2)).toBe(
			"On Louis's page for recruiters: book a meeting, in about 2 minutes."
		);
		expect(journeyDescription('Louis', [{ type: 'meeting' }], 1)).toBe(
			"On Louis's page for recruiters: book a meeting, in about a minute."
		);
		expect(withLocale('fr', () => journeyDescription('Louis', gate, 8))).toBe(
			"Sur la page recruteurs de Louis\u00a0: lire une note, choisir ou créer une offre, faire noter l'offre, puis réserver un rendez-vous, en 8 minutes environ."
		);
		expect(journeyDescription('Louis', [], 1)).toBe(
			"Louis's page for recruiters. They do not take meeting requests online right now."
		);
		// A meeting nobody can book (the owner's calendar has no meeting type): what the last step
		// takes then, never a meeting
		const named = (name: string) => (step: { type: string }) =>
			step.type === 'meeting' ? name : undefined;
		expect(journeyDescription('Louis', gate, 8, named('Send your proposal'))).toBe(
			"On Louis's page for recruiters: read a note, select or create a job, get the job scored, then send your proposal, in about 8 minutes."
		);
		expect(
			withLocale('fr', () =>
				journeyDescription('Louis', gate, 8, named('Envoyer votre proposition'))
			)
		).toBe(
			"Sur la page recruteurs de Louis\u00a0: lire une note, choisir ou créer une offre, faire noter l'offre, puis envoyer votre proposition, en 8 minutes environ."
		);
		expect(withLocale('fr', () => journeyDescription('Louis', [{ type: 'meeting' }], 1))).toBe(
			'Sur la page recruteurs de Louis\u00a0: réserver un rendez-vous, en une minute environ.'
		);
		// The journey is not known (the browser loads it): no step is named
		expect(journeyDescription('Louis', undefined, 1)).toBe(
			"Louis's page for recruiters, with the steps they ask you to follow."
		);
	});

	it('notes what each step asks, or what the visitor did there', () => {
		const describe = (step: { type: string }, state: string) => `${step.type} is ${state}`;
		expect(stepNote(journey(['pending', 'pending']), 0, 'open', describe)).toBe('job is open');
		expect(stepNote(journey(['succeeded', 'pending']), 0, 'done', describe)).toBe('job is done');
		expect(stepNote(journey(['pending', 'pending']), 1, 'locked', describe)).toBe(
			'Complete the step above first.'
		);
		expect(stepNote(withStatuses('pending', 'pending', 'pending'), 2, 'locked', describe)).toBe(
			'Complete the steps above first.'
		);
		// The owner reads what each step asks of recruiters
		expect(stepNote(journey(['pending', 'pending'], { own: true }), 1, 'open', describe)).toMatch(
			/^Recruiters book a slot/
		);
		// A step type this version does not show
		expect(stepNote(journey(['pending', 'pending']), 0, 'open', undefined)).toBe(m.stepUnavailable);
		expect(stepNote(journey(['pending', 'pending'], { own: true }), 0, 'open', undefined)).toBe(
			m.stepUnavailable
		);
	});

	it('says what a refused submit means, whatever the step', () => {
		expect(submitFailure(401, 'Unauthorized').kind).toBe('signed-out');
		expect(submitFailure(403, 'Complete the earlier steps of the hiring journey first').kind).toBe(
			'locked'
		);
		expect(submitFailure(403, 'You cannot go through your own hiring journey').kind).toBe('error');
		expect(submitFailure(404, 'Domain not found').kind).toBe('error');
		expect(submitFailure(409, 'This hiring journey changed: reload the page').kind).toBe('changed');
		expect(submitFailure(409, 'Nothing can be submitted on this step').kind).toBe('changed');
		expect(submitFailure(500, 'Internal Server Error')).toEqual({
			message: 'Could not save this step. Try again in a moment.',
			kind: 'error'
		});
		// What a step's type refused is not the journey's refusal: shown as the API says it
		expect(submitFailure(409, 'Already answered')).toEqual({
			message: 'Already answered',
			kind: 'error'
		});
		expect(submitFailure(403, 'Create your recruiter space first').kind).toBe('error');
		expect(submitFailure(404, 'Job posting not found').message).toBe('Job posting not found');
		expect(
			submitFailure(422, {
				type: 'validation',
				on: 'body',
				property: 'input.acknowledged',
				message: 'Confirm that you have read the note'
			})
		).toEqual({ message: 'Confirm that you have read the note', kind: 'error' });
		expect(submitFailure(503, new TypeError('Failed to fetch'))).toEqual({
			message: networkError(),
			kind: 'error'
		});
		expect(submitFailure(undefined, new TypeError('Failed to fetch')).message).toBe(networkError());
	});
});

describe('the job step', () => {
	const jobs = [
		{ _id: '1', title: 'Draft', status: 'draft' as const },
		{ _id: '2', title: 'Open A', status: 'open' as const },
		{ _id: '3', title: 'Closed', status: 'closed' as const },
		{ _id: '4', title: 'Open B', status: 'open' as const }
	];

	it('reads the job picked from what the step tells the visitor', () => {
		expect(pickedJob({ job: JOB })).toEqual(JOB);
		expect(pickedJob({ job: { _id: JOB._id, title: 'Staff Engineer', status: 'filled' } })).toEqual(
			{ _id: JOB._id, title: 'Staff Engineer', status: 'filled' }
		);
		expect(pickedJob(undefined)).toBeUndefined();
		expect(pickedJob({})).toBeUndefined();
		expect(pickedJob({ job: { ...JOB, status: 'unheard-of' } })).toBeUndefined();
		expect(pickedJob({ job: { title: 'No id', status: 'open' } })).toBeUndefined();
		expect(pickedJob('job')).toBeUndefined();
	});

	it('reads when the version was shared, and whether the job changed since', () => {
		const sharedAt = '2026-11-12T09:30:00.000Z';
		expect(pickedJob({ job: { ...JOB, sharedAt } })).toEqual({ ...JOB, sharedAt });
		expect(pickedJob({ job: { ...JOB, sharedAt, outdated: true } })).toEqual({
			...JOB,
			sharedAt,
			outdated: true
		});
		// Not a date, or changed without a version shared: neither is told
		expect(pickedJob({ job: { ...JOB, sharedAt: 'yesterday', outdated: true } })).toEqual(JOB);
		expect(pickedJob({ job: { ...JOB, outdated: true } })).toEqual(JOB);
		expect(pickedJob({ job: { ...JOB, sharedAt, outdated: 'yes' } })).toEqual({ ...JOB, sharedAt });

		// Its new version can be shared while the posting is open
		expect(outdatedShare({ job: { ...JOB, sharedAt, outdated: true } })).toMatchObject({
			_id: JOB._id
		});
		expect(outdatedShare({ job: { ...JOB, sharedAt } })).toBeUndefined();
		expect(
			outdatedShare({ job: { ...JOB, status: 'on_hold', sharedAt, outdated: true } })
		).toBeUndefined();
		expect(outdatedShare(undefined)).toBeUndefined();
	});

	it('lists the open postings first, keeping the order of the API', () => {
		expect(sortJobChoices(jobs).map((job) => job._id)).toEqual(['2', '4', '1', '3']);
		expect(isPickable({ status: 'open' })).toBe(true);
		expect(isPickable({ status: 'on_hold' })).toBe(false);
	});

	it('selects the job asked for, else the one picked before, else the only open one', () => {
		expect(initialJobChoice(jobs, '4', '2')).toBe('4');
		expect(initialJobChoice(jobs, '1', '2')).toBe('2');
		expect(initialJobChoice(jobs, null, '3')).toBeNull();
		expect(initialJobChoice(jobs.slice(0, 3), null, null)).toBe('2');
		expect(initialJobChoice([], 'x', 'y')).toBeNull();
	});

	it('names a job with its company when it has one', () => {
		expect(jobLine(JOB)).toBe('Staff Engineer · Acme');
		expect(jobLine({ title: 'Staff Engineer' })).toBe('Staff Engineer');
	});

	it('notes what the step asks, the job shared, or why it does not hold', () => {
		const sharedAt = '2026-11-12T09:30:00.000Z';
		expect(jobStepNote(undefined, 'open')).toBe('Pick the job you are hiring for, or write it.');
		expect(jobStepNote({ job: { ...JOB, sharedAt } }, 'done')).toBe('Staff Engineer · Acme');
		// Shared here, while the last step (a booking or a proposal) has not given it to the owner
		expect(jobStepNote({ job: { ...JOB, sharedAt } }, 'done', { reached: false })).toBe(
			'Staff Engineer · Acme: not sent yet.'
		);
		expect(jobStepNote({ job: { ...JOB, sharedAt, outdated: true } }, 'done')).toBe(
			'Staff Engineer · Acme: changed since you shared it.'
		);
		expect(jobStepNote({ job: { ...JOB, status: 'filled', sharedAt } }, 'open')).toBe(
			'Staff Engineer is filled now: pick an open job description.'
		);
		// Open but not held: picked before versions were kept, or the terms in force not accepted
		expect(jobStepNote({ job: JOB }, 'open')).toBe(
			'Pick Staff Engineer again to share it and go on.'
		);
		expect(jobStepNote({ job: { ...JOB, sharedAt } }, 'open')).toBe(
			'Accept the terms of use in force to go on with Staff Engineer.'
		);
	});

	it('says what a failed pick means, and what to load again', () => {
		expect(pickJobFailure(401, 'Unauthorized')).toEqual({
			message: 'Your session expired. Sign in again to pick a job.',
			kind: 'signed-out'
		});
		expect(pickJobFailure(403, 'Create your recruiter space first')).toEqual({
			message: 'Create your recruiter space to pick a job.',
			kind: 'reload-jobs'
		});
		expect(pickJobFailure(403, 'You cannot go through your own hiring journey').kind).toBe('error');
		expect(pickJobFailure(403, 'Complete the earlier steps of the hiring journey first').kind).toBe(
			'locked'
		);
		expect(pickJobFailure(404, 'Job posting not found').kind).toBe('reload-jobs');
		expect(pickJobFailure(404, 'Domain not found').kind).toBe('error');
		expect(pickJobFailure(409, 'Only an open job description can be picked').kind).toBe(
			'reload-jobs'
		);
		expect(pickJobFailure(409, 'This hiring journey changed: reload the page').kind).toBe(
			'changed'
		);
		expect(
			pickJobFailure(422, { type: 'validation', property: 'consent', message: 'Accept the terms' })
		).toEqual({ message: 'Accept the terms of use in force to pick a job.', kind: 'terms' });
		// The same rule as the recruiter routes' refusal (isConsentProblem): any consent field
		expect(pickJobFailure(422, { type: 'validation', property: 'consent.termsVersion' }).kind).toBe(
			'terms'
		);
		expect(pickJobFailure(422, { type: 'validation', property: 'consentSource' }).kind).toBe(
			'error'
		);
		expect(pickJobFailure(422, { type: 'validation', property: 'input.jobId' })).toEqual({
			message: 'Could not pick this job. Try again in a moment.',
			kind: 'error'
		});
		// A job saved under older rules: the API says what to do, in the visitor's language
		expect(
			pickJobFailure(422, {
				type: 'validation',
				property: 'input.jobId',
				message: 'This job description cannot be shared as it is'
			})
		).toEqual({ message: 'This job description cannot be shared as it is', kind: 'error' });
		// The journey scores the jobs shared: as many as a day allows
		expect(pickJobFailure(429, 'You can share at most 5 jobs a day on this page')).toEqual({
			message:
				'Each job shared here is scored, so you can share at most 5 a day on this page. Try again tomorrow.',
			kind: 'error'
		});
		expect(pickJobFailure(503, new TypeError('Failed to fetch'))).toEqual({
			message: networkError(),
			kind: 'error'
		});
		expect(pickJobFailure(500, 'Internal Server Error')).toEqual({
			message: 'Could not pick this job. Try again in a moment.',
			kind: 'error'
		});
	});
});

describe('the job match step', () => {
	const view = { score: 54, minScore: 70, job: { _id: JOB._id, title: JOB.title } };

	it('goes after the job step it scores, and cannot be saved without one before it', () => {
		const steps = editorSteps('meeting', 'job', 'job-match');
		expect(steps.map((step) => step.type)).toEqual(['job', 'job-match', 'meeting']);
		expect(steps[1].config).toEqual({ minScore: 70, showDetails: false });
		expect(parseWorkflow(steps).ok).toBe(true);
		expect(parseWorkflow(moveStep(steps, 'job-match', -1))).toEqual({
			ok: false,
			problem: {
				message:
					'“Get the job scored” works on what recruiters did in “Select or create a job”: move it below that step.',
				stepId: 'job-match'
			}
		});
		expect(parseWorkflow(editorSteps('meeting', 'job-match'))).toMatchObject({
			ok: false,
			problem: { message: expect.stringContaining('add that step before it'), stepId: 'job-match' }
		});
		expect(parseWorkflow(withStepConfig(steps, 'job-match', { minScore: 101 }))).toMatchObject({
			ok: false,
			problem: { stepId: 'job-match', field: 'minScore' }
		});
		expect(journeySummary(steps)).toBe(
			'Recruiters select or create a job, get the job scored, then book a meeting or send you their proposal.'
		);
	});

	it('reads the score from the view, whatever the view holds', () => {
		expect(jobMatch(view)).toEqual(view);
		expect(
			jobMatch({
				...view,
				other: true,
				criteria: [
					{ criterion: 'pay', outcome: 'partial' },
					{ criterion: 'seniority', outcome: 'miss', notStated: true },
					{ criterion: 'contractTypes', outcome: 'miss', dealBreaker: true, importance: 5 },
					{ criterion: 'salary', outcome: 'match' },
					{ criterion: 'travel', outcome: 'perfect' },
					null,
					'pay'
				]
			})
		).toEqual({
			...view,
			criteria: [
				{ criterion: 'pay', outcome: 'partial', notStated: false, dealBreaker: false },
				{ criterion: 'seniority', outcome: 'miss', notStated: true, dealBreaker: false },
				{ criterion: 'contractTypes', outcome: 'miss', notStated: false, dealBreaker: true }
			]
		});
		// The service to credit for public transport: one this page knows, or none
		expect(jobMatch({ ...view, transit: 'here' })).toEqual({ ...view, transit: 'here' });
		expect(jobMatch({ ...view, transit: 'transitous' })?.transit).toBe('transitous');
		expect(jobMatch({ ...view, transit: 'google' })).toEqual(view);
		for (const bad of [
			undefined,
			null,
			'54',
			{},
			{ ...view, score: '54' },
			{ ...view, score: 101 },
			{ ...view, score: 54.5 },
			{ ...view, minScore: -1 },
			{ ...view, job: undefined },
			{ ...view, job: { _id: JOB._id } }
		]) {
			expect(jobMatch(bad)).toBeUndefined();
		}
	});

	it('says the score, and the one needed when it is not reached', () => {
		expect(passesJobMatch({ ...view, score: 70 })).toBe(true);
		expect(passesJobMatch(view)).toBe(false);
		expect(jobMatchNote({ view: { ...view, score: 82 } })).toBe(
			'Staff Engineer scores 82 out of 100.'
		);
		expect(jobMatchNote({ view })).toBe(
			'Staff Engineer scores 54 out of 100: at least 70 is needed.'
		);
		// No job scored yet: what the step asks, with the minimum visitors are told
		expect(jobMatchNote({ config: { minScore: 60 } })).toBe(
			'The job you picked is scored out of 100: at least 60 is needed.'
		);
		expect(jobMatchNote({})).toBe('The job you picked is scored out of 100.');
		expect(jobMatchMinScore({ minScore: 0 })).toBe(0);
		expect(jobMatchMinScore({ minScore: '70' })).toBeUndefined();
		expect(jobMatchMinScore(undefined)).toBeUndefined();
	});

	it('words the outcome of each criterion', () => {
		const entry = { criterion: 'pay', notStated: false, dealBreaker: false } as const;
		expect(jobMatchOutcomeText({ ...entry, outcome: 'match' })).toBe('Matches');
		expect(jobMatchOutcomeText({ ...entry, outcome: 'partial' })).toBe('Partly matches');
		expect(jobMatchOutcomeText({ ...entry, outcome: 'miss' })).toBe('Does not match');
		expect(jobMatchOutcomeText({ ...entry, outcome: 'miss', notStated: true })).toBe(
			'Not stated in your job description'
		);
		// Read by the candidate (a job proposed to them): the job description is not theirs
		expect(jobMatchOutcomeText({ ...entry, outcome: 'miss', notStated: true }, 'candidate')).toBe(
			'Not stated in the job description'
		);
		expect(jobMatchOutcomeText({ ...entry, outcome: 'partial' }, 'candidate')).toBe(
			'Partly matches'
		);
		withLocale('fr', () =>
			expect(jobMatchOutcomeText({ ...entry, outcome: 'miss', notStated: true }, 'candidate')).toBe(
				"Non précisé dans l'offre"
			)
		);
		// A travel time that could not be computed: the criterion is left out of the score
		expect(jobMatchOutcomeText({ ...entry, criterion: 'commute', outcome: 'unknown' })).toBe(
			'Could not be computed right now: not counted'
		);
		expect(
			jobMatch({ ...view, criteria: [{ criterion: 'commute', outcome: 'unknown' }] })?.criteria
		).toEqual([{ criterion: 'commute', outcome: 'unknown', notStated: false, dealBreaker: false }]);
	});

	it("reads the step's settings for its form, keeping what was typed", () => {
		expect(jobMatchSettings({ minScore: 60, showDetails: true })).toEqual({
			minScore: 60,
			showDetails: true
		});
		// Emptied, or not a score: kept as it is, for the rules to refuse it
		expect(jobMatchSettings({ minScore: null, showDetails: 'yes' })).toEqual({
			minScore: null,
			showDetails: false
		});
		expect(jobMatchSettings({})).toEqual({ minScore: 70, showDetails: false });
		expect(jobMatchSettings('none')).toEqual({ minScore: 70, showDetails: false });
	});
});

describe('the note step', () => {
	it('reads the title and the text of a note, whatever its settings hold', () => {
		expect(noteContent(NOTE)).toEqual(NOTE);
		expect(noteContent({ title: 'Only a title' })).toEqual({ title: 'Only a title', text: '' });
		expect(noteContent({ title: 3, text: ['a'] })).toEqual({ title: '', text: '' });
		expect(noteContent(undefined)).toEqual({ title: '', text: '' });
		expect(noteContent('note')).toEqual({ title: '', text: '' });
	});
});

describe('going back to the journey', () => {
	const hire = (query = '') => new URL(`https://portfolio.example/louis.gentil/hire${query}`);
	const OTHER = 'b'.repeat(24);

	it('takes a portfolio name, normalised, and nothing else', () => {
		expect(journeyReturnDomain('Louis.Gentil')).toBe('louis.gentil');
		expect(journeyReturnDomain('https://evil.example.com')).toBeNull();
		expect(journeyReturnDomain('../admin')).toBeNull();
		expect(journeyReturnDomain('')).toBeNull();
		expect(journeyReturnDomain(null)).toBeNull();
	});

	it('takes a job id, and nothing else', () => {
		expect(requestedJobId('0123456789abcdef01234567')).toBe('0123456789abcdef01234567');
		expect(requestedJobId('nope')).toBeNull();
		expect(requestedJobId(null)).toBeNull();
	});

	it('reads the job an address asks for', () => {
		expect(requestedJob(hire(`?job=${JOB._id}`))).toBe(JOB._id);
		expect(requestedJob(hire('?job=nope'))).toBeNull();
		expect(requestedJob(hire())).toBeNull();
	});

	it('shows the job step for a job other than the one picked', () => {
		expect(asksForAnotherJob(undefined, hire(`?job=${OTHER}`))).toBe(true);
		expect(asksForAnotherJob({ job: JOB }, hire(`?job=${OTHER}`))).toBe(true);
		expect(asksForAnotherJob({ job: JOB }, hire(`?job=${JOB._id}`))).toBe(false);
		expect(asksForAnotherJob({ job: JOB }, hire())).toBe(false);
		expect(asksForAnotherJob(undefined, hire('?job=nope'))).toBe(false);
	});

	it('never shows it for another job while a mutual interest holds the step with its job', () => {
		const held = { job: { ...JOB, sharedAt: '2026-11-20T10:00:00.000Z' }, matched: true };
		expect(asksForAnotherJob(held, hire(`?job=${OTHER}`))).toBe(false);
		expect(asksForAnotherJob(held, hire(`?job=${JOB._id}`))).toBe(false);
	});
});

describe('after a mutual interest (matching)', () => {
	const MATCH = {
		_id: 'c'.repeat(24),
		job: { _id: JOB._id, title: 'Staff Engineer', company: 'Acme' },
		matchedAt: '2026-11-20T10:00:00.000Z'
	};
	const matchedAt = MATCH.matchedAt;

	it("reads the journey's mutual interest, and nothing that is not one", () => {
		expect(journeyMatch(MATCH)).toEqual(MATCH);
		expect(journeyMatch({ ...MATCH, changed: true, other: 'kept out' })).toEqual({
			...MATCH,
			changed: true
		});
		expect(journeyMatch({ ...MATCH, changed: 'yes' })).toEqual(MATCH);
		// A company that is not one is left out; the rest stays
		expect(journeyMatch({ ...MATCH, job: { ...MATCH.job, company: '' } })).toEqual({
			...MATCH,
			job: { _id: JOB._id, title: 'Staff Engineer' }
		});
		for (const bad of [
			undefined,
			null,
			'match',
			{},
			{ ...MATCH, _id: 'nope' },
			{ ...MATCH, _id: 42 },
			{ ...MATCH, job: undefined },
			{ ...MATCH, job: { ...MATCH.job, _id: 'nope' } },
			{ ...MATCH, job: { ...MATCH.job, title: ' ' } },
			{ ...MATCH, job: { ...MATCH.job, title: 7 } },
			{ ...MATCH, matchedAt: 'yesterday' },
			{ ...MATCH, matchedAt: Date.parse(MATCH.matchedAt) }
		]) {
			expect(journeyMatch(bad)).toBeUndefined();
		}
	});

	it('reads the job the step holds for the mutual interest, which is never said changed', () => {
		const job = { ...JOB, sharedAt: matchedAt };
		expect(pickedJob({ job, matched: true })).toEqual({ ...job, matched: true });
		// The version both said yes to is kept: never outdated, nothing new to share
		const outdated = { job: { ...job, outdated: true }, matched: true };
		expect(pickedJob(outdated)).toEqual({ ...job, matched: true });
		expect(outdatedShare(outdated)).toBeUndefined();
		// `matched` is a flag of the view: anything else is a job shared
		expect(pickedJob({ job, matched: 'yes' })).toEqual(job);
		expect(pickedJob({ job: { ...job, matched: true } })).toEqual(job);
	});

	it('notes the job of the mutual interest, and what brings it back when it does not hold', () => {
		const job = { ...JOB, sharedAt: matchedAt };
		expect(jobStepNote({ job, matched: true }, 'done')).toBe(
			'Staff Engineer · Acme: the job you are both interested in.'
		);
		// On hold: open again, never another job
		expect(jobStepNote({ job: { ...job, status: 'on_hold' }, matched: true }, 'open')).toBe(
			'Staff Engineer is on hold now: this page holds it again once you open it again.'
		);
		// Open, but the terms in force are not accepted: never to share it again, even undated
		expect(jobStepNote({ job, matched: true }, 'open')).toBe(
			'Accept the terms of use in force to go on with Staff Engineer.'
		);
		expect(jobStepNote({ job: JOB, matched: true }, 'open')).toBe(
			'Accept the terms of use in force to go on with Staff Engineer.'
		);
	});

	it('says the 409 of a share while a mutual interest holds the step, and loads the journey', () => {
		const said = {
			message:
				'This step now holds the job you are both interested in: you cannot share another while your mutual interest lasts.',
			kind: 'matched'
		};
		expect(pickJobFailure(409, JOB_OF_MUTUAL_INTEREST)).toEqual(said);
		expect(pickJobFailure(409, ` ${JOB_OF_MUTUAL_INTEREST}\n`)).toEqual(said);
		// Another 409 is never read as it
		expect(pickJobFailure(409, 'Something else').kind).toBe('changed');
	});

	it('reads the frozen score, and when it was frozen, only for the job of a mutual interest', () => {
		const view = { score: 88, minScore: 70, job: { _id: JOB._id, title: JOB.title } };
		expect(jobMatch({ ...view, matched: true, frozenAt: matchedAt })).toEqual({
			...view,
			matched: true,
			frozenAt: matchedAt
		});
		expect(jobMatch({ ...view, matched: true, frozenAt: 'then' })).toEqual({
			...view,
			matched: true
		});
		expect(jobMatch({ ...view, frozenAt: matchedAt })).toEqual(view);
		expect(jobMatch({ ...view, matched: 1, frozenAt: matchedAt })).toEqual(view);
		expect(jobMatchNote({ view: { ...view, matched: true, frozenAt: matchedAt } })).toBe(
			'Staff Engineer scored 88 out of 100 when you were both interested.'
		);
		// A frozen score under its minimum (never written by a mutual interest) fails closed
		expect(jobMatchNote({ view: { ...view, score: 40, matched: true } })).toBe(
			'Staff Engineer scores 40 out of 100: at least 70 is needed.'
		);
	});

	describe('what is left before the meeting', () => {
		const heldJob = (status: WorkflowStepStatus, jobStatus = 'open') => ({
			id: 'job',
			type: 'job',
			status,
			view: { job: { ...JOB, status: jobStatus, sharedAt: matchedAt }, matched: true }
		});
		const frozen = {
			id: 'job-match',
			type: 'job-match',
			status: 'succeeded' as const,
			view: {
				score: 90,
				minScore: 70,
				job: { _id: JOB._id, title: JOB.title },
				matched: true,
				frozenAt: matchedAt
			}
		};
		const gate = (
			note: WorkflowStepStatus,
			job: ReturnType<typeof heldJob>,
			meeting: WorkflowStepStatus = 'pending'
		): Journey => ({
			steps: [
				{ id: 'note', type: 'note', status: note, config: { title: 'Before you book' } },
				job,
				frozen,
				{ id: 'meeting', type: 'meeting', status: meeting }
			],
			match: MATCH
		});
		const title = (step: { config?: unknown }) => noteContent(step.config).title || undefined;

		it('names the steps still to do, never the job or the score it holds', () => {
			expect(mutualInterestNext(gate('pending', heldJob('succeeded')), { title })).toEqual([
				'Still to do first: read a note (“Before you book”).'
			]);
			expect(mutualInterestNext(gate('pending', heldJob('succeeded')))).toEqual([
				'Still to do first: read a note.'
			]);
		});

		it('says that nothing else is asked once only the meeting is left, and nothing once booked', () => {
			expect(mutualInterestNext(gate('succeeded', heldJob('succeeded')))).toEqual([
				'Nothing else is asked of you: pick a time slot below, or send your proposal without one.'
			]);
			expect(mutualInterestNext(gate('succeeded', heldJob('succeeded'), 'succeeded'))).toEqual([]);
		});

		it('says what brings back a job the step does not hold, never that the meeting is next', () => {
			// On hold: open it again
			expect(mutualInterestNext(gate('succeeded', heldJob('pending', 'on_hold')))).toEqual([
				'Your job is on hold now: this page holds it again once you open it again from its page, and takes no other job meanwhile.'
			]);
			// Open: the terms in force are what is missing; the note before it is still to do
			expect(mutualInterestNext(gate('pending', heldJob('pending')))).toEqual([
				'Accept the terms of use in force: this page holds your job again once you do, and takes no other job meanwhile.',
				'Still to do first: read a note.'
			]);
		});

		it('finds the job the step shows for the mutual interest, and whether it holds it now', () => {
			expect(mutualInterestJob(gate('pending', heldJob('succeeded')))).toEqual({
				job: { ...JOB, sharedAt: matchedAt, matched: true },
				holds: true
			});
			expect(mutualInterestJob(gate('pending', heldJob('pending', 'on_hold')))?.holds).toBe(false);
			// A job shared as anyone's, or no job step: none
			const shared: Journey = {
				steps: [{ id: 'job', type: 'job', status: 'succeeded', view: { job: JOB } }]
			};
			expect(mutualInterestJob(shared)).toBeUndefined();
			expect(
				mutualInterestJob({ steps: [{ id: 'meeting', type: 'meeting', status: 'pending' }] })
			).toBeUndefined();
		});

		it('promises no meeting nobody can book, nor anything after a step not passed', () => {
			expect(mutualInterestNext(gate('succeeded', heldJob('succeeded')), { closed: true })).toEqual(
				['Nothing else is asked of you: send your proposal below.']
			);
			const failed: Journey = {
				steps: [
					heldJob('succeeded'),
					{ ...frozen, status: 'failed', view: { ...frozen.view, score: 40 } },
					{ id: 'meeting', type: 'meeting', status: 'pending' }
				]
			};
			expect(mutualInterestNext(failed)).toEqual([]);
		});

		it('says what the steps it holds hold, even while a note before them is to do', () => {
			const journey = gate('pending', heldJob('succeeded'));
			const states = stepStates(journey);
			expect(states).toEqual(['open', 'locked', 'locked', 'locked']);
			expect(stepNote(journey, 1, states[1], (step, state) => jobStepNote(step.view, state))).toBe(
				'Staff Engineer · Acme: the job you are both interested in.'
			);
			expect(stepNote(journey, 2, states[2], (step) => jobMatchNote(step))).toBe(
				'Staff Engineer scored 90 out of 100 when you were both interested.'
			);
			// A job it holds that does not hold now says what brings it back, even behind the note
			const waiting = gate('pending', heldJob('pending', 'on_hold'));
			expect(stepNote(waiting, 1, 'locked', (step, state) => jobStepNote(step.view, state))).toBe(
				'Staff Engineer is on hold now: this page holds it again once you open it again.'
			);
			const terms = gate('pending', heldJob('pending'));
			expect(stepNote(terms, 1, 'locked', (step, state) => jobStepNote(step.view, state))).toBe(
				'Accept the terms of use in force to go on with Staff Engineer.'
			);
			expect(stepNote(waiting, 3, 'locked', () => 'Book')).toBe('Complete the steps above first.');
		});

		it('names the steps left on a journey without a job step (the owner took it out since)', () => {
			const meetingOnly: Journey = {
				steps: [
					{ id: 'note', type: 'note', status: 'pending' },
					{ id: 'meeting', type: 'meeting', status: 'pending' }
				],
				match: MATCH
			};
			expect(mutualInterestNext(meetingOnly)).toEqual(['Still to do first: read a note.']);
		});

		it('says it in French', () => {
			const [line] = withLocale('fr', () =>
				mutualInterestNext(gate('pending', heldJob('succeeded')), { title })
			);
			// French typography: the spaces inside the quotes do not break
			expect(line.replace(/[\u00a0\u202f]/g, ' ')).toBe(
				"Reste d'abord à faire : lire une note (« Before you book »)."
			);
			const [onHold] = withLocale('fr', () =>
				mutualInterestNext(gate('succeeded', heldJob('pending', 'on_hold')))
			);
			expect(onHold.replace(/[\u00a0\u202f]/g, ' ')).toBe(
				"Votre offre a maintenant le statut « En pause » : cette page la retient de nouveau dès que vous la rouvrez depuis sa page, et n'en prend pas d'autre d'ici là."
			);
		});
	});
});

describe('the meeting step', () => {
	/** Dates are written with spaces that do not break */
	const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');
	const sentAt = '2026-12-25T10:00:00.000Z';

	it('reads what was booked or sent, and nothing that is not one', () => {
		expect(meetingProgress({ booked: true, sentAt })).toEqual({
			booked: true,
			sentAt,
			sentApart: false,
			otherJob: false
		});
		expect(meetingProgress({ sentAt, sentApart: true })).toMatchObject({ sentAt, sentApart: true });
		const nothing = { booked: false, sentApart: false, otherJob: false };
		expect(meetingProgress({ otherJob: true })).toEqual({ ...nothing, otherJob: true });
		for (const view of [
			undefined,
			null,
			'booked',
			{},
			{ booked: 1, sentAt: 'then', sentApart: true }
		]) {
			expect(meetingProgress(view)).toEqual(nothing);
		}
	});

	it('says what it asks, or what the visitor did there', () => {
		expect(meetingNote(undefined, 'open')).toBe(
			'Pick a time slot that suits you, or send your proposal without one.'
		);
		expect(meetingNote(undefined, 'open', { closed: true })).toBe(
			'Give your name and a few words, then send.'
		);
		expect(meetingNote({ otherJob: true }, 'open')).toBe(
			'What you booked or sent before was not about this job: it is not sent yet.'
		);
		expect(meetingNote({ booked: true, sentAt }, 'done')).toBe(
			'You booked a meeting. You can book another slot.'
		);
		// No other slot is offered once nobody can book
		expect(meetingNote({ booked: true }, 'done', { closed: true })).toBe('You booked a meeting.');
		expect(plain(meetingNote({ sentAt }, 'done'))).toBe('You sent your proposal on 25 Dec 2026.');
		expect(plain(withLocale('fr', () => meetingNote({ sentAt }, 'done')))).toBe(
			'Vous avez envoyé votre proposition le 25 déc. 2026.'
		);
	});

	it('still says it once a step before it no longer holds (the job was closed)', () => {
		const shut: Journey = {
			steps: [
				{ id: 'job', type: 'job', status: 'pending' },
				{ id: 'meeting', type: 'meeting', status: 'succeeded', view: { sentAt } }
			]
		};
		const describe = (step: JourneyStep, state: NoteState) => meetingNote(step.view, state);
		expect(stepStates(shut)[1]).toBe('locked');
		expect(plain(stepNote(shut, 1, 'locked', describe))).toBe(
			'You sent your proposal on 25 Dec 2026.'
		);
		// No other slot is offered there: the booking is shut with the step
		const booked: Journey = {
			steps: [shut.steps[0], { ...shut.steps[1], view: { booked: true } }]
		};
		expect(stepNote(booked, 1, 'locked', describe)).toBe('You booked a meeting.');
		expect(withLocale('fr', () => stepNote(booked, 1, 'locked', describe))).toBe(
			'Vous avez réservé un rendez-vous.'
		);
		expect(reachedOwner(shut)).toBe(true);
		expect(reachedOwner({ steps: [] })).toBe(false);
	});

	it('knows the job a proposal is about, and whether the journey asks for one', () => {
		const view = {
			job: { _id: 'a'.repeat(24), title: 'Staff Engineer', company: 'Acme', status: 'open' }
		};
		const meeting = { id: 'meeting', type: 'meeting', status: 'pending' as const };
		const job = { id: 'job', type: 'job', status: 'succeeded' as const, view };
		expect(proposalJob({ steps: [job, meeting] }, 'meeting')).toEqual({
			asked: true,
			job: expect.objectContaining({
				_id: 'a'.repeat(24),
				title: 'Staff Engineer',
				company: 'Acme'
			}),
			scored: false
		});
		// Scored before it: the owner gets the score too
		const jobMatch = { id: 'job-match', type: 'job-match', status: 'succeeded' as const };
		expect(proposalJob({ steps: [job, jobMatch, meeting] }, 'meeting').scored).toBe(true);
		expect(proposalJob({ steps: [meeting] }, 'meeting')).toEqual({ asked: false, scored: false });
		// A job step after it says nothing of it
		expect(proposalJob({ steps: [meeting, job] }, 'meeting')).toEqual({
			asked: false,
			scored: false
		});
		// A mutual interest's job, with or without a job step
		const match = {
			_id: 'c'.repeat(24),
			job: { _id: 'a'.repeat(24), title: 'Data Engineer' },
			matchedAt: sentAt
		};
		expect(proposalJob({ steps: [meeting], match }, 'meeting')).toEqual({
			asked: true,
			job: { _id: 'a'.repeat(24), title: 'Data Engineer' },
			scored: false
		});
	});

	it('says why a proposal was not taken, at the field it is about', () => {
		const refused = (property: string, message: string) => ({
			type: 'validation',
			property,
			message
		});
		expect(proposalFailure(422, refused('input.name', 'Give your name.'))).toEqual({
			message: 'Give your name.',
			kind: 'error',
			field: 'name'
		});
		expect(proposalFailure(422, refused('input.message', 'Too long.'))).toMatchObject({
			field: 'message'
		});
		expect(proposalFailure(422, refused('consent', 'Confirm your age')).kind).toBe('terms');
		// Too many in a day: the API's own words, which say when to come back
		expect(proposalFailure(429, 'You sent 20 proposals today.')).toEqual({
			message: 'You sent 20 proposals today.',
			kind: 'error'
		});
		expect(proposalFailure(401, 'Unauthorized').kind).toBe('signed-out');
		expect(proposalFailure(403, 'Complete the earlier steps first').kind).toBe('locked');
		expect(proposalFailure(409, 'This hiring journey changed: reload the page').kind).toBe(
			'changed'
		);
		expect(proposalFailure(500, '')).toMatchObject({ kind: 'error' });
	});
});
