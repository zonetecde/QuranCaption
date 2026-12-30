<script lang="ts">
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import { untrack, onDestroy } from 'svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import type { Passage, Row } from '$lib/editor/translations/coverage';
	import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { Quran } from '$lib/classes/quran/Quran';
	import LL from '$lib/i18n/i18n-svelte';
	import { labels } from '../labels';
	import Icon from '$lib/components/shared/Icon.svelte';
	import type { Navigation } from '../navigation.svelte';
	import Passages from '../Passages.svelte';
	import ArabicText from './ArabicText.svelte';
	import Translation from './translation/Translation.svelte';
	import { recitationPlan } from '$lib/services/segmentation/audio';
	import SpeechCard from '../../speechTranslations/workspace/SpeechCard.svelte';

	let {
		nav,
		add,
		open,
		preview,
		covered
	}: {
		covered: number;
		preview: boolean;
		nav: Navigation;
		add: () => void;
		open: () => void;
	} = $props();
	const project = $derived(nav.project);
	const editor = $derived(nav.editor);
	const audios = $derived(nav.speech ? recitationPlan(project).audios : []);
	const names = Quran.getSurahsNames();
	const byVerse = $derived(editor.focus && editor.focusByVerse && !nav.speech);
	const pages = $derived(byVerse ? nav.filtered.filter((row) => row.position === 1) : nav.filtered);
	const pageIndex = $derived(
		byVerse ? pages.findIndex((row) => row.group === nav.current?.group) : nav.index
	);
	const focusRows = $derived.by(() => {
		const row = nav.current;
		if (!row) return [];
		if (!byVerse) return [row];
		const start = nav.index - row.position + 1;
		return nav.filtered.slice(start, start + row.group.size);
	});
	const canAdvance = $derived(!!pages[pageIndex + 1] && focusRows.every(nav.isComplete));
	let active = $state<Record<number, number>>({});
	let meanings = $state<Record<number, string | undefined>>({});
	let focusPane = $state<HTMLElement>();
	let save: ReturnType<typeof setTimeout>;
	let playback = $state<{ clipId: number; started: boolean } | null>(null);

	/**
	 * Lance ou met en pause la lecture du sous-titre sélectionné.
	 * @param {Passage} clip Sous-titre à lire.
	 * @returns {void}
	 */
	function toggleSubtitlePlayback(clip: Passage): void {
		const videoPreview = globalState.getVideoPreviewState;
		if (playback?.clipId === clip.id && videoPreview.isPlaying) {
			videoPreview.togglePlayPause();
			playback = null;
			return;
		}

		globalState.getTimelineState.cursorPosition = clip.startTime;
		playback = { clipId: clip.id, started: false };
		videoPreview.playRange(clip.startTime, clip.endTime);
	}

	$effect(() => {
		if (!playback) return;

		const videoPreview = globalState.getVideoPreviewState;
		// Le lecteur confirme le démarrage après avoir présenté la révision du seek.
		if (!videoPreview.isPlaying) {
			if (playback.started) playback = null;
			return;
		}
		playback.started = true;

		const clip = globalState.getSubtitleTrack.getClipById(playback.clipId);
		if (!clip) {
			playback = null;
			return;
		}

		const cursorPosition = globalState.getTimelineState.cursorPosition;
		if (cursorPosition < clip.startTime || cursorPosition >= clip.endTime) {
			videoPreview.togglePlayPause();
			playback = null;
		}
	});

	$effect(() => {
		const id = globalState.shared.translationScrollTargetClipId;
		if (id === null) return;
		untrack(() => {
			nav.jump(id);
			globalState.shared.translationScrollTargetClipId = null;
		});
	});
	$effect(() => {
		if (!focusPane) return;
		void nav.target;
		focusPane.scrollTop = byVerse
			? (focusPane.querySelector<HTMLElement>('section.current')?.offsetTop ?? 0)
			: 0;
	});
	$effect(() => {
		const id = nav.target?.id;
		if (id === undefined) return;
		untrack(() => {
			const clip = nav.current?.clip;
			if (editor.playOnSelection && clip?.id === id) toggleSubtitlePlayback(clip);
		});
	});
	$effect(() => {
		void editor.lastReadClipId;
		void editor.focus;
		void editor.focusByVerse;
		void editor.hideList;
		void editor.hideSettings;
		void editor.showMeanings;
		void editor.playOnSelection;
		clearTimeout(save);
		save = setTimeout(() => {
			if (
				globalState.currentProject === project &&
				!getProjectSession(project).history.inTransaction
			)
				void ProjectService.saveAndIndex(project, false).catch(console.error);
		}, 1200);
	});
	onDestroy(() => clearTimeout(save));
	/** @param {number} step Direction de navigation. @returns {void} */
	function move(step: number): void {
		const row = pages[pageIndex + step];
		if (row) nav.select(row.clip.id);
	}
	const keys = $derived(globalState.settings?.shortcuts.EDITOR);
	const focusKeys = $derived(globalState.settings?.shortcuts.TRANSLATIONS);
	$effect(() => {
		if (!desktopShortcuts || !keys || !focusKeys) return;
		return ShortcutService.registerShortcuts([
			{
				key: focusKeys.FOCUS_PREVIOUS_SUBTITLE,
				enabled: () => editor.focus && !!nav.current,
				repeat: true,
				onKeyDown: () => move(-1)
			},
			{
				key: focusKeys.FOCUS_NEXT_SUBTITLE,
				enabled: () =>
					editor.focus && !!nav.current && !editor.isTranslationWbwMappingMode && canAdvance,
				allowOnButton: true,
				onKeyDown: () => move(1)
			},
			{ key: keys.NEXT_SUBTITLE, onKeyDown: () => move(1), repeat: true },
			{ key: keys.PREVIOUS_SUBTITLE, onKeyDown: () => move(-1), repeat: true }
		]);
	});
</script>

{#snippet arrow(step: number)}
	<button
		disabled={!pages[pageIndex + step]}
		title={shortcutTitle(
			step === 1 ? $LL.common.next() : $LL.common.back(),
			step === 1
				? keys?.NEXT_SUBTITLE.keys
				: [
						...(focusKeys?.FOCUS_PREVIOUS_SUBTITLE.keys ?? []),
						...(keys?.PREVIOUS_SUBTITLE.keys ?? [])
					]
		)}
		aria-label={step === 1 ? $LL.common.next() : $LL.common.back()}
		onclick={() => move(step)}
		><span class="rtl-mirror"><Icon name={step === 1 ? 'ChevronRight' : 'ChevronLeft'} /></span
		></button
	>
{/snippet}
{#snippet passage(row: Row)}
	{@const clip = row.clip}
	{@const playing = playback?.clipId === clip.id}
	{@const previous = nav.rows[row.index - 1]?.clip}
	<section
		class:focused={editor.focus}
		class:current={nav.current?.clip === clip}
		class:speech={nav.speech}
		onpointerup={(event) => {
			if (event.pointerType === 'touch') nav.select(clip.id, false);
		}}
		data-translation-clip-id={clip.id}
		tabindex="-1"
		role="group"
		onpointerdown={(e) => {
			if (e.pointerType !== 'touch') nav.select(clip.id, false);
		}}
		onfocusin={(e) => {
			nav.select(clip.id, false);
			if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
				nav.pinned = clip.id;
		}}
		onfocusout={(e) => {
			if (!e.currentTarget.contains(e.relatedTarget as Node)) nav.pinned = null;
		}}
	>
		{#if clip instanceof SpeechClip}
			<SpeechCard
				{nav}
				{names}
				{audios}
				subtitle={clip}
				reference={row.reference}
				{playing}
				play={() => toggleSubtitlePlayback(clip)}
				{preview}
			/>
		{:else}
			<header>
				{#if editor.focus && (!byVerse || row.position === 1)}{@render arrow(-1)}{/if}
				<strong dir="ltr"
					>{#if editor.focus && clip instanceof SubtitleClip}{names[clip.surah - 1]
							?.transliteration ?? ''}&ensp;{/if}{row.reference}</strong
				>
				{#if row.group.size > 1}<span class="text-accent-primary text-xs"
						>{editor.focus ? $labels.part() : ''} {row.position}/{row.group.size}</span
					>{/if}
				{#if editor.focus && (!byVerse || row.position === 1)}{@render arrow(1)}{/if}
				<button
					class="play"
					class:playing
					aria-pressed={playing}
					aria-label={$LL.settings.shortcutAction.PLAY_PAUSE()}
					data-translation-playback-clip-id={clip.id}
					onclick={() => {
						nav.select(clip.id, false);
						toggleSubtitlePlayback(clip);
					}}><Icon name={playing ? 'Pause' : 'Play'} size={16} /></button
				>
			</header>
			<div class="source">
				<ArabicText
					subtitle={clip}
					overlapEndWordIndex={row.overlap}
					bind:meaning={meanings[clip.id]}
					bind:active={active[clip.id]}
				/>
			</div>
			{#each nav.visible as edition (edition.name)}
				{#if clip.translations[edition.name]}
					<Translation
						{edition}
						subtitle={clip}
						bind:active={active[clip.id]}
						issues={nav.problems.get(clip.id)?.get(edition.name)}
						highlight={nav.checking && nav.matches(row, edition, nav.criterion)}
						meaning={meanings[clip.id]}
						previousSubtitle={previous instanceof SubtitleClip ? previous : undefined}
					/>
				{/if}
			{/each}
			{#if editor.focus && (!byVerse || row.position === row.group.size) && clip instanceof SubtitleClip && !editor.isTranslationWbwMappingMode}<p
					class="text-secondary text-center text-xs opacity-60"
				>
					{$labels.help()}
				</p>{/if}
		{/if}
	</section>
{/snippet}
<div
	class:speechDesk={nav.speech}
	id="translations-workspace"
	class="relative flex flex-col min-h-0 flex-1"
>
	{#if !nav.visible.length || !nav.current}
		<div class="m-auto flex flex-col items-center gap-4 p-5 text-center text-secondary">
			<Icon name="Languages" size={32} />
			{#if !nav.catalog.addedTranslationEditions.length}
				<h3 class="font-semibold text-primary">{$LL.editor.noTranslationsYetHeading()}</h3>
				<p>{$LL.editor.startByAdding()}</p>
				<button class="btn-accent mx-auto" onclick={add}
					><Icon name="Plus" />{$LL.translations.addTranslation()}</button
				>
			{:else if !nav.visible.length}
				<p>{$labels.hidden()}</p>
				<button class="btn-accent mx-auto" onclick={open}>{$labels.editions()}</button>
			{:else}
				<p>{$labels.empty()}</p>
				<button
					class="btn mx-auto"
					onclick={() => {
						nav.edition = '';
						nav.filter();
					}}>{$LL.editor.showAllSubtitles()}</button
				>
			{/if}
		</div>
	{:else if editor.focus}
		<div class="relative overflow-auto flex flex-col min-h-0 flex-1" bind:this={focusPane}>
			<div class="my-auto" class:wrap={nav.speech}>
				{#each focusRows as row (row.clip.id)}{@render passage(row)}{/each}
			</div>
		</div>
		<footer>
			{#if nav.speech && !canAdvance && pages[pageIndex + 1]}<small class="text-secondary"
					>{$labels.finishReview()}</small
				>{/if}
			{@render arrow(-1)}{@render arrow(1)}<small dir="ltr">{pageIndex + 1} / {pages.length}</small>
			{#if !editor.isTranslationWbwMappingMode}<button
					class="btn-accent ms-auto"
					title={shortcutTitle(
						!canAdvance && pages[pageIndex + 1]
							? $labels.finishReview()
							: nav.scope.map((e) => e.language + ' ' + (e.author || e.name)).join(', '),
						focusKeys?.FOCUS_NEXT_SUBTITLE.keys
					)}
					disabled={!canAdvance}
					onclick={() => move(1)}>{$labels.next()}<Icon name="ChevronRight" /></button
				>{/if}
		</footer>
	{:else}
		<Passages {nav} {covered}
			>{#snippet children(row)}<div
					class="wrap"
					class:joined={row.position > 1}
					class:continues={row.position < row.group.size}
				>
					{@render passage(row)}
				</div>{/snippet}</Passages
		>
	{/if}
</div>

<style>
	#translations-workspace > :global(.passages) {
		padding-top: calc(12px + var(--bar-space));
		scroll-padding-top: var(--bar-space);
	}
	.wrap {
		padding: 0 18px 20px;
	}
	section {
		border-radius: 10px;
		padding: 13px 15px;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
		max-width: 1100px;
		margin: auto;
		background: var(--bg-secondary);
		position: relative;
		transition: background 0.16s;
	}
	.wrap.continues {
		padding-bottom: 0;
	}
	.continues section {
		border-bottom-left-radius: 0;
		border-bottom-right-radius: 0;
	}
	.joined section {
		border-top: 1px solid var(--border-color);
		border-top-left-radius: 0;
		border-top-right-radius: 0;
	}
	section.focused {
		width: 100%;
		margin: auto;
		padding: 28px 5%;
		background: transparent;
		gap: 12px;
		--arabic-size: 38px;
		--word-size: 16px;
	}
	.focused + .focused {
		border-top: 1px solid var(--border-color);
		border-radius: 0;
	}
	header,
	footer,
	button {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
	}
	header {
		color: var(--accent-primary);
	}
	.focused header {
		justify-content: center;
		color: var(--text-primary);
		font-size: 15px;
		flex-wrap: wrap;
	}
	.play {
		color: var(--accent-primary);
		margin-inline-start: auto;
	}
	.focused .play {
		margin: 0;
	}
	.source {
		margin: var(--source-margin, 0 0 5px);
	}
	.focused .source {
		margin: 18px 0 4px;
	}
	section.speech {
		padding: 0;
		gap: 0;
		background: var(--bg-secondary);
		border: 1px solid var(--border-color);
		max-width: 1072px;
		overflow: clip;
		overflow-wrap: anywhere;
	}
	section.speech.current {
		border-color: color-mix(in srgb, var(--accent-primary) 44%, var(--border-color));
	}
	.speechDesk .wrap {
		padding: 0 28px 20px;
	}
	.speechDesk .my-auto {
		padding-block: 14px;
	}
	#translations-workspace.speechDesk > :global(.passages) {
		padding-top: calc(22px + var(--bar-space));
	}
	@container (max-width:680px) {
		.speechDesk .wrap {
			padding: 0 9px 14px;
		}
		.speechDesk .my-auto {
			padding-block: 10px;
		}
		#translations-workspace.speechDesk > :global(.passages) {
			padding-top: calc(11px + var(--bar-space));
		}
		.speechDesk footer {
			flex-wrap: wrap;
		}
		.speechDesk footer small:first-child {
			width: 100%;
			text-align: center;
		}
	}
	button {
		padding: 6px;
		min-height: 32px;
		min-width: 32px;
		justify-content: center;
		border-radius: 6px;
	}
	button:hover:not(.btn-accent, .playing) {
		background: var(--bg-accent);
	}
	button:disabled {
		opacity: 0.35;
	}
	.playing {
		background: var(--accent-primary);
		color: var(--bg-primary);
	}
	footer {
		padding: 9px 18px;
		border-top: 1px solid var(--border-color);
		background: var(--bg-secondary);
		color: var(--text-secondary);
	}
	.btn-accent {
		padding-inline: 14px;
	}
	@media (max-width: 1023px), (pointer: coarse) {
		button {
			min-height: 39px;
			min-width: 36px;
		}
		.wrap {
			padding: 0 8px 12px;
		}
		section {
			padding: 6px 8px 10px;
			gap: 7px;
			--arabic-size: 24px;
		}
		.source {
			margin: -8px 0 5px;
		}
		section.focused {
			padding: 16px 12px;
			--arabic-size: 30px;
		}
		.focused .source {
			margin: 5px 0 18px;
		}
		.focused header {
			font-size: 13px;
			gap: 3px;
		}
		footer {
			padding: 6px 10px;
		}
	}
</style>
