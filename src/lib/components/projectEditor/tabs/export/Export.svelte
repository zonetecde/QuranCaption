<script lang="ts">
	import Timeline from '../../timeline/Timeline.svelte';
	import VideoPreview from '../../videoPreview/VideoPreview.svelte';
	import DiviseurRedimensionnable from '../../ResizableDivider.svelte';
	import ExportSettings from './ExportSettings.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		PROJECT_EDITOR_PANEL_WIDTHS,
		PROJECT_EDITOR_TIMELINE_HEIGHT
	} from '$lib/constants/projectEditor';
</script>

<div
	class="flex-grow w-full max-w-full flex max-lg:portrait:flex-col-reverse overflow-hidden h-full min-h-0"
>
	<section
		class="flex-shrink-0 divide-y-2 divide-color h-full max-lg:portrait:h-[55%] max-lg:portrait:w-full! max-lg:landscape:w-1/2! min-h-0 max-h-full overflow-hidden flex flex-col"
		style={`width: ${globalState.settings!.persistentUiState.projectEditorLayout.exportPanelWidth}px;`}
	>
		<ExportSettings />
	</section>
	<div class="hidden lg:contents">
		<DiviseurRedimensionnable
			orientation="vertical"
			bind:value={globalState.settings!.persistentUiState.projectEditorLayout.exportPanelWidth}
			min={PROJECT_EDITOR_PANEL_WIDTHS.export.min}
			max={PROJECT_EDITOR_PANEL_WIDTHS.export.max}
			dataTestId="export-panel-resizer"
		/>
	</div>

	<section class="flex-1 min-w-0 flex flex-row max-h-full min-h-0">
		<section class="w-full min-w-0 flex flex-col min-h-0">
			<!-- Video preview -->
			<VideoPreview showControls />

			<DiviseurRedimensionnable
				orientation="horizontal"
				bind:value={globalState.settings!.persistentUiState.projectEditorLayout.upperSectionHeight}
				min={PROJECT_EDITOR_TIMELINE_HEIGHT.min}
				max={PROJECT_EDITOR_TIMELINE_HEIGHT.max}
				unit="percent"
			/>

			<!-- Timeline -->
			<Timeline />
		</section>
	</section>
</div>

<style>
</style>
