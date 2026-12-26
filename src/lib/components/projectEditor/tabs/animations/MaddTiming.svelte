<script lang="ts">
	import { listen } from '@tauri-apps/api/event';
	import { onDestroy } from 'svelte';
	import toast from 'svelte-5-french-toast';
	import { applyPatch } from '$lib/editor/styles/animations';
	import { projectTask } from '$lib/services/providers/projectTask';
	import MinimalQuranProvider from '$lib/services/quran/MinimalQuranProvider';
	import { isNonHafsRiwayah } from '$lib/services/quran/RiwayahProvider';
	import { Duration } from '$lib/classes/timeline/Duration';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import type { EffectScope } from '$lib/editor/styles/styleEffects';
	import { recitationPlan } from '$lib/services/segmentation/audio';
	import { mixDigest } from '$lib/services/segmentation/context';
	import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import LocalEngineStatus from '$lib/components/LocalEngineStatus.svelte';
	import { ToolTask, tasks } from '$lib/components/modals/background.svelte';
	import { calculateMadd, maddKey } from '$lib/services/segmentation/madd';
	import { animationLabels as labels } from './animationLabels';
	import LL from '$lib/i18n/i18n-svelte';

	let { scope, minimum, enabled }: { scope: EffectScope; minimum: number; enabled: boolean } =
		$props();
	const project = $derived(scope.project);
	const timeline = $derived(project.projectEditorState.timeline);
	let ready = $state(false);
	const track = $derived(project.content.timeline.getRecitationTrack());
	const clips = $derived(track.clips.filter((c): c is SubtitleClip => c instanceof SubtitleClip));
	const count = $derived(clips.reduce((n, c) => n + (c.madd?.intervals.length ?? 0), 0));
	const busy = $derived(tasks.items.find((t) => t.active && t.options.project === project));
	const digest = $derived(
		clips.length && clips.every((c) => c.madd?.key)
			? mixDigest(recitationPlan(project).audios).catch(() => '')
			: ''
	);
	const intervals = $derived(
		clips.flatMap((c) =>
			scope.clips.length && !scope.clips.includes(c.id)
				? []
				: (c.madd?.intervals ?? [])
						.filter((m) => m.end - m.start >= minimum)
						.map((m) => ({
							start: c.startTime + m.start,
							end: c.startTime + m.end
						}))
		)
	);
	const target = $derived(intervals.find((m) => m.end > timeline.cursorPosition) ?? intervals[0]);
	const fonts = ['Hafs', 'Lifta Black'];
	const selection = $derived(scope.clips.length ? scope.clips : [undefined]);
	const recommend = $derived(
		selection.some(
			(id) => !fonts.includes(String(scope.styles?.getEffectiveValue('font-family', id)))
		)
	);
	const otherReading = $derived(
		selection.some((id) => isNonHafsRiwayah(scope.styles?.getEffectiveValue('riwayah', id)))
	);
	let loading = $state(false);
	let disposed = false;
	onDestroy(() => {
		disposed = true;
	});

	/** @param {string} font Supported Arabic font.
	 * @returns {Promise<void>} Load the matching corpus before changing the current selection in one history step.
	 */
	async function chooseFont(font: string): Promise<void> {
		const current = projectTask(project);
		const ids = scope.clips.join(',');
		loading = true;
		try {
			if (font === 'Lifta Black') await MinimalQuranProvider.prefetch();
			if (!disposed && current() && ids === scope.clips.join(',') && !otherReading) {
				applyPatch(scope, {
					...(!scope.clips.length &&
					font === 'Hafs' &&
					scope.styles?.getEffectiveValue('mushaf-style') === 'Indopak'
						? { 'mushaf-style': 'Uthmani' }
						: {}),
					'font-family': font
				});
			}
		} catch {
			if (!disposed && current()) toast.error($LL.settings.resources.failure());
		} finally {
			loading = false;
		}
	}

	/** @returns {void} Seek inside the stretch so its length is visible even while paused. */
	function preview(): void {
		if (target)
			timeline.movePreviewTo = timeline.cursorPosition = Math.round(
				target.start + (target.end - target.start) * 0.7
			);
	}

	/** @returns {Promise<void>} Keep the calculation alive when switching tabs or closing the inspector. */
	async function calculate(): Promise<void> {
		const owner = project;
		const task = new ToolTask();
		let percent = $state<number>();
		if (
			!task.start({
				project: owner,
				audio: true,
				trayOnly: true,
				tab: ProjectEditorTabs.Animations,
				title: $labels.maddTitle(),
				progress: () => percent
			})
		)
			return;
		task.hide();
		let off: (() => void) | undefined;
		let error = '';
		try {
			if (!(await task.nativeSlot())) return;
			off = await listen<{ step: string; progress?: number; batchId?: string }>(
				'segmentation-status',
				({ payload }) => {
					if (payload.batchId || payload.progress == null) return;
					// QRTT starts each phase at zero.
					const offset = payload.step === 'matching' ? 95 : payload.step === 'aligning' ? 90 : 0;
					percent = offset + payload.progress * (offset ? 0.05 : 0.9);
				}
			);
			const total = await calculateMadd(owner, task.signal);
			if (total < 0) error = $LL.editor.failedToComputeWbwTimestamps();
			else if (!total) error = $labels.maddEmpty();
		} catch (e) {
			if (!task.stopped) error = String(e);
		} finally {
			off?.();
			task.complete();
			await task.finish(error);
		}
	}
</script>

<div class="mb-3 text-xs" data-field="maddCalculate">
	{#await digest then hash}
		{#if hash && clips.every((c) => c.madd?.key === maddKey(c, hash))}
			<div class="rounded-lg border border-color bg-primary p-3 space-y-2.5">
				<div class="flex items-center gap-2 font-semibold text-primary">
					<span class="material-icons-outlined text-teal-400" aria-hidden="true">check_circle</span>
					<strong class="text-2xl tabular-nums">{count}</strong>
					<span class="text-sm">{$labels.maddCount()}</span>
				</div>
				{#if !count}
					<p>{$labels.maddEmpty()}</p>
				{:else if !enabled}
					<p>{$labels.maddPaused()}</p>
				{:else if target}
					<button
						type="button"
						class="btn-accent flex w-full flex-wrap items-center justify-center gap-2 rounded-md px-2 py-2.5 font-semibold"
						onclick={preview}
						data-field="maddPreview"
					>
						<span class="material-icons-outlined text-base" aria-hidden="true">visibility</span>
						{$labels.maddPreview()}
						<bdi class="tabular-nums" dir="ltr"
							>{new Duration(target.start).getFormattedTime(false, true)} – {new Duration(
								target.end
							).getFormattedTime(false, true)}</bdi
						>
					</button>
				{:else}
					<p>{$labels.maddThreshold()}</p>
				{/if}
			</div>
		{:else if busy?.options.tab === ProjectEditorTabs.Animations}
			<p class="text-accent font-semibold" role="status">{$labels.maddRunning()}</p>
		{:else}
			<LocalEngineStatus bind:ready details />
			{#if ready}
				<button
					class="btn-accent w-full min-h-11 px-4 py-2.5 font-semibold focus-visible:ring-2"
					type="button"
					disabled={!!busy || track.isLocked() || !clips.length}
					onclick={calculate}
				>
					{$labels.maddCalculate()}
				</button>
			{/if}
			<p class="mt-2 text-secondary">{$labels.maddHint()}</p>
		{/if}
	{/await}
	{#if recommend || otherReading}
		<div class="mt-3 rounded-lg border border-amber-500/35 bg-amber-500/5 p-3">
			<div class="flex items-start gap-2">
				<span class="material-icons-outlined text-amber-500 text-base" aria-hidden="true"
					>warning_amber</span
				>
				<div class="space-y-1">
					<p class="text-primary font-semibold">{$labels.maddRecommended()}</p>
					<p class="text-secondary">{otherReading ? $labels.maddReading() : $labels.maddFont()}</p>
				</div>
			</div>
			{#if !otherReading}
				<div class="mt-2.5 grid grid-cols-2 gap-2">
					{#each fonts as font}
						<button
							type="button"
							class="rounded-md border border-color bg-primary min-h-10 font-semibold text-accent hover:border-current disabled:opacity-50"
							disabled={loading || !!busy}
							onclick={() => chooseFont(font)}>{font}</button
						>
					{/each}
				</div>
			{/if}
		</div>
	{/if}
</div>
