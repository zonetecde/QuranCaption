<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import { translationLock } from '$lib/editor/translations/translationEdits';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { tick } from 'svelte';
	import toast from 'svelte-5-french-toast';
	import RiwayahProvider, {
		isRiwayah,
		isNonHafsRiwayah,
		RIWAYAH_OPTIONS
	} from '$lib/services/quran/RiwayahProvider';
	import { projectTask } from '$lib/services/providers/projectTask';
	import { applyLoadedRiwayah, projectReading } from '$lib/services/segmentation/riwayah';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { getVerseWordCount } from '$lib/core/quran';
	import {
		SubtitleClip,
		PredefinedSubtitleClip,
		type PredefinedSubtitleType,
		type ReviewIssueCategory,
		canonicalizePredefinedSubtitleType,
		getPredefinedArabicText,
		isClipPendingVerification
	} from '$lib/classes/timeline/clips/Clip.svelte';
	import {
		applySubtitlePreset,
		finishSubtitleEdit,
		markSubtitleStart,
		subtitleOverwriteCount,
		setSubtitleBoundary,
		splitSubtitle
	} from '$lib/services/subtitles/SubtitleActions';
	import StyleInfo from '../styleEditor/StyleInfo.svelte';
	import { actionDescription, shortcutTitle, shortcutLabel } from '$lib/i18n/shortcutKey';
	import LL from '$lib/i18n/i18n-svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
	import { desk, clock, newSubtitle, hasNativeTiming } from './desk';
	import { insertNativeTimings } from '$lib/editor/subtitles/nativeSegmentation';
	import WordsSelector from '../../selection/WordsSelector.svelte';
	import VersePicker from '../../selection/VersePicker.svelte';
	import SubtitlePresetPicker, { presets } from '../../selection/SubtitlePresetPicker.svelte';
	import GuidedReview from './GuidedReview.svelte';
	import Transport from './SubtitleTransport.svelte';
	import { startReview } from './guidedReview';

	let {
		compact = false,
		reviewCount = 0,
		onPanel,
		onGuide,
		segment,
		preview = $bindable(false),
		welcome = false,
		showPlaybackControls = true
	}: {
		compact?: boolean;
		reviewCount?: number;
		onPanel?: (tools: boolean) => void;
		onGuide?: () => void;
		segment?: () => void;
		preview?: boolean;
		welcome?: boolean;
		showPlaybackControls?: boolean;
	} = $props();
	let review: ReturnType<typeof GuidedReview>;
	let words = $state<ReturnType<typeof WordsSelector>>();
	let menu = $state<'words' | 'display' | 'presets' | 'basmala'>();
	const showingPresets = $derived(menu === 'presets' || menu === 'basmala');
	$effect(() => {
		const panel = globalState.uiState.searchPanel;
		if (panel === 'words' || panel === 'display') menu = panel;
		else if (panel) menu = undefined;
	});
	const project = $derived(globalState.currentProject!);
	const editor = $derived(globalState.getSubtitlesEditorState);
	const reading = $derived(projectReading(project) ?? 'Hafs');
	let loadingReading = $state(false);

	/** Prépare la lecture avant de modifier le style global du projet.
	 * @param {string} value Lecture choisie.
	 * @returns {Promise<void>} Fin de la sélection ou restauration en cas d'échec.
	 */
	async function changeReading(value: string): Promise<void> {
		if (!isRiwayah(value) || value === reading) return;
		const target = project;
		const valid = projectTask(target);
		loadingReading = true;
		try {
			if (isNonHafsRiwayah(reading)) await RiwayahProvider.prefetch(reading);
			if (isNonHafsRiwayah(value)) await RiwayahProvider.prefetch(value);
			if (valid()) applyLoadedRiwayah(target, value);
		} catch (error) {
			console.error(error);
			if (valid()) toast.error($LL.settings.resources.failure());
		} finally {
			loadingReading = false;
		}
	}

	const track = $derived(globalState.getRecitationTrack);
	const edit = $derived(editor.editSubtitle);
	const originalPhrase = $derived(
		edit instanceof PredefinedSubtitleClip
			? canonicalizePredefinedSubtitleType(edit.predefinedSubtitleType)
			: null
	);
	// Le choix reste local et se réinitialise même entre deux clips de même type.
	let phrase = $derived<PredefinedSubtitleType | null>(edit && originalPhrase);
	const phraseOptions = $derived([
		...(originalPhrase === 'Other'
			? [{ value: 'Other' as const, label: $LL.editor.customText() }]
			: []),
		...presets.map(({ label, action }) => ({ value: label, label: $desk.phraseNames[action]() }))
	]);
	const phrasePreview = $derived(
		phrase
			? {
					text: phrase === originalPhrase && edit ? edit.text : getPredefinedArabicText(phrase),
					name: phraseOptions.find((option) => option.value === phrase)!.label
				}
			: undefined
	);
	const cursor = $derived(globalState.getTimelineState.cursorPosition);
	const guided = $derived(globalState.shared.guidedReviewId !== null);
	const amount = $derived(getVerseWordCount(editor.selectedSurah, editor.selectedVerse));
	const labels = $derived($LL.settings.shortcutAction);
	const keys = $derived(globalState.settings!.shortcuts.SUBTITLES_EDITOR);
	const ui = $derived(globalState.settings!.persistentUiState);
	const wordScale = $derived(ui.subtitleWordScale ?? 100);
	/** @param {number} delta Variation en points de pourcentage. @returns {void} Enregistre la taille du sélecteur. */
	function scaleWords(delta: number): void {
		ui.subtitleWordScale = Math.max(70, Math.min(160, wordScale + delta));
		void Settings.save();
	}
	const changed = $derived(
		phrase
			? phrase !== originalPhrase
			: !(edit instanceof SubtitleClip) ||
					edit.surah !== editor.selectedSurah ||
					edit.verse !== editor.selectedVerse ||
					edit.startWordIndex !== editor.startWordIndex ||
					edit.endWordIndex !== editor.endWordIndex
	);
	const flagged = $derived(isClipPendingVerification(edit));
	const overwritten = $derived(edit ? 0 : subtitleOverwriteCount());
	const start = $derived(editor.markedSubtitleStart ?? track.getDefaultSubtitleStart(cursor));
	const addKey = $derived(shortcutLabel(keys.ADD_SUBTITLE.keys));
	const canAdd = $derived(
		!track.isLocked() &&
			(edit
				? changed || flagged || editor.pendingSplitEditNextId != null
				: track.getSubtitleInsertionStart(cursor, start) !== null)
	);
	/** Prépare le remplacement sans modifier la piste avant confirmation.
	 * @param {PredefinedSubtitleType | null} value Formule ou sélection du Coran.
	 * @returns {void}
	 */
	function choosePhrase(value: PredefinedSubtitleType | null): void {
		phrase = value;
	}
	/** Applique le contenu affiché et, en révision guidée, le motif confirmé.
	 * @param {ReviewIssueCategory} [issue] Motif sélectionné.
	 * @returns {Promise<void>} Fin de l’édition.
	 */
	async function save(issue?: ReviewIssueCategory): Promise<void> {
		if (!phrase) return words?.addSubtitle(issue);
		if (!(edit instanceof SubtitleClip || edit instanceof PredefinedSubtitleClip)) return;
		if (changed && phrase !== 'Other') applySubtitlePreset(edit, phrase);
		else finishSubtitleEdit(edit.id);
	}
	/** Valide la sélection ou le point de vérification actif. @returns {Promise<void>} Fin de l'édition. */
	export async function addSubtitle(): Promise<void> {
		if (welcome) editor.workflowChosen = true;
		if (track.isLocked()) return;
		if (flagged && !guided && !changed && edit) {
			startReview(edit.startTime - 1);
			await tick();
			if (editor.editSubtitle !== edit) return;
		}
		await review.confirm();
		menu = undefined;
	}
	/** @returns {void} Restaure les mots du passage sans toucher au document. */
	function reset(): void {
		phrase = originalPhrase;
		if (!(edit instanceof SubtitleClip)) return;
		editor.selectedSurah = edit.surah;
		editor.selectedVerse = edit.verse;
		editor.startWordIndex = edit.startWordIndex;
		editor.endWordIndex = edit.endWordIndex;
	}
	/** @returns {void} Ferme le menu actif. */
	function close(): void {
		menu = undefined;
	}
</script>

{#snippet actionRow(
	label: string,
	help: string,
	run: () => void,
	shortcut?: string[],
	className = '',
	disabled = false
)}
	<div class="action-row">
		<button class={className} {disabled} onclick={run}>
			{label}
			{#if className === 'phrases'}
				<Icon name={compact ? 'ChevronDown' : 'ChevronRight'} />
			{:else if shortcut}
				<small aria-hidden="true">{shortcutLabel(shortcut)}</small>
			{/if}
		</button>
		{#if !compact}<StyleInfo description={help} />{/if}
	</div>
{/snippet}

<section class="subtitles-workspace" class:compact>
	{#if welcome && !(compact && preview)}
		<div class="welcome">
			<h2>{$desk.choose()}</h2>
			<button class="tint" onclick={segment}
				><Icon name="WandSparkles" size={22} /><span
					>{$LL.editor.aiAssistedSegmentation()}<small>{$desk.aiHint()}</small></span
				></button
			>
			<button onclick={() => (editor.workflowChosen = true)}
				><Icon name="BookOpen" size={22} /><span
					>{$desk.manual()}<small>{$desk.manualHint()}</small></span
				></button
			>
			{#if hasNativeTiming()}<button onclick={() => insertNativeTimings(project)}
					><Icon name="AudioLines" />{$LL.editor.loadSubtitlesNativeTiming()}</button
				>{/if}
		</div>
	{:else if preview && compact}
		<header>
			<button onclick={() => (preview = false)}
				><span class="material-icons rtl-mirror">chevron_left</span
				>{$LL.editor.videoPreview()}</button
			>
			{#if !welcome}
				<button class="ms-auto" onclick={() => (preview = false)}
					><Icon name="BookOpen" />{$LL.editor.words()}</button
				>
			{/if}
		</header>
		<div class="grow"></div>
	{:else}
		<header>
			{#if phrase}
				<Select
					class="phrase-picker"
					label={$desk.preset()}
					options={phraseOptions}
					value={phrase}
					onChange={choosePhrase}
				/>
				<button class="chip" onclick={() => choosePhrase(null)}
					><Icon name="BookOpen" />{$LL.editor.touchTimeline.quran()}</button
				>
				<button aria-label={$LL.common.actions()} onclick={() => (menu = 'words')}
					><Icon name="Ellipsis" /></button
				>
			{:else}
				<div class="picker">
					<VersePicker
						compact
						previous={() => void words?.goPreviousVerse()}
						next={() => words?.goNextVerse()}
					/>
				</div>
				<Select
					label={$LL.editor.styleName.riwayah()}
					disabled={loadingReading}
					class="reading"
					value={reading}
					onChange={changeReading}
					options={RIWAYAH_OPTIONS.map((value) => ({ value, label: value }))}
				/>
			{/if}
			<button
				class="ms-auto"
				aria-label={$LL.editor.displayOptions()}
				onclick={() => (menu = 'display')}
				><Icon name="Eye" />{#if !compact}{$desk.display()}{/if}</button
			>
			<button class="tint" onclick={segment} aria-label={$LL.editor.autoSegment()}
				><Icon name="WandSparkles" /><span class="auto-label"
					>{compact ? $desk.auto() : $LL.editor.autoSegment()}</span
				></button
			>
		</header>
	{/if}
	<div
		class="selection"
		class:showing-phrase={!!phrase}
		class:invisible-area={welcome || (preview && compact)}
	>
		<div class="caption-label">
			{guided ? $desk.guided() : edit ? $desk.edit() : $desk.newSubtitle()}
			{#if !phrase}<b dir="ltr">{editor.selectedSurah}:{editor.selectedVerse}</b>{/if}
		</div>
		<div
			dir="ltr"
			class="words-selector-container flex-1 min-h-0"
			style:--word-scale={wordScale / 100}
		>
			<WordsSelector
				bind:this={words}
				onConfirm={addSubtitle}
				{compact}
				phrase={phrasePreview}
				onPreset={guided || originalPhrase ? choosePhrase : undefined}
			/>
		</div>
		{#if track.isLocked()}<div class="hint warning">{translationLock(project)}</div>
		{:else if flagged}<div class="hint">
				<span>
					{edit?.needsCoverageReview
						? $desk.possibleGap()
						: edit?.needsReview
							? $LL.editor.lowConfidence()
							: $LL.editor.tooLong()}
					– {$desk.listen()}
				</span>
				<StyleInfo
					description={addKey ? $desk.reviewHint({ key: addKey }) : $desk.reviewButtonHint()}
				/>
			</div>
		{:else if compact && !overwritten && !phrase}<div class="hint muted">{$desk.drag()}</div>
		{:else}
			<div class="hint timing" class:warning={overwritten > 0}>
				<bdi dir="ltr">{clock(edit?.startTime ?? start)} – {clock(edit?.endTime ?? cursor)}</bdi>
				{#if edit}
					<span class="muted">{$desk.editHint({ key: addKey || $desk.save() })}</span>
				{:else if overwritten}
					<span class="text-amber-400"
						>{isAndroid && compact
							? $desk.overwriteShort({ count: overwritten })
							: overwritten === 1
								? $desk.overwriteOne()
								: $desk.overwriteMany({ count: overwritten })}</span
					>
				{:else if cursor <= start}
					<span class="text-amber-400">{$LL.editor.endTimeMustBeGreater()}</span>
				{:else}
					<span class="muted"
						>{addKey ? $desk.createHint({ key: addKey }) : $desk.manualHint()}</span
					>
				{/if}
			</div>
		{/if}
		<div class="range" class:invisible-area={!!phrase}>
			<button
				title={labels.SELECT_PREVIOUS_WORD()}
				aria-label={labels.SELECT_PREVIOUS_WORD()}
				onclick={() => words?.selectPreviousWord()}><Icon name="Minus" size={14} /></button
			>
			<b dir="ltr">{editor.endWordIndex - editor.startWordIndex + 1} / {amount}</b>
			<button
				title={labels.SELECT_NEXT_WORD()}
				aria-label={labels.SELECT_NEXT_WORD()}
				onclick={() => words?.selectNextWord()}><Icon name="Plus" size={14} /></button
			>
			<button
				class="full"
				title={shortcutTitle(labels.SELECT_ALL_WORDS(), keys.SELECT_ALL_WORDS.keys)}
				onclick={() => {
					void words?.selectAllWords();
				}}><span class="material-icons-outlined">select_all</span>{$desk.full()}</button
			>
			{#if !compact || isAndroid}
				<button
					class="phrases"
					aria-label={$LL.editor.recitationIntro.basmala() + ', ' + $desk.preset()}
					aria-haspopup="dialog"
					title={$desk.presetHelp()}
					onclick={() => (menu = 'basmala')}
				>
					<Icon name="Plus" size={14} />{$LL.editor.recitationIntro.basmala()}
					<Icon name="ChevronDown" size={14} />
				</button>
			{/if}
			<button aria-label={$LL.common.actions()} onclick={() => (menu = 'words')}
				><Icon name="Ellipsis" /></button
			>
		</div>
	</div>
	<div
		class="commit"
		class:mobile-actions={compact && !guided}
		class:invisible-area={welcome || (preview && compact)}
	>
		<GuidedReview bind:this={review} {save} {changed} />
		{#if !guided}
			{#if edit}<button class="chip" onclick={newSubtitle}
					><Icon name="Plus" />{compact ? $desk.newShort() : $desk.newSubtitle()}</button
				>
				{#if !compact}<button onclick={reset} disabled={!changed}
						><Icon name="RotateCcw" />{$desk.reset()}</button
					>{/if}
			{:else}<button
					class="chip"
					title={shortcutTitle(labels.MARK_SUBTITLE_START(), keys.MARK_SUBTITLE_START.keys)}
					disabled={track.isLocked()}
					onclick={() => markSubtitleStart()}><Icon name="StepBack" />{$desk.start()}</button
				>{/if}
			{#if compact}
				{#if reviewCount && !edit}
					<button class="review" title={$desk.resume()} onclick={() => startReview()}>
						<Icon name="ListChecks" size={16} />{$desk.review()} <b>{reviewCount}</b>
					</button>
				{:else}
					<button onclick={() => onPanel?.(false)}
						><Icon name="SlidersHorizontal" />{$desk.inspector()}</button
					>
				{/if}
				<button onclick={() => onPanel?.(true)}><Icon name="Settings2" />{$desk.tools()}</button>
			{/if}
			<button
				class="primary"
				class:ms-auto={!compact}
				disabled={!canAdd}
				onclick={addSubtitle}
				title={shortcutTitle(labels.ADD_SUBTITLE(), keys.ADD_SUBTITLE.keys)}
				><Icon name="Check" />{edit
					? flagged && !changed
						? $desk.verify()
						: $desk.save()
					: $desk.add()}</button
			>
		{/if}
	</div>
	{#if showPlaybackControls && (compact || (!welcome && !ui.subtitlesPlaybackControlsCollapsed))}<Transport
			{compact}
			bind:preview
		/>{/if}
	{#if menu}
		<div
			class="menu-back"
			class:modal-wrapper={compact}
			role="presentation"
			onclick={(e) => {
				if (e.target === e.currentTarget) close();
			}}
		>
			<section
				class="popup"
				class:phrase-sheet={isAndroid && compact && showingPresets}
				class:display-options={menu === 'display'}
				style:overflow-x={menu === 'words' ? 'hidden' : undefined}
				use:modalSheet={close}
			>
				{#if compact}<div class="handle" aria-hidden="true"></div>{/if}
				{#if menu === 'display'}
					{#if compact}<div class="-mx-3 mb-2">
							<ModalHeader icon="tune" title={$LL.editor.displayOptions()} {close} />
						</div>{:else}<strong>{$LL.editor.displayOptions()}</strong>{/if}
					{#if !compact}<label
							><Icon name="Play" />{$LL.editor.playbackControls()}<input
								type="checkbox"
								checked={!ui.subtitlesPlaybackControlsCollapsed}
								onchange={(e) => {
									ui.subtitlesPlaybackControlsCollapsed = !e.currentTarget.checked;
									void Settings.save();
								}}
							/></label
						>{/if}
					<label
						><Icon name="Languages" />{$LL.editor.showWordTranslation()}<input
							type="checkbox"
							bind:checked={editor.showWordTranslation}
						/></label
					>
					<label
						><Icon name="Type" />{$LL.editor.showWordTransliteration()}<input
							type="checkbox"
							bind:checked={editor.showWordTransliteration}
						/></label
					>
					<div class="word-size">
						<Icon name="Type" />{$desk.wordSize()}
						<button
							class="ms-auto"
							aria-label={$LL.editor.zoomOut()}
							disabled={wordScale <= 70}
							onclick={() => scaleWords(-10)}><Icon name="Minus" /></button
						>
						<output dir="ltr">{wordScale}%</output>
						<button
							aria-label={$LL.editor.zoomIn()}
							disabled={wordScale >= 160}
							onclick={() => scaleWords(10)}><Icon name="Plus" /></button
						>
					</div>
				{:else if showingPresets}
					<SubtitlePresetPicker
						preselectBasmala={menu === 'basmala'}
						mobile={isAndroid && compact}
						onClose={close}
						onChoose={guided || originalPhrase ? choosePhrase : undefined}
						current={phrase}
						onAddQuranSubtitle={addSubtitle}
					/>
				{:else}
					{#if compact}<div class="-mx-3 mb-2">
							<ModalHeader icon="edit" title={$desk.actions()} {close} />
						</div>{:else}<strong>{$desk.actions()}</strong>{/if}
					{@render actionRow(
						$desk.preset(),
						$desk.presetHelp(),
						() => (menu = 'presets'),
						undefined,
						'phrases'
					)}
					{#if edit}
						{@render actionRow(
							$LL.editor.exitSubtitleEditing(),
							actionDescription('EXIT_SUBTITLE_EDITING'),
							() => {
								words?.exitEditing();
								close();
							}
						)}
					{/if}
					{#if words?.canShowAutomaticSplitForWord(editor.endWordIndex)}
						{@render actionRow($LL.editor.splitAutomaticallyAtWord(), $desk.splitWordHelp(), () => {
							void words?.splitAtWord(editor.endWordIndex);
							close();
						})}
					{/if}
					{@render actionRow(
						$LL.editor.touchTimeline.splitByWords(),
						actionDescription('SPLIT_SUBTITLE'),
						() => {
							void splitSubtitle(track.getCurrentClip(cursor), {
								forceExactCursor: false,
								editParts: true
							});
							close();
						},
						keys.SPLIT_SUBTITLE.keys,
						'',
						!track.getCurrentClip(cursor)
					)}
					{#each ['start', 'end'] as edge (edge)}
						{@const action = edge === 'start' ? 'SET_LAST_SUBTITLE_START' : 'SET_LAST_SUBTITLE_END'}
						{@render actionRow(
							labels[action](),
							actionDescription(action),
							() => {
								void setSubtitleBoundary(edge === 'start' ? 'start' : 'end');
								close();
							},
							keys[action].keys,
							'playback-control-button-set-' + edge
						)}
					{/each}
					{#each words?.quickCommands ?? [] as [name, run] (name)}
						{#if name in keys}
							{@render actionRow(
								labels[name](),
								actionDescription(name),
								() => {
									close();
									void run();
								},
								keys[name as keyof typeof keys].keys
							)}
						{/if}
					{/each}
					{@render actionRow($desk.watch(), $desk.watchHelp(), () => {
						close();
						onGuide?.();
					})}
				{/if}
			</section>
		</div>
	{/if}
</section>

<style>
	.subtitles-workspace {
		display: flex;
		flex-direction: column;
		min-width: 0;
		height: 100%;
		position: relative;
		background: var(--bg-primary);
		font-size: var(--ui-label);
		color: var(--text-primary);
	}
	header,
	.commit,
	.range,
	.caption-label,
	.hint,
	.popup label,
	.popup .word-size,
	button {
		display: flex;
		align-items: center;
		gap: 7px;
	}
	header,
	.commit {
		flex: none;
		padding: 5px 16px;
		background: var(--bg-secondary);
		height: var(--panel-header);
	}
	header {
		border-block-end: 1px solid var(--border-color);
	}
	button {
		border-radius: 7px;
		min-height: 34px;
		padding: 0 10px;
		justify-content: center;
		cursor: pointer;
		color: var(--text-secondary);
		white-space: nowrap;
	}
	button:hover,
	.chip {
		background: var(--bg-accent);
		color: var(--text-primary);
	}
	button:disabled {
		opacity: 0.42;
		cursor: default;
	}
	.primary {
		color: #08121f;
		background: #62afff;
		min-height: 36px;
		font-weight: 600;
		padding-inline: 18px;
	}
	.primary:hover {
		color: #08121f;
		background: #85c1ff;
	}
	.tint {
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 16%, var(--bg-secondary));
	}
	.material-icons-outlined {
		font-size: 18px;
	}
	.subtitles-workspace :global(.reading) {
		flex: none;
		width: 124px;
	}
	.subtitles-workspace :global(.phrase-picker) {
		width: min(38%, 184px);
	}
	.picker {
		width: min(53%, 285px);
		min-width: 0;
	}
	.picker :global(.compact) {
		gap: 12px;
	}
	.picker :global(.compact > div:last-child > button),
	.picker :global(.compact input) {
		border: 0;
		background: var(--bg-accent);
		font-size: var(--ui-label);
		height: 32px;
	}
	.picker :global(.compact > div:last-child > button) {
		width: 34px;
		font-size: 19px;
		border-radius: var(--ui-radius);
	}
	.picker :global(.compact input[type='number']) {
		width: 37px;
		appearance: textfield;
		transition-property: background-color, color;
		border-radius: 2px;
	}
	.picker :global(.compact input[type='number']::-webkit-inner-spin-button),
	.picker :global(.compact input[type='number']::-webkit-outer-spin-button) {
		appearance: none;
		margin: 0;
	}
	.picker :global(.compact input[type='number']:focus) {
		box-shadow: none;
		outline: 1px solid var(--accent-primary);
		outline-offset: -1px;
	}
	.picker :global(.compact > div:last-child) {
		background: var(--bg-accent);
		border-radius: var(--ui-radius);
	}
	.selection {
		display: flex;
		flex-direction: column;
		align-items: center;
		flex: 1;
		min-height: 0;
		padding: 16px 6px;
	}
	.caption-label {
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 1px;
		text-transform: uppercase;
		color: var(--text-secondary);
		margin: 0 auto 15px;
	}
	.caption-label:before,
	.caption-label:after {
		content: '';
		height: 1px;
		width: 28px;
		background: var(--border-color);
	}
	.words-selector-container {
		display: flex;
		flex-direction: column;
		flex: 0 1 auto;
		margin-block: auto;
		width: 100%;
	}
	.words-selector-container :global(section) {
		background: transparent;
		border: 0;
		height: auto;
		min-height: 0;
	}
	.words-selector-container :global(.words-content) {
		justify-content: center;
		align-items: stretch;
		line-height: 1.75;
		padding: 4px 12px;
		font-size: calc(clamp(34px, 3.3vw, 48px) * var(--word-scale));
	}
	.words-selector-container :global(.word-button) {
		align-items: center;
		border: 1px solid transparent;
		letter-spacing: normal;
		padding: 0.25em 0;
		transition-property: color, background-color, border-color;
		margin: 0;
		height: auto;
		justify-content: flex-start;
	}
	.words-selector-container :global(.word-button p:first-child) {
		/* En V3, 12 px de chaque côté à 48 px. La bordure du bouton compte dans cet écart. */
		padding-inline: calc(0.25em - 1px);
	}
	.words-selector-container :global(.word-button.word-selected) {
		background: color-mix(in srgb, var(--accent-primary) 16%, var(--bg-secondary));
		border-block-color: var(--accent-primary);
		border-radius: 0;
		color: var(--text-primary);
	}
	.words-selector-container :global(.word-selected.word-first-selected) {
		border-left-color: var(--accent-primary);
		border-start-start-radius: 10px;
		border-end-start-radius: 10px;
	}
	.words-selector-container :global(.word-selected.word-last-selected) {
		border-right-color: var(--accent-primary);
		border-start-end-radius: 10px;
		border-end-end-radius: 10px;
	}
	.words-selector-container :global(.word-button p:not(:first-child)) {
		/* Seul le texte arabe détermine la largeur de la colonne. */
		contain: inline-size;
		width: calc(100% - 2px);
		overflow-wrap: anywhere;
		white-space: normal;
		font-size: clamp(10px, calc(1em / 3), 12px);
		line-height: 1.35;
		color: var(--text-secondary);
		opacity: 1;
	}
	.words-selector-container :global(.word-selected p:not(:first-child)) {
		color: var(--text-primary);
	}
	.hint {
		font-size: var(--ui-meta);
		color: #ffbb56;
		text-align: center;
		margin-top: 12px;
	}
	.hint :global(.style-info-trigger) {
		color: inherit;
	}
	.hint :global(.style-info-trigger span) {
		opacity: 1;
	}
	.hint.timing {
		flex-direction: column;
		gap: 3px;
		padding-inline: 12px;
		text-wrap: balance;
	}
	.timing bdi {
		color: var(--text-primary);
		font-variant-numeric: tabular-nums;
		font-weight: 500;
	}
	.timing .muted {
		opacity: 0.8;
	}
	.hint.warning .text-amber-400 {
		color: color-mix(in srgb, #ffc400 52%, var(--text-primary));
	}
	.muted {
		color: var(--text-secondary);
	}
	.range {
		background: color-mix(in srgb, var(--bg-accent) 70%, var(--bg-secondary));
		border-radius: 10px;
		padding: 2px;
		gap: 1px;
		margin-top: 12px;
	}
	.range b {
		font-weight: 500;
		min-width: 38px;
		text-align: center;
	}
	.full {
		border-inline: 1px solid var(--border-color);
		border-radius: 0;
	}
	.range .phrases {
		border-inline-end: 1px solid var(--border-color);
		border-radius: 0;
		font-weight: 500;
	}
	.commit {
		border-top: 1px solid var(--border-color);
	}
	.mobile-actions .review {
		color: #231604;
		background: #ffbf59;
		font-weight: 600;
		padding-inline: 4px;
		gap: 4px;
	}
	.review b {
		background: #0002;
		border-radius: 6px;
		padding: 2px 4px;
		font-size: 12px;
	}
	.mobile-actions {
		display: grid;
		grid-template-columns: minmax(0, 1fr) repeat(2, minmax(0, 1.15fr)) minmax(0, 1fr);
	}
	.invisible-area {
		display: none;
	}
	.menu-back {
		position: fixed;
		inset: 0;
		z-index: 1450;
		background: #0004;
		display: grid;
		place-items: center;
	}
	.popup {
		border: 1px solid var(--border-color);
		border-radius: 12px;
		background: var(--bg-secondary);
		box-shadow: 0 8px 30px #0005;
		padding: 12px;
		max-height: 80dvh;
		width: min(420px, 95vw);
		overflow: auto;
		font-size: 14px;
	}
	.popup button,
	.popup label,
	.popup .word-size {
		padding: 9px;
		min-height: 40px;
		width: 100%;
		justify-content: space-between;
		white-space: normal;
		text-align: start;
	}
	.action-row {
		position: relative;
	}
	.action-row :global(.style-info-trigger) {
		position: absolute;
		inset-inline-end: 10px;
		top: 50%;
		transform: translateY(-50%);
		opacity: 0;
	}
	.action-row:hover :global(.style-info-trigger),
	.action-row:focus-within :global(.style-info-trigger) {
		opacity: 1;
	}
	.subtitles-workspace:not(.compact) .action-row > button {
		padding-inline-end: 36px;
	}
	.popup .word-size button {
		width: 34px;
		min-height: 34px;
		justify-content: center;
		background: var(--bg-accent);
	}
	.word-size output {
		min-width: 5ch;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
	.popup label {
		justify-content: flex-start;
		cursor: pointer;
	}
	.popup input {
		margin-inline-start: auto;
		accent-color: var(--accent-primary);
	}
	.welcome {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		margin: auto;
		width: min(93%, 460px);
		padding: 12px;
		gap: 10px;
		overflow: auto;
	}
	.welcome button {
		text-align: start;
		justify-content: start;
		padding: 14px;
		gap: 15px;
		white-space: normal;
		border: 1px solid var(--border-color);
		flex: none;
		font-weight: 600;
	}
	.welcome small {
		font-size: var(--ui-label);
		color: var(--text-secondary);
		display: block;
		font-weight: 400;
	}
	.welcome h2 {
		text-align: center;
		font-size: 22px;
		font-weight: 650;
		margin-bottom: 12px;
	}
	@media (width >= 64rem) {
		.words-selector-container :global(.word-button p:nth-child(2):not(.italic)) {
			min-height: 2lh;
		}
	}
	@media (width >= 80rem) {
		.words-selector-container :global(.word-button p:not(:first-child)) {
			font-size: clamp(10px, calc(1em * 14 / 48), 12px);
		}
	}
	@media (width<64rem) {
		header,
		.commit {
			height: 48px;
			padding: 4px 9px;
			gap: 4px;
		}
		button,
		.primary {
			padding: 0 8px;
			min-height: 36px;
			gap: 4px;
		}
		.commit button {
			line-height: 1.15;
			white-space: normal;
			text-wrap: balance;
		}
		.subtitles-workspace :global(.reading) {
			width: 106px;
		}
		.picker {
			width: min(60%, 300px);
		}
		.picker :global(.compact) {
			gap: 6px;
		}
		.picker :global(.compact > div:last-child > button) {
			width: 29px;
			height: 36px;
		}
		.picker :global(.compact input) {
			height: 36px;
			font-size: 14px;
		}
		.selection {
			padding: 8px 3px;
			position: relative;
			padding-bottom: 58px;
		}
		.selection.showing-phrase {
			padding-bottom: 8px;
		}
		.words-selector-container :global(.words-content) {
			font-size: calc(clamp(26px, 7.8vw, 36px) * var(--word-scale));
			padding: 2px 6px;
		}
		.words-selector-container :global(.word-button) {
			max-width: 100%;
		}
		.range {
			position: absolute;
			bottom: 9px;
			gap: 5px;
			margin: 0;
		}
		.range button {
			min-width: 36px;
		}
		.selection:has(.phrases) {
			container-type: inline-size;
		}
		.range:has(.phrases) {
			max-width: calc(100% - 8px);
			gap: 1px;
		}
		.popup.phrase-sheet {
			display: flex;
			flex-direction: column;
			padding: 0;
			overflow: hidden;
		}
		@container (width < 400px) {
			.range:has(.phrases) button {
				padding-inline: 5px;
			}
			.range:has(.phrases) .full span {
				display: none;
			}
		}
		@container (width < 360px) {
			.range .phrases :global(svg:first-child) {
				display: none;
			}
			.range:has(.phrases) button {
				min-width: 30px;
				padding-inline: 3px;
			}
		}
		.caption-label {
			margin-bottom: 7px;
		}
		.hint {
			margin-top: 7px;
		}
		.menu-back {
			display: flex;
			align-items: end;
		}
		.popup {
			max-height: min(78dvh, 100%) !important;
			height: auto !important;
			width: 100%;
		}
		.popup .handle {
			touch-action: none;
			min-height: 12px;
		}
	}
	@media (width<440px) {
		.commit {
			font-size: var(--ui-meta);
			padding: 3px;
		}
		.commit button {
			padding-inline: 4px;
			gap: 3px;
		}
	}
	@media (height<680px) {
		.hint:not(.warning) {
			display: none;
		}
		.range {
			margin-top: 6px;
		}
		.caption-label {
			margin: 0;
		}
		.selection {
			padding-top: 3px;
		}
	}
	@media (width < 430px) {
		.auto-label {
			display: none;
		}
		header button {
			padding-inline: 6px;
		}
		.picker {
			flex: 1;
		}
	}
	@media (height<480px) {
		.selection {
			padding-bottom: 3px;
		}
		.range,
		.caption-label {
			display: none;
		}
		.commit,
		header {
			height: 40px;
		}
	}
</style>
