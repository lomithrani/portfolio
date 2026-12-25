<!--
@component
Whether the owner is emailed about new proposals (PUT /proposals/emails): a switch, on "Proposals
received". The page mounts it only on a site that sends these emails. It shows what is asked at once,
and goes back when that could not be saved; it is read-only meanwhile, never disabled, so it keeps
the focus
-->
<script lang="ts">
	import { onDestroy } from 'svelte';
	import { ArrowPath } from 'svelte-heros-v2';
	import { Switch } from '@skeletonlabs/skeleton-svelte';
	import { common } from '#lib/i18n/common.messages.ts';
	import Rich from '#lib/i18n/Rich.svelte';
	import { networkError } from '#services/recruiter.ts';
	import { setProposalEmails, type ProposalEmails } from '#services/proposals.ts';
	import { toaster } from '#services/toaster.ts';
	import { m } from './ProposalEmails.messages.ts';

	let {
		on,
		address,
		onSaving,
		onSaved,
		onSignedOut
	}: {
		on: boolean;
		/** The account's, where they are sent */
		address: string;
		/** A choice is on its way: what was read before it no longer counts */
		onSaving: () => void;
		onSaved: (emails: ProposalEmails) => void;
		onSignedOut: () => void;
	} = $props();

	/** The choice on its way */
	let asked = $state<boolean | null>(null);
	let error = $state('');
	// The page left, or another account signed in: an answer that comes after is not about what shows
	let gone = false;
	onDestroy(() => {
		gone = true;
	});

	async function choose(wanted: boolean) {
		if (asked !== null || wanted === on) return;
		asked = wanted;
		error = '';
		onSaving();
		const result = await setProposalEmails(wanted);
		if (gone) return;
		if (result.ok) {
			const { available, on: saved } = result.emails;
			onSaved(result.emails);
			// Not available anymore: the page then says that no email comes, in place of the switch
			if (available || !saved) toaster.success({ title: saved ? m.turnedOn : m.turnedOff });
		} else if (result.failure === 'signed-out') {
			onSignedOut();
		} else {
			error = result.failure === 'network' ? networkError() : m.failed;
		}
		asked = null;
	}
</script>

<div
	class="card preset-outlined-surface-200-800 space-y-2 bg-surface-50-950 p-4"
	data-proposal-emails
>
	<Switch
		class="flex w-full items-start gap-3"
		checked={asked ?? on}
		readOnly={asked !== null}
		onCheckedChange={(details) => choose(details.checked)}
	>
		<Switch.Control class="mt-0.5 shrink-0">
			<Switch.Thumb />
		</Switch.Control>
		<Switch.Label class="min-w-0 flex-1 cursor-pointer space-y-0.5">
			<span class="block text-base font-medium">{m.label}</span>
			<span class="block text-sm font-normal text-surface-700-300">
				<Rich text={m.details}>
					{#snippet email()}<span class="wrap-anywhere">{address}</span>{/snippet}
				</Rich>
			</span>
		</Switch.Label>
		<Switch.HiddenInput />
	</Switch>
	{#if asked !== null}
		<p class="flex items-center gap-2 text-sm text-surface-700-300" role="status">
			<ArrowPath size="16" class="animate-spin motion-reduce:animate-none" aria-hidden="true" />
			{common.saving}
		</p>
	{/if}
	{#if error}
		<p class="text-sm text-error-700-300" role="alert">{error}</p>
	{/if}
</div>
