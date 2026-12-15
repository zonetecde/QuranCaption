<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { getTimedOverlayOpacity } from '$lib/services/styles/TimedOverlayVisibility';
	import { getTimedOverlayRanges } from '$lib/services/styles/TimedOverlayRanges';
	import { convertFileSrc } from '@tauri-apps/api/core';

	const imagePath = $derived(() => {
		const val = globalState.getStyleValue('global', 'ayah-container-image');
		return val ? String(val) : null;
	});

	const imageSrc = $derived(() => {
		const path = imagePath();
		return path
			? path.includes('/') || path.includes('\\')
				? convertFileSrc(path)
				: '/ayah-container/' + path
			: null;
	});

	const verticalPosition = $derived(() => {
		return globalState.getStyleValue('global', 'ayah-container-vertical-position') as number;
	});

	const horizontalPosition = $derived(() => {
		return globalState.getStyleValue('global', 'ayah-container-horizontal-position') as number;
	});

	const containerWidth = $derived(() => {
		return globalState.getStyleValue('global', 'ayah-container-width') as number;
	});

	const containerHeight = $derived(() => {
		return globalState.getStyleValue('global', 'ayah-container-height') as number;
	});

	const stretch = $derived(() => {
		return Boolean(globalState.getStyleValue('global', 'ayah-container-stretch'));
	});

	const opacity = $derived(() => {
		return getTimedOverlayOpacity({
			alwaysShow: Boolean(globalState.getStyleValue('global', 'always-show')),
			maxOpacity: 1,
			currentTime: globalState.getTimelineState.cursorPosition,
			fadeDuration: globalState.getStyleValue('global', 'fade-duration') as number,
			ranges: getTimedOverlayRanges(
				globalState.getStyleValue('global', 'ayah-container-time-ranges'),
				globalState.getStyleValue('global', 'time-appearance'),
				globalState.getStyleValue('global', 'time-disappearance')
			),
			startTime: globalState.getStyleValue('global', 'time-appearance') as number,
			endTime: globalState.getStyleValue('global', 'time-disappearance') as number
		});
	});
</script>

{#if imageSrc()}
	<div
		data-overlay-layer="ayah"
		class="absolute cursor-move select-none z-1"
		style="top: 50%; left: 50%; transform: translate(-50%, -50%) translateY({verticalPosition()}px) translateX({horizontalPosition()}px); width: {containerWidth()}%; height: {containerHeight()}%; opacity: {opacity()};"
	>
		<img
			src={imageSrc()}
			alt={$LL.editor.styleName['ayah-container']()}
			class="w-full h-full"
			style="object-fit: {stretch() ? 'fill' : 'contain'};"
		/>
	</div>
{/if}
