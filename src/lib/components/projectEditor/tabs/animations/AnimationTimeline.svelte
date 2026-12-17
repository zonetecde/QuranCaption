<script lang="ts">
	import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
	import { ayahRanges } from '$lib/render/nativeCaptions';
	import { applyAnimation } from '$lib/editor/styles/animations';
	import type { Animation } from '$lib/classes/styles/definitions/animations';
	import type { EffectScope } from '$lib/editor/styles/styleEffects';
	import { animationLabels as labels, familyNames } from './animationLabels';
	import { animationUi } from './animationUi.svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import StyleInfo from '../styleEditor/StyleInfo.svelte';
	import LL from '$lib/i18n/i18n-svelte';

	type Slot = { family: number; animation: Animation | null | undefined };
	let { scope, slots }: { scope: EffectScope; slots: Slot[] } = $props();
	const timeline = $derived(scope.project.content.timeline);
	const track = $derived(timeline.getSubtitleTrack());
	const clip = $derived(
		scope.styles
			? scope.clips.length
				? track.getClipById(scope.clips[0])
				: track.getCurrentSubtitleToDisplay(
						scope.project.projectEditorState.timeline.cursorPosition
					)
			: getCustomStyleClips(scope.project.content).find((c) => scope.layer === 'custom:' + c.id)
	);
	const ayahs = $derived(ayahRanges(track.clips));
	const range = $derived(
		clip ? [clip.startTime, clip.endTime] : [0, timeline.getLongestTrackDuration().ms]
	);
	const domain = $derived(
		clip && slots.some((s) => s.animation?.wholeAyah || s.animation?.sync === 'ayah')
			? (ayahs.get(clip.id) ?? range)
			: range
	);
	const duration = $derived(domain[1] - domain[0]);

	/** @param {Animation} a Slot. @param {number} family Native slot index. @returns {object} Requested interval in the same time base as the renderer. */
	function requested(a: Animation, family: number) {
		const [start, end] = a.wholeAyah || a.sync === 'ayah' ? domain : range;
		const length = end - start;
		const delay = a.delay ?? 0;
		const span =
			a.repeat === 0
				? length - delay
				: a.sync === 'fixed' || (!a.sync && family < 2)
					? (a.duration ?? 500)
					: length - delay;
		return { start, length, delay, span };
	}
	/** @param {Animation} a Slot. @param {number} family Native slot index. @returns {object} Clip short edges together, without changing any saved durations. */
	function interval(a: Animation, family: number) {
		const { start, length, delay, span } = requested(a, family);
		const other = family < 2 ? slots.find((s) => s.family === 1 - family)?.animation : undefined;
		const pair = other && other.enabled !== false ? requested(other, 1 - family) : undefined;
		const total = delay + span + (pair?.length === length ? pair.delay + pair.span : 0);
		const scale = family < 2 ? Math.min(1, length / total) : 1;
		const offset = Math.min(length, delay * scale);
		const width = Math.max(0, Math.min(length - offset, span * scale));
		const left = family === 1 ? length - offset - width : offset;
		return { left, right: left + width, start, length };
	}
	type Interval = ReturnType<typeof interval>;
	let drag = $state.raw<{
		scope: EffectScope;
		family: number;
		edge: 'left' | 'right';
		animation: Animation;
		initial: Interval;
		current: Interval;
		x: number;
		scale: number;
	}>();
	/** @param {PointerEvent} event Captured handle. @returns {void} Keep only a visual draft during a gesture. */
	function move(event: PointerEvent): void {
		if (!drag) return;
		const { initial, x, scale, edge } = drag;
		const ms = Math.round(initial[edge] + (event.clientX - x) * scale);
		drag = {
			...drag,
			current: {
				...drag.current,
				[edge]:
					edge === 'left'
						? Math.max(0, Math.min(ms, initial.right - 1))
						: Math.min(initial.length, Math.max(ms, initial.left + 1))
			}
		};
	}
	/** @returns {void} Commit both endpoints once, relative to the appropriate edge. */
	function finish(): void {
		if (!drag) return;
		const { scope: owner, initial, current, family, animation } = drag;
		drag = undefined;
		if (scope !== owner || (initial.left === current.left && initial.right === current.right))
			return;
		applyAnimation(scope, family, {
			...animation,
			sync: 'fixed',
			wholeAyah: animation.wholeAyah || animation.sync === 'ayah',
			duration: Math.round(current.right - current.left),
			delay: Math.round(family === 1 ? current.length - current.right : current.left),
			repeat: animation.repeat === 0 ? 1 : animation.repeat
		});
	}
</script>

{#if duration > 0 && (!scope.styles || clip)}
	<details open class="p-3 text-secondary">
		<summary class="cursor-pointer group"
			>{$labels.schedule()} · {(duration / 1000).toFixed(2)}
			{$LL.common.sec()}
			<span class="pointer-fine:opacity-0 group-hover:opacity-100 focus-within:opacity-100"
				><StyleInfo description={$labels.scheduleHelp()} /></span
			></summary
		>
		{#each slots as { family, animation } (family)}
			{#if animation}
				{@const window = drag?.family === family ? drag.current : interval(animation, family)}
				{@const title =
					Math.round(window.left) +
					' – ' +
					Math.round(window.right) +
					' ' +
					$LL.common.ms().toLocaleLowerCase()}
				<div class="lane" class:opacity-40={animation.enabled === false}>
					<button
						type="button"
						class="truncate text-start"
						title={$familyNames[family]}
						onclick={() => (animationUi.focused = family)}>{$familyNames[family]}</button
					>
					<div class="track" dir="ltr">
						<div
							class="bar"
							class:edge={family < 2}
							{title}
							style:left={(100 * (window.start - domain[0] + window.left)) / duration + '%'}
							style:width={(100 * (window.right - window.left)) / duration + '%'}
						>
							{#if animation.sync !== 'word'}
								{#each ['left', 'right'] as side (side)}
									<button
										type="button"
										class="handle"
										class:right={side === 'right'}
										aria-label={$familyNames[family] +
											' ' +
											(side === 'left' ? $touchTimeline.left() : $touchTimeline.right())}
										{title}
										onpointerdown={(e) => {
											const width = e.currentTarget.parentElement!.parentElement!.clientWidth;
											if (!width || e.button !== 0) return;
											e.currentTarget.setPointerCapture(e.pointerId);
											drag = {
												scope,
												family,
												edge: side as 'left' | 'right',
												animation,
												initial: window,
												current: { ...window },
												x: e.clientX,
												scale: duration / width
											};
										}}
										onpointermove={move}
										onpointerup={finish}
										onpointercancel={() => (drag = undefined)}
									></button>
								{/each}
							{/if}
						</div>
					</div>
				</div>
				{#if drag?.family === family}<span class="block text-end text-accent" dir="ltr"
						>{title}</span
					>{/if}
			{/if}
		{/each}
	</details>
{/if}

<style>
	.lane {
		display: grid;
		grid-template-columns: 30% 1fr;
		gap: 8px;
		align-items: center;
		margin-top: 6px;
		font-size: 11px;
	}
	.track {
		height: 14px;
		position: relative;
		background: var(--bg-primary);
		border-radius: 4px;
	}
	.bar {
		height: 100%;
		position: absolute;
		min-width: 3px;
		border-radius: 4px;
		background: color-mix(in srgb, var(--accent-primary) 60%, transparent);
	}
	.bar.edge {
		background: #7993df;
	}
	.handle {
		position: absolute;
		left: -3px;
		top: -2px;
		height: 18px;
		width: 9px;
		cursor: ew-resize;
		touch-action: none;
	}
	.handle.right {
		left: auto;
		right: -3px;
	}
	.handle::before {
		display: block;
		content: '';
		margin: auto;
		width: 2px;
		height: 8px;
		background: #fff;
		border-radius: 2px;
	}
</style>
