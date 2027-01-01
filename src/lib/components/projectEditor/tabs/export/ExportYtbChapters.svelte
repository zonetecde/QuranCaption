<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import Select from '$lib/components/shared/Select.svelte';
	import Exporter from '$lib/services/export/Exporter';
	import type { YouTubeChaptersChoice } from '$lib/services/export/youtubeChapters';
	import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import { onMount } from 'svelte';

	import ExportFolderPicker from './ExportFolderPicker.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import toast from 'svelte-5-french-toast';

	type PersistedYouTubeChapterExportSettings = {
		ytbChaptersFormat?: string;
	};

	const chapterPlaceholders = [
		'<timestamp>',
		'<surah-number>',
		'<surah-translation>',
		'<surah-transliteration>',
		'<verse-arabic>',
		'<verse-number>',
		'<verse-translation>',
		'<hizb-number>',
		'<juz-number>',
		'<rub-number>'
	];
	let chapterCopy = $derived(
		$LL.export as unknown as {
			chapterFormat: () => string;
			textFormat: () => string;
			placeholders: () => string;
			translationForVerse: () => string;
		}
	);

	/**
	 * Retourne les paramètres persistants propres à l'export des chapitres YouTube.
	 * @returns {PersistedYouTubeChapterExportSettings} Paramètres stockés dans settings.json.
	 */
	function getPersistedYouTubeChapterExportSettings(): PersistedYouTubeChapterExportSettings {
		return globalState.settings!.exportSettings as unknown as PersistedYouTubeChapterExportSettings;
	}

	/**
	 * Enregistre le format des chapitres YouTube pour le réutiliser dans tous les projets.
	 * @returns {void}
	 */
	function saveChapterFormat(): void {
		getPersistedYouTubeChapterExportSettings().ytbChaptersFormat =
			globalState.getExportState.ytbChaptersFormat;
		void Settings.save();
	}

	/**
	 * Sélectionne le regroupement des chapitres et suggère un format adapté aux divisions coraniques.
	 * @param {Event} event Événement déclenché par le bouton radio.
	 * @returns {void}
	 */
	function selectChapterChoice(event: Event): void {
		const choice = (event.target as HTMLInputElement).value as YouTubeChaptersChoice;
		globalState.getExportState.ytbChaptersChoice = choice;
		const suggestion =
			choice === 'Each Hizb'
				? get(LL).export.chapterFormatHizb()
				: choice === 'Each Juz'
					? get(LL).export.chapterFormatJuz()
					: choice === 'Each Rub'
						? get(LL).export.chapterFormatRub()
						: null;
		if (suggestion) {
			toast(get(LL).export.chapterFormatSuggestion({ format: suggestion }), {
				position: 'bottom-left'
			});
		}
	}

	onMount(() => {
		const persistedSettings = getPersistedYouTubeChapterExportSettings();
		if (typeof persistedSettings.ytbChaptersFormat === 'string') {
			const persistedFormat = persistedSettings.ytbChaptersFormat;
			if (globalState.getExportState.ytbChaptersFormat !== persistedFormat) {
				ProjectHistoryManager.track('restore YouTube chapter format', () => {
					globalState.getExportState.ytbChaptersFormat = persistedFormat;
				});
			}
		} else {
			persistedSettings.ytbChaptersFormat = globalState.getExportState.ytbChaptersFormat;
			void Settings.save();
		}

		const uniqueSurahs = new Set<number>();

		for (const clip of globalState.getSubtitleClips) {
			if (clip instanceof SubtitleClip) {
				uniqueSurahs.add(clip.surah);
				if (uniqueSurahs.size > 3) {
					break;
				}
			}
		}

		if (
			uniqueSurahs.size >= 1 &&
			uniqueSurahs.size <= 3 &&
			globalState.getExportState.ytbChaptersChoice === 'Each Surah'
		) {
			globalState.getExportState.ytbChaptersChoice = 'Each Verse';
		}
	});

	import { chapterWarning, generateYouTubeChapters } from '$lib/services/export/youtubeChapters';
	const opts = $derived(globalState.getExportState);
	const pref = $derived(globalState.settings!.exportSettings);
	const editions = $derived(globalState.getProjectTranslation.addedTranslationEditions);
	const withTranslation = $derived(opts.ytbChaptersFormat.includes('<verse-translation>'));
	let text = $state('');
	let durationMs = $state(0);
	import { promotionDuration } from '$lib/services/export/exportRanges';
	const warning = $derived(
		($LL.export.desk as unknown as { chapterWarning: () => string }).chapterWarning()
	);
	let field: HTMLTextAreaElement;
	let error = $state('');
	const choices = $derived([
		['Each Surah', $LL.export.chapterPerSurah()],
		['Each Verse', $LL.export.chapterPerVerse()],
		['Each Hizb', $LL.export.chapterPerHizb()],
		['Each Juz', $LL.export.chapterPerJuz()],
		['Each Rub', $LL.export.chapterPerRub()]
	]);
	$effect(() => {
		const project = globalState.currentProject!;
		let active = true;
		if (
			withTranslation &&
			editions.length &&
			!editions.some((edition) => edition.name === opts.ytbChaptersTranslationEditionName)
		) {
			opts.ytbChaptersTranslationEditionName = editions[0].name;
		}
		error = '';
		void JSON.stringify(opts.skipRanges);
		void opts.exportWithoutBackground;
		const outro =
			pref.includeQuranCaptionPromotion &&
			pref.quranCaptionPromotionPosition === 'end' &&
			!opts.exportWithoutBackground;
		void generateYouTubeChapters(
			project,
			opts.ytbChaptersChoice,
			opts.exportOnlyRecitation,
			opts.ytbChaptersFormat,
			pref.includeQuranCaptionPromotion && pref.quranCaptionPromotionPosition === 'start'
		)
			.then((result) => {
				if (!active) return;
				durationMs = result.durationMs + (outro ? promotionDuration(result.durationMs) : 0);
				text = result.content.replace(/^YouTube Chapters:\s*/, '').trim();
			})
			.catch((reason) => {
				if (active) {
					text = '';
					error = String(reason);
				}
			});
		return () => {
			active = false;
		};
	});
</script>

<aside class="left">
	<h2>{$LL.export.youtubeChaptersOption()}</h2>
	<section>
		<strong>{$LL.export.chapterGeneration()}</strong>{#each choices as c}<button
				value={c[0]}
				aria-pressed={c[0] === opts.ytbChaptersChoice}
				onclick={selectChapterChoice}>{c[1]}</button
			>{/each}
	</section>
	<section>
		<label class="pair"
			>{$LL.export.exportOnlyRecitation()}<input
				type="checkbox"
				bind:checked={opts.exportOnlyRecitation}
			/></label
		>
	</section>
	{#if display.compact}{@render outputSettings()}{/if}
</aside>
<div class="center copy">
	<strong>{$LL.export.youtubeChaptersOption()}</strong><textarea
		aria-label={$LL.export.youtubeChaptersOption()}
		class="mt-4 p-4! h-2/3! min-h-24!"
		bind:value={text}
	></textarea>
	<p>{error || $LL.export.youtubeIntegrationDescription()}</p>
	{#if !error && durationMs && chapterWarning(text, durationMs)}<small role="status"
			>{warning}</small
		>{/if}
</div>
{#snippet outputSettings()}
	<aside class="right">
		<h2>{chapterCopy.chapterFormat()}</h2>
		<section>
			<label
				>{chapterCopy.textFormat()}<textarea
					spellcheck="false"
					bind:this={field}
					bind:value={opts.ytbChaptersFormat}
					onchange={saveChapterFormat}
				></textarea></label
			>
			{#if withTranslation}
				<label>
					{chapterCopy.translationForVerse()}
					{#if editions.length}
						<Select
							class="w-full"
							bind:value={opts.ytbChaptersTranslationEditionName}
							options={editions.map((edition) => ({
								value: edition.name,
								label: edition.language + ' ' + edition.author
							}))}
						/>
					{:else}
						<span class="danger-color">{$LL.editor.noTranslationsAvailable()}</span>
					{/if}
				</label>
			{/if}
			<strong>{$LL.export.desk.insert()}</strong>
			<div>
				{#each chapterPlaceholders as token}<button
						onclick={() => {
							field.setRangeText(token, field.selectionStart, field.selectionEnd, 'end');
							opts.ytbChaptersFormat = field.value;
							saveChapterFormat();
							field.focus();
						}}>＋ {token}</button
					>{/each}
			</div>
			<ExportFolderPicker />
		</section>
	</aside>
{/snippet}
{#if !display.compact}{@render outputSettings()}{/if}
<footer>
	<button disabled={!text.trim()} onclick={() => navigator.clipboard.writeText(text)}
		>{$LL.common.copy()}</button
	><button
		class="primary"
		disabled={!text.trim()}
		onclick={() =>
			Exporter.exportYtbChapters(globalState.currentProject!, text).catch((reason) => {
				AnalyticsService.diagnose('chapters_export', 'write', reason);
				throw reason;
			})}>{$LL.export.exportYoutubeChapters()}</button
	>
</footer>

<style>
	.left button {
		border: 1px solid var(--line);
		min-height: 44px !important;
	}
	.left button[aria-pressed='true'] {
		border-color: var(--blue);
	}
	.copy p {
		font-size: var(--ui-meta);
		color: var(--text-thirdly);
		margin-top: 8px;
	}
</style>
