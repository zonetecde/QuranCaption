<script lang="ts">
	import { getOverlayLayerZIndex } from '$lib/services/styles/OverlayLayerService';
	import type { Category } from '$lib/classes/styles';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { convertFileSrc } from '@tauri-apps/api/core';
	import { getTimedOverlayOpacity } from '$lib/services/styles/TimedOverlayVisibility';
	import { getTimedOverlayRangesFromStyles } from '$lib/services/styles/TimedOverlayRanges';

	let { customImage, clipId }: { customImage: Category; clipId: number } = $props();

	const fade = $derived(Number(globalState.getStyleValue('global', 'fade-duration')));
	let customImageSettings = $derived(() => {
		const time = globalState.getTimelineState.cursorPosition;
		return {
			verticalPosition: customImage.getStyle('vertical-position')?.getValueAt(time) as number,
			horizontalPosition: customImage.getStyle('horizontal-position')?.getValueAt(time) as number,
			filepath: customImage.getStyle('filepath')?.getValueAt(time) as string,
			scale: customImage.getStyle('scale')?.getValueAt(time) as number,

			opacity: () =>
				getTimedOverlayOpacity({
					alwaysShow: Boolean(customImage.getStyle('always-show')?.getValueAt(time)),
					maxOpacity: Number(customImage.getStyle('opacity')?.getValueAt(time, fade) ?? 1),
					currentTime: globalState.getTimelineState.cursorPosition,
					fadeDuration: fade,
					ranges: getTimedOverlayRangesFromStyles(customImage.styles),
					startTime: customImage.getStyle('time-appearance')?.getValueAt(time) as number,
					endTime: customImage.getStyle('time-disappearance')?.getValueAt(time) as number
				})
		};
	});
</script>

<div
	data-overlay-layer={`custom:${clipId}`}
	style:z-index={customImage
		.getStyle('above-overlay')
		?.getValueAt(globalState.getTimelineState.cursorPosition)
		? getOverlayLayerZIndex(`custom:${clipId}`, globalState.overlayOrder)
		: -1}
	class={'absolute customtext cursor-move select-none ' +
		(customImage.getStyle('above-overlay')?.getValueAt(globalState.getTimelineState.cursorPosition)
			? 'z-5'
			: '-z-1')}
	data-clip-id={clipId}
	data-overlay-max-opacity={Number(
		customImage
			.getStyle('opacity')
			?.getValueAt(globalState.getTimelineState.cursorPosition, fade) ?? 1
	)}
	style={`transform: translateY(${customImageSettings().verticalPosition}px) translateX(${customImageSettings().horizontalPosition}px) scale(${customImageSettings().scale}); opacity: ${customImageSettings().opacity()}; `}
>
	<img src={convertFileSrc(customImageSettings().filepath)} alt={customImageSettings().filepath} />
</div>
