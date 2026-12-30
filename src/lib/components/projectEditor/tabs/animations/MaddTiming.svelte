<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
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
	const tilawa = $derived(globalState.settings?.autoSegmentationSettings.maddModel === 'Tilawa');
	let ready = $state(false);
	let letters = $state(false);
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

	/** @param {DOMRect} from Button bounds before it disappears. @param {ToolTask} task Background calculation.
	 * @returns {void} Guide the eye to the task's current position in the draggable tray. */
	function pointToBadge(from: DOMRect, task: ToolTask): void {
		const pill = task.pill;
		if (!pill?.isConnected || !from.width || !pill.offsetWidth) return;
		pill.scrollIntoView({ block: 'nearest', behavior: 'instant' });
		const to = pill.getBoundingClientRect();
		const zoom = to.width / pill.offsetWidth;
		const x = (from.left + from.width / 2) / zoom;
		const y = (from.top + from.height / 2) / zoom;
		const dx = (to.left + to.width / 2) / zoom - x;
		const dy = (to.top + to.height / 2) / zoom - y;
		const icon = document.createElement('span');
		icon.className =
			'material-icons pointer-events-none fixed z-[2147483001] rounded-full bg-[var(--accent-primary)] p-2 text-[color:var(--text-on-accent)] shadow-lg';
		icon.setAttribute('aria-hidden', 'true');
		icon.textContent = 'graphic_eq';
		icon.style.cssText = `left:${x}px;top:${y}px;translate:-50% -50%`;
		document.body.append(icon);
		const flight = icon.animate(
			[
				{ transform: 'scale(0.65)' },
				{
					transform: `translate(${dx * 0.5}px, ${dy * 0.5 - Math.min(48, y / 2)}px) scale(1)`,
					opacity: 1
				},
				{ transform: `translate(${dx}px, ${dy}px) scale(0.4)`, opacity: 0 }
			],
			{ duration: 540, easing: 'ease-in-out' }
		);
		flight.onfinish = flight.oncancel = () => icon.remove();
		pill.animate(
			[
				{ opacity: 0, transform: 'scale(0.65)' },
				{ opacity: 1, transform: 'scale(1)', filter: 'brightness(1.65)', offset: 0.4 },
				{ opacity: 1, transform: 'scale(1)', filter: 'brightness(1)' }
			],
			{ delay: 360, duration: 420, fill: 'backwards', easing: 'ease-out' }
		);
	}

	/** @param {MouseEvent} event Calculate button click.
	 * @returns {Promise<void>} Keep the calculation alive when switching tabs or closing the inspector. */
	async function calculate(event: MouseEvent): Promise<void> {
		const owner = project;
		const task = new ToolTask();
		let percent = $state<number>();
		if (
			!task.start({
				operation: 'madd',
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
		if (
			event.currentTarget instanceof HTMLElement &&
			!matchMedia('(prefers-reduced-motion: reduce)').matches
		) {
			const from = event.currentTarget.getBoundingClientRect();
			// Let the tray measure its safe area before reading the destination.
			requestAnimationFrame(() => requestAnimationFrame(() => pointToBadge(from, task)));
		}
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
					percent = tilawa ? payload.progress : offset + payload.progress * (offset ? 0.05 : 0.9);
				}
			);
			const total = await calculateMadd(owner, task.signal, letters, tilawa);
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
	{#key tilawa}<LocalEngineStatus {tilawa} bind:ready bind:letters details />{/key}
	{#await digest then hash}
		{@const key = (tilawa ? 'tilawa:' : letters ? 'letters:' : '') + hash}
		{@const current = hash && clips.every((c) => c.madd?.key === maddKey(c, key))}
		{@const previous = (letters ? '' : 'letters:') + hash}
		{#if current || (!tilawa && hash && clips.every((c) => c.madd?.key === maddKey(c, previous)))}
			<div class="space-y-2 text-secondary">
				<div class="flex items-center gap-1.5 text-primary">
					<span class="material-icons-outlined text-teal-400" aria-hidden="true">check_circle</span>
					<strong class="tabular-nums">{count}</strong>
					<span>{$labels.maddCount()}</span>
				</div>
				{#if !count}
					<p>{$labels.maddEmpty()}</p>
				{:else if !enabled}
					<p>{$labels.maddPaused()}</p>
				{:else if target}
					<button type="button" class="action" onclick={preview} data-field="maddPreview">
						<span class="material-icons-outlined" aria-hidden="true">visibility</span>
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
		{/if}
		{#if !current && busy?.options.tab === ProjectEditorTabs.Animations}
			<p class="text-accent font-semibold" role="status">{$labels.maddRunning()}</p>
		{:else if !current}
			<p class="mb-2 text-secondary">{$labels.maddHint()}</p>
			{#if ready}
				<button
					class="action"
					type="button"
					disabled={!!busy || track.isLocked() || !clips.length}
					onclick={calculate}
				>
					{$labels.maddCalculate()}
				</button>
			{/if}
		{/if}
	{/await}
	{#if recommend}
		<div class="mt-3 flex items-start gap-1.5 text-secondary">
			<span class="material-icons-outlined" aria-hidden="true">info</span>
			<div>
				<p>{otherReading ? $labels.maddReading() : $labels.maddFont()}</p>
				{#if !otherReading}
					<div class="mt-1 flex flex-wrap items-center gap-1">
						<span class="me-1">{$labels.maddRecommended()}</span>
						<div class="flex gap-1">
							{#each fonts as font (font)}
								<button
									type="button"
									class="rounded-md bg-accent px-2 min-h-7 max-lg:min-h-10 text-accent enabled:hover:underline"
									disabled={loading || !!busy}
									onclick={() => chooseFont(font)}>{font}</button
								>
							{/each}
						</div>
					</div>
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	.action {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 32px;
		padding: 5px 10px;
		border-radius: 6px;
		background: color-mix(in srgb, var(--accent-primary) 14%, var(--bg-secondary));
		color: var(--text-accent);
		font-weight: 500;
	}
	.action:enabled:hover {
		background: var(--bg-accent);
	}
	.material-icons-outlined {
		font-size: 16px;
	}
	@media (width < 64rem), (any-pointer: coarse) {
		.action {
			min-height: 40px;
		}
	}
</style>
