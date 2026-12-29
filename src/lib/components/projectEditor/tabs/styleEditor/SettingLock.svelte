<script lang="ts">
	import { tick } from 'svelte';
	import { textSelection, usesTimelineSelection } from '$lib/editor/selection/textSelection.svelte';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import type { StyleName } from '$lib/classes/styles';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { prepare, reveal } from '$lib/components/shell/search/navigate';
	import { animationUi, browseAnimation, focusLibraryItem } from '../animations/animationUi.svelte';
	import { wordLabels } from './wordLabels';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';

	let {
		source,
		capped = false,
		reason
	}: {
		source: StyleName | { family: number; variant?: number; name: string };
		capped?: boolean;
		reason?: string;
	} = $props();
	const setting = $derived(typeof source === 'string' ? getStyleName(source, $LL) : source.name);

	/** @returns {Promise<void>} Open the controlling setting in its editable scope. */
	async function open(): Promise<void> {
		const project = globalState.currentProject!;
		if (typeof source === 'string') {
			const { entries } = prepare($locale, display.compact, project.kind === 'speech');
			const hit = entries.find((d) => d.area === ProjectEditorTabs.Style && d.field === source);
			if (!hit) return;
			// Script and recitation settings only exist at project level.
			if (source === 'mushaf-style' || source === 'riwayah') {
				if (usesTimelineSelection(project)) textSelection(project).local = false;
				else if (globalState.getStylesState.selectedSubtitles.length)
					globalState.getStylesState.selectedSubtitles = [];
			}
			await reveal(hit);
			return;
		}
		const { family, variant } = source;
		project.projectEditorState.currentTab = ProjectEditorTabs.Animations;
		await tick();
		if (globalState.currentProject !== project) return;
		browseAnimation(family, false, 'text');
		animationUi.variant = variant ?? -1;
		focusLibraryItem(project);
	}
</script>

<button
	type="button"
	class="setting-lock"
	title={reason}
	onclick={open}
	data-lock={typeof source === 'string' ? source : 'animation-' + source.family}
>
	<span class="material-icons-outlined" aria-hidden="true"
		>{capped ? 'vertical_align_top' : 'lock'}</span
	>
	<span>{capped ? $wordLabels.cappedBy({ setting }) : $wordLabels.lockedBy({ setting })}</span>
	<span class="material-icons-outlined" aria-hidden="true">chevron_right</span>
</button>

<style>
	.setting-lock {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		text-align: start;
		width: 100%;
		margin-block: 0.3rem;
		padding: 0.45rem 0.6rem;
		font-size: 0.78rem;
		line-height: 1.45;
		border-radius: 0.45rem;
		color: var(--accent-primary);
		background: color-mix(in srgb, currentColor 9%, transparent);
	}
	.setting-lock:hover,
	.setting-lock:focus-visible {
		background: color-mix(in srgb, currentColor 16%, transparent);
	}
	.material-icons-outlined {
		font-size: 1rem;
	}
	span:last-child {
		margin-inline-start: auto;
	}
	:dir(rtl) span:last-child {
		transform: scaleX(-1);
	}
</style>
