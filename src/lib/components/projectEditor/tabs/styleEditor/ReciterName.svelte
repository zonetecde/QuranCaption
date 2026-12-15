<script lang="ts">
	import { highlightCategory } from '$lib/editor/styles/styleNavigation';
	import NativeTextEffects from '../../videoPreview/NativeTextEffects.svelte';
	import { getOverlayLayerZIndex } from '$lib/services/styles/OverlayLayerService';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { mouseDrag } from '$lib/components/projectEditor/videoPreview/helpers/verticalDrag';
	import CompositeText from './CompositeText.svelte';
	import SpeakersManager from '$lib/classes/project/Speaker';
	import RecitersManager from '$lib/classes/quran/Reciter';
	import { getTimedOverlayOpacity } from '$lib/services/styles/TimedOverlayVisibility';
	import { getTimedOverlayRanges } from '$lib/services/styles/TimedOverlayRanges';
	import { resolveQuranTextTags } from '$lib/services/quran/QuranTextTagResolver.svelte';
	import { resolveStyleVisibilityOpacity } from '$lib/services/styles/StyleVisualResolver';

	const speech = $derived(globalState.currentProject?.kind === 'speech');
	const reciter = $derived(() => {
		return speech
			? SpeakersManager.getSpeakerObject(globalState.currentProject!.detail.speaker)
			: RecitersManager.getReciterObject(globalState.currentProject!.detail.reciter);
	});

	const fadeDuration = $derived(() => {
		return globalState.getStyleValue('global', 'fade-duration') as number;
	});

	let reciterNameSettings = $derived(() => {
		const styles = globalState.getVideoStyle.getStylesOfTarget('global');
		const showOpacity = resolveStyleVisibilityOpacity(styles, 'show-reciter-name');
		return {
			show: showOpacity > 0,
			showOpacity,
			alwaysShow: Boolean(globalState.getStyleValue('global', 'reciter-name-always-show')),
			startTime: globalState.getStyleValue('global', 'reciter-name-time-appearance') as number,
			endTime: globalState.getStyleValue('global', 'reciter-name-time-disappearance') as number,
			ranges: getTimedOverlayRanges(
				globalState.getStyleValue('global', 'reciter-name-time-ranges'),
				globalState.getStyleValue('global', 'reciter-name-time-appearance'),
				globalState.getStyleValue('global', 'reciter-name-time-disappearance')
			),
			size: globalState.getStyleValue('global', 'reciter-size') as number,
			showArabic: resolveStyleVisibilityOpacity(styles, 'reciter-show-arabic'),
			showLatin: resolveStyleVisibilityOpacity(styles, 'reciter-show-latin'),
			reciterLatinSpacing: globalState.getStyleValue('global', 'reciter-latin-spacing') as number,
			reciterNameFormat: globalState.getStyleValue('global', 'reciter-name-format') as string,
			verticalPosition: globalState.getStyleValue(
				'global',
				'reciter-name-vertical-position'
			) as number,
			horizontalPosition: globalState.getStyleValue(
				'global',
				'reciter-name-horizontal-position'
			) as number,
			opacity: globalState.getStyleValue('global', 'reciter-opacity'),
			color: globalState
				.getStyle('global', 'reciter-latin-text-style')
				.getCompositeStyle('text-color')!
				.getValueAt(globalState.getTimelineState.cursorPosition, fadeDuration()),
			outlineWidth: globalState
				.getStyle('global', 'reciter-latin-text-style')
				.getCompositeStyle('text-outline')!
				.getValueAt(globalState.getTimelineState.cursorPosition, fadeDuration()),
			outlineColor: globalState
				.getStyle('global', 'reciter-latin-text-style')
				.getCompositeStyle('text-outline-color')!
				.getValueAt(globalState.getTimelineState.cursorPosition, fadeDuration()),
			enableOutline: globalState
				.getStyle('global', 'reciter-latin-text-style')
				.getCompositeStyle('outline-enable')!
				.getValueAt(globalState.getTimelineState.cursorPosition, fadeDuration())
		};
	});

	const timedReciterOpacity = $derived(() => {
		return getTimedOverlayOpacity({
			alwaysShow: reciterNameSettings().alwaysShow,
			maxOpacity: Number(reciterNameSettings().opacity ?? 1) * reciterNameSettings().showOpacity,
			currentTime: globalState.getTimelineState.cursorPosition,
			fadeDuration: fadeDuration(),
			ranges: reciterNameSettings().ranges,
			startTime: reciterNameSettings().startTime,
			endTime: reciterNameSettings().endTime
		});
	});
</script>

{#if reciterNameSettings().show && reciter().latin !== 'not set' && reciter().latin !== 'Unknown speaker' && timedReciterOpacity() > 0}
	<div
		ondblclick={() => {
			highlightCategory(globalState.currentProject!, 'global', 'reciter-name');
		}}
		use:mouseDrag={{
			project: globalState.currentProject!,
			target: 'global',
			verticalStyleId: 'reciter-name-vertical-position',
			horizontalStyleId: 'reciter-name-horizontal-position'
		}}
		data-overlay-layer="reciter-name"
		style:z-index={getOverlayLayerZIndex('reciter-name', globalState.overlayOrder)}
		class="w-[100px] absolute flex flex-col items-center cursor-move select-none z-10"
		data-overlay-max-opacity={reciterNameSettings().opacity}
		style={`transform: translateY(${reciterNameSettings().verticalPosition}px) translateX(${reciterNameSettings().horizontalPosition}px); opacity: ${timedReciterOpacity()};`}
	>
		{#if reciter().number !== -1}
			<p
				class:speakers-font={speech}
				class:reciters-font={!speech}
				style={`opacity: ${reciter().number !== -1 ? reciterNameSettings().showArabic : 0} !important; font-size: ${reciterNameSettings().size}rem !important; ${globalState.getStyle('global', 'reciter-latin-text-style')!.generateCSSForComposite(globalState.getTimelineState.cursorPosition, fadeDuration())}; font-family: '${speech ? 'Speakers' : 'Reciters'}' !important;`}
			>
				<NativeTextEffects
					css={globalState
						.getStyle('global', 'reciter-latin-text-style')!
						.generateCSSForComposite(globalState.getTimelineState.cursorPosition, fadeDuration())}
				>
					{reciter().number}
				</NativeTextEffects>
			</p>
		{:else}
			<p
				class="arabic w-[300px] text-center h-[155px] pt-7"
				style:rotate={`${globalState.getStyle('global', 'reciter-latin-text-style').getCompositeStyle('rotation')!.getValueAt(globalState.getTimelineState.cursorPosition, fadeDuration())}deg`}
				style={`opacity: ${reciterNameSettings().showArabic}; font-size: ${reciterNameSettings().size / 2}rem;`}
			>
				{reciter().arabic}
			</p>
		{/if}

		<div
			class="w-[700px] text-center"
			style={`margin-top: ${-reciterNameSettings().reciterLatinSpacing}rem; opacity: ${reciterNameSettings().showLatin};`}
		>
			<CompositeText compositeStyle={globalState.getStyle('global', 'reciter-latin-text-style')!}>
				{resolveQuranTextTags(reciterNameSettings().reciterNameFormat, {
					number: reciter().number,
					transliteration: reciter().latin,
					arabic: reciter().arabic
				})}
			</CompositeText>
		</div>
	</div>
{/if}
