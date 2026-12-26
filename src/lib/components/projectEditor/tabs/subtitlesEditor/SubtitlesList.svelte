<script lang="ts">
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import { panelContext } from '../../panelContext.svelte';
	import { meetsMinimum, passageKey } from '../passageList';
	import EmptySearch from '../EmptySearch.svelte';
	import PassageStatus from '../PassageStatus.svelte';
	import { getSubtitlePreviewStart } from '$lib/services/subtitles/SubtitleNavigation';

	import {
		SubtitleClip,
		ClipWithTranslation,
		type PredefinedSubtitleClip
	} from '$lib/classes/timeline/clips/Clip.svelte';

	import { globalState } from '$lib/runes/globalState.svelte';
	import { tick, untrack } from 'svelte';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import { presets } from '../../selection/SubtitlePresetPicker.svelte';
	import { addSubtitlePreset } from '$lib/services/subtitles/SubtitleActions';
	import LL from '$lib/i18n/i18n-svelte';

	let {
		active = true,
		compact = false,
		onPick,
		onAddWords
	}: {
		active?: boolean;
		compact?: boolean;
		onPick?: () => void;
		onAddWords?: () => Promise<void> | undefined;
	} = $props();

	const SUBTITLE_LIST_PAGE_SIZE = 80;
	const SUBTITLE_AUTO_SCROLL_THROTTLE_MS = 250;

	// div contenant tout les sous-titres
	let subtitlesListElement: HTMLDivElement | null = $state(null);
	let lastSubtitleId: number | null = null;
	let lastAutoScrollAt = 0;
	let visibleClipCount = $state(SUBTITLE_LIST_PAGE_SIZE);
	let currentSubtitleId: number | null = $state(null);

	let allClips = $derived(() => {
		return globalState.currentProject?.content.timeline.getRecitationTrack()?.clips ?? [];
	});

	import { desk, clock } from './desk';
	import { isNonHafsRiwayah } from '$lib/services/quran/RiwayahProvider';
	import { hafsSmartWords } from '$lib/services/quran/hafsSmart';
	import { readingFont } from '../../selection/reading';
	import { isClipPendingVerification } from '$lib/classes/timeline/clips/Clip.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { pendingReview, startReview } from './guidedReview';
	const editor = $derived(globalState.getSubtitlesEditorState);
	let addMenu: ReturnType<typeof ContextMenu>;
	const canAdd = $derived(
		globalState.getRecitationTrack.getSubtitleInsertionStart(
			globalState.getTimelineState.cursorPosition,
			editor.markedSubtitleStart ?? undefined
		) !== null
	);

	/** Ajoute au curseur sans modifier le sous-titre en cours d’édition.
	 * @param {typeof presets[number]['label']} [preset] Formule à insérer à la place des mots sélectionnés.
	 * @returns {Promise<void>} Fin de l’ajout.
	 */
	async function add(preset?: (typeof presets)[number]['label']): Promise<void> {
		const draft = globalState.shared.wbwEdit;
		if (draft.requestClose && !(await draft.requestClose())) return;
		if (!canAdd) return;
		globalState.shared.guidedReviewId = null;
		editor.editSubtitle = null;
		editor.pendingSplitEditNextId = null;
		if (preset) {
			if (!addSubtitlePreset(preset)) return;
		} else {
			// Le sélecteur de mots est remonté après la fermeture du calage manuel.
			await tick();
			await onAddWords?.();
		}
		onPick?.();
	}

	const completion = $derived(globalState.currentProject!.detail.percentageCaptioned);
	const pending = $derived(pendingReview());
	let searching = $state(false);
	let searchInput: HTMLInputElement | undefined = $state();
	const passageContext = $derived(panelContext(globalState.currentProject!, 'passages'));
	let filter = $state(false);
	$effect(() => {
		if (globalState.shared.guidedReviewId !== null) {
			editor.listMode = 'review';
			passageContext.query = '';
			editor.minWordCount = 0;
		} else if (!pending.length && editor.listMode === 'review') editor.listMode = 'all';
	});
	/** @param {ClipWithTranslation} clip Passage choisi. @returns {Promise<void>} Ouvre la sélection et positionne la lecture. */
	async function pick(clip: ClipWithTranslation): Promise<void> {
		if (
			globalState.shared.wbwEdit.requestClose &&
			!(await globalState.shared.wbwEdit.requestClose())
		)
			return;
		if (!allClips().includes(clip)) return;
		globalState.shared.guidedReviewId = null;
		editor.pendingSplitEditNextId = null;
		onPick?.();
		if (editor.editSubtitle === clip) {
			editor.editSubtitle = null;
			return;
		}
		editor.editSubtitle = clip;
		const seek = getSubtitlePreviewStart(globalState.currentProject!, clip);
		globalState.getTimelineState.cursorPosition = seek;
		globalState.getTimelineState.movePreviewTo = seek;
		globalState.getVideoPreviewState.scrollTimelineToCursor();
	}
	const filtered = $derived.by(() => {
		const q = passageKey(passageContext.query.trim());
		return allClips().filter((c) => {
			if (!(c instanceof ClipWithTranslation)) return false;
			if (
				(editor.listMode === 'review' && !isClipPendingVerification(c)) ||
				(editor.listMode === 'marked' && !c.bookmarked)
			)
				return false;
			if (
				editor.minWordCount > 0 &&
				(!(c instanceof SubtitleClip) ||
					!meetsMinimum(c.endWordIndex - c.startWordIndex + 1, editor.minWordCount))
			)
				return false;
			return (
				!q ||
				(c instanceof SubtitleClip && (c.surah + ':' + c.verse).includes(q)) ||
				passageKey(c.text).includes(q) ||
				Object.values(c.translations).some((t) => passageKey(t.text ?? '').includes(q))
			);
		});
	});
	$effect(() => {
		void passageContext.query;
		void editor.listMode;
		void editor.minWordCount;
		visibleClipCount = SUBTITLE_LIST_PAGE_SIZE;
		if (subtitlesListElement) subtitlesListElement.scrollTop = 0;
	});
	let visibleFilteredClips = $derived(() => {
		return filtered.slice(0, visibleClipCount);
	});

	/**
	 * Augmente progressivement le nombre de sous-titres rendus.
	 * @returns {void}
	 */
	function loadMoreVisibleClips(): void {
		const nextCount = Math.min(filtered.length, visibleClipCount + SUBTITLE_LIST_PAGE_SIZE);
		if (nextCount > visibleClipCount) visibleClipCount = nextCount;
	}

	/**
	 * Charge assez d'éléments pour rendre un sous-titre donné.
	 * @param {number} subtitleId ID du sous-titre à rendre.
	 * @returns {void}
	 */
	function ensureSubtitleRendered(subtitleId: number): void {
		const index = filtered.findIndex((clip) => clip.id === subtitleId);
		if (index === -1 || index < visibleClipCount) return;
		visibleClipCount = Math.min(filtered.length, index + SUBTITLE_LIST_PAGE_SIZE);
	}

	/**
	 * Charge la page suivante quand le scroll approche du bas.
	 * @param {Event} event Événement de scroll de la liste.
	 * @returns {void}
	 */
	function handleSubtitlesListScroll(event: Event): void {
		const list = event.currentTarget as HTMLDivElement;
		if (list.scrollTop + list.clientHeight < list.scrollHeight - 600) return;
		loadMoreVisibleClips();
	}

	// timeline settings
	let getTimelineSettings = $derived(() => {
		return globalState.currentProject!.projectEditorState.timeline;
	});

	// récupère le sous-titre actuellement en train d'être joué
	$effect(() => {
		if (!active) return;
		const _cursor = getTimelineSettings().cursorPosition;
		const _clipsLen = allClips().length;
		const subtitle = untrack(() =>
			globalState.getRecitationTrack.getCurrentSubtitleToDisplay(
				globalState.getTimelineState.cursorPosition
			)
		);
		const nextId = subtitle?.id ?? null;
		if (nextId !== currentSubtitleId) {
			currentSubtitleId = nextId;
		}
	});

	$effect(() => {
		if (!active || !passageContext.follow) {
			lastSubtitleId = null;
			lastAutoScrollAt = 0;
			return;
		}
		// scroll sur le sous-titre actuellement en train d'être joué
		const subtitleId = editor.editSubtitle?.id ?? currentSubtitleId;
		if (subtitleId === null) {
			return;
		}
		if (subtitleId === lastSubtitleId) {
			return;
		}
		// La pagination ne doit pas annuler le centrage demandé à l'ouverture.
		untrack(() => ensureSubtitleRendered(subtitleId));
		const delay = Math.max(0, SUBTITLE_AUTO_SCROLL_THROTTLE_MS - (Date.now() - lastAutoScrollAt));

		const listElement = subtitlesListElement;
		if (!listElement) return;

		const timer = setTimeout(() => {
			const target = listElement.querySelector(
				`[data-subtitle-id="${subtitleId}"]`
			) as HTMLElement | null;
			if (!target) return;
			lastAutoScrollAt = Date.now();
			lastSubtitleId = subtitleId;

			// si le scroll est petit, alors smooth, sinon instant
			const targetTop = target.offsetTop;
			const listScrollTop = listElement.scrollTop;
			const listHeight = listElement.clientHeight;
			const targetCenter = targetTop - listScrollTop - listHeight / 2;
			const scrollDistance = Math.abs(targetCenter);
			const behavior = scrollDistance < 500 ? 'smooth' : 'instant';
			target.scrollIntoView({ block: 'center', behavior });
		}, delay);
		return () => clearTimeout(timer);
	});
</script>

<div class="caption-list">
	<header>
		<div class="row heading">
			<span class="text-accent"><Icon name="Subtitles" size={18} /></span>
			<strong class="truncate">{$LL.editor.subtitles()}</strong>
			<small
				>{filtered.length === allClips().length
					? filtered.length
					: filtered.length + ' / ' + allClips().length}</small
			>
			{#if !compact}
				<button
					class="icon-button ms-auto"
					aria-label={$desk.search()}
					aria-expanded={searching || !!passageContext.query}
					onclick={async () => {
						searching = !searching && !passageContext.query;
						if (!searching) filter = false;
						passageContext.query = '';
						await tick();
						searchInput?.focus();
					}}><Icon name="Search" /></button
				>
			{/if}
			<button
				class="icon-button"
				class:ms-auto={compact}
				aria-label={$desk.newSubtitle()}
				aria-haspopup="menu"
				aria-expanded="false"
				onclick={(event) => addMenu.show(event)}><Icon name="Plus" /></button
			>
			<ContextMenu bind:this={addMenu}>
				<Item disabled={!canAdd} onclick={() => add()}>{$desk.addSelectedWords()}</Item>
				<Item submenuLabel={$desk.addPredefined()}>
					{$desk.addPredefined()}
					{#snippet submenu()}
						{#each presets as preset (preset.label)}
							<Item disabled={!canAdd} onclick={() => add(preset.label)}>
								{$LL.settings.shortcutAction[preset.action]()}
							</Item>
						{/each}
					{/snippet}
				</Item>
			</ContextMenu>

			{#if compact}<button aria-label={$LL.common.close()} onclick={onPick}
					><Icon name="X" /></button
				>{/if}
		</div>
		<div class="row muted">
			{$LL.editor.captionProgress()}<b class="ms-auto text-accent">{completion}%</b>
		</div>
		<progress max="100" value={completion}></progress>
		{#if searching || passageContext.query || compact}
			<div class="search row">
				<Icon name="Search" size={15} /><input
					type="search"
					bind:this={searchInput}
					bind:value={passageContext.query}
					placeholder={$desk.search()}
					aria-label={$desk.search()}
				/>
				<button
					title={$LL.editor.minWordsLabel()}
					aria-pressed={filter || editor.minWordCount > 0}
					onclick={() => (filter = !filter)}><Icon name="SlidersHorizontal" size={16} /></button
				>
			</div>
		{/if}
		{#if filter}<div class="row options">
				<label class="row"
					>{$LL.editor.minWordsLabel()}<input
						type="number"
						min="0"
						step="1"
						bind:value={editor.minWordCount}
					/></label
				>
				<label class="row"
					><input
						type="checkbox"
						bind:checked={editor.showListTranslations}
					/>{$desk.translations()}</label
				>
			</div>{/if}
		{#if !filter && editor.minWordCount > 0}<button
				class="text-accent-primary text-xs"
				title={$LL.common.clearFilters()}
				onclick={() => (editor.minWordCount = 0)}
				>{$LL.editor.minWordsLabel()} ≥ {editor.minWordCount}<Icon name="X" size={13} /></button
			>{/if}
		<div class="row filters" use:choiceKeys>
			<button aria-pressed={editor.listMode === 'all'} onclick={() => (editor.listMode = 'all')}
				>{$LL.common.all()}</button
			>
			<button
				aria-pressed={editor.listMode === 'review'}
				onclick={() => (editor.listMode = 'review')}
				>{#if pending.length}<i></i>{/if}{$desk.review()}
				{pending.length}</button
			>
			<button
				aria-pressed={editor.listMode === 'marked'}
				onclick={() => (editor.listMode = 'marked')}
				><Icon name="Bookmark" size={15} />{$desk.marked()}</button
			>
		</div>
		{#if !passageContext.follow}<button
				class="text-xs text-accent-primary"
				onclick={() => {
					passageContext.follow = true;
				}}>{$LL.common.followPlayhead()}</button
			>{/if}
	</header>
	<div
		class="subtitles-list"
		bind:this={subtitlesListElement}
		onwheel={() => {
			if (globalState.getVideoPreviewState.isPlaying) passageContext.follow = false;
		}}
		ontouchmove={() => {
			if (globalState.getVideoPreviewState.isPlaying) passageContext.follow = false;
		}}
		onscroll={handleSubtitlesListScroll}
	>
		{#each visibleFilteredClips() as item (item.id)}
			{@const clip = item as SubtitleClip | PredefinedSubtitleClip}
			{@const reading = globalState.getVideoStyle
				.getStylesOfTarget('arabic')
				.getEffectiveValue('riwayah', clip.id, clip.startTime)}
			<button
				class="entry"
				data-subtitle-id={clip.id}
				aria-pressed={editor.editSubtitle?.id === clip.id}
				class:chosen={editor.editSubtitle?.id === clip.id}
				aria-current={currentSubtitleId === clip.id ? 'time' : undefined}
				onclick={() => pick(clip)}
			>
				<span class="row"
					><PassageStatus current={currentSubtitleId === clip.id} /><b dir="ltr"
						>{clip instanceof SubtitleClip
							? clip.surah + ':' + clip.verse
							: $LL.editor.predefinedLabel()}</b
					>
					{#if isClipPendingVerification(clip)}<span
							class="material-icons-outlined warn"
							title={$desk.review()}>error_outline</span
						>{/if}
					{#if clip.bookmarked}<span class="material-icons-outlined">flag</span>{/if}
					<span dir="ltr" class="ms-auto muted"
						>{clock(clip.startTime)} – {clock(clip.endTime)}</span
					></span
				>
				<span dir="rtl" class="arabic line" style:font-family={readingFont(reading)}
					>{(clip instanceof SubtitleClip && hafsSmartWords(reading, clip)?.join(' ')) ||
						clip.getArabicRenderParts(
							isNonHafsRiwayah(reading) ? 'preview' : 'editor',
							clip.startTime
						).text ||
						clip.text}</span
				>
				{#if editor.showListTranslations}{#each Object.entries(clip.translations) as [key, value]}{#if !key.startsWith('type')}<span
								dir="auto"
								class="block text-xs text-secondary">{value.text}</span
							>{/if}{/each}{/if}
			</button>{:else}{#if passageContext.query || editor.minWordCount || editor.listMode !== 'all'}<EmptySearch
					filters
					clear={() => {
						passageContext.query = '';
						editor.minWordCount = 0;
						editor.listMode = 'all';
					}}
				/>{/if}{/each}
	</div>
	{#if pending.length}<footer>
			<button
				onclick={async () => {
					if (
						globalState.shared.wbwEdit.requestClose &&
						!(await globalState.shared.wbwEdit.requestClose())
					)
						return;
					editor.listMode = 'review';
					passageContext.query = '';
					editor.minWordCount = 0;
					startReview();
					onPick?.();
				}}
				><span class="material-icons-outlined">checklist</span>{globalState.shared
					.guidedReviewId !== null
					? $LL.editor.recitationAI.resume()
					: $desk.resume()}</button
			>
		</footer>{/if}
</div>

<style>
	.caption-list {
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
		background: var(--bg-secondary);
		font-size: 13px;
		color: var(--text-primary);
	}
	.row {
		display: flex;
		align-items: center;
		gap: 7px;
	}
	header {
		padding: 0 var(--panel-pad, 14px) 10px;
		container-type: inline-size;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
		border-bottom: 1px solid var(--border-color);
	}
	.heading {
		height: 52px;
		margin-bottom: -10px;
		gap: 8px;
		font-size: 15px;
		letter-spacing: -0.35px;
	}
	.heading .icon-button {
		width: 24px;
	}
	@container (width < 235px) {
		.heading {
			font-size: 13px;
			gap: 4px;
		}
		.heading .icon-button {
			width: 20px;
		}
	}
	small {
		border-radius: 5px;
		background: var(--bg-accent);
		padding: 1px 6px;
		font-size: 12px;
		color: var(--text-thirdly);
	}
	button:where(:not(.icon-button)) {
		cursor: pointer;
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 5px;
		border-radius: 5px;
	}
	button:hover {
		background: var(--bg-accent);
	}
	.muted {
		color: var(--text-secondary);
		font-size: 12px;
	}
	progress {
		width: 100%;
		height: 4px;
		border-radius: 4px;
		overflow: hidden;
		margin-top: -3px;
	}
	progress::-webkit-progress-bar {
		background: var(--border-color);
	}
	progress::-webkit-progress-value {
		background: var(--accent-primary);
	}
	.search,
	input[type='number'] {
		border: 1px solid var(--border-color);
		border-radius: 7px;
		background: var(--bg-primary);
		padding: 3px 8px;
		color: var(--text-secondary);
	}
	.search:focus-within {
		border-color: var(--accent-primary);
	}
	input[type='search'] {
		border: 0;
		box-shadow: none;
		padding: 0;
		min-width: 0;
		flex: 1;
		background: transparent;
		outline: 0;
		font-size: 13px;
	}
	input[type='number'] {
		width: 60px;
	}
	.options {
		flex-wrap: wrap;
		column-gap: 16px;
		font-size: 12px;
	}
	.filters {
		gap: 2px;
		color: var(--text-secondary);
		flex-wrap: wrap;
	}
	.filters button {
		padding: 5px 8px;
	}
	i {
		border-radius: 50%;
		background: #ffbf59;
		width: 6px;
		height: 6px;
	}
	.warn {
		color: #ffbf59;
	}
	.material-icons-outlined {
		font-size: 16px;
	}
	.subtitles-list {
		overflow: auto;
		flex: 1;
		min-height: 0;
	}
	.entry {
		display: grid;
		gap: 4px;
		border-bottom: 1px solid var(--border-color);
		border-inline-start: 3px solid transparent;
		width: 100%;
		border-radius: 0;
		text-align: start;
		padding: 9px 14px;
		grid-template-columns: minmax(0, 1fr);
	}
	.entry .row {
		font-size: 12px;
		flex-wrap: wrap;
	}
	.line {
		font-size: 23px;
		line-height: 1.55;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		letter-spacing: normal;
	}
	.entry.chosen {
		background: color-mix(in srgb, var(--accent-primary) 16%, transparent);
	}
	.chosen {
		border-inline-start-color: var(--accent-primary);
	}
	.chosen b {
		color: var(--accent-primary);
	}
	footer {
		padding: 10px 13px;
		border-top: 1px solid var(--border-color);
	}
	footer button {
		width: 100%;
		padding: 9px;
		gap: 8px;
		background: #ffbf59;
		color: #231805;
		font-weight: 600;
	}
	footer button:hover {
		background: #ffd180;
	}
	button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 16%, var(--bg-secondary));
	}
	@media (width<64rem) {
		.filters button,
		.search {
			min-height: 36px;
		}
		.entry {
			padding-block: 11px;
		}
	}
</style>
