<script lang="ts">
	import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { onMount } from 'svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { localTimingLabels } from '$lib/i18n/localTiming';
	import {
		localWordTimingReady,
		supportsLocalWordTiming
	} from '$lib/services/segmentation/local-word-timing';
	import { setLocalWordTimingPreference } from '$lib/services/segmentation/auto-realign.svelte';
	import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
	import LocalEngineStatus from '$lib/components/LocalEngineStatus.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import type { Project } from '$lib/classes/project/Project';

	let { close, project, onReady }: { close: () => void; project: Project; onReady?: () => void } =
		$props();
	const settings = $derived(globalState.settings?.autoSegmentationSettings);
	const supported = $derived(
		supportsLocalWordTiming(project) ||
			project.content.timeline
				.getRecitationTrack()
				.clips.some(
					(clip) => clip instanceof SubtitleClip && supportsLocalWordTiming(project, clip)
				)
	);
	let modelReady = $state(false);
	let engineReady = $state<boolean>();
	let panel = $state<HTMLElement>();
	onMount(() => {
		const previous = document.activeElement;
		panel?.focus();
		return () => {
			if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
		};
	});

	$effect(() => {
		if (globalState.currentProject !== project) close();
	});
	$effect(() => {
		if (!modelReady) {
			engineReady = undefined;
			return;
		}
		let active = true;
		void localWordTimingReady().then((enabled) => {
			if (!active || globalState.currentProject !== project) return;
			engineReady = enabled;
			if (enabled) onReady?.();
		});
		return () => {
			active = false;
		};
	});

	/** @param {KeyboardEvent} event Touche dans le dialogue de configuration. @returns {void} Ferme uniquement ce dialogue. */
	function closeOnEscape(event: KeyboardEvent): void {
		if (event.key !== 'Escape') return;
		event.stopPropagation();
		close();
	}

	/** @returns {void} Sauvegarde la préférence de recalage. */
	function toggleAutoTime(): void {
		if (!settings) return;
		settings.autoTimeSubtitles = !settings.autoTimeSubtitles;
		setLocalWordTimingPreference(project, settings.autoTimeSubtitles);
		void Settings.save();
	}
</script>

<div
	use:modalSheet={close}
	bind:this={panel}
	role="dialog"
	tabindex="-1"
	aria-modal="true"
	onkeydown={closeOnEscape}
	aria-label={$localTimingLabels.localTimingTitle()}
	class="setup flex max-h-[90dvh] w-[500px] max-w-[94vw] flex-col overflow-hidden rounded-2xl border border-color bg-secondary text-sm shadow-2xl shadow-black outline-none"
>
	<header
		class="flex shrink-0 items-center gap-3 border-b border-color bg-gradient-to-r from-accent to-bg-accent px-4 py-3 sm:px-6 sm:py-4"
	>
		<span
			class="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent-primary text-black"
			aria-hidden="true"
		>
			<Icon name="AudioLines" size={21} />
		</span>
		<h2 class="grow text-base font-bold text-primary sm:text-xl">
			{$localTimingLabels.localTimingTitle()}
		</h2>
		<button
			type="button"
			class="flex size-9 shrink-0 items-center justify-center rounded-full text-secondary transition-colors hover:bg-white/10 hover:text-primary"
			aria-label={$LL.common.close()}
			onclick={close}
		>
			<Icon name="X" size={20} />
		</button>
	</header>
	<div class="space-y-4 overflow-y-auto p-4 sm:px-6 sm:py-5">
		<div class="space-y-2 leading-relaxed text-secondary">
			<p>{$localTimingLabels.localTimingDetails()}</p>
			<p>{$localTimingLabels.localTimingReading()}</p>
		</div>
		{#if supported}
			{#if settings}
				<label
					class="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-color bg-primary px-3 font-medium text-primary"
				>
					<input type="checkbox" checked={settings.autoTimeSubtitles} onchange={toggleAutoTime} />
					{$localTimingLabels.autoTimeSubtitles()}
				</label>
			{/if}
			<div class="border-t border-color pt-4">
				<LocalEngineStatus bind:ready={modelReady} details />
				{#if modelReady && engineReady !== undefined}
					<p role="status" class={engineReady ? 'text-teal-400' : 'text-yellow-300'}>
						{engineReady ? '✓ ' + $LL.editor.readyToUse() : $localTimingLabels.localTimingUpdate()}
					</p>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.setup:global(.compact-sheet-panel) {
		height: auto !important;
		padding-top: 20px;
	}
</style>
