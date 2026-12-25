<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { ArrowPath, ExclamationTriangle, LockClosed, UserCircle } from 'svelte-heros-v2';
	import { ROLE_PROPOSAL_LIMITS } from 'portfolio-common';
	import { common } from '#lib/i18n/common.messages.ts';
	import PageNotice from '#components/job-editor/PageNotice.svelte';
	import SignInButton from '#components/hire/SignInButton.svelte';
	import ProposalEmails from '#components/proposals/ProposalEmails.svelte';
	import ReceivedProposal from '#components/proposals/ReceivedProposal.svelte';
	import ConfirmDialog from '#components/recruiter/ConfirmDialog.svelte';
	import { authenticationStore, sessionCheckedStore } from '#services/stores/index.ts';
	import { clearAuthentication, isSessionValid } from '#services/authentication.ts';
	import {
		loadProposals,
		markProposalsSeen,
		removeProposal,
		seenUntil,
		type ProposalEmails as Emails,
		type ReceivedProposal as Proposal
	} from '#services/proposals.ts';
	import { networkError } from '#services/recruiter.ts';
	import { toaster } from '#services/toaster.ts';
	import { m } from './page.messages.ts';

	// "Proposals received": what recruiters sent the signed-in owner from their page for recruiters
	// without booking a time (GET /proposals, services/proposals.ts), the latest first. The ones not
	// seen yet are marked seen as they show (they leave the account menu's badge) and stay said new
	// until the list is read again; removing one is asked first. Nothing of matching (Path 2): the
	// page is there whatever MATCHING says. Private: rendered in the browser only
	// (opportunities/+layout.ts), not listed by search engines (#lib/robots.ts), recorded in the
	// candidate space (spaceToRecord). On a site that emails owners about new proposals, a switch
	// turns theirs off (ProposalEmails.svelte); on one that does not, the page says so.

	// The signed-in account, once the session has been checked with the API
	let user = $derived(
		$sessionCheckedStore && isSessionValid($authenticationStore)
			? $authenticationStore.user
			: undefined
	);
	/** The portfolio's owner: proposals come through a portfolio */
	let ownerId = $derived(user?.domain ? user._id : undefined);

	type ListState =
		| { kind: 'loading' }
		| { kind: 'ready'; list: Proposal[]; more: boolean }
		| { kind: 'error'; message: string };

	let shown = $state.raw<ListState>({ kind: 'loading' });
	// The emails about new ones: known once a list was read
	let emails = $state.raw<Emails | null>(null);
	// The owner's choices sent and saved: a read that started before one does not know it
	let choices = 0;
	// The latest read: an answer of an older one (or of another account's) is dropped
	let reads = 0;
	const emptyHeading = 'proposals-empty';
	const errorHeading = 'proposals-error';

	function sessionExpired() {
		toaster.error({ title: m.sessionExpired });
		clearAuthentication();
	}

	/**
	 * `focusAfter`: what shows takes the focus (it replaces the Retry pressed). Returns whether the
	 * list shown is the one just read
	 */
	async function read(focusAfter = false): Promise<boolean> {
		const id = ++reads;
		const choicesBefore = choices;
		if (shown.kind !== 'ready') shown = { kind: 'loading' };
		const result = await loadProposals();
		if (id !== reads) return false;
		if (result.ok) {
			shown = { kind: 'ready', list: result.proposals, more: result.more };
			if (choices === choicesBefore) emails = result.emails;
			// Only what is listed: one sent since stays new
			const until = seenUntil(result.proposals);
			if (until) void markProposalsSeen(until);
		} else if (result.failure === 'signed-out') {
			sessionExpired();
			return false;
		} else if (shown.kind !== 'ready') {
			shown = {
				kind: 'error',
				message: result.failure === 'network' ? networkError() : m.loadFailed.text
			};
		} else {
			// The list read before stays
			toaster.error({ title: m.loadFailed.title });
		}
		if (focusAfter) {
			await tick();
			focusTarget()?.focus({ preventScroll: true });
		}
		return result.ok;
	}

	/** The heading of the proposal `id` (the first one without it), else of what shows in its place */
	function focusTarget(id?: string): HTMLElement | null {
		const proposal = id ? `[data-proposal="${id}"]` : '[data-proposal]';
		return (
			document.querySelector<HTMLElement>(`${proposal} h2`) ??
			document.getElementById(emptyHeading) ??
			document.getElementById(errorHeading)
		);
	}

	// Read for the account shown; nothing of another one's stays
	$effect(() => {
		void ownerId;
		untrack(() => {
			reads++;
			shown = { kind: 'loading' };
			emails = null;
			removing = null;
			if (ownerId) void read();
		});
	});

	// The account menu's link pressed on the page itself (its badge says there are new ones): the
	// page stays, its list is read again
	afterNavigate(({ from, to, type }) => {
		if (type !== 'enter' && ownerId && from?.route.id === to?.route.id) void read();
	});

	// --- Removing one -----------------------------------------------------------------------
	let removing = $state.raw<Proposal | null>(null);
	let busy = $state(false);
	let error = $state('');
	// Kept while the dialog closes: its title, and where the focus goes
	let asked = $state.raw<Proposal | null>(null);
	let nextId: string | undefined;

	function askRemove(proposal: Proposal) {
		error = '';
		nextId = undefined;
		asked = proposal;
		removing = proposal;
	}

	async function confirmRemove() {
		const proposal = removing;
		if (!proposal || busy) return;
		busy = true;
		error = '';
		const result = await removeProposal(proposal);
		busy = false;
		// Another account signed in meanwhile: its list is not this one's
		if (removing !== proposal) return;
		if (!result.ok && result.failure === 'signed-out') {
			removing = null;
			sessionExpired();
			return;
		}
		if (!result.ok && result.failure === 'sent-again') {
			// The one in the list is not what its sender says now: shown before anything is removed
			const fresh = await read();
			removing = null;
			// Signed out by that read: the page says so
			if (!ownerId) return;
			toaster.info({ title: fresh ? m.removeDialog.sentAgain : m.removeDialog.sentAgainUnread });
			return;
		}
		if (!result.ok && result.failure !== 'gone') {
			error = result.failure === 'network' ? networkError() : m.removeDialog.failed;
			return;
		}
		const current = shown;
		if (current.kind === 'ready') {
			const index = current.list.findIndex(({ _id }) => _id === proposal._id);
			nextId = (current.list[index + 1] ?? current.list[index - 1])?._id;
			shown = { ...current, list: current.list.filter(({ _id }) => _id !== proposal._id) };
			// Off the page before the dialog closes: its focus then finds the list without it
			await tick();
			// There is room for an older one
			if (current.more) void read();
		}
		removing = null;
		if (result.ok) toaster.success({ title: m.removeDialog.done });
		else toaster.info({ title: m.removeDialog.gone });
	}

	/**
	 * Where the focus goes once the dialog closes: back to "Remove" while it is there (cancelled),
	 * else to the next proposal, else to the empty list's heading
	 */
	const removeFocus = () =>
		document.querySelector<HTMLElement>(`[data-proposal="${asked?._id}"] [data-remove]`) ??
		focusTarget(nextId);

	const linkClass = 'btn preset-filled-primary-700-300 min-h-11 max-w-full whitespace-normal';
	const placeholderBlock = 'placeholder w-full animate-pulse motion-reduce:animate-none';
</script>

<svelte:head>
	<title>{m.pageTitle}</title>
</svelte:head>

<div class="p-4 md:p-6">
	<div class="mx-auto w-full max-w-3xl space-y-6">
		{#if $sessionCheckedStore && !user}
			<PageNotice title={m.signedOut.title} icon={LockClosed}>
				<p>{m.signedOut.text}</p>
				{#snippet actions()}
					<SignInButton />
				{/snippet}
			</PageNotice>
		{:else if user && !user.domain}
			<PageNotice title={m.noPortfolio.title} icon={UserCircle}>
				<p>{m.noPortfolio.text}</p>
				{#snippet actions()}
					<a href="{resolve('/(site)')}#create" class={linkClass}>{m.noPortfolio.create}</a>
				{/snippet}
			</PageNotice>
		{:else}
			{#if user}
				<div class="space-y-1 text-sm text-surface-700-300">
					<p>{m.intro}</p>
					<p>
						{m.kept(ROLE_PROPOSAL_LIMITS.retentionMonths)}
						{#if emails && !emails.available}{m.noEmail}{/if}
					</p>
				</div>
				{#if emails?.available && user.email}
					<ProposalEmails
						on={emails.on}
						address={user.email}
						onSaving={() => choices++}
						onSaved={(saved) => {
							choices++;
							emails = saved;
						}}
						onSignedOut={sessionExpired}
					/>
				{/if}
			{/if}
			{#if shown.kind === 'ready' && shown.list.length > 0}
				<ul class="space-y-4" data-proposals>
					{#each shown.list as proposal (proposal._id)}
						<li><ReceivedProposal {proposal} onRemove={askRemove} /></li>
					{/each}
				</ul>
				{#if shown.more}
					<p class="text-sm text-surface-700-300" data-proposals-more>
						{m.more(ROLE_PROPOSAL_LIMITS.listed)}
					</p>
				{/if}
			{:else if shown.kind === 'ready'}
				<section
					class="card preset-outlined-surface-200-800 space-y-4 bg-surface-50-950 p-6 text-center"
					aria-labelledby={emptyHeading}
					data-proposals-empty
				>
					<div class="space-y-2">
						<h2
							id={emptyHeading}
							tabindex="-1"
							class="rounded-base text-xl font-bold outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
						>
							{m.empty.title}
						</h2>
						<p class="mx-auto max-w-md text-surface-700-300">{m.empty.text}</p>
					</div>
					{#if user?.domain}
						<div class="flex flex-wrap justify-center gap-3">
							<a href={resolve('/[domain]/hire', { domain: user.domain })} class={linkClass}>
								{m.empty.see}
							</a>
							<a
								href={resolve('/[domain]/admin?tab=share', { domain: user.domain })}
								class="btn preset-tonal min-h-11 max-w-full whitespace-normal"
							>
								{m.empty.share}
							</a>
						</div>
					{/if}
				</section>
			{:else if shown.kind === 'error'}
				<PageNotice
					title={m.loadFailed.title}
					icon={ExclamationTriangle}
					tone="error"
					headingId={errorHeading}
				>
					<p>{shown.message}</p>
					{#snippet actions()}
						<button type="button" class={linkClass} onclick={() => read(true)}>
							<ArrowPath size="18" aria-hidden="true" />
							{common.retry}
						</button>
					{/snippet}
				</PageNotice>
			{:else}
				<div class="space-y-4" aria-busy="true">
					<p class="sr-only" role="status">{m.loading}</p>
					<div class="{placeholderBlock} h-44 rounded-container" aria-hidden="true"></div>
					<div class="{placeholderBlock} h-44 rounded-container" aria-hidden="true"></div>
				</div>
			{/if}
		{/if}
	</div>
</div>

<ConfirmDialog
	open={removing !== null}
	finalFocusEl={removeFocus}
	title={m.removeDialog.title(asked?.name ?? '')}
	description={m.removeDialog.description}
	confirmLabel={common.remove}
	busyLabel={m.removeDialog.busy}
	{busy}
	{error}
	onConfirm={confirmRemove}
	onCancel={() => {
		if (!busy) removing = null;
	}}
/>
