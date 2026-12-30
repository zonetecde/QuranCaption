<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { withSelectedFile } from '$lib/platform/files';
	import { slide } from 'svelte/transition';
	import { open } from '@tauri-apps/plugin-dialog';
	import { readTextFile } from '@tauri-apps/plugin-fs';
	import { Edition } from '$lib/classes/translations/Edition';
	import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { removeAllSubtitles } from '$lib/components/projectEditor/timeline/timelineActions';
	import NormalizeAudioMenu from '../projectEditor/timeline/NormalizeAudioMenu.svelte';
	import {
		matchSrtCuesToClips,
		parseSrtTranslation
	} from '$lib/services/translations/SrtTranslationImportService';
	import ModalManager from '../modals/ModalManager';
	import { WaveformService } from '$lib/services/media/WaveformService.svelte.js';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import toast from 'svelte-5-french-toast';

	let showToolsPopover = $state(false);
	$effect(() => {
		if (globalState.uiState.searchPanel === 'menu') showToolsPopover = true;
	});
	let mergeAcrossVerses = $state(false);
	let audioEffectsLabel = $derived(get(LL).tools.audioEffects());
	let mediaSpeedLabel = $derived(get(LL).tools.mediaSpeed());
	const mergeLabels = $derived([
		['arabic', $LL.editor.mergeArabic()],
		...(globalState.currentProject?.content.projectTranslation.addedTranslationEditions ?? []).map(
			(e) => [e.name, e.author || e.title || e.name]
		),
		['*', $LL.editor.mergeBoth()]
	]);

	/** @param {HTMLElement} node Menu ancré au bouton des outils.
	 * @returns {{destroy: () => void}} Retire le suivi de la fenêtre à la fermeture. */
	function fitToolsMenu(node: HTMLElement) {
		const viewport = window.visualViewport;
		/** @returns {void} Réserve une marge autour du menu, même dans le sous-menu du projet. */
		function position(): void {
			node.style.translate = '';
			const scale = Number(getComputedStyle(node).getPropertyValue('--ui-scale')) || 1;
			const width = (viewport?.width ?? window.innerWidth) / scale;
			const height = (viewport?.height ?? window.innerHeight) / scale;
			node.style.maxWidth = Math.max(0, width - 16) + 'px';
			const rect = node.getBoundingClientRect();
			const x = Math.max(8 - rect.left / scale, Math.min(0, width - 8 - rect.right / scale));
			const top = Math.max(8, Math.min(rect.top / scale, height - 180));
			node.style.translate = x + 'px ' + (top - rect.top / scale) + 'px';
			node.style.maxHeight = 'calc(' + (height - top - 8) + 'px - var(--modal-bottom, 0px))';
		}
		position();
		window.addEventListener('resize', position);
		viewport?.addEventListener('resize', position);
		return {
			/** @returns {void} Arrête le suivi du menu. */
			destroy() {
				window.removeEventListener('resize', position);
				viewport?.removeEventListener('resize', position);
			}
		};
	}

	function handleClickOutside(event: Event) {
		if (!showToolsPopover) return;

		const toolsButton = document.getElementById('tools-popover-button');
		const toolsPopover = document.getElementById('tools-popover');

		if (
			toolsButton &&
			toolsPopover &&
			!(event.target instanceof Element && event.target.closest('.context-menu')) &&
			!toolsButton.contains(event.target as Node) &&
			!toolsPopover.contains(event.target as Node)
		) {
			showToolsPopover = false;
		}
	}

	function runAction(action: () => void) {
		showToolsPopover = false;
		action();
	}

	/**
	 * Ferme le menu et lance la fusion visuelle des sous-titres sur la timeline.
	 * @param {string} mode Mode de fusion choisi.
	 * @returns {void}
	 */
	function mergeAllSubtitles(mode: string): void {
		runAction(() => globalState.getSubtitleTrack.applyVisualMergeToAll(mode, mergeAcrossVerses));
	}

	/**
	 * Importe une traduction SRT et l'associe aux sous-titres du projet par timecodes.
	 * @returns {Promise<void>} Promise résolue après l'import ou l'annulation.
	 */
	async function importSrtTranslation(): Promise<void> {
		const project = globalState.currentProject;
		if (!project) return;

		try {
			const selection = await open({
				multiple: false,
				directory: false,
				filters: [{ name: get(LL).tools.srtFileFilter(), extensions: ['srt'] }]
			});

			if (!selection || Array.isArray(selection)) return;

			const fileName = selection.split(/[\\/]/).pop() || 'SRT';
			const cues = parseSrtTranslation(await withSelectedFile(selection, readTextFile));
			if (project !== globalState.currentProject) return;
			const subtitles = globalState.getSubtitleClips;
			if (subtitles.length === 0) {
				toast.error(get(LL).tools.srtNoSubtitles());
				return;
			}

			const matches = matchSrtCuesToClips(cues, subtitles);
			if (matches.length === 0) {
				toast.error(get(LL).tools.srtNoMatches());
				return;
			}

			const projectTranslation = project.content.projectTranslation;
			let editionName = fileName;
			let duplicateIndex = 2;
			while (
				projectTranslation.addedTranslationEditions.some((item) => item.name === editionName)
			) {
				editionName = `${fileName} (${duplicateIndex})`;
				duplicateIndex += 1;
			}

			const availableLanguages = Object.keys(translationCatalog.availableTranslations).sort();
			if (!availableLanguages.length)
				return void toast.error(get(LL).editor.noTranslationsAvailable());
			const { history } = getProjectSession(project);
			const valid = history.checkpoint();
			const language = await ModalManager.inputModal(
				fileName,
				'',
				undefined,
				get(LL).common.language(),
				availableLanguages
			);
			if (!language || project !== globalState.currentProject || !valid()) return;
			const direction =
				translationCatalog.availableTranslations[language]?.translations?.[0]?.direction || 'ltr';
			const edition = new Edition(
				`srt-${Date.now()}`,
				editionName,
				editionName,
				language,
				direction,
				'srt-import',
				get(LL).tools.importSrtTranslation(),
				'',
				''
			);

			const byId = new Map(subtitles.map((clip) => [clip.id, clip]));
			const styles = await project.content.videoStyle.prepareStylesForEdition(edition);
			if (project !== globalState.currentProject || !valid()) return;
			history.track(get(LL).tools.importSrtTranslation(), () => {
				projectTranslation.addedTranslationEditions.push(edition);
				for (const match of matches) {
					const subtitle = byId.get(match.clipId);
					if (subtitle) {
						subtitle.translations[edition.name] = new VerseTranslation(match.text, 'fetched');
					}
				}

				if (styles) project.content.videoStyle.styles.push(styles);
				project.content.projectTranslation.updateProjectPercentage(project, edition);
			});
			await ProjectService.saveAndIndex(project);
			if (project !== globalState.currentProject) return;

			globalState.updateVideoPreviewUI();
			toast.success(
				get(LL).tools.srtImportSuccess({ count: matches.length, fileName: edition.name })
			);
		} catch (error) {
			console.error('Error importing SRT translation:', error);
			toast.error(get(LL).tools.srtImportError());
		}
	}
</script>

<svelte:window on:click={handleClickOutside} />

<div class="relative">
	<button
		id="tools-popover-button"
		class="w-10 cursor-pointer rounded-full hover:bg-gray-700"
		type="button"
		onclick={(event) => {
			event.stopPropagation();
			showToolsPopover = !showToolsPopover;
		}}
		aria-haspopup="dialog"
		aria-expanded={showToolsPopover}
	>
		<span class="material-icons pt-2">construction</span>
	</button>
	{#if showToolsPopover}
		<div
			id="tools-popover"
			use:fitToolsMenu
			class="absolute end-0 top-full z-50 mt-2 w-56 overflow-y-auto rounded-lg border border-color bg-primary py-2 shadow-xl"
			transition:slide
		>
			<div class="px-4 py-2">
				<div class="mb-2 flex items-center gap-3 text-start text-sm text-secondary">
					<span class="material-icons text-lg text-accent">speed</span>
					{$LL.editor.playbackSpeed()}
				</div>
				<div class="grid grid-cols-5 gap-1">
					{#each [0.75, 1, 1.5, 1.75, 2] as speed (speed)}
						<button
							class="rounded py-1 text-xs transition-colors {globalState.getVideoPreviewState
								.playbackSpeed === speed
								? 'bg-accent-primary text-black'
								: 'bg-secondary text-secondary hover:bg-accent'}"
							onclick={(event) => {
								event.stopPropagation();
								globalState.getVideoPreviewState.playbackSpeed = speed;
								globalState.getSubtitlesEditorState.playbackSpeed = speed;
							}}
						>
							{speed}x
						</button>
					{/each}
				</div>
			</div>

			<button
				class="w-full text-start px-4 py-2 text-sm text-secondary transition-colors flex items-center gap-3"
				onclick={(event) => {
					event.stopPropagation();
					runAction(() => ModalManager.shiftSubtitlesModal());
				}}
			>
				<span class="material-icons text-lg text-accent">move_down</span>
				{$LL.tools.shiftAllSubtitles()}
			</button>
			{#if globalState.currentProject?.kind === 'speech'}
				<button
					class="w-full text-start px-4 py-2 text-sm text-secondary transition-colors flex items-center gap-3"
					onclick={(event) => {
						event.stopPropagation();
						runAction(() => ModalManager.speechToTextModal());
					}}
				>
					<span class="material-icons text-lg text-accent">mic</span>
					{$LL.editor.speechToText.title()}
				</button>
				<button
					class="w-full text-start px-4 py-2 text-sm text-secondary transition-colors flex items-center gap-3"
					onclick={(event) => {
						event.stopPropagation();
						runAction(() => ModalManager.correctTranscriptionModal());
					}}
				>
					<span class="material-icons text-lg text-accent">spellcheck</span>
					{$LL.editor.subtitleCorrection.title()}
				</button>
				<button
					class="w-full text-start px-4 py-2 text-sm text-secondary transition-colors flex items-center gap-3"
					onclick={(event) => {
						event.stopPropagation();
						runAction(() => ModalManager.rearrangeSubtitlesModal());
					}}
				>
					<span class="material-icons text-lg text-accent">reorder</span>
					{$LL.editor.speechToText.rearrangeTitle()}
				</button>
				<button
					class="w-full text-start px-4 py-2 text-sm text-secondary transition-colors flex items-center gap-3"
					onclick={(event) => {
						event.stopPropagation();
						runAction(() => ModalManager.detectReferencesModal());
					}}
				>
					<span class="material-icons text-lg text-accent">format_quote</span>
					{$LL.editor.referenceDetection.title()}
				</button>
			{:else}
				<details>
					<summary
						class="flex cursor-pointer items-center gap-3 px-4 py-2 text-start text-sm text-secondary"
					>
						<span class="material-icons text-lg text-accent" aria-hidden="true">merge_type</span>
						{$LL.tools.mergeAllSubtitles()}
						<span class="material-icons ms-auto text-base" aria-hidden="true">expand_more</span>
					</summary>
					<div class="space-y-1 px-4 pb-2">
						<Select
							label={$LL.tools.mergeVerseScope()}
							class="w-full"
							bind:value={mergeAcrossVerses}
							options={[
								{ value: false, label: $LL.tools.mergeSameVerse() },
								{ value: true, label: $LL.tools.mergeAcrossVerses() }
							] as const}
						/>
						{#each mergeLabels as [mode, label] (mode)}
							<button
								type="button"
								class="w-full rounded px-2 py-1 text-start text-sm text-secondary hover:bg-accent"
								onclick={() => mergeAllSubtitles(mode)}
							>
								{label}
							</button>
						{/each}
					</div>
				</details>

				<button
					class="w-full text-start px-4 py-2 text-sm text-secondary transition-colors flex items-center gap-3"
					onclick={(event) => {
						event.stopPropagation();
						runAction(() => {
							void importSrtTranslation();
						});
					}}
				>
					<span class="material-icons text-lg text-accent">subtitles</span>
					{$LL.tools.importSrtTranslation()}
				</button>

				<button
					class="w-full text-start px-4 py-2 text-sm text-secondary transition-colors flex items-center gap-3"
					onclick={(event) => {
						event.stopPropagation();
						runAction(() => ModalManager.hifzRepetitionModal());
					}}
				>
					<span class="material-icons text-lg text-accent">repeat</span>
					{$LL.tools.hifzRepetition()}
				</button>
			{/if}
			<button
				class="w-full text-start px-4 py-2 text-sm text-secondary transition-colors flex items-center gap-3"
				onclick={(event) => {
					event.stopPropagation();
					runAction(() => ModalManager.audioCutterModal());
				}}
			>
				<span class="material-icons text-lg text-accent">content_cut</span>
				{$LL.tools.assetTrimmer()}
			</button>

			<button
				class="w-full text-start px-4 py-2 text-sm text-secondary transition-colors flex items-center gap-3"
				onclick={(event) => {
					event.stopPropagation();
					runAction(() => ModalManager.mediaSpeedModal());
				}}
			>
				<span class="material-icons text-lg text-accent">speed</span>
				{mediaSpeedLabel}
			</button>

			<button
				class="w-full text-start px-4 py-2 text-sm text-secondary transition-colors flex items-center gap-3"
				onclick={(event) => {
					event.stopPropagation();
					runAction(() => ModalManager.audioEffectsModal());
				}}
			>
				<span class="material-icons text-lg text-accent">spatial_audio</span>
				{audioEffectsLabel}
			</button>

			<NormalizeAudioMenu onselect={() => (showToolsPopover = false)}>
				{#snippet trigger(show)}
					<button
						class="w-full text-start px-4 py-2 text-sm text-secondary transition-colors flex items-center gap-3"
						aria-haspopup="menu"
						onclick={show}
					>
						<span class="material-icons text-lg text-accent" aria-hidden="true">equalizer</span>
						{$LL.tools.normalizeAudio()}
						<span class="material-icons ms-auto" aria-hidden="true">expand_more</span>
					</button>
				{/snippet}
			</NormalizeAudioMenu>

			{#if globalState.currentProject?.kind === 'recitation'}
				<button
					class="w-full text-start px-4 py-2 text-sm text-secondary transition-colors flex items-center gap-3"
					onclick={(event) => {
						event.stopPropagation();
						runAction(() => ModalManager.verseRangeCropModal());
					}}
				>
					<span class="material-icons text-lg text-accent">crop</span>
					{$LL.tools.selectAyahRange()}
				</button>
			{/if}
			<button
				class="w-full text-start px-4 py-2 text-sm text-secondary transition-colors flex items-center gap-3"
				onclick={(event) => {
					event.stopPropagation();
					runAction(() => WaveformService.clearAllCache());
				}}
			>
				<span class="material-icons text-lg text-accent">graphic_eq</span>
				{$LL.editor.regenerateWaveforms()}
			</button>

			<button
				class="w-full text-start px-4 py-2 text-sm text-red-300 transition-colors flex items-center gap-3"
				onclick={(event) => {
					event.stopPropagation();
					runAction(removeAllSubtitles);
				}}
			>
				<span class="material-icons text-lg text-red-400">delete_sweep</span>
				{$LL.editor.removeAllSubtitles()}
			</button>
		</div>
	{/if}
</div>
