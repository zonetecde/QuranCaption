<script lang="ts">
	import ModalManager from '$lib/components/modals/ModalManager';
	import { translationCatalog } from '$lib/services/translationCatalog.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import { withSelectedFile } from '$lib/platform/files';
	import { Edition } from '$lib/classes';
	import { globalState } from '$lib/runes/main.svelte';
	import { AnalyticsService } from '$lib/services/AnalyticsService';
	import { projectTask } from '$lib/services/providers/projectTask';
	import {
		QdcTranslationService,
		type QdcAvailableTranslationsMap,
		type TranslationLanguageData
	} from '$lib/services/QdcTranslationService';
	import { open } from '@tauri-apps/plugin-dialog';
	import { readTextFile } from '@tauri-apps/plugin-fs';
	import { onMount } from 'svelte';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';

	let { close } = $props();
	const project = globalState.currentProject!;
	const isCurrent = projectTask(project);
	let selectedTranslations: Edition[] = $state([]);
	let searchQuery: string = $state('');
	let translationPreviews: Record<string, Record<string, string>> = $state({});
	let isLoadingPreview = $state(false);
	let isImportingTxt = $state(false);
	let showTxtImportHelp = $state(false);
	let txtImportError: string | null = $state(null);
	let activeTranslationsTab = $state<'quran-api' | 'quran-com-api'>('quran-api');
	let qdcTranslations = $state<QdcAvailableTranslationsMap>({});
	let isLoadingQdcTranslations = $state(false);
	let qdcTranslationsError: string | null = $state(null);

	type AvailableTranslationsMap = Record<string, TranslationLanguageData>;

	// Helper function to check if a translation is selected
	function isTranslationSelected(translation: Edition): boolean {
		return selectedTranslations.some((t) => t.name === translation.name);
	}

	// Toggle translation selection
	function toggleTranslationSelection(translation: Edition) {
		if (isTranslationSelected(translation)) {
			// Remove from selection
			selectedTranslations = selectedTranslations.filter((t) => t.name !== translation.name);
			delete translationPreviews[translation.name];
		} else {
			// Add to selection
			selectedTranslations = [...selectedTranslations, translation];
			// Load preview for this translation
			loadTranslationPreview(translation);
		}
	}

	// Load preview for a specific translation
	async function loadTranslationPreview(translation: Edition) {
		if (translationPreviews[translation.name]) return; // Already loaded

		isLoadingPreview = true;
		try {
			const preview =
				await project.content.projectTranslation.getAllProjectSubtitlesTranslationsForProject(
					project,
					translation,
					undefined,
					{ isCurrent }
				);
			translationPreviews[translation.name] = preview;
		} catch (_error) {
			delete translationPreviews[translation.name];
		}
		isLoadingPreview = false;
	}

	/**
	 * Charge les traductions Quran.com API pour le second onglet.
	 */
	async function loadQdcTranslations(): Promise<void> {
		if (Object.keys(qdcTranslations).length > 0) return;

		isLoadingQdcTranslations = true;
		qdcTranslationsError = null;
		try {
			qdcTranslations = await QdcTranslationService.getAvailableTranslations(
				translationCatalog.availableTranslations as AvailableTranslationsMap
			);
			translationCatalog.qdcAvailableTranslations = qdcTranslations;
		} catch (error) {
			qdcTranslationsError = get(LL).editor.qdcApiUnavailable();
			console.error('Error loading QDC translations:', error);
		} finally {
			isLoadingQdcTranslations = false;
		}
	}

	/**
	 * Filtre un groupe de traductions selon la recherche courante.
	 * @param translationsMap Les traductions a filtrer.
	 * @returns Les traductions filtrées.
	 */
	function filterTranslationsMap(
		translationsMap: AvailableTranslationsMap
	): AvailableTranslationsMap {
		if (!searchQuery) return translationsMap;

		const filtered: AvailableTranslationsMap = {};
		const query = searchQuery.toLowerCase();

		for (const [language, data] of Object.entries(translationsMap)) {
			if (language.toLowerCase().includes(query)) {
				filtered[language] = data;
				continue;
			}

			const matchingTranslations = data.translations.filter((translation) =>
				translation.author.toLowerCase().includes(query)
			);
			if (matchingTranslations.length === 0) continue;

			filtered[language] = {
				...data,
				translations: matchingTranslations
			};
		}

		return filtered;
	}

	const filteredQuranApiTranslations = $derived(() =>
		filterTranslationsMap(translationCatalog.availableTranslations as AvailableTranslationsMap)
	);
	const filteredQdcTranslations = $derived(() => filterTranslationsMap(qdcTranslations));
	const activeFilteredTranslations = $derived(() =>
		activeTranslationsTab === 'quran-api'
			? filteredQuranApiTranslations()
			: filteredQdcTranslations()
	);
	async function addTranslationButtonClick() {
		if (selectedTranslations.length > 0) {
			try {
				if (
					!isCurrent() ||
					selectedTranslations.some((translation) => !translationPreviews[translation.name])
				) {
					toast.error(get(LL).translations.failedToAddTranslations());
					return;
				}
				const selected: Edition[] = [];
				const translations = project.content.projectTranslation;
				for (const edition of selectedTranslations) {
					if (
						!translations.addedTranslationEditions.some((e) => e.name === edition.name) ||
						(await ModalManager.confirmModal(
							get(LL).translations.translationAdded({ author: edition.author })
						))
					)
						selected.push(edition);
					if (!isCurrent()) return;
				}
				const added = await translations.addEditions(project, selected, translationPreviews, true);
				for (const translation of added) {
					AnalyticsService.trackTranslationAdded(
						activeTranslationsTab === 'quran-api' ? 'quran_api' : 'qdc',
						translation.language,
						translation.key
					);
				}
				close();
			} catch (error) {
				toast.error(get(LL).translations.failedToAddTranslations());
				console.error('Error adding translations:', error);
			}
		}
	}

	function cleanTxtLine(line: string): string {
		// Keep the verse line exactly as provided by user (including verse numbers in text).
		return line.replace(/^\uFEFF/, '').trim();
	}

	async function importTranslationFromTxt() {
		showTxtImportHelp = true;
		txtImportError = null;

		if (isImportingTxt) return;

		try {
			isImportingTxt = true;

			const selection = await open({
				multiple: false,
				directory: false,
				filters: [{ name: 'Text', extensions: ['txt'] }]
			});

			if (!selection || Array.isArray(selection) || !isCurrent()) return;

			const quranSubtitles = globalState.getSubtitleClips.filter(
				(subtitle) => subtitle.surah > 0 && subtitle.verse > 0
			);

			if (quranSubtitles.length === 0) {
				throw new Error('No Quran verses found in this project.');
			}

			const surahSet = new Set<number>(quranSubtitles.map((subtitle) => subtitle.surah));
			if (surahSet.size !== 1) {
				throw new Error(
					'TXT import supports only one surah at a time. Please use a project containing a single surah.'
				);
			}

			const surah = Array.from(surahSet)[0];
			const neededVerseNumbers = Array.from(
				new Set<number>(quranSubtitles.map((subtitle) => subtitle.verse))
			).sort((a, b) => a - b);

			const rawFile = await withSelectedFile(selection, readTextFile);
			const normalized = rawFile.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
			const lines = normalized.split('\n');
			if (lines.length > 0 && lines[lines.length - 1].trim() === '') {
				lines.pop();
			}
			const cleanedLines = lines.map(cleanTxtLine);

			const missingVerses: number[] = [];
			const downloadedTranslations: Record<string, string> = {};

			for (const verse of neededVerseNumbers) {
				const txtLine = cleanedLines[verse - 1];
				if (!txtLine || txtLine.trim() === '') {
					missingVerses.push(verse);
					continue;
				}
				downloadedTranslations[`${surah}:${verse}`] = txtLine;
			}

			if (missingVerses.length > 0) {
				throw new Error(`Missing lines for verses: ${missingVerses.join(', ')}`);
			}

			const availableLanguages = Object.keys(translationCatalog.availableTranslations);
			if (availableLanguages.length === 0) {
				throw new Error(get(LL).editor.noTranslationsAvailable());
			}
			const language = availableLanguages.includes('English') ? 'English' : availableLanguages[0];
			const direction =
				translationCatalog.availableTranslations[language]?.translations?.[0]?.direction || 'ltr';

			const now = new Date();
			const uniqueSuffix = now.getTime();
			const formattedTime = now.toLocaleTimeString([], {
				hour: '2-digit',
				minute: '2-digit',
				second: '2-digit'
			});

			const edition = new Edition(
				`txt-manual-${uniqueSuffix}`,
				`txt-manual-${uniqueSuffix}`,
				`TXT Import S${surah} (${formattedTime})`,
				language,
				direction,
				'manual-txt-import',
				'Manual txt import (one line per verse, without basmala)',
				'',
				''
			);

			if (!isCurrent()) return;
			const added = await project.content.projectTranslation.addEditions(project, [edition], {
				[edition.name]: downloadedTranslations
			});

			if (added.length) {
				AnalyticsService.trackTranslationAdded('manual_txt', edition.language);
			}

			toast.success(
				get(LL).translations.txtImportSuccess({ count: neededVerseNumbers.length, surah })
			);
			close();
		} catch (error: unknown) {
			txtImportError =
				error && typeof error === 'object' && 'message' in error
					? String((error as { message?: unknown }).message ?? '')
					: get(LL).translations.failedToImportTxt();
			if (!txtImportError) {
				txtImportError = get(LL).translations.failedToImportTxt();
			}
			toast.error(txtImportError);
			console.error('Error importing txt translation:', error);
		} finally {
			isImportingTxt = false;
		}
	}

	let recentTranslations: Edition[] = $state([]);

	onMount(async () => {
		await loadQdcTranslations();

		// Récupérer les éditions de traduction des 10 derniers projets ouverts (pour avoir des traductions récentes)
		const recentProjects = globalState.userProjectsDetails
			.filter((p) => p.updatedAt)
			.sort((a, b) => b.updatedAt!.getTime() - a.updatedAt!.getTime())
			.slice(0, 10);

		const recentEditionsSet = new Set<string>();
		for (const projectDetail of recentProjects) {
			if (projectDetail.id === globalState.currentProject?.detail.id) continue; // Skip current project

			for (const editionName of Object.keys(projectDetail.translations)) {
				if (!recentEditionsSet.has(editionName)) {
					const edition = translationCatalog.getEditionFromAuthor(editionName);
					if (edition) {
						recentTranslations.push(edition);
						recentEditionsSet.add(editionName);
					}
				}
			}
		}
	});
</script>

<div
	use:androidBackButton={() => {
		if (!isImportingTxt) close();
	}}
	class="add-translation bg-secondary border-color border rounded-2xl w-[800px] h-[700px] max-w-full max-h-full shadow-2xl shadow-black flex flex-col relative overflow-hidden"
>
	<!-- Header with gradient background -->
	<div
		class="bg-gradient-to-r from-accent to-bg-accent px-6 py-4 max-lg:px-3 max-lg:py-2 border-b border-color"
	>
		<div class="flex items-center justify-between">
			<div class="flex items-center gap-3">
				<div class="w-8 h-8 bg-accent-primary rounded-full flex items-center justify-center">
					<span class="material-icons text-black text-lg">translate</span>
				</div>
				<div>
					<h2 class="text-xl max-lg:text-base font-bold text-primary">
						{$LL.translations.addTranslationHeading()}
					</h2>
					<p class="text-sm text-thirdly max-lg:hidden">
						{$LL.editor.chooseLanguageAndTranslation()}
					</p>
				</div>
			</div>

			<!-- Close button -->
			<button
				class="w-8 h-8 rounded-full hover:bg-[rgba(255,255,255,0.1)] flex items-center justify-center transition-all duration-200 text-secondary hover:text-primary cursor-pointer"
				onclick={close}
			>
				<span class="material-icons text-lg">close</span>
			</button>
		</div>
	</div>
	<!-- Search bar -->
	<div class="px-6 py-4 max-lg:px-3 max-lg:py-2 border-b border-color bg-primary">
		<div class="flex max-lg:flex-col max-lg:items-stretch items-center gap-3 max-lg:gap-1">
			<div class="relative flex-1 min-w-0">
				<input
					type="text"
					placeholder={$LL.editor.searchLanguagesOrAuthors()}
					bind:value={searchQuery}
					class="w-full pe-4 py-3 bg-secondary border border-color rounded-xl text-primary focus:border-accent-primary focus:outline-none focus:ring-2 focus:ring-accent-primary focus:ring-opacity-20 transition-all duration-200"
					style="padding-inline-start: 40px; "
				/>

				<span
					class="material-icons absolute start-3 top-1/2 transform -translate-y-1/2 text-thirdly"
					>search</span
				>
			</div>

			<div class="flex shrink-0 items-center rounded-xl border border-color bg-secondary p-1">
				<button
					class="px-3 py-1.5 max-lg:flex-1 rounded-lg text-sm transition-all duration-200 {activeTranslationsTab ===
					'quran-api'
						? 'bg-[rgba(88,166,255,0.14)] text-primary shadow-[inset_0_0_0_1px_rgba(88,166,255,0.35)]'
						: 'text-thirdly hover:text-primary'}"
					aria-pressed={activeTranslationsTab === 'quran-api'}
					onclick={() => (activeTranslationsTab = 'quran-api')}
				>
					{$LL.editor.quranApi()}
				</button>
				<button
					class="px-3 py-1.5 max-lg:flex-1 rounded-lg text-sm transition-all duration-200 {activeTranslationsTab ===
					'quran-com-api'
						? 'bg-[rgba(88,166,255,0.14)] text-primary shadow-[inset_0_0_0_1px_rgba(88,166,255,0.35)]'
						: 'text-thirdly hover:text-primary'}"
					aria-pressed={activeTranslationsTab === 'quran-com-api'}
					onclick={() => (activeTranslationsTab = 'quran-com-api')}
				>
					{$LL.editor.quranCom()}
				</button>
			</div>
		</div>

		{#if recentTranslations.length > 0 && !searchQuery}
			<div class="recent mt-3 flex items-start gap-3 max-lg:mt-1 max-lg:items-center">
				<div class="flex shrink-0 items-center gap-2 pt-1">
					<span class="material-icons text-accent-primary text-sm">history</span>
					<span class="text-sm font-medium text-primary max-lg:sr-only"
						>{$LL.editor.recentTranslations()}</span
					>
				</div>
				<div
					class="flex flex-1 flex-wrap justify-end gap-2 max-lg:flex-nowrap max-lg:justify-start max-lg:overflow-x-auto max-lg:whitespace-nowrap"
				>
					{#each recentTranslations.slice(0, 8) as translation (translation.key)}
						{@const isSelected = isTranslationSelected(translation)}
						{@const isQdcTranslation = QdcTranslationService.isQdcEdition(translation)}
						<button
							class="px-3 py-1.5 text-xs bg-secondary border border-color rounded-lg hover:border-accent-primary transition-all duration-200 flex items-center gap-1.5
							       {isSelected ? 'border-accent-primary bg-[rgba(88,166,255,0.1)]' : ''}"
							onclick={() => toggleTranslationSelection(translation)}
						>
							{#if isSelected}
								<span class="material-icons text-accent-primary" style="font-size: 12px;"
									>check_circle</span
								>
							{:else}
								<span class="material-icons text-thirdly opacity-50" style="font-size: 12px;"
									>add_circle_outline</span
								>
							{/if}
							<span class="text-primary font-medium">{translation.author}</span>
							<span class="text-[10px] uppercase tracking-wide text-thirdly">
								({isQdcTranslation ? 'QDC' : 'QAPI'})
							</span>
						</button>
					{/each}
					{#if recentTranslations.length > 8}
						<span class="px-2 py-1.5 text-xs text-thirdly bg-accent rounded-lg border border-color">
							{$LL.editor.moreCount({ count: recentTranslations.length - 8 })}
						</span>
					{/if}
				</div>
			</div>
		{/if}
	</div>
	<!-- Content area -->
	<div class="flex-1 min-h-0 overflow-hidden">
		{#if selectedTranslations.length > 0}
			<!-- Two column layout: Selection + Preview -->
			<div class="h-full flex max-lg:flex-col max-lg:overflow-y-auto">
				<!-- Left column: Selection -->
				<div
					class="w-1/2 max-lg:w-full max-lg:overflow-visible max-lg:shrink-0 border-e border-color overflow-y-auto px-6 py-4 max-lg:px-3 max-lg:py-2"
				>
					<div class="mb-4">
						<h3 class="text-lg font-semibold text-primary mb-2">
							{$LL.translations.availableTranslations()}
						</h3>
						<p class="text-sm text-thirdly">
							{$LL.editor.translationsSelected({ count: selectedTranslations.length })}
						</p>
					</div>

					<div class="space-y-4">
						{#if activeTranslationsTab === 'quran-api'}
							<!-- Import from TXT section -->
							<div class="bg-accent border border-color rounded-lg overflow-hidden">
								<!-- TXT Import header -->
								<div
									class="flex items-center gap-3 p-3 bg-gradient-to-r from-bg-secondary to-bg-accent border-b border-color"
								>
									<span class="material-icons text-accent-primary">note_add</span>
									<div>
										<h4 class="font-semibold text-primary">{$LL.editor.importFromTxt()}</h4>
										<p class="text-xs text-thirdly">{$LL.editor.loadCustomTranslation()}</p>
									</div>
								</div>

								<!-- TXT Import button -->
								<div class="p-3">
									<button
										class="w-full p-3 bg-secondary border border-color rounded-lg hover:border-accent-primary hover:bg-[rgba(88,166,255,0.05)] transition-all duration-200 text-start flex items-center justify-between group"
										onclick={importTranslationFromTxt}
										disabled={isImportingTxt}
									>
										<div class="flex items-center gap-2">
											<span
												class="material-icons text-thirdly group-hover:text-accent-primary transition-colors duration-200"
											>
												{isImportingTxt ? 'hourglass_top' : 'upload_file'}
											</span>
											<span
												class="font-medium text-primary group-hover:text-accent-primary transition-colors duration-200 text-sm"
											>
												{isImportingTxt
													? $LL.editor.importingTxt()
													: $LL.editor.browseAndImportTxt()}
											</span>
										</div>
										<span
											class="material-icons rtl-mirror text-thirdly text-sm opacity-50 group-hover:opacity-100 transition-opacity"
										>
											chevron_right
										</span>
									</button>

									{#if showTxtImportHelp}
										<div class="mt-3 p-3 bg-accent border border-color rounded-lg">
											<p class="text-xs text-secondary font-medium mb-2">
												{$LL.editor.formatExpected()}
											</p>
											<p class="text-xs text-thirdly">
												{$LL.editor.txtFormatDescription()}
											</p>
											<div
												class="mt-2 text-xs text-thirdly font-mono leading-relaxed bg-secondary rounded p-2 border border-color"
											>
												<p>{$LL.editor.txtSampleLine1()}</p>
												<p>{$LL.editor.txtSampleLine2()}</p>
												<p>{$LL.editor.txtSampleLine3()}</p>
											</div>
											{#if txtImportError}
												<p class="mt-2 text-xs text-red-400 font-medium">{txtImportError}</p>
											{/if}
										</div>
									{/if}
								</div>
							</div>
						{/if}

						{#if activeTranslationsTab === 'quran-com-api' && isLoadingQdcTranslations}
							<div class="bg-accent border border-color rounded-lg p-6 text-center">
								<div
									class="w-8 h-8 border-2 border-accent-primary border-t-transparent rounded-full animate-spin mx-auto mb-3"
								></div>
								<p class="text-sm text-thirdly">{$LL.editor.loadingQdcTranslations()}</p>
							</div>
						{:else if activeTranslationsTab === 'quran-com-api' && qdcTranslationsError}
							<div class="bg-accent border border-color rounded-lg p-4 text-sm text-red-400">
								{qdcTranslationsError}
							</div>
						{/if}

						{#each Object.keys(activeFilteredTranslations()) as language (language)}
							{@const translationFlag = activeFilteredTranslations()[language].flag}
							{@const translations = activeFilteredTranslations()[language].translations}

							<!-- Language section -->
							<div class="bg-accent border border-color rounded-lg overflow-hidden">
								<!-- Language header -->
								<div
									class="flex items-center gap-3 p-3 bg-gradient-to-r from-bg-secondary to-bg-accent border-b border-color"
								>
									{#if translationFlag}
										<img src={translationFlag} alt={language} class="w-6 h-6 shadow-lg" />
									{:else}
										<div class="w-6 h-6 rounded-sm bg-black border border-color shrink-0"></div>
									{/if}
									<div>
										<h4 class="font-semibold text-primary">{language}</h4>
										<p class="text-xs text-thirdly">
											{$LL.editor.availableCount({ count: translations.length })}
										</p>
									</div>
								</div>

								<!-- Translations -->
								<div class="p-3 space-y-2">
									{#each translations as translationDetail (translationDetail.key)}
										{@const isSelected = isTranslationSelected(translationDetail)}
										<button
											class="w-full p-3 bg-secondary border border-color rounded-lg hover:border-accent-primary transition-all duration-200 text-start
											       {isSelected ? 'border-accent-primary bg-[rgba(88,166,255,0.1)]' : ''}"
											onclick={() => toggleTranslationSelection(translationDetail)}
										>
											<div class="flex items-center justify-between">
												<div class="flex items-center gap-2">
													{#if translationDetail.link.startsWith('/translations/')}
														<span
															class="material-icons text-yellow-200 text-sm"
															title={$LL.editor.offlineLabel()}
															role="img"
															aria-label={$LL.editor.offlineLabel()}>star</span
														>
													{/if}
													<span class="font-medium text-primary text-sm"
														>{translationDetail.author}</span
													>
												</div>
												{#if isSelected}
													<span class="material-icons text-accent-primary text-sm"
														>check_circle</span
													>
												{:else}
													<span class="material-icons text-thirdly text-sm opacity-50"
														>radio_button_unchecked</span
													>
												{/if}
											</div>
										</button>
									{/each}
								</div>
							</div>
						{/each}
					</div>
				</div>

				<!-- Right column: Preview -->
				<div
					class="w-1/2 max-lg:w-full max-lg:overflow-visible max-lg:shrink-0 overflow-y-auto px-6 py-4 max-lg:px-3 max-lg:py-2"
				>
					<div class="mb-4">
						<h3 class="text-lg font-semibold text-primary mb-2">
							{$LL.editor.translationPreviews()}
						</h3>
						<p class="text-sm text-thirdly">
							{$LL.editor.previewDescription()}
						</p>
					</div>

					{#if isLoadingPreview}
						<!-- Loading state -->
						<div class="flex items-center justify-center py-12">
							<div class="text-center">
								<div
									class="w-8 h-8 border-2 border-accent-primary border-t-transparent rounded-full animate-spin mx-auto mb-3"
								></div>
								<p class="text-sm text-thirdly">{$LL.editor.translationPreview()}</p>
							</div>
						</div>
					{:else if selectedTranslations.length === 0}
						<!-- Empty state -->
						<div class="flex items-center justify-center py-12">
							<div class="text-center">
								<div
									class="w-12 h-12 bg-accent rounded-full flex items-center justify-center mb-3 mx-auto"
								>
									<span class="material-icons text-thirdly">translate</span>
								</div>
								<p class="text-sm text-thirdly">{$LL.editor.selectTranslationsForPreview()}</p>
							</div>
						</div>{:else if selectedTranslations.length === 1}
						<!-- Single translation - Full preview -->
						{@const translation = selectedTranslations[0]}
						{@const preview = translationPreviews[translation.name] || {}}

						<div class="mb-4">
							<div class="flex items-center gap-2 mb-2">
								<span class="material-icons text-accent-primary text-sm">translate</span>
								<h4 class="font-medium text-primary">{translation.author}</h4>
							</div>
						</div>

						{#if Object.keys(preview).length === 0}
							<div class="flex items-center justify-center py-12">
								<div class="text-center">
									<div
										class="w-12 h-12 bg-accent rounded-full flex items-center justify-center mb-3 mx-auto"
									>
										<span class="material-icons text-thirdly">translate</span>
									</div>
									<p class="text-sm text-thirdly">{$LL.editor.noVersesForTranslation()}</p>
								</div>
							</div>
						{:else}
							<!-- Full translation preview -->
							<div class="space-y-3">
								{#each Object.entries(preview) as [verseKey, translationText] (verseKey)}
									{@const [surah, verse] =
										verseKey.split(':').length === 2 ? verseKey.split(':') : [null, null]}
									<div
										class="bg-secondary border border-color rounded-lg p-4 hover:border-accent-primary transition-all duration-200"
									>
										<!-- Verse reference -->
										<div class="flex items-center gap-2 mb-2">
											<span
												class="bg-accent-primary text-black px-2 py-1 rounded-md text-xs font-semibold"
											>
												{verseKey}
											</span>
											{#if surah && verse}
												<span class="text-xs text-thirdly"
													>{$LL.editor.surahAndVerse({
														surah: Number(surah),
														verse: Number(verse)
													})}</span
												>
											{/if}
										</div>

										<!-- Translation text -->
										<p class="text-sm text-primary leading-relaxed">{translationText}</p>
									</div>
								{/each}
							</div>
						{/if}
					{:else}
						<!-- Multiple translations - Condensed preview showing first 3 verses max per translation -->
						<div class="space-y-4">
							{#each selectedTranslations as translation (translation.key)}
								{@const preview = translationPreviews[translation.name] || {}}
								<div class="border border-color rounded-lg p-4 bg-secondary">
									<div class="flex items-center gap-2 mb-3">
										<span class="material-icons text-accent-primary text-sm">translate</span>
										<h4 class="font-medium text-primary">{translation.author}</h4>
										{#if Object.keys(preview).length > 0}
											<span class="text-xs text-thirdly bg-accent px-2 py-1 rounded">
												{$LL.editor.versesCount({ count: Object.keys(preview).length })}
											</span>
										{/if}
									</div>

									{#if Object.keys(preview).length === 0}
										<p class="text-xs text-thirdly italic">{$LL.editor.loadingPreview()}</p>
									{:else}
										<!-- Show max 3 verses per translation in condensed mode -->
										<div class="space-y-2">
											{#each Object.entries(preview).slice(0, 3) as [verseKey, translationText] (verseKey)}
												<div class="bg-accent rounded p-3 border border-color">
													<div class="flex items-center gap-2 mb-2">
														<span
															class="bg-accent-primary text-black px-2 py-1 rounded text-xs font-semibold"
														>
															{verseKey}
														</span>
													</div>
													<!-- Truncate long texts in condensed mode -->
													<p class="text-xs text-primary leading-relaxed line-clamp-2">
														{translationText.length > 120
															? translationText.substring(0, 120) + '...'
															: translationText}
													</p>
												</div>
											{/each}
											{#if Object.keys(preview).length > 3}
												<div class="text-center">
													<span class="text-xs text-thirdly bg-bg-secondary px-3 py-1 rounded-full">
														{$LL.editor.moreVersesCount({ count: Object.keys(preview).length - 3 })}
													</span>
												</div>
											{/if}
										</div>
									{/if}
								</div>
							{/each}
						</div>
					{/if}
				</div>
			</div>
		{:else}
			<!-- Original single column layout when no translation selected -->
			<div class="h-full overflow-y-auto px-6 py-4 max-lg:px-3 max-lg:py-2 space-y-4">
				{#if activeTranslationsTab === 'quran-com-api' && isLoadingQdcTranslations}
					<div class="flex flex-col items-center justify-center h-full text-center">
						<div
							class="w-10 h-10 border-2 border-accent-primary border-t-transparent rounded-full animate-spin mb-4"
						></div>
						<p class="text-thirdly">{$LL.editor.loadingQdcTranslations()}</p>
					</div>
				{:else if activeTranslationsTab === 'quran-com-api' && qdcTranslationsError}
					<div class="flex flex-col items-center justify-center h-full text-center">
						<div class="w-16 h-16 bg-accent rounded-full flex items-center justify-center mb-4">
							<span class="material-icons text-red-400 text-2xl">error_outline</span>
						</div>
						<h3 class="text-lg font-semibold text-primary mb-2">
							{$LL.editor.qdcApiUnavailable()}
						</h3>
						<p class="text-thirdly max-w-md">{qdcTranslationsError}</p>
					</div>
				{:else if Object.keys(activeFilteredTranslations()).length === 0}
					<!-- Empty state -->
					<div class="flex flex-col items-center justify-center h-full text-center">
						<div class="w-16 h-16 bg-accent rounded-full flex items-center justify-center mb-4">
							<span class="material-icons text-thirdly text-2xl">search_off</span>
						</div>
						<h3 class="text-lg font-semibold text-primary mb-2">
							{$LL.editor.noTranslationsFoundModal()}
						</h3>
						<p class="text-thirdly max-w-md">
							{#if searchQuery}
								{$LL.editor.noTranslationsMatchSearch()}
							{:else}
								{$LL.editor.noTranslationsAvailable()}
							{/if}
						</p>
						{#if searchQuery}
							<button class="btn mt-4 px-4 py-2" onclick={() => (searchQuery = '')}>
								{$LL.editor.clearSearch()}
							</button>
						{/if}
					</div>
				{:else}
					<!-- Import from TXT section at top (hidden when searching) -->
					{#if !searchQuery && activeTranslationsTab === 'quran-api'}
						<div class="bg-accent border border-color rounded-xl overflow-hidden">
							<!-- TXT Import header -->
							<div
								class="flex items-center gap-3 p-4 bg-gradient-to-r from-bg-secondary to-bg-accent border-b border-color"
							>
								<span class="material-icons text-accent-primary">note_add</span>
								<div>
									<h3 class="font-bold text-lg text-primary">{$LL.editor.importFromTxt()}</h3>
									<p class="text-sm text-thirdly">{$LL.editor.loadCustomTranslation()}</p>
								</div>
							</div>

							<!-- TXT Import button -->
							<div class="p-4">
								<button
									class="w-full p-4 bg-secondary border border-color rounded-lg hover:border-accent-primary hover:bg-[rgba(88,166,255,0.05)] transition-all duration-200 text-start flex items-center justify-between group"
									onclick={importTranslationFromTxt}
									disabled={isImportingTxt}
								>
									<div class="flex items-center gap-2">
										<span
											class="material-icons text-thirdly group-hover:text-accent-primary transition-colors duration-200"
										>
											{isImportingTxt ? 'hourglass_top' : 'upload_file'}
										</span>
										<span
											class="font-medium text-primary group-hover:text-accent-primary transition-colors duration-200"
										>
											{isImportingTxt ? $LL.editor.importingTxt() : $LL.editor.browseAndImportTxt()}
										</span>
									</div>
									<span
										class="material-icons rtl-mirror text-thirdly opacity-50 group-hover:opacity-100 transition-opacity"
									>
										chevron_right
									</span>
								</button>

								{#if showTxtImportHelp}
									<div class="mt-3 p-3 bg-accent border border-color rounded-lg">
										<p class="text-xs text-secondary font-medium mb-2">
											{$LL.editor.formatExpected()}
										</p>
										<p class="text-xs text-thirdly">
											{$LL.editor.txtFormatDescription()}
										</p>
										<div
											class="mt-2 text-xs text-thirdly font-mono leading-relaxed bg-secondary rounded p-2 border border-color"
										>
											<p>{$LL.editor.txtSampleLine1()}</p>
											<p>{$LL.editor.txtSampleLine2()}</p>
											<p>{$LL.editor.txtSampleLine3()}</p>
										</div>
										{#if txtImportError}
											<p class="mt-2 text-xs text-red-400 font-medium">{txtImportError}</p>
										{/if}
									</div>
								{/if}
							</div>
						</div>
					{/if}

					{#each Object.keys(activeFilteredTranslations()) as language (language)}
						{@const translationFlag = activeFilteredTranslations()[language].flag}
						{@const translations = activeFilteredTranslations()[language].translations}

						<!-- Language section -->
						<div class="bg-accent border border-color rounded-xl overflow-hidden">
							<!-- Language header -->
							<div
								class="flex items-center gap-3 p-4 bg-gradient-to-r from-bg-secondary to-bg-accent border-b border-color"
							>
								<div class="relative">
									{#if translationFlag}
										<img src={translationFlag} alt={language} class="w-8 h-8 shadow-lg" />
									{:else}
										<div class="w-8 h-8 rounded-sm bg-black border border-color shrink-0"></div>
									{/if}
								</div>
								<div>
									<h3 class="font-bold text-lg text-primary">{language}</h3>
									<p class="text-sm text-thirdly">
										{$LL.editor.availableCount({ count: translations.length })}
									</p>
								</div>
							</div>

							<!-- Translations grid -->
							<div class="p-4">
								<div class="grid grid-cols-1 md:grid-cols-2 gap-3">
									{#each translations as translationDetail (translationDetail.key)}
										{@const isSelected = isTranslationSelected(translationDetail)}
										<button
											class="group relative p-4 bg-secondary border border-color rounded-lg hover:border-accent-primary hover:bg-[rgba(88,166,255,0.05)] transition-all duration-200 text-start cursor-pointer
											       {isSelected ? 'border-accent-primary bg-[rgba(88,166,255,0.1)]' : ''}"
											onclick={() => toggleTranslationSelection(translationDetail)}
										>
											<!-- Selection indicator -->
											<div
												class="absolute top-2 end-2 w-5 h-5 rounded-full border-2 border-accent-primary flex items-center justify-center transition-all duration-200
												       {isSelected
													? 'bg-accent-primary'
													: 'group-hover:bg-accent-primary group-hover:bg-opacity-20'}"
											>
												{#if isSelected}
													<span class="material-icons text-black text-xs">check</span>
												{/if}
											</div>

											<!-- Content -->
											<div class="pe-8 cursor-pointer">
												<h4
													class="font-semibold text-primary group-hover:text-accent-primary transition-colors duration-200 flex items-center"
												>
													{#if translationDetail.link.startsWith('/translations/')}
														<span
															class="material-icons text-yellow-200 text-xs me-1"
															title={$LL.editor.offlineLabel()}
															role="img"
															aria-label={$LL.editor.offlineLabel()}>star</span
														>
													{/if}
													{translationDetail.author}
												</h4>
											</div>

											<!-- Hover effect -->
											<div
												class="absolute inset-0 rounded-lg bg-gradient-to-r from-transparent to-accent-primary opacity-0 group-hover:opacity-5 transition-opacity duration-200 cursor-pointer"
											></div>
										</button>
									{/each}
								</div>
							</div>
						</div>
					{/each}
				{/if}
			</div>
		{/if}
	</div>
	<!-- Footer with action buttons -->
	<div class="border-t border-color bg-primary px-6 py-4 max-lg:px-3 max-lg:py-2">
		<div class="flex items-center justify-between max-lg:flex-col gap-1">
			<div class="selection-summary flex items-center gap-2 text-sm text-thirdly">
				{#if selectedTranslations.length > 0}
					<span class="material-icons text-accent-secondary">check_circle</span>
					<span>
						{$LL.editor.selectedCount({ count: selectedTranslations.length })}
						<strong class="text-accent-primary">{selectedTranslations.length}</strong>
						{#if selectedTranslations.length === 1}
							(<strong class="text-accent-primary">{selectedTranslations[0].author}</strong>)
						{/if}
					</span>
				{:else}
					<span class="material-icons">info</span>
					<span>{$LL.editor.pleaseSelectTranslations()}</span>
				{/if}
			</div>

			<div class="flex gap-3">
				<button
					class="btn px-6 max-lg:px-3 py-2.5 font-medium"
					onclick={close}
					disabled={isImportingTxt}
				>
					{$LL.common.cancel()}
				</button>
				<button
					class="btn-accent px-6 max-lg:px-3 py-2.5 font-medium disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
					onclick={addTranslationButtonClick}
					disabled={selectedTranslations.length === 0 || isImportingTxt}
				>
					<span class="material-icons text-lg">add</span>
					{$LL.translations.addTranslation()}
				</button>
			</div>
		</div>
	</div>
</div>

<style>
	@media (width < 64rem) {
		.add-translation {
			container-type: size;
		}
		@container (height < 32rem) {
			.recent,
			.selection-summary {
				display: none;
			}
		}
	}

	/* Custom scrollbar */
	.overflow-y-auto::-webkit-scrollbar {
		width: 8px;
	}

	.overflow-y-auto::-webkit-scrollbar-track {
		background: var(--bg-secondary);
		border-radius: 4px;
	}

	.overflow-y-auto::-webkit-scrollbar-thumb {
		background: var(--timeline-scrollbar);
		border-radius: 4px;
		transition: background 0.2s ease;
	}

	.overflow-y-auto::-webkit-scrollbar-thumb:hover {
		background: var(--timeline-scrollbar-hover);
	}
	/* Line clamp utility for text truncation */
	.line-clamp-2 {
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	/* Smooth animations */
	@keyframes slideInUp {
		from {
			opacity: 0;
			transform: translateY(20px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	.bg-secondary {
		animation: slideInUp 0.3s ease-out;
	}

	/* Enhanced gradient backgrounds */
	.bg-gradient-to-r.from-accent.to-bg-accent {
		background: linear-gradient(135deg, var(--bg-accent) 0%, var(--bg-secondary) 100%);
	}

	.bg-gradient-to-r.from-bg-secondary.to-bg-accent {
		background: linear-gradient(90deg, var(--bg-secondary) 0%, var(--bg-accent) 100%);
	}

	/* Enhanced hover effects */
	button:hover {
		transform: translateY(-1px);
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
	}

	.btn-accent:hover {
		box-shadow: 0 4px 16px rgba(88, 166, 255, 0.3);
	}

	/* Flag image enhancements */
	img[alt] {
		object-fit: cover;
		transition: transform 0.2s ease;
	}

	img[alt]:hover {
		transform: scale(1.1);
	}

	/* Selection indicator animation */
	.group:hover .absolute.top-2.end-2 {
		animation: pulse 2s infinite;
	}

	@keyframes pulse {
		0%,
		100% {
			opacity: 1;
		}
		50% {
			opacity: 0.7;
		}
	}

	/* Enhanced focus states */
	input:focus {
		transform: translateY(-1px);
		box-shadow: 0 4px 12px rgba(88, 166, 255, 0.2);
	}

	/* Better disabled state */
	button:disabled {
		transform: none !important;
		box-shadow: none !important;
	}
</style>
