<!--
@component
Sending a portfolio's owner a proposal without booking a time, on the meeting step of the hiring
journey (steps/MeetingStep.svelte): the visitor's name and a few words, with the job the journey
holds when it asks for one (the message is then optional). It needs a session: the owner answers at
the account's address, which is said before anything is sent, and never typed. An account that has
not accepted the terms in force ticks the age and terms box here (PUT /me/consent, then the
proposal). Once sent, what was sent and where the owner reads it, with a way to change it: the same
job's proposal takes the place of the one sent. The name and the message are the step's (`name`,
`message`): the booking form has the same ones, so choosing the other way loses nothing.
Not for the portfolio's owner, who reads what recruiters do here.
-->
<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { PaperAirplane } from 'svelte-heros-v2';
	import {
		ROLE_PROPOSAL_LIMITS,
		parseRoleProposal,
		type RoleProposalField
	} from 'portfolio-common';
	import { acceptTerms, hasAcceptedCurrentTerms } from '#services/account.ts';
	import { isSessionValid } from '#services/authentication.ts';
	import { formatDay, isoDate } from '#services/recruiter.ts';
	import { authenticationStore, sessionCheckedStore } from '#services/stores/index.ts';
	import {
		jobLine,
		meetingProgress,
		proposalFailure,
		proposalJob,
		type Journey,
		type JourneyStep
	} from '#services/workflow.ts';
	import SignInButton from '#components/hire/SignInButton.svelte';
	import AgeTermsConsent from '#components/legal/AgeTermsConsent.svelte';
	import { common } from '#lib/i18n/common.messages.ts';
	import Rich from '#lib/i18n/Rich.svelte';
	import { m as steps } from './steps/steps.messages';
	import type { StepProps } from './steps/types';

	let {
		step,
		journey,
		ownerName,
		provisional,
		submit,
		reload,
		locked,
		name = $bindable(''),
		message = $bindable(''),
		editing = $bindable(false),
		busy = $bindable(false),
		onTyped,
		onSent
	}: {
		step: JourneyStep;
		journey: Journey;
		ownerName: string;
		name?: string;
		message?: string;
		/** The form shows again over a proposal already sent, to change it */
		editing?: boolean;
		/** The proposal is being sent: nothing else may take this one's place meanwhile */
		busy?: boolean;
		/** Something was typed */
		onTyped?: () => void;
		/** The proposal was sent */
		onSent?: () => void;
	} & Pick<StepProps, 'provisional' | 'submit' | 'reload' | 'locked'> = $props();

	const m = steps.proposal;
	const uid = $props.id();
	const consentId = `${uid}-consent`;

	let user = $derived(
		$sessionCheckedStore && isSessionValid($authenticationStore)
			? $authenticationStore.user
			: undefined
	);
	let progress = $derived(meetingProgress(step.view));
	let sentAt = $derived(progress.sentAt);
	let about = $derived(proposalJob(journey, step.id));

	let problem = $state.raw<{ field?: RoleProposalField; message: string } | null>(null);
	let consent = $state(false);
	let consentError = $state('');
	/** The API asked for the confirmation although the session said the terms were accepted */
	let consentAsked = $state(false);
	let needsConsent = $derived(!!user && (consentAsked || !hasAcceptedCurrentTerms(user)));
	let sentHeading: HTMLElement | undefined = $state();
	let problemText: HTMLElement | undefined = $state();

	// Messages about an account go with it: a sign-in after an expired session starts clean
	let account = $derived(user?._id ?? null);
	$effect(() => {
		void account;
		untrack(() => {
			problem = null;
			consent = false;
			consentError = '';
			consentAsked = false;
		});
	});

	const fieldId = (field: RoleProposalField) => `${uid}-${field}`;
	const errorOf = (field: RoleProposalField) =>
		problem?.field === field ? problem.message : undefined;

	/**
	 * Says what is wrong, with the focus on the field it is about, else on what it says: the button
	 * pressed lost it while the proposal was being sent
	 */
	async function refuse(next: { field?: RoleProposalField; message: string }) {
		problem = next;
		await tick();
		const target = next.field ? document.getElementById(fieldId(next.field)) : problemText;
		target?.focus();
	}

	/** The age and terms box is what is missing */
	async function askConsent(text: string) {
		consentAsked = true;
		consent = false;
		consentError = text;
		await tick();
		document.getElementById(consentId)?.focus();
	}

	/** The proposal sent stays as it is; what was typed is there should they change their mind */
	async function cancel() {
		editing = false;
		problem = null;
		await tick();
		sentHeading?.focus();
	}

	async function send(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		problem = null;
		const parsed = parseRoleProposal({ name, message }, { messageRequired: !about.asked });
		if (!parsed.ok) return refuse(parsed);
		if (needsConsent && !consent) return askConsent(m.tickTheBox);
		busy = true;
		if (needsConsent) {
			const accepted = await acceptTerms('recruiter');
			if (!accepted.ok) {
				busy = false;
				// The form goes with the session: the page says why
				if (accepted.reason === 'session-expired') return locked('expired');
				return refuse(accepted);
			}
			consentAsked = false;
		}
		// With the job the form names: picked meanwhile in another tab, another one is refused
		const result = await submit({ ...parsed.proposal, job: about.job?._id ?? null });
		busy = false;
		if (result.ok) {
			editing = false;
			onSent?.();
			// After the page's own focus on the step it shows: what was sent is read first
			await tick();
			sentHeading?.focus();
			return;
		}
		const failure = proposalFailure(result.status, result.value);
		if (failure.kind === 'terms') return askConsent(failure.message);
		await refuse(failure);
		if (failure.kind === 'signed-out' || failure.kind === 'locked') locked(failure.kind);
		if (failure.kind === 'changed') reload();
	}
</script>

{#snippet owner()}{ownerName}{/snippet}
{#snippet email()}<strong class="wrap-anywhere">{user?.email}</strong>{/snippet}

{#if journey.own}
	<p class="text-sm" data-proposal-preview>
		<Rich text={m.own}>
			{#snippet received(text)}<a
					class="underline underline-offset-2"
					href={resolve('/(app)/opportunities/received')}>{text}</a
				>{/snippet}
		</Rich>
	</p>
{:else if !$sessionCheckedStore || provisional}
	<!-- Until the session and the visitor's own journey are known; never on a page without scripts -->
	<div
		class="placeholder h-11 w-56 max-w-full animate-pulse motion-reduce:animate-none noscript:hidden"
		aria-hidden="true"
	></div>
{:else if !user}
	<div class="space-y-3">
		<p class="text-sm">{m.signIn(ownerName)} {m.signInAgain}</p>
		<!-- No space chosen: an account keeps the one it had -->
		<SignInButton />
	</div>
{:else if sentAt && !editing}
	{@const sent = sentAt}
	<div
		class="space-y-2 rounded-container border border-success-500/60 p-4 text-sm"
		data-proposal-sent
	>
		<h2 class="h5 outline-none" tabindex="-1" bind:this={sentHeading}>{m.sent}</h2>
		{#if about.job}
			<p class="font-semibold wrap-anywhere">{jobLine(about.job)}</p>
		{/if}
		<p class="break-words">
			<Rich text={m.sentOn} {owner} {email}>
				{#snippet time()}<time datetime={isoDate(sent)}>{formatDay(sent)}</time>{/snippet}
			</Rich>
		</p>
		<p>{m.letThemKnow}</p>
		<button
			type="button"
			class="btn preset-tonal min-h-11 max-w-full whitespace-normal"
			disabled={busy}
			onclick={async () => {
				editing = true;
				await tick();
				document.getElementById(fieldId('name'))?.focus();
			}}
		>
			{progress.sentApart ? m.another : m.change}
		</button>
	</div>
{:else}
	<form class="space-y-4" novalidate onsubmit={send} oninput={() => onTyped?.()} data-send-proposal>
		<p class="text-sm break-words">
			{#if about.job}
				{@const line = jobLine(about.job)}
				<Rich text={about.scored ? m.aboutScoredJob : m.aboutJob} {owner} {email}>
					{#snippet job()}<strong>{line}</strong>{/snippet}
				</Rich>
			{:else}
				<Rich text={m.about} {owner} {email} />
			{/if}
			{m.otherAddress}
		</p>
		{#if sentAt}
			<p class="text-sm">
				{(progress.sentApart ? m.addsTo : m.replaces)(formatDay(sentAt))}
			</p>
		{/if}
		<label class="label" for={fieldId('name')}>
			<span class="label-text">{m.name}</span>
			<input
				id={fieldId('name')}
				class="input"
				type="text"
				autocomplete="name"
				required
				maxlength={ROLE_PROPOSAL_LIMITS.name}
				bind:value={name}
				placeholder={m.namePlaceholder}
				aria-invalid={errorOf('name') ? 'true' : undefined}
				aria-describedby={errorOf('name') ? `${fieldId('name')}-error` : undefined}
			/>
		</label>
		{#if errorOf('name')}
			<p id="{fieldId('name')}-error" class="text-sm text-error-700-300">{errorOf('name')}</p>
		{/if}
		<label class="label" for={fieldId('message')}>
			<span class="label-text">{about.asked ? m.messageOptional : m.message}</span>
			<textarea
				id={fieldId('message')}
				class="textarea"
				rows="3"
				required={!about.asked}
				maxlength={ROLE_PROPOSAL_LIMITS.message}
				bind:value={message}
				placeholder={about.asked ? m.messageJobPlaceholder : m.messagePlaceholder}
				aria-invalid={errorOf('message') ? 'true' : undefined}
				aria-describedby={errorOf('message') ? `${fieldId('message')}-error` : undefined}
			></textarea>
		</label>
		{#if errorOf('message')}
			<p id="{fieldId('message')}-error" class="text-sm text-error-700-300">
				{errorOf('message')}
			</p>
		{/if}
		{#if needsConsent}
			<AgeTermsConsent
				bind:checked={consent}
				error={consent ? undefined : consentError || undefined}
				disabled={busy}
				id={consentId}
				recruiter
			/>
		{/if}
		{#if problem && !problem.field}
			<p
				class="text-sm text-error-700-300 outline-none"
				role="alert"
				tabindex="-1"
				bind:this={problemText}
			>
				{problem.message}
			</p>
		{/if}
		<div class="flex flex-wrap gap-3">
			<button type="submit" class="btn preset-filled-primary-700-300 min-h-11" disabled={busy}>
				<PaperAirplane size="18" aria-hidden="true" />
				{busy ? m.sending : m.send}
			</button>
			{#if sentAt}
				<button type="button" class="btn preset-tonal min-h-11" disabled={busy} onclick={cancel}>
					{common.cancel}
				</button>
			{/if}
		</div>
	</form>
{/if}
