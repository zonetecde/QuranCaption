<script lang="ts">
	import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';

	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		buildTranscriptBandWords,
		createTranscriptBandSelection,
		getTranscriptBandClipRange,
		type TranscriptBandCache,
		type TranscriptBandSelection,
		type TranscriptBandWord
	} from '$lib/services/speech/TranscriptBandService';
	import { tick } from 'svelte';

	import { speech } from './labels';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { touchWordSelection } from '../../selection/touchWordSelection';
	type Props = {
		editedClipId: number | null;
		selectionResetKey: number;
		onSelectRange: (selection: TranscriptBandSelection) => void;
	};

	let { editedClipId, selectionResetKey, onSelectRange }: Props = $props();

	let words = $state.raw<TranscriptBandWord[]>([]);
	let selectedRange = $state<{ startIndex: number; endIndex: number } | null>(null);
	let dragStartIndex: number | null = null;
	const batch = 100;
	let from = $state(0);
	let until = $state(batch * 2);
	const groups = $derived.by(() => {
		const result: TranscriptBandWord[][] = [];
		for (const word of words.slice(from, until)) {
			const previous = result.at(-1);
			if (
				previous &&
				previous[0].clipId === word.clipId &&
				previous[0].partIndex === word.partIndex
			)
				previous.push(word);
			else result.push([word]);
		}
		return result;
	});
	let pending = $state(false),
		collapsed = $state(false);
	let anchor: number | null = null;
	let moving = false;
	let loading = $state(false);
	let initializedClipId = $state<number | null | undefined>(undefined);
	let initializedWords = $state.raw<TranscriptBandWord[] | null>(null);
	let lastSelectionResetKey = $state<number | null>(null);
	let lastAutoScrolledClipId = $state<number | null>(null);
	let bandElement = $state<HTMLDivElement | null>(null);
	let buildRequest = 0;
	const cache: TranscriptBandCache = new WeakMap();

	// Lire tous les segments avant la première attente asynchrone afin de suivre aussi les éditions en fin de piste.
	const subtitleClips = $derived(() =>
		globalState.getSpeechClips.map(({ id, startTime, endTime, parts, alignmentMetadata }) => ({
			id,
			startTime,
			endTime,
			parts,
			alignmentMetadata
		}))
	);
	const rawTranscription = $derived(() => globalState.getSpeechTrack.rawTranscription ?? null);
	const cursorPosition = $derived(() => globalState.getTimelineState.cursorPosition);
	const activePlaybackClipId = $derived.by(() => {
		if (editedClipId !== null || !globalState.getVideoPreviewState.isPlaying) return null;
		const clip = globalState.getSpeechTrack.getCurrentClip(cursorPosition());
		return clip instanceof SpeechClip ? clip.id : null;
	});

	$effect(() => {
		if (selectionResetKey === lastSelectionResetKey) return;
		lastSelectionResetKey = selectionResetKey;
		reset();
	});

	$effect(() => {
		loading = true;
		const request = ++buildRequest;
		const clips = subtitleClips();
		void buildTranscriptBandWords(clips, rawTranscription(), cache)
			.then((nextWords) => {
				if (request !== buildRequest) return;
				loading = false;
				words = nextWords;
				lastAutoScrolledClipId = null;
			})
			.catch(() => {
				if (request === buildRequest) {
					loading = false;
					words = [];
					lastAutoScrolledClipId = null;
				}
			});
		return () => {
			buildRequest++;
		};
	});

	$effect(() => {
		const currentWords = words;
		const currentClipId = editedClipId;
		if (initializedClipId === currentClipId && initializedWords === currentWords) return;

		// Les indices du geste précédent ne désignent plus les mêmes mots.
		dragStartIndex = null;
		pending = false;
		anchor = null;
		initializedClipId = currentClipId;
		initializedWords = currentWords;
		selectedRange = getTranscriptBandClipRange(currentWords, currentClipId);
		from = Math.max(0, (selectedRange?.startIndex ?? 0) - batch);
		until = Math.max(batch * 2, (selectedRange?.endIndex ?? 0) + batch);
		if (currentClipId === null) return;
		let cancelled = false;
		void tick().then(() => {
			if (!cancelled) center(selectedRange);
		});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		const clipId = activePlaybackClipId;
		if (clipId === null || pending || collapsed) {
			lastAutoScrolledClipId = null;
			return;
		}
		if (clipId === lastAutoScrolledClipId) return;
		lastAutoScrolledClipId = clipId;
		void tick().then(() => {
			if (!pending && clipId === lastAutoScrolledClipId)
				center(getTranscriptBandClipRange(words, clipId));
		});
	});

	/** @param {typeof selectedRange} range Sélection à recentrer. @returns {void} */
	function center(range: typeof selectedRange): void {
		if (!range || !bandElement) return;
		if (range.startIndex < from || range.endIndex >= until) {
			from = Math.max(0, range.startIndex - batch);
			until = range.endIndex + batch;
			const current = words;
			void tick().then(() => {
				if (
					words === current &&
					!pending &&
					lastAutoScrolledClipId === current[range.startIndex]?.clipId
				)
					center(range);
			});
			return;
		}
		const first = bandElement
			.querySelector('[data-word-index="' + range.startIndex + '"]')
			?.getBoundingClientRect();
		const last = bandElement
			.querySelector('[data-word-index="' + range.endIndex + '"]')
			?.getBoundingClientRect();
		if (!first || !last) return;
		const box = bandElement.getBoundingClientRect();
		bandElement.scrollBy({
			left: (first.left + last.right - box.left - box.right) / 2,
			top: (first.top + last.bottom - box.top - box.bottom) / 2
		});
	}
	/** @returns {Promise<void>} Ajoute une page au bord atteint, en conservant le premier mot visible au même endroit. */
	async function reveal(): Promise<void> {
		const el = bandElement;
		if (!el || loading) return;
		const vertical = el.scrollHeight > el.clientHeight + 1;
		const offset = vertical ? el.scrollTop : el.scrollLeft;
		const extent = vertical ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
		if (extent - offset < 100 && until < words.length) until += batch;
		if (offset >= 100 || !from) return;
		const first = el.querySelector('[data-word-index="' + from + '"]');
		if (!first) return;
		const before = first.getBoundingClientRect();
		from = Math.max(0, from - batch);
		await tick();
		if (!first.isConnected) return;
		const after = first.getBoundingClientRect();
		el.scrollBy({ left: after.left - before.left, top: after.top - before.top });
	}

	/** @returns {void} Abandonne le geste sans écrire dans le brouillon. */
	function reset(): void {
		pending = false;
		anchor = null;
		dragStartIndex = null;
		selectedRange = getTranscriptBandClipRange(words, editedClipId);
	}
	/** @param {number} index Mot visé. @param {MouseEvent} event Contact initial. @returns {void} */
	function start(index: number, event: MouseEvent): void {
		if (event.button !== 0 || loading) return;
		event.preventDefault();
		const handle = (event.target as HTMLElement)?.closest?.('.handle');
		dragStartIndex =
			handle && selectedRange
				? index === selectedRange.startIndex
					? selectedRange.endIndex
					: selectedRange.startIndex
				: index;
		moving = !!handle;
		pending = true;
		if (!moving && anchor === null) selectedRange = { startIndex: index, endIndex: index };
	}
	/** @param {number} index Mot survolé. @returns {void} */
	function extend(index: number): void {
		if (dragStartIndex === null) return;
		moving = true;
		selectedRange = {
			startIndex: Math.min(dragStartIndex, index),
			endIndex: Math.max(dragStartIndex, index)
		};
	}
	/** @returns {void} Deux appuis successifs définissent les deux bornes dans les deux sens. */
	function finish(): void {
		if (dragStartIndex === null) return;
		if (!moving && anchor !== null) extend(anchor);
		anchor = moving ? null : dragStartIndex;
		dragStartIndex = null;
	}
	/** @returns {void} Transmet uniquement la sélection confirmée sur le même segment. */
	function apply(): void {
		if (
			!pending ||
			!selectedRange ||
			loading ||
			initializedClipId !== editedClipId ||
			selectionResetKey !== lastSelectionResetKey
		)
			return;
		onSelectRange(
			createTranscriptBandSelection(
				words,
				selectedRange.startIndex,
				selectedRange.endIndex,
				editedClipId
			)
		);
		reset();
	}
</script>

<svelte:window
	onmouseup={finish}
	onblur={() => {
		if (dragStartIndex !== null) reset();
	}}
/>
<section>
	<header>
		<span class="text-accent-primary"><Icon name="AudioLines" size={18} /></span>
		<strong>{$speech.source()}</strong>
		<small>{$speech.hint()}</small>
		<button
			class="count"
			onclick={() => {
				collapsed = false;
				void tick().then(() => center(selectedRange));
			}}
			>{selectedRange ? selectedRange.endIndex - selectedRange.startIndex + 1 : 0}
			{$speech.selected()}</button
		>
		{#if pending}
			<button class="apply" disabled={loading} onclick={apply}>{$LL.common.apply()}</button>
			<button aria-label={$LL.common.cancel()} onclick={reset}><Icon name="X" size={16} /></button>
		{:else}
			<button
				aria-label={$speech.source()}
				aria-expanded={!collapsed}
				onclick={() => {
					collapsed = !collapsed;
					if (!collapsed) void tick().then(() => center(selectedRange));
				}}
				><span style:transform={collapsed ? '' : 'rotate(180deg)'}
					><Icon name="ChevronDown" size={16} /></span
				></button
			>
		{/if}
	</header>
	{#if !collapsed}
		<div class="line">
			<button
				class="arrow"
				aria-label={$LL.common.back()}
				onclick={() => bandElement?.scrollBy({ left: -240 })}
				><Icon name="ChevronLeft" size={16} /></button
			>
			<div
				class="transcript-band"
				bind:this={bandElement}
				onscroll={reveal}
				role="presentation"
				use:touchWordSelection={{ start, extend, finish, cancel: reset }}
				onwheel={(event) => {
					if (!bandElement || event.ctrlKey || bandElement.scrollWidth <= bandElement.clientWidth)
						return;
					if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
						event.preventDefault();
						bandElement.scrollLeft += event.deltaY;
					}
				}}
			>
				{#each groups as group (group[0].id)}
					<span
						class="portion"
						dir={group[0].kind === 'quran' || /\p{Script=Arabic}/u.test(group[0].text)
							? 'rtl'
							: 'auto'}
					>
						{#each group as word (word.id)}
							{@const i = word.globalIndex}
							{@const chosen =
								!!selectedRange && i >= selectedRange.startIndex && i <= selectedRange.endIndex}
							<button
								class="transcript-word"
								class:chosen
								class:verse={word.kind === 'quran'}
								class:quote={word.kind === 'citation'}
								class:playing={word.clipId !== null && word.clipId === activePlaybackClipId}
								data-word-index={i}
								data-segment-id={word.clipId}
								aria-pressed={chosen}
								onmousedown={(event) => start(i, event)}
								onmouseenter={() => extend(i)}
								onclick={(event) => {
									if (!event.detail) {
										start(i, event);
										finish();
									}
								}}
							>
								{#if i === selectedRange?.startIndex}<span class="handle first"></span>{/if}
								{word.text}
								{#if i === selectedRange?.endIndex}<span class="handle last"></span>{/if}
							</button>
						{/each}</span
					>
				{:else}<span class="p-2 text-sm">{loading ? $LL.common.loading() : $speech.empty()}</span
					>{/each}
			</div>
			<button
				class="arrow"
				aria-label={$LL.common.next()}
				onclick={() => bandElement?.scrollBy({ left: 240 })}
				><Icon name="ChevronRight" size={16} /></button
			>
		</div>
	{/if}
</section>

<style>
	section {
		margin-top: 15px;
		color: var(--text-secondary);
	}
	header,
	.line,
	.transcript-band,
	button {
		display: flex;
		align-items: center;
	}
	header {
		gap: 8px;
		min-height: 44px;
		font-size: 12px;
		flex-wrap: wrap;
	}
	strong {
		font-size: 13px;
		color: var(--text-primary);
	}
	small {
		font-size: 12px;
	}
	button {
		min-height: 32px;
		padding: 0 6px;
	}
	button:hover {
		color: var(--accent-primary);
	}
	.count {
		margin-inline-start: auto;
		color: var(--accent-primary);
	}
	.apply,
	.apply:hover {
		border-radius: 5px;
		background: var(--accent-primary);
		color: var(--bg-primary);
	}
	.line {
		border: 1px solid var(--border-color);
		border-radius: 8px;
		background: var(--bg-secondary);
		padding: 0 5px;
	}
	.transcript-band {
		overflow-x: auto;
		flex: 1;
		min-width: 0;
		padding: 13px 5px;
		user-select: none;
		scrollbar-width: none;
		direction: ltr;
	}
	.portion {
		display: flex;
		flex: none;
		align-items: center;
	}
	.transcript-word {
		position: relative;
		flex: none;
		padding: 0 4px;
		font-size: 15px;
		height: 38px;
		white-space: nowrap;
		color: var(--text-thirdly);
	}
	.chosen,
	.playing {
		background: color-mix(in srgb, var(--accent-primary) 19%, transparent);
		color: var(--text-primary);
	}
	.verse {
		color: var(--speech-green);
		font:
			24px Hafs,
			serif;
	}
	.quote {
		color: var(--speech-gold);
		font-style: italic;
	}
	.handle {
		position: absolute;
		width: 14px;
		height: 100%;
		border-radius: 5px;
		z-index: 1;
		cursor: ew-resize;
	}
	.first {
		inset-inline-start: 0;
		border-inline-start: 2px solid var(--accent-primary);
	}
	.last {
		inset-inline-end: 0;
		border-inline-end: 2px solid var(--accent-primary);
	}
	.handle::before {
		content: '';
		position: absolute;
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--accent-primary);
	}
	.first::before {
		inset-inline-start: -4px;
		top: -3px;
	}
	.last::before {
		inset-inline-end: -4px;
		bottom: -3px;
	}
	@container (min-width:681px) and (max-height:560px) {
		section {
			margin-top: 5px;
		}
		header {
			min-height: 36px;
		}
		.transcript-band {
			padding-block: 9px;
		}
	}
	@container (max-width:680px) {
		section {
			margin-top: 6px;
		}
		header {
			font-size: 11px;
			gap: 3px;
			min-height: 40px;
		}
		strong {
			font-size: 12px;
		}
		small,
		.arrow {
			display: none;
		}
		.transcript-band {
			flex-wrap: wrap;
			max-height: 158px;
			overflow-y: auto;
			padding: 8px 3px;
		}
		.portion {
			display: contents;
		}
		.portion[dir='rtl'] {
			display: flex;
			flex-wrap: wrap;
			max-width: 100%;
		}
		.transcript-word {
			font-size: 13px;
			min-height: 35px;
			height: auto;
			padding: 0 3px;
			max-width: 100%;
			white-space: normal;
			overflow-wrap: anywhere;
		}
		.verse {
			font-size: 21px;
		}
	}
</style>
