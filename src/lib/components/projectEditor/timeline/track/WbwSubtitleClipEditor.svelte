<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import { timeToPixels } from '$lib/editor/timeline/timelineGeometry';
	import type { TimedSubtitle } from '$lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService';
	import type { Track } from '$lib/classes/timeline/tracks';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		getSubtitleClipDurationSeconds,
		stripWbwDisplayMarkers,
		updateManualWordByWordBoundary
	} from '$lib/services/translations/WbwHelper';
	import { createTimelineDrag } from '../timelineDrag';
	const drag = createTimelineDrag();

	let { clip }: { clip: TimedSubtitle; track: Track } = $props();

	let clipElement: HTMLDivElement | null = $state(null);
	let activeDragBoundaryIndex: number | null = $state(null);

	let positionLeft = $derived(() =>
		timeToPixels(clip.startTime, globalState.getTimelineState.zoom)
	);
	let clipDurationS = $derived(() => Math.max(0.001, getSubtitleClipDurationSeconds(clip)));

	type DisplayWord = {
		word: string;
		start: number;
		end: number;
		leftPercent: number;
		widthPercent: number;
	};

	let displayWords = $derived((): DisplayWord[] => {
		const draftWords = globalState.shared.wbwEdit.draftWords;
		if (draftWords.length === 0) return [];

		const hasMeasuredLayout = draftWords.some(
			(word, index) => word.end > word.start || (index > 0 && word.start > 0)
		);
		return draftWords.map((word, index) => {
			const fallbackStart = (index / draftWords.length) * clipDurationS();
			const fallbackEnd = ((index + 1) / draftWords.length) * clipDurationS();
			const start = hasMeasuredLayout ? word.start : fallbackStart;
			const end = hasMeasuredLayout ? Math.max(word.start, word.end) : fallbackEnd;
			const leftPercent = (start / clipDurationS()) * 100;
			const widthPercent = Math.max(1, ((Math.max(start, end) - start) / clipDurationS()) * 100);

			return {
				// Retire le petit zéro rond « lettre muette » à l'affichage uniquement.
				word: stripWbwDisplayMarkers(word.word),
				start,
				end,
				leftPercent,
				widthPercent
			};
		});
	});

	/**
	 * Commence le drag d'une borne interieure entre deux mots.
	 *
	 * @param {number} boundaryIndex Index de la borne a deplacer.
	 * @param {PointerEvent} event Evenement d'origine.
	 * @returns {void}
	 */
	function startBoundaryDragging(boundaryIndex: number, event: PointerEvent): void {
		event.preventDefault();
		event.stopPropagation();

		const wbwEdit = globalState.shared.wbwEdit;
		let original: typeof wbwEdit.draftWords | undefined;
		drag(event, {
			label: 'edit wbw timestamps',
			start: () => {
				original = wbwEdit.draftWords;
				activeDragBoundaryIndex = boundaryIndex;
				wbwEdit.dragBoundaryIndex = boundaryIndex;
			},
			move: handleBoundaryDragging,
			end: stopBoundaryDragging,
			/** @returns {void} Restaure le brouillon de l'édition courante. */
			cancel: () => {
				stopBoundaryDragging();
				if (
					original &&
					wbwEdit === globalState.shared.wbwEdit &&
					wbwEdit.active &&
					wbwEdit.clipId === clip.id
				) {
					wbwEdit.draftWords = original;
					globalState.updateVideoPreviewUI();
				}
			}
		});
	}

	/**
	 * Deplace la borne active en fonction de la position souris dans le clip.
	 *
	 * @param {MouseEvent} event Evenement souris global.
	 * @returns {void}
	 */
	function handleBoundaryDragging(event: MouseEvent): void {
		if (activeDragBoundaryIndex === null || !clipElement) return;

		const rect = clipElement.getBoundingClientRect();
		if (rect.width <= 0) return;

		const x = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
		updateManualWordByWordBoundary(activeDragBoundaryIndex, (x / rect.width) * clipDurationS());
	}

	/**
	 * Termine le drag courant d'une borne WBW.
	 *
	 * @returns {void}
	 */
	function stopBoundaryDragging(): void {
		activeDragBoundaryIndex = null;
		globalState.shared.wbwEdit.dragBoundaryIndex = null;
	}
</script>

<div
	bind:this={clipElement}
	class="absolute inset-0 z-20 rounded-md border border-yellow-400/80 bg-yellow-500/8 overflow-hidden wbw-edit-clip"
	style="width: {clip.getWidth(globalState.getTimelineState.zoom)}px; left: {positionLeft()}px;"
>
	<div class="absolute inset-0 flex items-stretch">
		{#each displayWords() as word, index (index)}
			<button
				class="absolute top-0 bottom-0 wbw-edit-word cursor-pointer"
				class:wbw-edit-word-active={index === globalState.shared.wbwEdit.currentWordIndex}
				style={`left: ${word.leftPercent}%; width: ${word.widthPercent}%;`}
				title={word.word}
				onclick={() => {
					globalState.shared.wbwEdit.currentWordIndex = index;
				}}
			>
				<span class="wbw-edit-word-text arabic">{word.word}</span>
			</button>
		{/each}
	</div>

	{#each displayWords().slice(0, -1) as word, index (index)}
		<button
			class="absolute top-0 bottom-0 z-30 w-2 -ml-1 cursor-col-resize touch-none wbw-edit-boundary max-lg:w-5 max-lg:-ml-2.5"
			style={`left: ${((word.end / clipDurationS()) * 100).toFixed(4)}%;`}
			title={$LL.editor.dragWordBoundary()}
			onpointerdown={(event) => startBoundaryDragging(index, event)}
		>
			<span class="wbw-edit-boundary-line"></span>
		</button>
	{/each}
</div>

<style>
	.wbw-edit-clip {
		box-shadow: inset 0 0 0 1px rgb(250 204 21 / 0.28);
	}

	.wbw-edit-word {
		border-right: 1px solid rgb(255 255 255 / 0.08);
		background: rgb(250 204 21 / 0.12);
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0 6px;
		overflow: hidden;
	}

	.wbw-edit-word:hover {
		background: rgb(250 204 21 / 0.18);
	}

	.wbw-edit-word-active {
		background: rgb(250 204 21 / 0.34);
		box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.18);
	}

	.wbw-edit-word-active:hover {
		background: rgb(250 204 21 / 0.34);
	}

	.wbw-edit-word-text {
		font-size: 0.9rem;
		line-height: 1.1;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		pointer-events: none;
	}

	.wbw-edit-boundary {
		background: transparent;
		border: 0;
		padding: 0;
		display: flex;
		align-items: center;
		justify-content: center;
	}

	.wbw-edit-boundary-line {
		height: 84%;
		width: 1px;
		background: rgb(255 255 255 / 0.62);
		box-shadow: 0 0 0 1px rgb(0 0 0 / 0.1);
	}

	.wbw-edit-boundary:hover .wbw-edit-boundary-line {
		background: rgb(255 255 255 / 0.92);
	}
</style>
