<script lang="ts">
	import { background } from '$lib/components/modals/background.svelte';
	const task = background();
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import { display } from '$lib/runes/display.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import type { Snippet } from 'svelte';
	import { slide } from 'svelte/transition';
	import AiActivityLogCard from './AiActivityLogCard.svelte';
	import AiRunStatusCard from './AiRunStatusCard.svelte';
	import AiAccessTabs from '$lib/components/ai/AiAccessTabs.svelte';
	import ManualAiWorkflow from '$lib/components/ai/ManualAiWorkflow.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import type { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';

	type MetricItem = {
		label: string;
		value: string | number;
		valueClass?: string;
	};

	type ActivityEntry = {
		id: string;
		step: string;
		message: string;
		tone: 'info' | 'success' | 'error';
	};

	type AssistantWorkspace = {
		configuration: {
			title: string;
			description: string;
			icon: string;
		};
		provider: {
			title: string;
			description: string;
			currentModelLabel: string;
			model: string;
			endpointLabel: string;
			endpoint: string;
			notSetLabel: string;
		};
		run: {
			title: string;
			description: string;
			buttonLabel: string;
			buttonWidthClass?: string;
			disabled: boolean;
			onclick: () => void | Promise<void>;
		};
		status: {
			title: string;
			subtitle: string;
			progressPercent: number;
			metrics: MetricItem[];
		};
		activityLog: ActivityEntry[];
		activityTitle?: string;
		activityMaxHeightClass?: string;
	};

	let {
		close,
		title,
		icon,
		shellClass = '',
		speechWorkspace = false,
		bodyClass = 'flex-1 min-h-0 overflow-hidden',
		workspace,
		manualSession,
		manual = $bindable(false),
		busy = false,
		subtitle,
		afterHeader,
		configurationFields,
		configurationSummary,
		afterStatus,
		children
	}: {
		close: () => void;
		title: string;
		icon: string;
		shellClass?: string;
		speechWorkspace?: boolean;
		bodyClass?: string;
		workspace?: AssistantWorkspace;
		manualSession?: ManualAiSession;
		manual?: boolean;
		busy?: boolean;
		subtitle?: Snippet;
		afterHeader?: Snippet;
		configurationFields?: Snippet;
		configurationSummary?: Snippet;
		afterStatus?: Snippet;
		children?: Snippet;
	} = $props();
	const copy = $derived($LL.editor.manualAi);
	const panelAction = isAndroid ? modalSheet : androidBackButton;
	const mobile = $derived(isAndroid && display.compact);

	/** Annule les réponses lors d'un changement de méthode. @returns {void} */
	function resetManualSession(): void {
		manualSession?.cancel();
	}
</script>

<div
	use:panelAction={() => {
		if (task.active) task.hide();
		else if (!(manual && busy && manualSession?.ready)) close();
	}}
	class={`max-lg:max-w-full! max-lg:max-h-full! modal-surface flex flex-col relative overflow-hidden ${manualSession && manual ? 'w-[720px] max-w-[94vw] max-h-[88vh]' : shellClass}`}
	class:speech-workspace={speechWorkspace}
	class:assistant-sheet={mobile}
	class:compact-sheet-panel={mobile}
	transition:slide={{ duration: mobile ? 0 : undefined }}
>
	<ModalHeader
		{title}
		{icon}
		{subtitle}
		close={() => (task.active ? task.hide() : close())}
		disabled={!task.active && manual && busy && manualSession?.ready}
	/>

	{@render afterHeader?.()}
	{#if manualSession}
		<AiAccessTabs session={manualSession} disabled={busy} onchange={resetManualSession} />
	{/if}

	{#if workspace && manualSession && manual}
		<div class="min-h-0 overflow-y-auto">
			{#if !manualSession.active && !manualSession.ready}
				<fieldset disabled={busy} class="space-y-5 p-5">
					{@render configurationFields?.()}
					<button
						type="button"
						class="btn-accent w-full px-4 py-3 text-sm font-semibold"
						disabled={manualSession.needsConsent || workspace.run.disabled}
						onclick={workspace.run.onclick}
						>{manualSession.method === 'community' ? copy.send() : copy.prepare()}</button
					>
				</fieldset>
			{/if}
			<ManualAiWorkflow session={manualSession} progress={manualSession.progress} />
		</div>
	{:else if workspace}
		<div class={`${bodyClass} max-lg:block! max-lg:overflow-y-auto!`}>
			<div class="min-h-0 overflow-y-auto space-y-4 lg:border-e border-color p-5 max-lg:p-3">
				<div class="pb-3 border-b border-color">
					<div class="flex items-start justify-between gap-3 max-sm:flex-col">
						<div>
							<h3 class="text-base font-semibold text-primary">{workspace.configuration.title}</h3>
							<p class="mt-1 text-sm leading-relaxed text-thirdly">
								{workspace.configuration.description}
							</p>
						</div>
						<div
							class="flex shrink-0 h-9 w-9 items-center justify-center rounded-full bg-secondary"
							hidden={mobile}
						>
							<span class="material-icons text-accent-primary">{workspace.configuration.icon}</span>
						</div>
					</div>
				</div>

				{@render configurationFields?.()}
				{@render configurationSummary?.()}

				<div class="rounded-xl border border-color bg-secondary px-4 py-4">
					<div class="flex items-start gap-3">
						<div class="flex shrink-0 h-9 w-9 items-center justify-center rounded-full bg-accent">
							<span class="material-icons text-accent-primary">settings</span>
						</div>
						<div class="min-w-0 space-y-1">
							<div class="text-sm font-semibold text-primary">{workspace.provider.title}</div>
							<p class="text-sm leading-relaxed text-thirdly">{workspace.provider.description}</p>
							<div class="text-xs text-thirdly">
								{workspace.provider.currentModelLabel}:
								<span class="font-medium text-primary">
									{workspace.provider.model || workspace.provider.notSetLabel}
								</span>
							</div>
							<div class="break-all text-xs text-thirdly">
								{workspace.provider.endpointLabel}:
								<span class="font-medium text-primary">
									{workspace.provider.endpoint || workspace.provider.notSetLabel}
								</span>
							</div>
						</div>
					</div>
				</div>
			</div>

			<div class="min-h-0 space-y-4 overflow-y-auto bg-primary/30 p-5 max-lg:p-3">
				<div class="rounded-xl border border-color bg-secondary px-4 py-4">
					<div class="flex items-start justify-between gap-3 max-sm:flex-col">
						<div>
							<h3 class="text-base font-semibold text-primary">{workspace.run.title}</h3>
							<p class="mt-1 text-sm leading-relaxed text-thirdly">{workspace.run.description}</p>
						</div>
						<button
							type="button"
							class={`btn-accent shrink-0 max-sm:w-full ${workspace.run.buttonWidthClass ?? 'w-56'} px-4 py-2.5 text-sm font-semibold transition-all duration-200 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-55`}
							onclick={workspace.run.onclick}
							disabled={workspace.run.disabled}
						>
							{workspace.run.buttonLabel}
						</button>
					</div>
				</div>

				<AiRunStatusCard
					title={workspace.status.title}
					subtitle={workspace.status.subtitle}
					progressPercent={workspace.status.progressPercent}
					metrics={workspace.status.metrics}
					columnsClass="sm:grid-cols-2"
				/>

				{@render afterStatus?.()}

				<AiActivityLogCard
					activityLog={workspace.activityLog}
					title={workspace.activityTitle}
					maxHeightClass={workspace.activityMaxHeightClass ?? 'max-h-[420px]'}
				/>
			</div>
		</div>
	{:else if speechWorkspace}
		<div class="speech-body">{@render children?.()}</div>
	{:else}
		<div class={`${bodyClass} max-lg:block! max-lg:overflow-y-auto!`}>
			{@render children?.()}
		</div>
	{/if}
</div>

<style>
	.assistant-sheet :global(select) {
		padding-inline-end: 2rem;
		text-overflow: ellipsis;
	}
	.assistant-sheet :global(.grid-cols-3) {
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 7rem), 1fr));
	}
	.assistant-sheet:has(:global(.consent)) {
		display: block;
		overflow-y: auto;
	}
	@media (height < 36rem) {
		.assistant-sheet {
			display: block;
			overflow-y: auto;
		}
	}
	.speech-workspace {
		width: min(1160px, calc(100vw - 2rem));
		height: min(82dvh, 880px);
	}
	.speech-body {
		display: grid;
		grid-template-columns: minmax(0, 1fr) clamp(320px, 30vw, 360px);
		min-height: 0;
		flex: 1;
	}
	.speech-body > :global(:last-child) {
		background: color-mix(in srgb, var(--bg-primary) 52%, var(--bg-secondary));
	}
	@media (width < 64rem) {
		.speech-body {
			display: block;
			overflow-y: auto;
		}
	}
</style>
