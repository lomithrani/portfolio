<!--
@component
The meeting step of a portfolio's hiring journey, which the visitor does in one of two ways: they
book a time in the owner's calendar (MeetingBooking.svelte), or send their proposal without one
(SendProposal.svelte). Both are offered side by side while the calendar can be booked, the booking
first; when it cannot (`bookable` false), or no time could be loaded, sending is what is left, so
the owner's calendar never stands between them and a recruiter. The booking is not submitted on the
step: the booking routes check that it is open, and the API records the booking on it.
What was typed (a name, a message) is kept from one way to the other, and for the account should the
journey be read again meanwhile (a session that expired, a job closed): in the page's memory only.
-->
<script module lang="ts">
	/** What was typed on a portfolio's step and not sent, by an account ('' signed out), for which way */
	let kept:
		| {
				domainName: string;
				account: string;
				name: string;
				message: string;
				way: 'book' | 'send';
		  }
		| undefined;
</script>

<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { isSessionValid } from '#services/authentication.ts';
	import { authenticationStore } from '#services/stores/index.ts';
	import { meetingProgress } from '#services/workflow.ts';
	import MeetingBooking from '#components/hire/MeetingBooking.svelte';
	import SendProposal from '#components/hire/SendProposal.svelte';
	import { m } from './steps.messages';
	import type { StepProps } from './types';

	let {
		step,
		journey,
		domainName,
		ownerName,
		provisional,
		submit,
		reload,
		locked,
		succeeded,
		bookable,
		schedulesFound
	}: StepProps = $props();

	const uid = $props.id();

	let progress = $derived(meetingProgress(step.view));
	/** Nobody can book: the owner's calendar has no meeting type */
	let closed = $derived(bookable === false);
	/** The way the visitor chose; until then the booking, when there is something to book */
	let chosen = $state<'book' | 'send' | null>(null);
	let editing = $state(false);
	/** A proposal was sent: the step shows it, or the form changing it, and a booking once asked for */
	let sent = $derived(progress.sentAt !== undefined);
	let booking = $derived(!closed && (sent ? !editing && chosen === 'book' : chosen !== 'send'));
	let sending = $derived(sent || !booking);

	/** A slot being booked, or a proposal being sent: the other way waits */
	let busy = $state(false);
	/** The confirmation of the meeting just booked: nothing else to choose */
	let confirmed = $state(false);
	let stopped = $state(false);
	let stoppedNote: HTMLElement | undefined = $state();
	let sendSection: HTMLElement | undefined = $state();
	let bookSection: HTMLElement | undefined = $state();

	// The signed-in account's name and email, followed while the visitor has not changed them: a
	// sign-out or another account never leaves the previous one's in the forms
	const accountPrefill = () => {
		const account = isSessionValid($authenticationStore) ? $authenticationStore.user : undefined;
		return {
			account: String(account?._id ?? ''),
			name: [account?.name, account?.surname].filter(Boolean).join(' '),
			email: account?.email ?? ''
		};
	};
	let prefilled = untrack(accountPrefill);
	/** The account the message is of: a session that ends leaves it theirs, another one starts afresh */
	let author = prefilled.account;
	let name = $state(prefilled.name);
	let email = $state(prefilled.email);
	let message = $state('');
	untrack(() => {
		if (kept?.domainName !== domainName || kept.account !== prefilled.account) return;
		name = kept.name;
		message = kept.message;
		// Where it was typed: a change to a proposal already sent opens its form again
		if (sent && kept.way === 'send') editing = true;
		else chosen = kept.way;
	});
	$effect(() => {
		const next = accountPrefill();
		untrack(() => {
			const another = next.account !== '' && author !== '' && next.account !== author;
			if (another || name === prefilled.name) name = next.name;
			if (another || email === prefilled.email) email = next.email;
			if (another) {
				message = '';
				editing = false;
			}
			author = next.account || author;
			prefilled = next;
		});
	});

	// Nothing to change once no proposal is sent about what the journey holds (another job was picked,
	// the session ended): the form is then a first one, with the choice of a way above it
	$effect(() => {
		if (!sent) editing = false;
	});

	// Kept when the step goes while something is typed (the browser only: a server render has none)
	$effect(() => () => {
		const typed = message.trim() !== '' && !confirmed && (!sent || editing || booking);
		const way = booking ? 'book' : 'send';
		kept = typed ? { domainName, account: author, name, message, way } : undefined;
	});

	const WAYS = ['book', 'send'] as const;

	/** The first thing to use in the way just chosen from a button (the choice's radios keep theirs) */
	async function choose(way: 'book' | 'send') {
		chosen = way;
		await tick();
		(way === 'send' ? sendSection : bookSection)?.focus();
	}

	function onBooked() {
		confirmed = true;
		const { sentAt, sentApart } = progress;
		succeeded({
			booked: true,
			...(sentAt ? { sentAt } : {}),
			...(sentApart ? { sentApart } : {})
		});
	}

	/**
	 * The owner's calendar takes no bookings: nothing was booked, a proposal is left. The note takes
	 * the focus when it went with the booking (`focused`), never on a page that just opened
	 */
	async function onStopped(focused: boolean) {
		stopped = true;
		await tick();
		if (focused && document.activeElement === document.body) stoppedNote?.focus();
	}
</script>

<div class="space-y-6">
	{#if !closed && !sent && !confirmed}
		<fieldset class="grid gap-3 sm:grid-cols-2" disabled={busy}>
			<legend class="mb-2 text-sm font-semibold">{m.meeting.ways.legend}</legend>
			{#each WAYS as way (way)}
				{@const picked = booking === (way === 'book')}
				<label
					class={[
						'flex cursor-pointer items-start gap-3 rounded-container border p-3',
						picked
							? 'border-primary-500 preset-tonal-primary'
							: 'border-surface-200-800 hover:preset-tonal'
					]}
				>
					<input
						type="radio"
						class="radio mt-0.5 shrink-0"
						name="{uid}-way"
						value={way}
						checked={picked}
						onchange={() => (chosen = way)}
					/>
					<span class="min-w-0 space-y-0.5">
						<span class="block font-semibold">{m.meeting.ways[way]}</span>
						<span class="block text-sm text-surface-700-300">
							{way === 'book' ? m.meeting.ways.bookHelp(ownerName) : m.meeting.ways.sendHelp}
						</span>
					</span>
				</label>
			{/each}
		</fieldset>
	{/if}

	<!-- Nothing the owner's preview could send instead: the page says that their calendar is closed -->
	{#if stopped && closed && !journey.own}
		<p
			class="card preset-tonal-warning p-4 text-sm outline-none"
			role="status"
			tabindex="-1"
			bind:this={stoppedNote}
		>
			{#if progress.booked}
				{m.proposal.nothingElseBooked(ownerName)}
			{:else if sent}
				{m.proposal.nothingBookedSent(ownerName)}
			{:else}
				{m.proposal.nothingBooked(ownerName)}
			{/if}
		</p>
	{/if}

	{#if sending}
		<div class="outline-none" tabindex="-1" bind:this={sendSection}>
			<SendProposal
				{step}
				{journey}
				{ownerName}
				{provisional}
				{submit}
				{reload}
				{locked}
				bind:name
				bind:message
				bind:editing
				bind:busy
				onTyped={() => (chosen = 'send')}
				onSent={() => {
					chosen = null;
					// Said until something was done instead
					stopped = false;
				}}
			/>
		</div>
	{/if}

	{#if sent && !editing && !closed && !booking}
		<button type="button" class="btn preset-tonal min-h-11" onclick={() => void choose('book')}>
			{m.proposal.bookToo}
		</button>
	{/if}

	{#if booking}
		<div class="outline-none" tabindex="-1" bind:this={bookSection}>
			<MeetingBooking
				{domainName}
				{ownerName}
				bind:name
				bind:email
				bind:notes={message}
				bind:busy
				{onBooked}
				onBookAnother={() => (confirmed = false)}
				onLocked={locked}
				onSchedules={schedulesFound}
				{onStopped}
				onSendInstead={sent ? undefined : () => void choose('send')}
			/>
		</div>
	{/if}
</div>
