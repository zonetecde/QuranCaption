<script lang="ts">
	import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
	import { ayahRanges } from '$lib/render/nativeCaptions';
	import type { Snippet } from 'svelte';
	import { applyAnimation } from '$lib/editor/styles/animations';
	import type { Animation } from '$lib/classes/styles/definitions/animations';
	import type { EffectScope } from '$lib/editor/styles/styleEffects';
	import { animationLabels as labels, familyNames } from './animationLabels';
	import { animationUi } from './animationUi.svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import StyleInfo from '../styleEditor/StyleInfo.svelte';
	import LL from '$lib/i18n/i18n-svelte';

	type Slot = {
		family: number;
		animation: Animation | null | undefined;
		local: boolean;
		name: string;
		cut: boolean;
	};
	let {
		scope,
		slots,
		selected,
		show = $bindable(),
		saveButton
	}: {
		scope: EffectScope;
		slots: Slot[];
		selected: number;
		show: boolean;
		saveButton: Snippet;
	} = $props();

	let list = $state<HTMLDivElement>();
	$effect(() => {
		list
			?.querySelector('[data-row="' + selected + '"]')
			?.scrollIntoView({ block: 'nearest', container: 'nearest' } as ScrollIntoViewOptions);
	});
	const timelineState = $derived(scope.project.projectEditorState.timeline);
	const timeline = $derived(scope.project.content.timeline);
	const track = $derived(timeline.getSubtitleTrack());
	const selectedIds = $derived(new Set(scope.clips));
	const reference = $derived.by(() => {
		if (!scope.styles)
			return getCustomStyleClips(scope.project.content).find(
				(c) => scope.layer === 'custom:' + c.id
			);
		const current = track.getCurrentSubtitleToDisplay(timelineState.cursorPosition);
		if (!selectedIds.size || (current && selectedIds.has(current.id))) return current;
		return track.getClipById(scope.clips[0]);
	});
	type Interval = { left: number; right: number; start: number; length: number };
	let drag = $state.raw<{
		scope: EffectScope;
		clip: typeof reference;
		family: number;
		edge: 'left' | 'right';
		animation: Animation;
		initial: Interval;
		current: Interval;
		x: number;
		scale: number;
	}>();
	let seeking = $state.raw<{ start: number; end: number; clip: typeof reference }>();
	const clip = $derived(seeking?.clip ?? drag?.clip ?? reference);
	const ayahs = $derived(ayahRanges(track.clips));
	const range = $derived(clip ? [clip.startTime, clip.endTime] : [0, 0]);
	const timed = $derived(slots.filter((s) => s.animation && !s.cut));
	const domain = $derived(
		clip && timed.some((s) => s.animation?.wholeAyah || s.animation?.sync === 'ayah')
			? (ayahs.get(clip.id) ?? range)
			: range
	);
	const duration = $derived(domain[1] - domain[0]);
	const position = $derived(duration ? (timelineState.cursorPosition - domain[0]) / duration : -1);

	/** @param {PointerEvent} event Pointer on the track. @returns {void} Keep the original time domain throughout a seek. */
	function seek(event: PointerEvent): void {
		if (!seeking) return;
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const { start, end } = seeking;
		const time = Math.round(start + ((event.clientX - rect.left) / rect.width) * (end - start));
		timelineState.movePreviewTo = timelineState.cursorPosition = Math.max(
			start,
			Math.min(end - 1, time)
		);
	}
	/** @param {Animation} a Slot. @param {number} family Native slot index. @returns {object} Requested interval in the same time base as the renderer. */
	function requested(a: Animation, family: number) {
		const [start, end] = a.wholeAyah || a.sync === 'ayah' ? domain : range;
		const length = end - start;
		const delay = a.delay ?? 0;
		const span =
			a.repeat === 0
				? length - delay
				: a.sync === 'fixed' || (!a.sync && family < 2)
					? (a.duration ?? (family < 2 ? 1000 : 500))
					: length - delay;
		return { start, length, delay, span };
	}
	/** @param {Animation} a Slot. @param {number} family Native slot index. @returns {object} Clip short edges together, without changing any saved durations. */
	function interval(a: Animation, family: number) {
		const { start, length, delay, span } = requested(a, family);
		const other = family < 2 ? timed.find((s) => s.family === 1 - family)?.animation : undefined;
		const pair = other && other.enabled !== false ? requested(other, 1 - family) : undefined;
		const total = delay + span + (pair?.length === length ? pair.delay + pair.span : 0);
		const scale = family < 2 ? Math.min(1, length / total) : 1;
		const offset = Math.min(length, delay * scale);
		const width = Math.max(0, Math.min(length - offset, span * scale));
		const left = family === 1 ? length - offset - width : offset;
		return { left, right: left + width, start, length };
	}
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
			duration: Math.max(1, Math.round(current.right - current.left)),
			delay: Math.round(family === 1 ? current.length - current.right : current.left),
			repeat: animation.repeat === 0 ? 1 : animation.repeat
		});
	}
</script>

<div class="flex items-center px-3 py-1 gap-1 border-t border-color">
	<strong class="flex-1"
		>{$labels.active()} · {timed.filter((s) => s.animation?.enabled !== false).length}</strong
	>
	{#if duration > 0}<span class="text-secondary" dir="ltr"
			>{(duration / 1000).toFixed(2)} {$LL.common.sec()}</span
		>{/if}
	<StyleInfo description={$labels.scheduleHelp()} />
	<button
		class="material-icons-outlined bars"
		type="button"
		aria-pressed={show}
		title={$labels.schedule()}
		onclick={() => (show = !show)}>tune</button
	>
	{@render saveButton()}
</div>
<div class="lanes" bind:this={list}>
	{#each slots as { family, animation, local, name, cut } (family)}
		{@const disabled = animation?.enabled === false}
		{@const fixed = animation && (animation.sync === 'fixed' || (!animation.sync && family < 2))}
		{@const detail =
			animation && !cut
				? fixed
					? (animation.duration ?? (family < 2 ? 1000 : 500)) + ' ' + $labels.ms()
					: animation.sync === 'word'
						? $labels.wordShort()
						: animation.sync === 'ayah'
							? $labels.ayahShort()
							: $labels.clipShort()
				: ''}
		<div class="lane" data-row={family} class:chosen={selected === family} class:disabled>
			<button
				type="button"
				class="name text-start min-w-0"
				title={[$familyNames[family], name, detail].join(' · ')}
				aria-pressed={selected === family}
				onclick={() => (animationUi.focused = family)}
			>
				<span class="flex items-center gap-1"
					><strong class="truncate max-w-[68%]" class:text-accent={local}
						>{$familyNames[family]}</strong
					>
					{#if detail}<span class="truncate text-secondary">· {detail}</span>{/if}</span
				>
				<span class="block truncate">{name}</span>
			</button>
			{#if show && duration > 0 && animation && !cut}
				{@const window = drag?.family === family ? drag.current : interval(animation, family)}
				{@const title =
					Math.round(window.left) + ' – ' + Math.round(window.right) + ' ' + $labels.ms()}
				<div class="track" dir="ltr">
					<button
						type="button"
						class="seek"
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								timelineState.movePreviewTo = timelineState.cursorPosition =
									window.start + window.left;
							}
						}}
						aria-label={$labels.schedule() + ' · ' + name}
						onpointerdown={(e) => {
							if (e.button !== 0 || drag || seeking) return;
							e.currentTarget.setPointerCapture(e.pointerId);
							seeking = { start: domain[0], end: domain[1], clip };
							animationUi.focused = family;
							seek(e);
						}}
						onpointermove={(e) => {
							if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(e);
						}}
						onlostpointercapture={() => (seeking = undefined)}
					></button>
					<div
						class="bar"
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
										if (seeking || drag || !width || e.button !== 0) return;
										e.currentTarget.setPointerCapture(e.pointerId);
										animationUi.focused = family;
										drag = {
											clip,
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
									onlostpointercapture={() => (drag = undefined)}
								></button>
							{/each}
						{/if}
					</div>

					{#if position >= 0 && position <= 1}<div
							class="playhead"
							style:left={position * 100 + '%'}
						></div>{/if}
					{#if drag?.family === family}<span class="readout">{title}</span>{/if}
				</div>
			{/if}
			{#if animation && !cut}<button
					type="button"
					class="material-icons-outlined eye"
					title={disabled ? $labels.enabled() : $labels.disabled()}
					aria-pressed={!disabled}
					onclick={() => applyAnimation(scope, family, { ...animation, enabled: disabled })}
					>{disabled ? 'visibility_off' : 'visibility'}</button
				>{/if}
		</div>
	{/each}
</div>

<style>
	.lanes {
		overflow-y: auto;
		max-height: 32%;
		flex-shrink: 0;
		padding: 0 6px 6px;
		overscroll-behavior: contain;
	}
	.lane {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 4px 6px;
		border-radius: 6px;
		border: 1px solid transparent;
		position: relative;
		font-size: 11px;
		line-height: 16px;
	}
	.name {
		flex: 1;
	}
	.name::after {
		content: '';
		position: absolute;
		inset: 0;
	}
	.lane:hover,
	.bars[aria-pressed='true'] {
		background: var(--bg-accent);
	}
	.chosen,
	.chosen:hover {
		background: color-mix(in srgb, var(--accent-primary) 14%, transparent);
		border-color: color-mix(in srgb, var(--accent-primary) 45%, transparent);
	}
	.chosen strong,
	.bars[aria-pressed='true'],
	button:hover {
		color: var(--accent-primary);
	}
	.disabled .name,
	.disabled .bar {
		opacity: 0.5;
	}
	button {
		cursor: pointer;
	}
	.material-icons-outlined {
		font-size: 17px;
		padding: 4px;
		border-radius: 5px;
	}
	.eye {
		position: relative;
		color: var(--text-secondary);
	}
	.track {
		position: relative;
		flex: 0 0 clamp(42%, 65% - 65px, 52%);
		height: 15px;
		background:
			repeating-linear-gradient(
				to right,
				transparent 0 calc(25% - 1px),
				var(--border-color) calc(25% - 1px) 25%
			),
			var(--bg-primary);
		border-radius: 4px;
	}
	.seek {
		position: absolute;
		inset: -8px 0;
		touch-action: none;
		cursor: crosshair;
	}
	.bar {
		position: absolute;
		height: 100%;
		border-radius: 4px;
		background: color-mix(in srgb, var(--accent-primary) 61%, transparent);
		pointer-events: none;
	}
	.chosen .bar {
		background: var(--accent-primary);
	}
	.playhead {
		position: absolute;
		top: -6px;
		bottom: -6px;
		width: 1px;
		background: #ff6868;
		pointer-events: none;
	}
	.readout {
		position: absolute;
		bottom: 100%;
		right: 0;
		font-size: 10px;
		line-height: 13px;
		background: var(--bg-primary);
		pointer-events: none;
	}
	.handle {
		pointer-events: auto;
		position: absolute;
		top: -5px;
		height: 25px;
		left: -9px;
		width: 12px;
		max-width: calc(50% + 9px);
		cursor: ew-resize;
		touch-action: none;
	}
	.handle.right {
		left: auto;
		right: -9px;
	}
	.handle::before {
		content: '';
		position: absolute;
		right: 1px;
		top: 7px;
		width: 2px;
		height: 11px;
		background: white;
		border-radius: 2px;
		box-shadow: 0 0 2px #123;
	}
	.handle.right::before {
		left: 1px;
	}
	.handle:hover::before {
		height: 17px;
		top: 4px;
		width: 3px;
	}
</style>
