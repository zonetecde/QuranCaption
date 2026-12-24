<script lang="ts">
	import { notifySubtitleLock } from '$lib/services/subtitles/SubtitleActions';
	import { flushSync } from 'svelte';
	import { isTimedSubtitle, SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
	import type { SubtitleTrack } from '$lib/classes/timeline/tracks';
	import {
		SubtitleVisualMergeService,
		type TimedSubtitle
	} from '$lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { timeToPixels } from '$lib/editor/timeline/timelineGeometry';
	import LL from '$lib/i18n/i18n-svelte';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';

	let {
		track,
		target,
		visible,
		replaced
	}: {
		track: SubtitleTrack | SpeechTrack;
		target: string;
		visible: ReturnType<SubtitleTrack['getClipsInRange']>;
		replaced?: ReadonlySet<number>;
	} = $props();
	type Junction = { left: TimedSubtitle; right: TimedSubtitle; joined: boolean };
	let menu = $state<ReturnType<typeof ContextMenu>>();
	let current = $state<Junction>();
	const zoom = $derived(globalState.getTimelineState.zoom);
	const keys = $derived(globalState.settings?.shortcuts.TIMELINE.QUICK_MERGE_AT_CURSOR?.keys);
	const junctions = $derived.by(() => {
		const result: Junction[] = [];
		for (const { clip: left, clipIndex } of visible) {
			const right = track.clips[clipIndex + 1];
			if (
				!right ||
				!isTimedSubtitle(left) ||
				!isTimedSubtitle(right) ||
				replaced?.has(left.id) ||
				replaced?.has(right.id)
			)
				continue;
			const joined = track.linked(clipIndex, target);
			if (
				!joined &&
				target !== 'arabic' &&
				(!left.translations[target] || !right.translations[target])
			)
				continue;
			if (
				joined ||
				(SubtitleVisualMergeService.sharesBoundary(left, right) &&
					track.canUseArabicVisualMerge([left, right]))
			)
				result.push({ left, right, joined });
		}
		return result;
	});
	let nearby = $state<number>();
	/** Détecte la séparation la plus proche sans intercepter les gestes sur les clips.
	 * @param {HTMLElement} layer Calque des commandes de la piste.
	 * @returns {{destroy: () => void}} Retrait des écouteurs de la piste. */
	function watchPointer(layer: HTMLElement) {
		const lane = layer.parentElement!;
		/** @param {PointerEvent} event Déplacement ou sortie de la piste.
		 * @returns {void} Affiche au plus une commande à proximité. */
		function update(event: PointerEvent): void {
			let closest: number | undefined;
			if (event.type === 'pointermove' && event.pointerType === 'mouse' && !event.buttons) {
				const x = event.clientX - layer.getBoundingClientRect().left;
				let distance = 24;
				for (const edge of junctions) {
					const gap = Math.abs(timeToPixels(edge.right.startTime, zoom) - x);
					if (gap < distance) {
						closest = edge.left.id;
						distance = gap;
					}
				}
			}
			nearby = closest;
		}
		lane.addEventListener('pointermove', update, true);
		lane.addEventListener('pointerleave', update);
		return {
			/** @returns {void} Libère les écouteurs au démontage. */
			destroy() {
				lane.removeEventListener('pointermove', update, true);
				lane.removeEventListener('pointerleave', update);
			}
		};
	}
	/** @param {Junction} edge Frontière. @param {string} id Calque. @param {boolean} split Séparer.
	 * @returns {void} Applique la commande dans la session propriétaire. */
	function change(edge: Junction, id: string, split: boolean): void {
		if (id === '*' && notifySubtitleLock(globalState.currentProject!)) return;
		if (split) track.splitVisualMergeBetween(edge.left, edge.right, id);
		else track.applyVisualMerge([edge.left, edge.right], id);
		globalState.updateVideoPreviewUI();
	}
</script>

<div
	use:watchPointer
	class="absolute left-[var(--timeline-header)] inset-y-0 right-0 z-[14] pointer-events-none"
>
	{#each junctions as edge (edge.left.id)}
		{@const label = edge.joined
			? $LL.editor.splitVisualMergeHere()
			: $LL.editor.quickMergeTooltip()}
		<button
			class="timeline-quick-merge-button"
			data-timeline-menu
			aria-pressed={edge.joined}
			class:approach={nearby === edge.left.id}
			data-left-clip-id={edge.left.id}
			data-right-clip-id={edge.right.id}
			data-timeline-position-ms={edge.right.startTime}
			title={shortcutTitle(
				edge.joined
					? (target === 'arabic'
							? $LL.editor.mergeGroupArabic()
							: $LL.editor.mergeGroupTranslation()) +
							' · ' +
							label
					: label,
				keys
			)}
			aria-label={label}
			style:left={timeToPixels(edge.right.startTime, zoom) + 'px'}
			style:max-width={Math.max(
				1,
				timeToPixels(
					Math.min(
						edge.left.endTime - edge.left.startTime,
						edge.right.endTime - edge.right.startTime
					),
					zoom
				)
			) + 'px'}
			onpointerdown={(e) => e.stopPropagation()}
			onclick={(e) => {
				e.stopPropagation();
				change(edge, target, edge.joined);
			}}
			oncontextmenu={(e) => {
				e.preventDefault();
				e.stopPropagation();
				current = edge;
				flushSync();
				menu?.show(e);
			}}
		>
			<span class="material-icons-outlined">{edge.joined ? 'link_off' : 'link'}</span>
		</button>
	{/each}
</div>
<ContextMenu bind:this={menu}>
	{#if current}
		<Item shortcut={keys} onclick={() => change(current!, target, current!.joined)}
			><div class="btn-icon">
				{current.joined
					? $LL.editor.splitVisualMergeHere()
					: target === 'arabic'
						? $LL.editor.mergeArabic()
						: $LL.editor.mergeTranslation()}
			</div></Item
		>
		<Item onclick={() => change(current!, '*', false)}
			><div class="btn-icon">{$LL.editor.mergeBoth()}</div></Item
		>
		<Item onclick={() => change(current!, '*', true)}
			><div class="btn-icon">{$LL.editor.mergeGroupBoth()}</div></Item
		>
		{#if target === 'arabic' && track instanceof SpeechTrack}
			<Item
				onclick={() => {
					if (
						!notifySubtitleLock(globalState.currentProject!) &&
						track instanceof SpeechTrack &&
						current?.left instanceof SpeechClip &&
						current.right instanceof SpeechClip
					)
						track.mergeSubtitlesPermanently([current.left, current.right]);
				}}><div class="btn-icon">{$LL.editor.mergePermanently()}</div></Item
			>
		{/if}
	{/if}
</ContextMenu>

<style>
	button {
		bottom: 1px;
	}
</style>
