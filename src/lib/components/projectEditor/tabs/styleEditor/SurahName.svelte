<script lang="ts">
	import { highlightCategory } from '$lib/editor/styles/styleNavigation';
	import NativeTextEffects from '../../videoPreview/NativeTextEffects.svelte';
	import { getOverlayLayerZIndex } from '$lib/services/styles/OverlayLayerService';
	import { Quran } from '$lib/classes/quran/Quran';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { onMount } from 'svelte';
	import { mouseDrag } from '$lib/components/projectEditor/videoPreview/helpers/verticalDrag';
	import CompositeText from './CompositeText.svelte';
	import { getTimedOverlayOpacity } from '$lib/services/styles/TimedOverlayVisibility';
	import { getTimedOverlayRanges } from '$lib/services/styles/TimedOverlayRanges';
	import { resolveStyleVisibilityOpacity } from '$lib/services/styles/StyleVisualResolver';
	import {
		getPreferredSurahTranslationLanguage,
		getSurahTranslatedName,
		getSurahTranslationTagValues,
		loadSurahNameTranslations,
		resolveQuranTextTags
	} from '$lib/services/quran/QuranTextTagResolver.svelte';

	const currentSurah = $derived(() => {
		return globalState.getRecitationTrack.getCurrentSurah(
			globalState.getTimelineState.cursorPosition
		);
	});

	const fadeDuration = $derived(() => {
		return globalState.getStyleValue('global', 'fade-duration') as number;
	});

	let surahNameSettings = $derived(() => {
		const styles = globalState.getVideoStyle.getStylesOfTarget('global');
		const showOpacity = resolveStyleVisibilityOpacity(styles, 'show-surah-name');
		return {
			show: showOpacity > 0,
			showOpacity,
			alwaysShow: Boolean(globalState.getStyleValue('global', 'surah-name-always-show')),
			startTime: globalState.getStyleValue('global', 'surah-name-time-appearance') as number,
			endTime: globalState.getStyleValue('global', 'surah-name-time-disappearance') as number,
			ranges: getTimedOverlayRanges(
				globalState.getStyleValue('global', 'surah-name-time-ranges'),
				globalState.getStyleValue('global', 'surah-name-time-appearance'),
				globalState.getStyleValue('global', 'surah-name-time-disappearance')
			),
			size: globalState.getStyleValue('global', 'surah-size'),
			showArabic: resolveStyleVisibilityOpacity(styles, 'surah-show-arabic'),
			showLatin: resolveStyleVisibilityOpacity(styles, 'surah-show-latin'),
			calligraphyFontFamily:
				globalState.getStyleValue('global', 'surah-calligraphy-style') === 'Calligraphy 2'
					? 'Surahs2'
					: 'Surahs',
			surahLatinSpacing: globalState.getStyleValue('global', 'surah-latin-spacing') as number,
			surahNameFormat: globalState.getStyleValue('global', 'surah-name-format') as string,
			verticalPosition: globalState.getStyleValue(
				'global',
				'surah-name-vertical-position'
			) as number,
			horizontalPosition: globalState.getStyleValue(
				'global',
				'surah-name-horizontal-position'
			) as number,
			opacity: globalState.getStyleValue('global', 'surah-opacity'),
			color: globalState
				.getStyle('global', 'surah-latin-text-style')!
				.getCompositeStyle('text-color')!
				.getValueAt(globalState.getTimelineState.cursorPosition, fadeDuration()),
			outlineWidth: globalState
				.getStyle('global', 'surah-latin-text-style')!
				.getCompositeStyle('text-outline')!
				.getValueAt(globalState.getTimelineState.cursorPosition, fadeDuration()),
			outlineColor: globalState
				.getStyle('global', 'surah-latin-text-style')!
				.getCompositeStyle('text-outline-color')!
				.getValueAt(globalState.getTimelineState.cursorPosition, fadeDuration()),
			enableOutline: globalState
				.getStyle('global', 'surah-latin-text-style')!
				.getCompositeStyle('outline-enable')!
				.getValueAt(globalState.getTimelineState.cursorPosition, fadeDuration()),
			glowEnable: globalState
				.getStyle('global', 'surah-latin-text-style')!
				.getCompositeStyle('text-glow-enable')!
				.getValueAt(globalState.getTimelineState.cursorPosition, fadeDuration()),
			glowColor: globalState
				.getStyle('global', 'surah-latin-text-style')!
				.getCompositeStyle('text-glow-color')!
				.getValueAt(globalState.getTimelineState.cursorPosition, fadeDuration()),
			glowBlur: globalState
				.getStyle('global', 'surah-latin-text-style')!
				.getCompositeStyle('text-glow-blur')!
				.getValueAt(globalState.getTimelineState.cursorPosition, fadeDuration())
		};
	});

	const timedSurahOpacity = $derived(() => {
		return getTimedOverlayOpacity({
			alwaysShow: surahNameSettings().alwaysShow,
			maxOpacity: Number(surahNameSettings().opacity ?? 1) * surahNameSettings().showOpacity,
			currentTime: globalState.getTimelineState.cursorPosition,
			fadeDuration: fadeDuration(),
			ranges: surahNameSettings().ranges,
			startTime: surahNameSettings().startTime,
			endTime: surahNameSettings().endTime
		});
	});

	onMount(() => {
		void loadSurahNameTranslations();
	});

	const preferredTranslationLanguage = $derived(() => {
		const editions = globalState.getProjectTranslation.addedTranslationEditions;
		return getPreferredSurahTranslationLanguage(editions);
	});

	const surahTranslatedName = $derived(() => {
		return getSurahTranslatedName(currentSurah(), preferredTranslationLanguage());
	});

	/**
	 * Remplace les tags du format de nom de sourate par leurs valeurs courantes.
	 * @returns {string} Format résolu pour la sourate affichée.
	 */
	function formatSurahName(): string {
		const surah = currentSurah();
		const range = globalState.exportVerseRange.getRangeForSurah(surah);
		return resolveQuranTextTags(surahNameSettings().surahNameFormat, {
			number: surah,
			surah,
			minRange: range.verseStart,
			maxRange: range.verseEnd,
			transliteration: Quran.surahs[surah - 1]?.name,
			translation: surahTranslatedName(),
			translations: getSurahTranslationTagValues(surah)
		});
	}
</script>

{#if surahNameSettings().show && currentSurah() >= 1 && currentSurah() <= 114 && timedSurahOpacity() > 0}
	<div
		ondblclick={() => {
			highlightCategory(globalState.currentProject!, 'global', 'surah-name');
		}}
		use:mouseDrag={{
			project: globalState.currentProject!,
			target: 'global',
			verticalStyleId: 'surah-name-vertical-position',
			horizontalStyleId: 'surah-name-horizontal-position'
		}}
		data-overlay-layer="surah-name"
		style:z-index={getOverlayLayerZIndex('surah-name', globalState.overlayOrder)}
		class="w-[100px] absolute flex flex-col items-center cursor-move select- z-10"
		data-overlay-max-opacity={surahNameSettings().opacity}
		style={`transform: translateY(${surahNameSettings().verticalPosition}px) translateX(${surahNameSettings().horizontalPosition}px); opacity: ${timedSurahOpacity()}; `}
	>
		<p
			class="surahs-font"
			style={`opacity: ${surahNameSettings().showArabic} !important; font-size: ${surahNameSettings().size}rem !important; ${globalState.getStyle('global', 'surah-latin-text-style')!.generateCSSForComposite(globalState.getTimelineState.cursorPosition, fadeDuration())}; font-family: '${surahNameSettings().calligraphyFontFamily}' !important;`}
		>
			<NativeTextEffects
				css={globalState
					.getStyle('global', 'surah-latin-text-style')!
					.generateCSSForComposite(globalState.getTimelineState.cursorPosition, fadeDuration())}
			>
				{currentSurah().toString().padStart(3, '0')}
			</NativeTextEffects>
		</p>
		<div
			class="w-[700px] text-center"
			style={`margin-top: ${-surahNameSettings().surahLatinSpacing}rem; opacity: ${surahNameSettings().showLatin};`}
		>
			<CompositeText compositeStyle={globalState.getStyle('global', 'surah-latin-text-style')!}>
				{formatSurahName()}
			</CompositeText>
		</div>
	</div>
{/if}
