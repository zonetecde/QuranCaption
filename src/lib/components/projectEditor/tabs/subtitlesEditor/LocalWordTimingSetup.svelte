<script lang="ts">
	import { onMount } from 'svelte';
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

	let { close, project }: { close: () => void; project: Project } = $props();
	const settings = $derived(globalState.settings?.autoSegmentationSettings);
	const supported = $derived(supportsLocalWordTiming(project));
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
			if (active) engineReady = enabled;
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
	class="setup w-[30rem] max-w-[94vw] space-y-3 rounded-xl border border-color bg-secondary p-4 text-sm"
>
	<div class="flex items-center justify-between gap-3">
		<h2 class="font-semibold text-primary">{$localTimingLabels.localTimingTitle()}</h2>
		<button type="button" class="btn px-2" onclick={close}>{$LL.common.close()}</button>
	</div>
	<p class="text-secondary">{$localTimingLabels.localTimingDetails()}</p>
	<p class="text-secondary">{$localTimingLabels.localTimingReading()}</p>
	{#if supported}
		<LocalEngineStatus bind:ready={modelReady} details />
		{#if modelReady && engineReady === false}
			<p class="text-yellow-300">{$localTimingLabels.localTimingUpdate()}</p>
		{/if}
		{#if settings}
			<label class="flex min-h-9 items-center gap-2">
				<input type="checkbox" checked={settings.autoTimeSubtitles} onchange={toggleAutoTime} />
				{$localTimingLabels.autoTimeSubtitles()}
			</label>
		{/if}
	{/if}
</div>

<style>
	.setup:global(.compact-sheet-panel) {
		height: auto !important;
		min-height: min(45dvh, 100%);
		padding-top: 22px;
	}
</style>
