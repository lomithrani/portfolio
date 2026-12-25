<!--
@component
A proposal as its owner reads it on their "Proposals received" page (readProposals of
#services/proposals.ts): its sender's name and the address of the account that sent it, when, the
job it is about (a link to its private page while the owner can open it, else why they cannot, and
its status when it no longer hires), its score then, the message, and what the owner can do: answer
from their own mail app, remove it (the page asks first). What the sender typed is shown as text,
with its line breaks: never Markdown, never HTML. New until the page is read again (it marks them
seen as it shows them).
-->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { DocumentText, Envelope, Trash } from 'svelte-heros-v2';
	import { OPEN_JOB_STATUS } from 'portfolio-common';
	import { common } from '#lib/i18n/common.messages.ts';
	import Rich from '#lib/i18n/Rich.svelte';
	import JobStatusBadge from '#components/jobs/JobStatusBadge.svelte';
	import {
		proposedJobNote,
		proposedJobTitle,
		replyHref,
		type ReceivedProposal
	} from '#services/proposals.ts';
	import { formatDay } from '#services/recruiter.ts';
	import { m } from './ReceivedProposal.messages.ts';

	let {
		proposal,
		onRemove
	}: {
		proposal: ReceivedProposal;
		/** "Remove": the page asks first */
		onRemove: (proposal: ReceivedProposal) => void;
	} = $props();

	const uid = $props.id();
	let job = $derived(proposal.job);
	let jobNote = $derived(job ? proposedJobNote(job) : null);
	/** A button's label wraps rather than run past it on a narrow phone (in French) */
	const button = 'btn min-h-11 max-w-full whitespace-normal text-center leading-5';
</script>

<article
	class="card preset-outlined-surface-200-800 space-y-3 bg-surface-50-950 p-4 sm:p-5"
	aria-labelledby="{uid}-title"
	data-proposal={proposal._id}
>
	<div class="space-y-1">
		<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
			<!-- Takes the focus once the proposal before it was removed -->
			<h2
				id="{uid}-title"
				tabindex="-1"
				class="min-w-0 rounded-base text-lg font-bold wrap-anywhere outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
			>
				{proposal.name}
			</h2>
			{#if !proposal.seen}
				<span class="badge preset-filled-error-700-300" data-proposal-new>{m.new}</span>
			{/if}
		</div>
		<p class="text-sm wrap-anywhere" data-proposal-email>{proposal.email}</p>
		<p class="text-sm text-surface-700-300">
			<Rich text={m.received}>
				{#snippet time()}<time datetime={proposal.sentAt}>{formatDay(proposal.sentAt)}</time
					>{/snippet}
			</Rich>
		</p>
	</div>
	{#if job}
		<div class="space-y-1 border-t border-surface-200-800 pt-3" data-proposal-job>
			{#if !job.deleted}
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
					<p class="flex min-w-0 items-start gap-1.5">
						<DocumentText size="18" class="mt-0.5 shrink-0" aria-hidden="true" />
						{#if job.readable}
							<a
								class="link-text min-w-0 wrap-anywhere"
								href={resolve('/(app)/opportunities/[id]', { id: job._id })}
								>{proposedJobTitle(job)}</a
							>
						{:else}
							<span class="min-w-0 font-medium wrap-anywhere">{proposedJobTitle(job)}</span>
						{/if}
					</p>
					{#if job.status !== OPEN_JOB_STATUS}
						<JobStatusBadge status={job.status} />
					{/if}
				</div>
			{/if}
			{#if jobNote}
				<p class="text-sm text-surface-700-300" data-proposal-job-note>{jobNote}</p>
			{/if}
			{#if proposal.score !== undefined}
				<p class="text-sm">{m.score(proposal.score)}</p>
			{/if}
		</div>
	{/if}
	{#if proposal.message}
		<p
			class="border-s-4 border-surface-300-700 ps-3 whitespace-pre-line wrap-anywhere"
			data-proposal-message
		>
			{proposal.message}
		</p>
	{/if}
	<div class="flex flex-wrap gap-2 pt-1">
		<!-- eslint-disable svelte/no-navigation-without-resolve -- a mailto: link -->
		<a
			class="{button} preset-filled-primary-700-300"
			href={replyHref(proposal)}
			aria-label={m.replyNamed(proposal.name)}
		>
			<Envelope size="18" class="shrink-0" aria-hidden="true" />
			{m.reply}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
		<button
			type="button"
			class="{button} preset-tonal"
			aria-label={m.removeNamed(proposal.name)}
			onclick={() => onRemove(proposal)}
			data-remove
		>
			<Trash size="18" class="shrink-0" aria-hidden="true" />
			{common.remove}
		</button>
	</div>
</article>
