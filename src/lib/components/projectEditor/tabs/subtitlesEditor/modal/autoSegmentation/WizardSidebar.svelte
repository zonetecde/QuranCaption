<script lang="ts">
	import { getSharedWizard } from './sharedWizard';
	import LL from '$lib/i18n/i18n-svelte';

	const wizard = getSharedWizard();
	const chipTone = $derived(() =>
		wizard.hasAudio() ? 'text-green-300 bg-green-500/15' : 'text-red-300 bg-red-500/15'
	);
	const versionLabel = $derived(() =>
		wizard.selection.aiVersion === 'legacy_v1'
			? 'Legacy V1'
			: wizard.selection.aiVersion === 'multi_v2'
				? $LL.editor.quranicUniversalAlignerLabel()
				: wizard.selection.aiVersion === 'multi_v2_local'
					? $LL.editor.privateLocalQuranicAlignerLabel()
					: $LL.editor.quranwordtimingLabel()
	);
</script>

{#snippet selectAudioTrack()}
	{#if wizard.audioTracks.length > 1}
		<label class="flex items-center gap-2 text-xs text-secondary">
			<span>{$LL.editor.audioSourceLabel()}</span>
			<select
				class="min-w-0 flex-1 truncate rounded-md border border-color bg-secondary px-2 py-1 text-primary"
				disabled={wizard.isRunning}
				value={wizard.audioTrackId}
				onchange={(event) => wizard.setAudioTrack(Number(event.currentTarget.value))}
			>
				{#each wizard.audioTracks as track, index (track.id)}
					<option value={track.id}>{track.name || 'A' + (index + 1)}</option>
				{/each}
			</select>
		</label>
	{/if}
{/snippet}

<aside
	class="max-lg:hidden w-[320px] min-w-[280px] min-h-0 overflow-y-auto border-e border-color bg-primary/80 p-5 space-y-4"
>
	<div class="space-y-1">
		<div class="text-xs uppercase tracking-wide text-thirdly">
			{$LL.editor.aiSegmentationHeading()}
		</div>
		<h2 class="text-xl font-semibold text-primary">{$LL.editor.selectRuntime()}</h2>
		<p class="text-xs text-thirdly">{$LL.editor.runtimeDescription()}</p>
	</div>

	<div class="rounded-xl border border-color bg-accent/70 p-3 space-y-2">
		<div class={`inline-flex items-center gap-2 rounded-full px-2 py-1 text-[11px] ${chipTone()}`}>
			<span class="material-icons text-sm">{wizard.hasAudio() ? 'check_circle' : 'warning'}</span>
			{wizard.hasAudio() ? $LL.editor.audioDetected() : $LL.editor.noAudioClip()}
		</div>
		<div class="text-xs text-secondary break-words">{wizard.audioLabel()}</div>
		{@render selectAudioTrack()}
		<div class="text-[11px] text-thirdly">
			{$LL.editor.selectModel()}: {versionLabel()}
		</div>
	</div>

	<nav class="space-y-2">
		{#each wizard.steps as step, index (index)}
			<button
				type="button"
				class="w-full rounded-xl border px-3 py-2 text-start transition-colors"
				class:border-accent-primary={wizard.currentStep === index}
				class:bg-accent={wizard.currentStep === index}
				class:border-color={wizard.currentStep !== index}
				class:opacity-80={wizard.currentStep !== index}
				onclick={() => wizard.goToStep(index)}
			>
				<div class="flex items-center gap-2">
					<span class="material-icons text-accent-primary text-[20px]">{step.icon}</span>
					<div class="text-sm text-primary font-medium">{$LL.editor[step.title]()}</div>
				</div>
				<div class="ps-7 text-[11px] text-thirdly">{$LL.editor[step.subtitle]()}</div>
			</button>
		{/each}
	</nav>
</aside>

{#if wizard.audioTracks.length > 1}
	<div class="px-3 py-1 lg:hidden">{@render selectAudioTrack()}</div>
{/if}

<nav class="flex shrink-0 items-center gap-1 border-b border-color px-3 text-xs lg:hidden">
	<span class="min-w-0 flex-1 truncate text-secondary">
		{wizard.hasAudio() ? wizard.audioLabel() : $LL.editor.noAudioClip()}
	</span>
	{#each wizard.steps as step, index (step.key)}
		<button
			type="button"
			class="grid size-10 shrink-0 place-items-center rounded-lg"
			class:bg-accent={wizard.currentStep === index}
			class:text-accent-primary={wizard.currentStep === index}
			aria-current={wizard.currentStep === index ? 'step' : undefined}
			aria-label={$LL.editor.guideStep({ current: index + 1, total: wizard.steps.length })}
			disabled={wizard.isRunning}
			onclick={() => wizard.goToStep(index)}
		>
			<span class="material-icons-outlined text-xl!">{step.icon}</span>
		</button>
	{/each}
</nav>
