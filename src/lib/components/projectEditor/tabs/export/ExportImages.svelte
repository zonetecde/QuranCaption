<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import Exporter from '$lib/services/export/Exporter';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { get } from 'svelte/store';
	import toast from 'svelte-5-french-toast';
	import VerseRangeSlider from './VerseRangeSlider.svelte';
	import { buildVerseRangeSliderOptions } from './VerseRangeSlider';
	import ExportFolderPicker from './ExportFolderPicker.svelte';
	import { onMount } from 'svelte';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';

	let starting = $state(false);
	onMount(() => {
		if (!opts.videoEndTime && !opts.videoStartTime && !opts.rangeInitialized) {
			ProjectHistoryManager.ignore(() => {
				opts.videoEndTime =
					globalState.currentProject!.content.timeline.getLongestTrackDuration().ms;
			});
		}
		// Élargir la plage vidéo aux sous-titres entiers sans modifier le montage.
		const first = units.findIndex((unit) => unit.endTime > opts.videoStartTime);
		const last = units.findLastIndex((unit) => unit.startTime < (opts.videoEndTime || Infinity));
		if (first >= 0 && last >= first) {
			start = first;
			end = last;
		} else end = units.length - 1;
	});
	let copy = $derived(
		$LL.export as unknown as {
			imageExportOption: () => string;
			imageExportDescription: () => string;
			exportImages: () => string;
		}
	);

	/**
	 * Démarre l'export d'images et signale les erreurs de lancement.
	 * @returns {Promise<void>} Promesse résolue après le lancement ou l'affichage de l'erreur.
	 */
	async function exportImages(): Promise<void> {
		starting = true;
		try {
			await Exporter.exportImages(globalState.currentProject!, range);
		} catch (error) {
			AnalyticsService.diagnose('image_export', 'prepare', error);
			console.error('Failed to start image export:', error);
			toast.error(get(LL).common.unexpectedError());
		} finally {
			starting = false;
		}
	}

	import ExportPreview from './ExportPreview.svelte';
	import { getSubtitleImageCaptureTimings } from '$lib/services/export/exportRanges';
	import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { SubtitleClip, PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	const opts = $derived(globalState.getExportState);
	const d = $derived($LL.export.desk);
	const clips = $derived(
		globalState.getSubtitleTrack.clips.filter(
			(c) =>
				(c instanceof SpeechClip ||
					c instanceof SubtitleClip ||
					c instanceof PredefinedSubtitleClip) &&
				c.endTime > c.startTime
		)
	);
	const units = $derived.by(() => {
		const options = buildVerseRangeSliderOptions(
			clips.map((clip, i) => ({
				verseKey:
					clip instanceof SubtitleClip
						? clip.getVerseKey()
						: clip instanceof PredefinedSubtitleClip
							? clip.predefinedSubtitleType
							: '#' + (i + 1),
				newOccurrence: true,
				startTime: clip.startTime,
				endTime: clip.endTime
			}))
		);
		// Distinguer les récitations répétées dans le sélecteur.
		const occurrences = new Map<string, number>();
		for (const unit of options) {
			const n = (occurrences.get(unit.key) ?? 0) + 1;
			occurrences.set(unit.key, n);
			if (n > 1) unit.key += ' (' + n + ')';
		}
		return options;
	});
	let start = $state(0);
	let end = $state(0);
	const range = $derived({ start: units[start]?.startTime ?? 0, end: units[end]?.endTime ?? 0 });
	const count = $derived(getSubtitleImageCaptureTimings(clips, range.start, range.end).length);

	const dim = $derived(
		globalState.getStyle('global', 'video-dimension')!.value as { width: number; height: number }
	);
</script>

<aside class="left">
	<h2>
		{$LL.export.exportRange()}<button
			class="ms-auto"
			onclick={() => {
				start = 0;
				end = units.length - 1;
			}}>{d.reset()}</button
		>
	</h2>
	<section>
		{#if units.length}
			{@const speech = globalState.currentProject?.kind === 'speech'}
			{#if !speech && !display.compact}<p class="text-thirdly text-sm mb-4">
					{$LL.export.selectVerseRange()}
				</p>{/if}
			<div
				class={display.compact
					? 'px-2 pb-2'
					: 'rounded-lg border border-color bg-secondary px-4 py-5'}
			>
				<VerseRangeSlider
					editRangeLabel={!speech}
					showRangeLabel={speech}
					verses={units}
					bind:startIndex={start}
					bind:endIndex={end}
					startTimeMs={range.start}
					endTimeMs={range.end}
					startLabel={speech ? d.start() : $LL.common.fromAyah()}
					endLabel={speech ? d.end() : $LL.common.toAyah()}
				/>
			</div>
		{:else}<p>{$LL.editor.noSubtitleFallback()}</p>{/if}
	</section>
	<section>
		<strong>{copy.imageExportOption()}</strong>
		<p>{copy.imageExportDescription()}</p>
	</section>
	{#if display.compact}{@render outputSettings()}{/if}
</aside>
{#if globalState.currentProject?.content.videoStyle}<ExportPreview
		imageUnits={units}
		bind:imageStart={start}
		bind:imageEnd={end}
		ranges={count ? [range] : []}
	/>{/if}
{#snippet outputSettings()}
	<aside class="right">
		<h2>{d.settings()}</h2>
		<section><ExportFolderPicker /></section>
		<section>
			<strong>PNG</strong>
			<div class="pair">{d.files()}<b>{count}</b></div>
			<div class="pair">{$LL.export.dimensionsColumn()}<b>{dim.width} × {dim.height}</b></div>
		</section>
	</aside>
{/snippet}
<div class="contents output-stack">
	{#if !display.compact}{@render outputSettings()}{/if}
	<footer>
		<div class="pair">{d.selection()}<b>{count} PNG</b></div>
		<button class="primary" onclick={exportImages} disabled={starting || !count}
			>{copy.exportImages()}</button
		>
	</footer>
</div>
