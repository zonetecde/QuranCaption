<script lang="ts">
	import { editorSignal } from '$lib/editor/session/projectSession';
	import ClipCommands from '../ClipCommands.svelte';
	import { handleSplitSubtitle } from '../timelineActions';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { removeSubtitles } from '$lib/services/subtitles/SubtitleActions';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { quranAuthService } from '$lib/services/quran/QuranAuthService.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import toast from 'svelte-5-french-toast';

	import { tick } from 'svelte';
	import { localTimingLabels } from '$lib/i18n/localTiming';
	import { cancelWbwRealign } from '$lib/services/segmentation/auto-realign.svelte';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		computeWbwTimestampsForClips,
		isWbwTimestampClip
	} from '$lib/services/segmentation/review';
	import type { Track, SubtitleTrack } from '$lib/classes/timeline/tracks';
	import type { TimedSubtitle } from '$lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService';
	import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { SubtitleClip, PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	let {
		clip,
		track,
		layer,
		joined,
		openTranslation,
		editSubtitle,
		editStyle
	}: {
		clip: TimedSubtitle | PredefinedSubtitleClip;
		track: Track;
		layer: string;
		joined: boolean;
		openTranslation?: (id: number) => void;
		editSubtitle: () => void;
		editStyle: () => void;
	} = $props();
	const content = $derived(globalState.currentProject!.content);
	const name = $derived(
		content.timeline.translations[layer]?.name ||
			content.projectTranslation.addedTranslationEditions.find((e) => e.name === layer)?.author ||
			layer
	);
	const canBookmarkWithQuran = $derived(() => quranAuthService.publicState.status === 'connected');
	const canComputeTimings = $derived(
		isWbwTimestampClip(clip) &&
			(clip instanceof SubtitleClip || !clip.alignmentMetadata?.words.length)
	);
	/** @returns {void} Supprime le segment commun après fermeture du menu. */
	function removeSubtitle(): void {
		// Laisser le menu contextuel se fermer avant de retirer son élément.
		const project = globalState.currentProject;
		if (!project) return;
		const signal = editorSignal(project);
		const target = clip;
		setTimeout(() => {
			if (!signal?.aborted && project === globalState.currentProject)
				removeSubtitles(project, target);
		}, 0);
	}

	/**
	 * Calcule les repères du sous-titre ciblé sans déplacer le curseur.
	 * @returns {Promise<void>}
	 */
	async function generateWbwTimestampsFromContextMenu(): Promise<void> {
		const target = clip;
		const project = globalState.currentProject;
		if (!project || track.locked || !isWbwTimestampClip(target)) return;
		await tick();
		if (
			target instanceof SubtitleClip &&
			target.wbwTimestampsManuallyEdited &&
			!(await ModalManager.confirmModal($localTimingLabels.localTimingReplace()))
		)
			return;
		if (project !== globalState.currentProject || track.locked) return;
		if (target instanceof SubtitleClip) cancelWbwRealign([target]);

		const loadingToast = toast.loading($LL.editor.computingWordTimings());
		try {
			const { enriched } = await computeWbwTimestampsForClips([target], { replaceManual: true });
			if (enriched > 0) {
				toast.success($LL.editor.wordTimingsReady(), { id: loadingToast });
				globalState.currentProject?.detail.updateVideoDetailAttributes(
					globalState.currentProject.content.timeline
				);
				globalState.updateVideoPreviewUI();
			} else {
				toast.error($LL.editor.failedToComputeWbwTimestamps(), { id: loadingToast });
			}
		} catch (error) {
			console.error('[WBW] Failed to generate timestamps for clip:', error);
			toast.error($LL.editor.failedToComputeWbwTimestamps(), { id: loadingToast });
		}
	}

	/** @returns {Promise<void>} Ajoute le verset à la collection. */
	async function bookmarkVerseFromContextMenu(): Promise<void> {
		if (!canBookmarkWithQuran()) return;
		if (!(clip instanceof SubtitleClip)) return;

		await tick();
		await ModalManager.bookmarkVerseModal(clip.surah, clip.verse);
	}

	/**
	 * Retire le merge visuel du groupe du clip courant.
	 * @returns {Promise<void>}
	 */
	async function unmergeVisualGroupFromContextMenu(): Promise<void> {
		if (!isTimedSubtitle(clip) || !clip.visualMerges[layer]) return;

		await tick();
		(track as SubtitleTrack).unmergeVisualGroup(clip.visualMerges[layer], layer);
		globalState.updateVideoPreviewUI();
	}

	const keys = $derived(globalState.settings?.shortcuts.SUBTITLES_EDITOR);
	const tab = $derived(globalState.currentProject!.projectEditorState.currentTab);
</script>

{#if openTranslation}
	<div class="scope" dir="auto">{name}</div>
	{#if clip instanceof PredefinedSubtitleClip}<Item onclick={() => openTranslation?.(clip.id)}>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">translate</span
				>{$LL.editor.editTranslationContext()}
			</div>
		</Item>{/if}
{/if}
{#if joined}
	<Item onclick={unmergeVisualGroupFromContextMenu}
		><div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">link_off</span>{$LL.editor.unmergeGroup()}
		</div></Item
	>
{/if}
{#if openTranslation}<hr />
	<div class="scope">{$LL.editor.touchTimeline.timingSource()}</div>{/if}
<ClipCommands {track} id={clip.id} />
{#if !openTranslation && tab === ProjectEditorTabs.Style && (clip.type === 'Subtitle' || clip.type === 'Pre-defined Subtitle')}
	<Item onclick={() => editStyle()}
		><div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">auto_fix_high</span
			>{$LL.editor.editStyleContext()}
		</div></Item
	>
{/if}
{#if !openTranslation && tab === ProjectEditorTabs.SubtitlesEditor && clip.type !== 'Subtitle'}
	<Item shortcut={keys?.EDIT_LAST_SUBTITLE?.keys} onclick={editSubtitle}
		><div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">edit</span
			>{$LL.editor.editSubtitleContext()}
		</div></Item
	>
{/if}
{#if clip.type === 'Subtitle'}
	<Item
		disabled={track.locked}
		submenuLabel={$LL.editor.splitSubtitleContext()}
		onclick={() => handleSplitSubtitle('words', clip)}
	>
		<div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">call_split</span>
			{$LL.editor.splitSubtitleContext()}
		</div>
		{#snippet submenu()}
			<Item shortcut={keys?.SPLIT_SUBTITLE.keys} onclick={() => handleSplitSubtitle('words', clip)}>
				{$touchTimeline.splitByWords()}
			</Item>
			<Item
				shortcut={keys?.SPLIT_SUBTITLE_AT_CURSOR.keys}
				onclick={() => handleSplitSubtitle('cursor', clip)}
			>
				{$LL.editor.touchTimeline.exactSplit()}
			</Item>
			<Item
				shortcut={keys?.SPLIT_SUBTITLE_EXACT.keys}
				onclick={() => handleSplitSubtitle('keep', clip)}
			>
				{$touchTimeline.splitKeepText()}
			</Item>
		{/snippet}
	</Item>
{/if}
<Item shortcut={keys?.REMOVE_SUBTITLE_AT_CURSOR?.keys} onclick={removeSubtitle}
	><div class="btn-icon">
		<span class="material-icons-outlined text-sm mr-1">remove</span
		>{$LL.editor.removeSubtitleContext()}
	</div></Item
>
{#if clip instanceof SubtitleClip && canBookmarkWithQuran()}
	<hr />
	<Item
		onclick={bookmarkVerseFromContextMenu}
		disabled={!canBookmarkWithQuran()}
		title={!canBookmarkWithQuran()
			? $LL.editor.connectQuranComFirst()
			: $LL.editor.addVerseToCollection()}
		><div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">bookmark_add</span
			>{$LL.editor.bookmarkContext()}
		</div></Item
	>
{/if}
{#if !openTranslation && canComputeTimings}
	<hr />
	<Item
		disabled={track.locked}
		shortcut={keys?.REFETCH_WBW_TIMESTAMPS?.keys}
		onclick={generateWbwTimestampsFromContextMenu}
		><div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">auto_awesome</span
			>{$LL.settings.shortcutAction.REFETCH_WBW_TIMESTAMPS()}
		</div></Item
	>
{/if}

<style>
	.scope {
		padding: 5px 12px;
		max-width: 22rem;
		overflow-wrap: anywhere;
		font-size: 12px;
		font-weight: 600;
		color: var(--text-secondary);
	}
</style>
