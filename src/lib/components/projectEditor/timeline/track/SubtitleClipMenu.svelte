<script lang="ts">
	import { editorSignal } from '$lib/editor/session/projectSession';
	import ClipCommands from '../ClipCommands.svelte';
	import { removeSubtitles, splitSubtitle } from '$lib/services/subtitles/SubtitleActions';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { quranAuthService } from '$lib/services/quran/QuranAuthService.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import toast from 'svelte-5-french-toast';

	import { tick } from 'svelte';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState, type QuickTimelineEditorMode } from '$lib/runes/globalState.svelte';
	import {
		computeWbwTimestampsForClips,
		isWbwTimestampClip
	} from '$lib/services/segmentation/review';
	import type { Track, SubtitleTrack } from '$lib/classes/timeline/tracks';
	import type { TimedSubtitle } from '$lib/classes/timeline/tracks/subtitles/SubtitleVisualMergeService';
	import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import {
		SubtitleClip,
		type PredefinedSubtitleClip
	} from '$lib/classes/timeline/clips/Clip.svelte';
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
		openTranslation?: (id: number, mode?: 'translation' | 'wbw') => void;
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
	const isMissingWbwTimestamps = $derived(
		isWbwTimestampClip(clip) && (clip.alignmentMetadata?.words.length ?? 0) === 0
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
	 * Ouvre l'éditeur rapide superposé à la timeline pour le clip courant.
	 * @param {QuickTimelineEditorMode} mode Mode d'ouverture demandé.
	 * @returns {Promise<void>}
	 */
	async function openQuickTimelineEditorFromContextMenu(
		mode: QuickTimelineEditorMode
	): Promise<void> {
		if (!isTimedSubtitle(clip)) return;

		await tick();

		globalState.openQuickTimelineEditor(clip.id, mode);
	}

	/**
	 * Ouvre l'editeur rapide de timestamps WBW sur le clip courant.
	 * @returns {Promise<void>}
	 */
	async function editWbwTimestampFromContextMenu(): Promise<void> {
		await openQuickTimelineEditorFromContextMenu('wbwTimestamp');
	}

	/**
	 * Calcule à la demande les timestamps WBW pour ce seul sous-titre via l'API du Universal Aligner.
	 * @returns {Promise<void>}
	 */
	async function generateWbwTimestampsFromContextMenu(): Promise<void> {
		if (!isWbwTimestampClip(clip)) return;

		await tick();

		const loadingToast = toast.loading($LL.editor.computingWordTimings());
		try {
			const { enriched } = await computeWbwTimestampsForClips([clip]);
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

	/**
	 * Ouvre l'editeur rapide de sous-titre sur le clip courant.
	 * @returns {Promise<void>}
	 */
	async function editSubtitleFromQuickEditorContextMenu(): Promise<void> {
		await openQuickTimelineEditorFromContextMenu('subtitle');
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

	/**
	 * Coupe le clip courant depuis le menu contextuel.
	 * Sans Ctrl, on prefere une coupe alignee sur les mots WBW.
	 * Avec Ctrl, on force la position exacte du curseur.
	 *
	 * @param {MouseEvent} event Evenement de clic du menu.
	 * @returns {Promise<void>}
	 */
	async function splitSubtitleFromContextMenu(event: MouseEvent): Promise<void> {
		if (!isTimedSubtitle(clip)) return;

		await splitSubtitle(clip, { forceExactCursor: event.ctrlKey || event.metaKey });
	}
	const keys = $derived(globalState.settings?.shortcuts.SUBTITLES_EDITOR);
	const tab = $derived(globalState.currentProject!.projectEditorState.currentTab);
	const quickEdit = $derived(tab === ProjectEditorTabs.Translations ? undefined : keys);
</script>

{#if openTranslation}
	<div class="scope" dir="auto">{name}</div>
	<Item
		shortcut={clip.type === 'Subtitle' ? quickEdit?.EDIT_TRANSLATION_AT_CURSOR?.keys : undefined}
		onclick={() => openTranslation?.(clip.id)}
	>
		<div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">translate</span
			>{$LL.editor.editTranslationContext()}
		</div>
	</Item>
	{#if clip.type === 'Subtitle'}
		<Item
			shortcut={quickEdit?.EDIT_WBW_STYLE_AT_CURSOR?.keys}
			onclick={() => openTranslation?.(clip.id, 'wbw')}
		>
			<div class="btn-icon">
				<span class="material-icons-outlined text-sm mr-1">format_color_text</span
				>{$LL.editor.editWbwStyleContext()}
			</div>
		</Item>
	{/if}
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
		shortcut={[...(keys?.SPLIT_SUBTITLE?.keys ?? []), ...(keys?.SPLIT_SUBTITLE_EXACT?.keys ?? [])]}
		onclick={splitSubtitleFromContextMenu}
		><div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">call_split</span
			>{$LL.editor.splitSubtitleContext()}
		</div></Item
	>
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
{#if !openTranslation && isMissingWbwTimestamps}
	<hr />
	<Item shortcut={keys?.REFETCH_WBW_TIMESTAMPS?.keys} onclick={generateWbwTimestampsFromContextMenu}
		><div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">auto_awesome</span
			>{$LL.settings.shortcutAction.REFETCH_WBW_TIMESTAMPS()}
		</div></Item
	>
{/if}
{#if !openTranslation && clip.type === 'Subtitle'}
	<hr />
	<Item
		shortcut={[
			...(quickEdit?.EDIT_SUBTITLE_AT_CURSOR?.keys ?? []),
			...(tab === ProjectEditorTabs.SubtitlesEditor
				? []
				: (quickEdit?.EDIT_LAST_SUBTITLE?.keys ?? []))
		]}
		onclick={editSubtitleFromQuickEditorContextMenu}
		><div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">subtitles</span
			>{$LL.editor.editSubtitleContext()}
		</div></Item
	>
	<Item
		shortcut={quickEdit?.EDIT_WBW_TIMESTAMP_AT_CURSOR?.keys}
		onclick={editWbwTimestampFromContextMenu}
		><div class="btn-icon">
			<span class="material-icons-outlined text-sm mr-1">timeline</span
			>{$LL.editor.editWbwTimestampContext()}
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
