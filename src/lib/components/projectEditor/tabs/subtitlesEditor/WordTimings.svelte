<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { SUBTITLE_PLAYBACK_SPEEDS, workspaceWidths } from '$lib/constants/projectEditor';
	import { onDestroy, onMount, untrack, type Snippet } from 'svelte';
	import { get } from 'svelte/store';
	import toast from 'svelte-5-french-toast';
	import Icon from '$lib/components/shared/Icon.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { Quran } from '$lib/classes/quran/Quran';
	import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import { androidBackButton } from '$lib/platform/android/back';
	import LL from '$lib/i18n/i18n-svelte';
	import { wordTimingLabels } from '$lib/i18n/wordTiming';
	import { shortcutLabel } from '$lib/i18n/shortcutKey';
	import { cancelWbwRealign } from '$lib/services/segmentation/auto-realign.svelte';
	import { applyManualWordTimings } from '$lib/services/segmentation/review';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import {
		exitManualWordByWordEdit,
		getActiveManualWordByWordClip,
		getSubtitleClipDurationSeconds
	} from '$lib/services/translations/WbwHelper';
	import RiwayahProvider, { isNonHafsRiwayah } from '$lib/services/quran/RiwayahProvider';
	import { projectReading } from '$lib/services/segmentation/riwayah';
	import { hafsSmartWords } from '$lib/services/quran/hafsSmart';
	import { readingFont, readingWords } from '../../selection/reading';
	import ResizableDivider from '../../ResizableDivider.svelte';
	import CollapsedPanel from '../../CollapsedPanel.svelte';
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import WordTimingActions from './WordTimingActions.svelte';
	import { clock } from './desk';
	import WordTimingWaveform from './WordTimingWaveform.svelte';
	import {
		expandTimings,
		moveWordBoundary,
		recordedTimings,
		stampWordEnd,
		type WordTime
	} from './manualTimings';

	let { list }: { list?: Snippet } = $props();
	const project = globalState.currentProject!;
	const layout = $derived(globalState.settings!.persistentUiState.projectEditorLayout);
	const grid = $derived(workspaceWidths(layout, display.width));
	let hideList = $state(false);
	let hideInspector = $state(false);

	let automatic: ReturnType<typeof WordTimingActions> | undefined = $state();
	const editor = project.projectEditorState.subtitlesEditor;
	const player = project.projectEditorState.videoPreview;
	const timeline = project.projectEditorState.timeline;
	const keys = $derived(globalState.settings?.shortcuts);
	const clip = $derived(getActiveManualWordByWordClip());
	const locked = $derived(project.content.timeline.getSubtitleTrack().isLocked());
	const duration = $derived(clip ? getSubtitleClipDurationSeconds(clip) : 0);
	const relative = $derived(
		clip ? Math.min(duration, Math.max(0, (timeline.cursorPosition - clip.startTime) / 1000)) : 0
	);
	const draftWords = $derived(globalState.shared.wbwEdit.draftWords);
	const reading = $derived(clip instanceof SubtitleClip ? projectReading(project, clip) : null);
	const words = $derived.by(() => {
		const target = clip;
		const source = draftWords.map((w) => w.word);
		if (!(target instanceof SubtitleClip)) return readingWords(source, null);
		const { surah, verse, startWordIndex, endWordIndex } = target;
		// Le brouillon a déjà chargé le verset et la lecture avant l'ouverture.
		const labels =
			Quran.getSurahs()
				.find((s) => s.id === surah)
				?.verses.find((v) => v.id === verse)?.words ?? [];
		const slice = isNonHafsRiwayah(reading)
			? RiwayahProvider.getVerseSlice(reading, surah, verse, startWordIndex, endWordIndex, false)
			: null;
		return readingWords(source, slice, startWordIndex, labels);
	});
	const smart = $derived(clip instanceof SubtitleClip ? hafsSmartWords(reading, clip) : undefined);
	const recorded = $derived(clip?.alignmentMetadata?.words ?? []);
	const measured = $derived(recordedTimings(draftWords, recorded, duration, words));
	const reference = $derived(
		clip instanceof SubtitleClip ? clip.surah + ':' + clip.verse : $LL.editor.subtitles()
	);
	const surahName = $derived(
		clip instanceof SubtitleClip
			? Quran.getSurahsNames().find((entry) => entry.id === (clip as SubtitleClip).surah)
					?.transliteration
			: undefined
	);
	onMount(() => {
		const draft = globalState.shared.wbwEdit;
		draft.requestClose = close;
		if (clip instanceof SubtitleClip) cancelWbwRealign([clip]);
		return () => {
			if (draft.requestClose === close) draft.requestClose = null;
		};
	});
	let times = $state<WordTime[]>(untrack(() => measured));
	let firstStart = $state(untrack(() => times[0]?.start ?? 0));
	// Seul le repère S remplace zéro lors d'une nouvelle saisie avec Entrée.
	let markedStart = $state(0);
	let selected = $state(untrack(() => (times.length === words.length ? 0 : times.length)));
	let stop = $state<number | null>(null);
	let dirty = $state(false);
	let waitingForLast = $state(false);
	let confirming = $state(false);
	const complete = $derived(times.length === words.length && words.length > 0);
	const reviewing = $derived(complete && !waitingForLast);
	const available = $derived(!!clip && duration > 0);
	const canStamp = $derived(
		!locked &&
			relative > (times[selected - 1]?.end ?? markedStart) &&
			(relative < duration || selected === words.length - 1)
	);
	const startKey = $derived(shortcutLabel(keys?.SUBTITLES_EDITOR.MARK_SUBTITLE_START.keys));
	const stampKey = $derived(shortcutLabel(keys?.EDITING.WBW_STAMP.keys));
	const playingWord = $derived(
		player.isPlaying && complete
			? times.findIndex((time) => time.start <= relative && relative < time.end)
			: -1
	);
	const highlighted = $derived(playingWord >= 0 ? playingWord : selected);
	const activeBoundary = $derived(Math.min(selected, words.length - 2, times.length - 1));

	/** Arrête la lecture lorsque le dernier instant autorisé est atteint. */
	$effect(() => {
		if (clip && stop !== null && timeline.cursorPosition >= Math.round(stop)) {
			const end = stop;
			untrack(() => {
				player.pauseAt(end);
				stop = null;
				if (waitingForLast && end >= clip!.endTime && !confirming) save();
			});
		}
	});

	$effect(() => {
		if (!clip) untrack(() => exitManualWordByWordEdit());
	});

	onDestroy(() => {
		if (globalState.currentProject === project) {
			player.pauseAt(timeline.cursorPosition);
			if (globalState.shared.wbwEdit.active) exitManualWordByWordEdit();
		}
	});

	/** @param {number} seconds Position relative au sous-titre. @returns {void} Déplacement en pause. */
	function seek(seconds: number): void {
		if (!clip) return;
		stop = null;
		player.pauseAt(clip.startTime + 1000 * Math.min(duration, Math.max(0, seconds)));
	}

	/** @param {number} from Début relatif. @param {number} to Fin relative. @returns {void} Lecture du passage. */
	function listen(from: number, to: number): void {
		if (!clip || to <= from) return;
		player.pauseAt(clip.startTime + 1000 * from);
		stop = clip.startTime + 1000 * to;
		player.playRange(clip.startTime + 1000 * from, stop);
	}

	/** Bascule la lecture du sous-titre sans lire au-delà de ses bornes. @returns {void} */
	function playPause(): void {
		if (player.isPlaying) seek(relative);
		else
			listen(
				relative >= duration ? (complete ? 0 : (times.at(-1)?.end ?? firstStart)) : relative,
				duration
			);
	}

	/**
	 * Sélectionne un mot déjà accessible dans le brouillon.
	 * @param {number} index Position du mot.
	 * @param {boolean} [jump] Place également le curseur au début du mot.
	 * @returns {void}
	 */
	function choose(index: number, jump = true): void {
		if (index < 0 || index >= words.length || index > times.length) return;
		waitingForLast = false;
		selected = index;
		if (jump) seek(times[index]?.start ?? times.at(-1)?.end ?? firstStart);
	}

	/** Fait écouter uniquement le mot sélectionné s'il est calé. @returns {void} */
	function listenWord(): void {
		const word = times[selected];
		if (word) listen(word.start, word.end);
	}

	/** Recharge les timings après un recalage demandé depuis l'en-tête. @returns {void} */
	function reload(): void {
		times = measured;
		firstStart = times[0]?.start ?? 0;
		markedStart = 0;
		waitingForLast = false;
		selected = complete ? 0 : times.length;
		dirty = false;
		seek(0);
	}

	/** Enregistre tout le brouillon dans l'historique du projet. @returns {void} */
	function save(): void {
		if (!complete || !clip || locked) return;
		if (dirty || !clip.alignmentMetadata?.words.length) {
			if (
				!applyManualWordTimings(project, clip, expandTimings(draftWords, words, times, recorded))
			) {
				toast.error(get(LL).editor.failedToComputeWbwTimestamps());
				return;
			}
			globalState.updateVideoPreviewUI();
		}
		leave();
	}

	/** Place le début du premier mot sans modifier la plage du sous-titre. @returns {void} */
	function markStart(): void {
		if (
			locked ||
			selected !== 0 ||
			(times.length && !complete) ||
			relative >= (times[0]?.end ?? duration)
		)
			return;
		firstStart = relative;
		markedStart = relative;
		if (times.length) times[0].start = firstStart;
		dirty = true;
	}

	/** Marque le mot sélectionné et valide le brouillon à la dernière pression. @returns {void} */
	function stamp(): void {
		if (!canStamp) return;
		// Une nouvelle passe reprend au mot choisi sans modifier les timings enregistrés avant la fin.
		const next = stampWordEnd(
			times.slice(0, selected),
			words.length,
			relative,
			duration,
			markedStart
		);
		if (!next) return;
		firstStart = next[0].start;
		times = next;
		dirty = true;
		// La dernière borne proposée reste modifiable pendant la lecture du dernier mot.
		waitingForLast = selected === words.length - 2;
		if (selected === words.length - 1) save();
		else selected++;
	}

	/** Retire le dernier repère du brouillon. @returns {void} */
	function undo(): void {
		if (locked || (!firstStart && (!times.length || words.length < 2))) return;
		if (!times.length || words.length < 2) {
			firstStart = 0;
			markedStart = 0;
			if (times.length) times[0].start = 0;
		} else times = times.slice(0, complete ? -2 : -1);
		dirty = true;
		choose(Math.min(times.length, words.length - 1));
	}

	/** Recommence le calage à partir de la première syllabe du sous-titre. @returns {void} */
	function restart(): void {
		if (locked) return;
		times = [];
		firstStart = 0;
		markedStart = 0;
		dirty = true;
		choose(0);
	}

	/** @param {number} index Mot dont on déplace la fin, ou -1 pour le début du premier mot. @param {number} seconds Position relative. @returns {void} */
	function adjust(index: number, seconds: number): void {
		if (locked || index < -1 || index >= times.length || !Number.isFinite(seconds)) return;
		if (index === -1) {
			const end = times[0]?.end ?? duration;
			firstStart = Math.max(0, Math.min(seconds, end - Math.min(0.01, end / 3)));
			if (times.length) times[0].start = firstStart;
		} else if (index === words.length - 1) {
			const start = times[index].start;
			const gap = Math.min(0.01, (duration - start) / 3);
			times[index].end = Math.min(duration, Math.max(seconds, start + gap));
		} else times = moveWordBoundary(times, index, seconds, duration);
		dirty = true;
	}

	/** @returns {() => void} Restaure le brouillon tel qu'il était avant le déplacement d'une borne. */
	function snapshotDraft(): () => void {
		const snapshot = { times: $state.snapshot(times), firstStart, selected, dirty, waitingForLast };
		/** Rétablit les bornes, la sélection et l'état de modification. @returns {void} */
		return () => {
			times = snapshot.times;
			firstStart = snapshot.firstStart;
			selected = snapshot.selected;
			dirty = snapshot.dirty;
			waitingForLast = snapshot.waitingForLast;
		};
	}

	/** Réinitialise la sélection normale sur la plage du sous-titre. @returns {void} */
	function leave(): void {
		if (clip instanceof SubtitleClip) {
			editor.startWordIndex = clip.startWordIndex;
			editor.endWordIndex = clip.endWordIndex;
		}
		exitManualWordByWordEdit();
	}

	/** Demande confirmation avant de quitter avec un brouillon non enregistré. @returns {Promise<boolean>} Autorisation de poursuivre la navigation. */
	async function close(): Promise<boolean> {
		if (confirming) return false;
		confirming = true;
		try {
			if (dirty && !(await ModalManager.confirmModal(get(wordTimingLabels).discard(), true)))
				return false;
			if (
				globalState.currentProject !== project ||
				globalState.shared.wbwEdit.requestClose !== close
			)
				return false;
			leave();
			return true;
		} finally {
			confirming = false;
		}
	}

	$effect(() => {
		if (!keys || !desktopShortcuts) return;
		const subtitles = keys.SUBTITLES_EDITOR;
		const editing = keys.EDITING;
		const scope = { overlay: true, priority: 45 };
		const normalKeys = keys.VIDEO_PREVIEW;
		const movement =
			project.kind === 'speech'
				? {
						next: editing.TRANSCRIPT_FORWARD,
						previous: editing.TRANSCRIPT_BACKWARD
					}
				: {
						next: subtitles.SELECT_NEXT_WORD,
						previous: subtitles.SELECT_PREVIOUS_WORD
					};
		return ShortcutService.registerShortcuts([
			{
				...scope,
				key: movement.next,
				repeat: true,
				onKeyDown: () => (project.kind === 'speech' ? seek(relative + 2) : choose(selected + 1))
			},
			{
				...scope,
				key: movement.previous,
				repeat: true,
				onKeyDown: () => (project.kind === 'speech' ? seek(relative - 2) : choose(selected - 1))
			},
			{
				...scope,
				key: editing.TRANSCRIPT_PLAY_PAUSE,
				enabled: () => project.kind === 'speech',
				allowOnButton: true,
				onKeyDown: playPause
			},
			{ ...scope, key: normalKeys.GO_TO_START, onKeyDown: () => seek(0) },
			{
				...scope,
				key: normalKeys.MOVE_BACKWARD,
				repeat: true,
				onKeyDown: () => seek(relative - 2)
			},
			{ ...scope, key: normalKeys.MOVE_FORWARD, repeat: true, onKeyDown: () => seek(relative + 2) },
			{
				...scope,
				key: keys.TIMELINE.FRAME_BACKWARD,
				repeat: true,
				onKeyDown: () => seek(relative - 1 / globalState.getExportState.fps)
			},
			{
				...scope,
				key: keys.TIMELINE.FRAME_FORWARD,
				repeat: true,
				onKeyDown: () => seek(relative + 1 / globalState.getExportState.fps)
			},
			{
				key: subtitles.MARK_SUBTITLE_START,
				...scope,
				allowOnButton: true,
				onKeyDown: markStart
			},
			{
				key: editing.WBW_STAMP,
				...scope,
				allowOnButton: true,
				onKeyDown: stamp
			},
			{
				key: editing.WBW_PREVIOUS,
				...scope,
				onKeyDown: () => choose(selected - 1)
			},
			{ key: editing.WBW_NEXT, ...scope, onKeyDown: () => choose(selected + 1) },
			{
				key: editing.EXIT_SUBTITLE_EDITING,
				...scope,
				onKeyDown: () => void close()
			},
			{
				key: keys.VIDEO_PREVIEW.PLAY_PAUSE,
				...scope,
				allowOnButton: true,
				onKeyDown: playPause
			},
			{
				key: subtitles.REFETCH_WBW_TIMESTAMPS,
				...scope,
				onKeyDown: () => void automatic?.compute()
			},
			{ key: subtitles.REMOVE_LAST_SUBTITLE, ...scope, onKeyDown: undo },
			{
				key: subtitles.SET_LAST_SUBTITLE_START,
				...scope,
				onKeyDown: () => adjust(selected - 1, relative)
			},
			{
				key: subtitles.SET_LAST_SUBTITLE_END,
				...scope,
				onKeyDown: () => adjust(selected, relative)
			}
		]);
	});
</script>

{#snippet back(label: string, icon = 'ChevronLeft')}
	<button class="chip" type="button" title={label} aria-label={label} onclick={close}>
		<Icon name={icon} />{#if !display.compact && icon === 'ChevronLeft'}{label}{/if}
	</button>
{/snippet}

{#snippet controls()}
	<div class="commands">
		<div class="transport">
			<button
				class="chip quiet"
				type="button"
				title={$wordTimingLabels.restart()}
				onclick={() => seek(0)}><Icon name="RotateCcw" /></button
			>
			<button
				class="play"
				type="button"
				disabled={!available}
				onclick={playPause}
				aria-label={$LL.settings.shortcutAction.PLAY_PAUSE()}
			>
				<Icon name={player.isPlaying ? 'Pause' : 'Play'} size={19} />
			</button>
			<Select
				label={$LL.editor.wbwPlaybackSpeed()}
				value={globalState.settings!.persistentUiState.wbwPlaybackSpeed}
				onChange={(value) => {
					globalState.settings!.persistentUiState.wbwPlaybackSpeed = value;
					void Settings.save();
				}}
				options={SUBTITLE_PLAYBACK_SPEEDS.wbw.map((value) => ({ value, label: value + '×' }))}
			/>
			<span class="time" dir="ltr"
				>{relative.toFixed(2)} <small>/ {duration.toFixed(2)} s</small></span
			>
		</div>
		<div class="timing-buttons">
			{#if !reviewing}
				<button class="primary" type="button" disabled={!canStamp} onclick={stamp}>
					<Icon name="AudioLines" />
					{$wordTimingLabels.mark()}
					{#if !display.compact && stampKey}<kbd>{stampKey}</kbd>{/if}
				</button>
			{/if}
			{#if display.compact || reviewing}
				<button class="primary" type="button" disabled={locked || !complete} onclick={save}>
					<Icon name="Check" />{$wordTimingLabels.save()}
				</button>
			{/if}
		</div>
		<div class="actions">
			<button
				class="chip quiet"
				type="button"
				disabled={locked || (!firstStart && (!times.length || words.length < 2))}
				onclick={undo}
			>
				<Icon name="Undo2" size={14} />{$wordTimingLabels.undo()}
			</button>
			<button class="chip quiet" type="button" disabled={locked} onclick={restart}>
				<Icon name="RotateCcw" size={14} />{$wordTimingLabels.restart()}
			</button>
		</div>
	</div>
{/snippet}

{#if clip}
	<section
		class="layout"
		class:compact={display.compact}
		use:androidBackButton={() => void close()}
		data-shortcut-overlay
	>
		<div class="workspace">
			{#if !display.compact && list && hideList}
				<CollapsedPanel
					icon="subtitles"
					label={$LL.editor.subtitles()}
					onclick={() => (hideList = false)}
				/>
			{:else if !display.compact && list}
				<aside class="list" style:width={grid.left + 'px'}>
					{@render list()}
				</aside>
				<ResizableDivider
					orientation="vertical"
					onMinimize={() => (hideList = true)}
					bind:value={() => grid.left, (value) => grid.setLeft(value)}
					min={220}
					max={grid.leftMax}
				/>
			{/if}
			<div class="center">
				<div class="bar">
					{#if display.compact}{@render back($LL.common.back())}{:else}<Icon
							name="AudioLines"
						/>{/if}
					<b>{display.compact ? $wordTimingLabels.timeline() : $LL.editor.wordByWordEdit()}</b>
					{#if !display.compact}<small class="ref"
							>{surahName ? surahName + ' ' : ''}{reference}</small
						>{/if}
					<span class="fill"></span>
					{#if display.compact}
						<WordTimingActions
							bind:this={automatic}
							{clip}
							compact
							disabled={dirty || locked}
							onApplied={reload}
						/>
					{:else}
						{@render back($LL.editor.subtitles())}
					{/if}
				</div>

				<div class="center-scroll">
					<div class="stage">
						<p class="progress">
							<span>{reference}</span>
							<b
								>{$wordTimingLabels.wordProgress({
									index: highlighted + 1,
									total: words.length
								})}</b
							>
						</p>
						<div class="words" dir={clip instanceof SubtitleClip ? 'rtl' : 'auto'}>
							{#each words as word, index (index)}
								<button
									type="button"
									class="word"
									class:current={index === selected}
									aria-pressed={index === selected}
									aria-current={index === playingWord ? 'time' : undefined}
									disabled={index > times.length}
									onclick={() => {
										choose(index);
										if (display.compact && times[index]) listenWord();
									}}
								>
									<span
										dir="auto"
										style:font-family={clip instanceof SubtitleClip
											? readingFont(reading)
											: undefined}>{smart?.[index] ?? word.word}</span
									>
									{#if word.translation && editor.showWordTranslation}<small dir="auto"
											>{word.translation}</small
										>{/if}
									{#if word.transliteration && editor.showWordTransliteration}<small dir="auto"
											><i>{word.transliteration}</i></small
										>{/if}
								</button>
							{/each}
						</div>
						<p class="hint">
							{reviewing
								? $wordTimingLabels.review()
								: display.compact || !stampKey
									? $wordTimingLabels.tapInstruction()
									: $wordTimingLabels.instruction({ key: stampKey })}
							{#if !display.compact && startKey && selected === 0 && (!times.length || complete)}
								{$wordTimingLabels.startHint({ key: startKey })}{/if}
						</p>
					</div>
				</div>

				{#if display.compact}
					{@render controls()}
				{:else}
					<div class="word-tools">
						<button
							class="chip quiet"
							aria-label={$LL.common.back()}
							onclick={() => choose(selected - 1)}
							disabled={selected <= 0}><Icon name="ChevronLeft" size={14} /></button
						>
						<button class="chip quiet" onclick={listenWord} disabled={!times[selected]}
							><Icon name="Volume2" size={14} />{$wordTimingLabels.playWord()}</button
						>
						<button
							class="chip quiet"
							aria-label={$LL.common.next()}
							onclick={() => choose(selected + 1)}
							disabled={selected >= Math.min(words.length - 1, times.length)}
							><Icon name="ChevronRight" size={14} /></button
						>
						<span class="rule"></span>
						{#each [-0.05, 0.05] as delta (delta)}
							<button
								class="chip quiet"
								disabled={activeBoundary < 0 || locked}
								onclick={() => adjust(activeBoundary, times[activeBoundary].end + delta)}
								>{delta < 0 ? '−' : '+'} 50 ms</button
							>
						{/each}
					</div>
					<div class="range" dir="ltr">
						<span>{clock(clip.startTime)} – {clock(clip.endTime)}</span>
						<div class="range-keys">
							{#if shortcutLabel(keys?.VIDEO_PREVIEW.PLAY_PAUSE.keys)}
								<kbd>{shortcutLabel(keys?.VIDEO_PREVIEW.PLAY_PAUSE.keys)}</kbd>
								<span>{$LL.settings.shortcutAction.PLAY_PAUSE()}</span>
							{/if}
							{#if shortcutLabel(keys?.EDITING.WBW_PREVIOUS.keys)}
								<kbd>{shortcutLabel(keys?.EDITING.WBW_PREVIOUS.keys)}</kbd>
							{/if}
							{#if shortcutLabel(keys?.EDITING.WBW_NEXT.keys)}
								<kbd>{shortcutLabel(keys?.EDITING.WBW_NEXT.keys)}</kbd>
								<span>{$LL.settings.shortcutAction.SELECT_NEXT_WORD()}</span>
							{/if}
						</div>
					</div>
				{/if}
			</div>

			{#if !display.compact && hideInspector}
				<CollapsedPanel
					right
					icon="tune"
					label={$wordTimingLabels.timeline()}
					onclick={() => (hideInspector = false)}
				/>
			{:else if !display.compact}
				<ResizableDivider
					orientation="vertical"
					onMinimize={() => (hideInspector = true)}
					reverse
					bind:value={() => grid.right, (value) => grid.setRight(value)}
					min={250}
					max={grid.rightMax}
				/>
				<aside class="inspector" style:width={grid.right + 'px'}>
					<div class="bar">
						<b>{$wordTimingLabels.timeline()}</b><span class="fill"></span><small>{reference}</small
						>
						{@render back($LL.common.close(), 'X')}
					</div>
					<div class="bar source">
						<b>{$wordTimingLabels.manual()}</b><span class="fill"></span>
						<WordTimingActions
							bind:this={automatic}
							{clip}
							compact
							disabled={dirty || locked}
							onApplied={reload}
						/>
					</div>
					<div class="word-list">
						{#each words as word, index (index)}
							<button
								type="button"
								class:current={index === selected}
								aria-pressed={index === selected}
								aria-current={index === playingWord ? 'time' : undefined}
								disabled={index > times.length}
								onclick={() => choose(index)}
							>
								<span class="number">{index + 1}</span>
								<span
									dir="auto"
									style:font-family={clip instanceof SubtitleClip
										? readingFont(reading)
										: undefined}>{smart?.[index] ?? word.word}</span
								>
								<small dir="ltr"
									>{times[index]?.start.toFixed(2) ??
										(index === times.length ? (times.at(-1)?.end ?? firstStart).toFixed(2) : '—')} –
									{times[index]?.end.toFixed(2) ?? '—'}</small
								>
							</button>
						{/each}
					</div>
					{@render controls()}
				</aside>
			{/if}
		</div>

		<WordTimingWaveform
			{project}
			start={clip.startTime / 1000}
			{duration}
			current={relative}
			words={smart ?? words.map((word) => word.word)}
			wordFont={clip instanceof SubtitleClip ? readingFont(reading) : undefined}
			{times}
			{firstStart}
			selected={highlighted}
			{reference}
			{seek}
			{adjust}
			{snapshotDraft}
			select={(i) => choose(i, false)}
			{undo}
		/>
		<div class="audio-preview" aria-hidden="true"><VideoPreview /></div>
	</section>
{/if}

<style>
	.layout {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		overflow: hidden;
		background: var(--bg-primary);
	}
	.workspace {
		display: flex;
		min-height: 0;
		flex: 1;
	}
	.list,
	.inspector {
		display: flex;
		flex-direction: column;
		flex: none;
		min-width: 190px;
		max-width: 32%;
		min-height: 0;
		background: var(--bg-secondary);
	}
	.list {
		border-inline-end: 1px solid var(--border-color);
	}
	.inspector {
		border-inline-start: 1px solid var(--border-color);
	}
	.center {
		container-type: inline-size;
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		background: radial-gradient(ellipse at 42% 15%, var(--bg-secondary), var(--bg-primary));
	}
	.bar {
		display: flex;
		gap: 9px;
		align-items: center;
		flex: none;
		min-height: 48px;
		padding: 6px 12px;
		border-bottom: 1px solid var(--border-color);
		background: var(--bg-titlebar);
	}
	.bar .ref {
		padding-inline-start: 8px;
		border-inline-start: 1px solid var(--border-color);
	}
	.bar small,
	small,
	.hint {
		color: var(--text-secondary);
	}
	.fill {
		flex: 1;
	}
	.chip,
	.play,
	.primary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		cursor: pointer;
	}
	.chip {
		min-height: 29px;
		padding-inline: 9px;
		border-radius: 6px;
		background: var(--bg-accent);
	}
	.chip.quiet {
		background: transparent;
		color: var(--text-secondary);
	}
	.chip:is(:hover, :focus-visible):not(:disabled) {
		background: var(--active-surface);
		color: var(--text-primary);
	}
	button:disabled {
		cursor: default;
		opacity: 0.5;
	}
	.center-scroll {
		flex: 1;
		min-height: 0;
		overflow: auto;
		display: flex;
	}
	.stage {
		width: min(100%, 56rem);
		margin: auto;
		padding: 18px 12px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 15px;
	}
	.progress {
		margin: 0;
		color: var(--text-secondary);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		font-size: 11px;
		font-weight: 700;
		display: flex;
		align-items: center;
		gap: 10px;
		white-space: nowrap;
	}
	.progress::before,
	.progress::after {
		content: '';
		width: clamp(8px, 2vw, 30px);
		border-bottom: 1px solid var(--border-color);
	}
	.progress b {
		color: var(--accent-primary);
	}
	.words {
		display: flex;
		align-items: stretch;
		justify-content: center;
		flex-wrap: wrap;
		gap: 7px;
	}
	.word {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 7px;
		cursor: pointer;
		padding: 10px 11px;
		border: 1px solid transparent;
		border-radius: 8px;
		max-width: 12rem;
	}
	.word:disabled {
		opacity: 1;
	}
	.word > span {
		font-size: clamp(26px, 3vw, 48px);
		line-height: 1.55;
	}
	.word small {
		text-align: center;
		font-size: 12px;
	}
	.word:hover:enabled:not(.current) {
		background: var(--bg-accent);
	}
	.word[aria-current='time'],
	.word-list [aria-current='time'] .number {
		box-shadow: inset 0 -3px var(--accent-primary);
	}
	.current {
		background: var(--active-surface);
	}
	.word.current {
		border-color: var(--accent-primary);
	}
	.word-tools {
		display: flex;
		align-items: center;
		justify-content: center;
		align-self: center;
		padding: 3px;
		margin: 4px 0 12px;
		border-radius: 8px;
		background: var(--bg-titlebar);
	}
	.rule {
		height: 18px;
		border-inline-start: 1px solid var(--border-color);
		margin-inline: 3px;
	}
	.hint {
		text-align: center;
		font-size: 12px;
	}
	.range {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		white-space: nowrap;
		font: 12px var(--font-mono);
		background: var(--bg-titlebar);
		border-top: 1px solid var(--border-color);
		padding: 12px;
	}
	.range-keys {
		display: flex;
		align-items: center;
		gap: 6px;
		font-family: var(--font-ui);
		color: var(--text-secondary);
	}
	.range-keys kbd {
		background: var(--bg-accent);
		padding-inline: 5px;
	}
	@container (width < 560px) {
		.range-keys span {
			display: none;
		}
	}
	.word-list {
		min-height: 0;
		flex: 1;
		overflow: auto;
	}
	.word-list button {
		width: 100%;
		min-height: 44px;
		padding: 5px 13px;
		display: flex;
		align-items: center;
		text-align: start;
		gap: 10px;
		border-bottom: 1px solid var(--border-color);
		border-inline-start: 2px solid transparent;
	}
	.word-list button.current {
		border-inline-start-color: var(--accent-primary);
	}
	.word-list .number {
		display: grid;
		place-items: center;
		min-width: 21px;
		height: 21px;
		font-size: 11px;
		border-radius: 12px;
		background: var(--bg-accent);
	}
	.word-list .current .number {
		background: var(--accent-primary);
		color: var(--text-on-accent);
	}
	.word-list small {
		font: 11px var(--font-mono);
		margin-inline-start: auto;
	}
	.word-list button > span:nth-child(2) {
		font-size: 22px;
	}
	.commands {
		padding: 9px 13px 10px;
		border-top: 1px solid var(--border-color);
		background: var(--bg-titlebar);
		display: grid;
		gap: 8px;
	}
	.transport,
	.actions {
		display: flex;
		align-items: center;
		gap: 7px;
	}
	.actions {
		justify-content: space-between;
	}
	.play {
		width: 36px;
		height: 36px;
		border-radius: 50%;
		background: var(--accent-primary);
		color: var(--text-on-accent);
	}
	.time {
		margin-inline-start: auto;
		font: 12px var(--font-mono);
		white-space: nowrap;
	}

	.timing-buttons {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		gap: 8px;
	}
	.primary {
		min-height: 40px;
		padding-inline: 8px;
		border-radius: 6px;
		font-weight: 700;
		background: var(--accent-primary);
		color: var(--text-on-accent);
	}
	kbd {
		font-size: 10px;
		border-radius: 3px;
		background: rgb(255 255 255 / 28%);
		padding: 0 4px;
	}
	.audio-preview {
		position: absolute;
		inset-inline-start: 0;
		top: 0;
		width: 80px;
		height: 120px;
		visibility: hidden;
		pointer-events: none;
	}
	.audio-preview :global(#video-preview-section) {
		height: 100% !important;
	}
	.compact .bar {
		min-height: 47px;
	}
	.compact .bar .chip {
		min-width: 34px;
		min-height: 36px;
		padding: 0;
		background: transparent;
	}
	.compact .words {
		gap: 3px;
	}
	.compact .word {
		padding: 6px;
		gap: 3px;
		max-width: 7rem;
	}
	.compact .word > span {
		font-size: clamp(23px, 7vw, 34px);
	}
	.compact .word small,
	.compact .hint {
		font-size: 11px;
	}
	.compact .primary {
		min-height: 46px;
	}
	.compact .transport .chip {
		min-height: 36px;
	}
</style>
