<script lang="ts">
	import { SubtitleClip, type Madd } from '$lib/classes/timeline/clips/Clip.svelte';
	import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
	import { writable } from '$lib/editor/session/taskLocks';
	import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
	import {
		animationInterval,
		resizeAnimation,
		usesAyah,
		type AnimationClock,
		type Interval
	} from '$lib/editor/styles/animationTiming';
	import { decorationRanges, verseRange } from '$lib/render/nativeDecorations';
	import { ayahRanges, nativeCaptions, subtitleTiming } from '$lib/render/nativeCaptions';

	import { getAnimation, updateAnimation } from '$lib/editor/styles/animations';
	import { isMadd, type Animation } from '$lib/classes/styles/definitions/animations';
	import type { EffectScope } from '$lib/editor/styles/styleEffects';
	import { studioLabels } from '../styleEditor/studioLabels';
	import { animationLabels as labels, familyNames } from './animationLabels';
	import { browseAnimation, animationUi, studioFamily } from './animationUi.svelte';
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import StyleInfo from '../styleEditor/StyleInfo.svelte';
	import LL from '$lib/i18n/i18n-svelte';

	type Slot = {
		id: string;
		family: number;
		animation: Animation | null | undefined;
		local: boolean;
		paused: boolean;
		name: string;
		cut: boolean;
	};
	let {
		scope,
		slots,
		selected,
		inline = false
	}: {
		scope: EffectScope;
		slots: Slot[];
		selected: string;
		inline?: boolean;
	} = $props();

	let show = $state(true);
	let list = $state<HTMLDivElement>();
	$effect(() => {
		if (inline) return;
		list
			?.querySelector('[data-animation="' + selected + '"]')
			?.scrollIntoView({ block: 'nearest', container: 'nearest' } as ScrollIntoViewOptions);
	});
	const timelineState = $derived(scope.project.projectEditorState.timeline);
	const timeline = $derived(scope.project.content.timeline);
	const track = $derived(timeline.getSubtitleTrack());
	const selectedIds = $derived(new Set(scope.clips));
	const ayahs = $derived(ayahRanges(track.clips));
	const current = $derived(track.getCurrentSubtitleToDisplay(timelineState.cursorPosition));
	const source = $derived(
		!selectedIds.size || (current && selectedIds.has(current.id))
			? current
			: track.getClipById(scope.clips[0])
	);
	const merged = $derived(source && track.getVisualMergeGroupForClipId(source.id, scope.layer));
	const madds = $derived(
		(merged?.clips ?? [source]).flatMap((owner) =>
			owner instanceof SubtitleClip
				? (owner.madd?.intervals ?? []).map((interval) => ({ owner, interval }))
				: []
		)
	);
	const reference = $derived.by((): AnimationClock => {
		const { project, layer } = scope;
		if (!scope.styles) {
			const time = timelineState.cursorPosition;
			if (layer === 'verse-number')
				return { range: verseRange(project, time)?.ranges[0] ?? [0, 0] };
			if (layer === 'ayah-container' || layer === 'surah-name' || layer === 'reciter-name') {
				const ranges = decorationRanges(project, layer, time);
				return {
					range: ranges
						? (ranges.find(([start, end]) => start <= time && time < end) ?? [0, 0])
						: [0, timeline.getLongestTrackDuration().ms]
				};
			}
			const custom = getCustomStyleClips(project.content).find((c) => layer === 'custom:' + c.id);
			return { range: custom ? [custom.startTime, custom.endTime] : [0, 0] };
		}
		if (!source) return { range: [0, 0] };
		const clock = subtitleTiming(source, ayahs, merged);
		// Only the alignments are needed here. Skip the full 3D camera path.
		const times = slots.some((s) => s.animation?.sync === 'word')
			? (nativeCaptions(
					project,
					30,
					[source.startTime, source.startTime + 0.001],
					undefined,
					undefined,
					false,
					[]
				)[0]?.rows.find((row) => row.id === layer)?.times ?? [])
			: undefined;
		return { ...clock, times, clipId: merged?.firstClip.id ?? source.id };
	});
	let drag = $state.raw<{
		scope: EffectScope;
		clip: typeof reference;
		family: number;
		edge: 'left' | 'right';
		animation: Animation;
		initial: Interval;
		draft?: Animation;
		madd?: { owner: SubtitleClip; interval: Madd; draft?: Interval };
		x: number;
		scale: number;
	}>();
	let seeking = $state.raw<{ start: number; end: number; clip: typeof reference }>();
	const clip = $derived(seeking?.clip ?? drag?.clip ?? reference);
	const timed = $derived(slots.filter((s) => s.animation && !s.cut));
	const domain = $derived(
		clip.ayah && timed.some((s) => s.animation && usesAyah(s.animation)) ? clip.ayah : clip.range
	);
	const duration = $derived(domain[1] - domain[0]);
	const visible = $derived(inline ? timed.filter((s) => s.id === selected && duration > 0) : slots);
	const position = $derived(duration ? (timelineState.cursorPosition - domain[0]) / duration : -1);

	/** @param {number} family Emplacement natif. @param {number} variant Variante ciblée.
	 * @returns {void} Sélectionne les réglages de la barre. */
	function selectSlot(family: number, variant: number): void {
		if (studioFamily(scope.project) !== family) browseAnimation(family);
		animationUi.focused = family;
		animationUi.variant = variant;
	}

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
	/** @param {number} family Native slot. @returns {Animation|undefined} Resolve the opposite edge on the displayed clip, including mixed or local settings. */
	function opposite(family: number): Animation | undefined {
		if (family >= 2) return;
		const other = 1 - family;
		if (drag?.family === other && drag.draft) return drag.draft;
		return (
			getAnimation(clip.clipId === undefined ? scope : { ...scope, clips: [clip.clipId] }, other) ??
			undefined
		);
	}
	/** @param {PointerEvent} event Captured handle. @returns {void} Keep only a visual draft during a gesture. */
	function move(event: PointerEvent): void {
		if (!drag) return;
		const { initial, x, scale, edge } = drag;
		const ms = Math.round(initial[edge] + (event.clientX - x) * scale);
		const bar = {
			...initial,
			[edge]:
				edge === 'left'
					? Math.max(0, Math.min(ms, initial.right - 1))
					: Math.min(initial.length, Math.max(ms, initial.left + 1))
		};
		if (drag.madd) {
			const { interval, owner } = drag.madd;
			const intervals = owner.madd?.intervals ?? [];
			const i = intervals.indexOf(interval);
			bar.left = Math.max(bar.left, intervals[i - 1]?.end ?? 0);
			bar.right = Math.min(bar.right, intervals[i + 1]?.start ?? initial.length);
			drag = { ...drag, madd: { owner, interval, draft: bar } };
			return;
		}
		const { animation, family } = drag;
		drag = {
			...drag,
			draft:
				ms === Math.round(initial[edge]) || bar[edge] === initial[edge]
					? undefined
					: resizeAnimation(clip, animation, family, bar, opposite(family))
		};
	}
	/** @returns {void} Commit exactly the settings used for the last preview. */
	function finish(): void {
		if (!drag) return;
		const { scope: owner, family, draft, madd } = drag;
		drag = undefined;
		if (scope === owner && madd?.draft && !track.isLocked() && writable(scope.project)) {
			const { interval, owner: source, draft: bar } = madd;
			if (
				track.getClipById(source.id) !== source ||
				!source.madd?.intervals.includes(interval) ||
				bar.right <= bar.left
			)
				return;
			getProjectSession(scope.project).history.track('Madd Stretch', () => {
				interval.start = bar.left;
				interval.end = bar.right;
				interval.manual = true;
			});
			projectChanged(scope.project, 'clips');
		}
		if (scope === owner && draft) updateAnimation(scope, family, draft);
	}
</script>

{#if !inline}
	<div class="schedule flex items-center mx-(--studio-pad) py-1 gap-1 border-t border-color">
		<strong class="flex-1 min-w-0 truncate" title={$labels.active()}
			>{$studioLabels.textTab()} ({timed.filter((s) => s.animation?.enabled !== false)
				.length})</strong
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
	</div>
{/if}
<div class:lanes={!inline} bind:this={list}>
	{#each visible as { id, family, animation, local, name, cut, paused } (id)}
		{@const dragging = drag?.family === family && drag.animation.variant === animation?.variant}
		{@const disabled = paused || animation?.enabled === false}
		{@const active = dragging && drag?.draft ? drag.draft : animation}
		{@const window =
			active && !cut && duration > 0
				? animationInterval(clip, active, family, opposite(family))
				: undefined}
		{@const stretch = animation && isMadd(family, animation.variant)}
		{@const fixed = active && (active.sync === 'fixed' || (!active.sync && family < 2))}
		{@const detail =
			animation && !cut
				? family === 13
					? [
							$labels.cameraAuto(),
							$labels.cameraBlock(),
							$labels.cameraWord(),
							$labels.cameraGroup()
						][animation.camera?.rhythm ?? 0]
					: fixed
						? (window && family < 2
								? Math.round(window.right - window.left)
								: (active?.duration ?? (family < 2 ? 1000 : 500))) +
							' ' +
							$labels.ms()
						: animation.sync === 'word'
							? $labels.wordShort()
							: animation.sync === 'ayah'
								? $labels.ayahShort()
								: $labels.clipShort()
				: ''}
		<div
			class:lane={!inline}
			class:card-timing={inline}
			data-row={inline ? undefined : family}
			data-animation={id}
			class:chosen={!inline && selected === id}
			class:disabled
		>
			{#if !inline}<button
					type="button"
					class="name text-start min-w-0"
					title={[$familyNames[family], name, detail].join(' · ')}
					aria-pressed={selected === id}
					onclick={() => {
						browseAnimation(family);
						animationUi.variant = animation?.variant ?? -1;
					}}
				>
					<span class="flex items-center gap-1"
						><strong class="truncate max-w-[68%]" class:text-accent={local}
							>{$familyNames[family]}</strong
						>
						{#if detail}<span class="truncate text-secondary"> {detail}</span>{/if}</span
					>
					<span class="block truncate">{name}</span>
				</button>{/if}
			{#if show && window && animation}
				{@const title =
					Math.round(window.left) + ' – ' + Math.round(window.right) + ' ' + $labels.ms()}
				<div class="track" dir="ltr">
					<button
						type="button"
						class="seek"
						onkeydown={(e) => {
							// Laisse le bouton s’activer sans déclencher le raccourci de lecture.
							if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
						}}
						onclick={(e) => {
							// Le pointeur a déjà déplacé la lecture pendant le geste.
							if (e.detail !== 0) return;
							selectSlot(family, animation.variant);
							timelineState.movePreviewTo = timelineState.cursorPosition =
								window.start + window.left;
						}}
						aria-label={$labels.schedule() + ' · ' + name}
						onpointerdown={(e) => {
							if (e.button !== 0 || drag || seeking) return;
							e.currentTarget.setPointerCapture(e.pointerId);
							seeking = { start: domain[0], end: domain[1], clip };
							selectSlot(family, animation.variant);
							seek(e);
						}}
						onpointermove={(e) => {
							if (e.currentTarget.hasPointerCapture(e.pointerId)) seek(e);
						}}
						onlostpointercapture={() => (seeking = undefined)}
					></button>
					{#each stretch ? madds : [undefined] as madd (madd?.interval)}
						{@const bar = madd
							? (drag?.madd?.interval === madd.interval && drag.madd.draft) || {
									left: madd.interval.start,
									right: madd.interval.end,
									start: madd.owner.startTime,
									length: madd.owner.duration
								}
							: window}
						{@const bounds =
							Math.round(bar.left) + ' – ' + Math.round(bar.right) + ' ' + $labels.ms()}
						<div
							class="bar"
							title={bounds}
							style:opacity={madd && bar.right - bar.left < (animation.maddMin ?? 500) ? 0.4 : 1}
							style:left={(100 * (bar.start - domain[0] + bar.left)) / duration + '%'}
							style:width={(100 * (bar.right - bar.left)) / duration + '%'}
						>
							{#if family !== 13 && !paused && (madd ? !track.isLocked() : animation.sync !== 'word')}
								{#each ['left', 'right'] as side (side)}
									<button
										type="button"
										class="handle"
										class:right={side === 'right'}
										aria-label={$familyNames[family] +
											' ' +
											(side === 'left' ? $touchTimeline.left() : $touchTimeline.right())}
										title={bounds}
										onpointerdown={(e) => {
											const width = e.currentTarget.parentElement!.parentElement!.clientWidth;
											if (seeking || drag || !width || e.button !== 0) return;
											e.currentTarget.setPointerCapture(e.pointerId);
											selectSlot(family, animation.variant);
											drag = {
												clip,
												scope,
												family,
												edge: side as 'left' | 'right',
												animation,
												initial: bar,
												madd,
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
						{#if madd && drag?.madd?.interval === madd.interval}<span class="readout">{bounds}</span
							>{/if}
					{/each}
					{#if position >= 0 && position <= 1}<div
							class="playhead"
							style:left={position * 100 + '%'}
						></div>{/if}
					{#if dragging && !stretch}<span class="readout">{title}</span>{/if}
				</div>
			{/if}
			{#if !inline && animation && !cut}<button
					disabled={paused}
					type="button"
					class="material-icons-outlined eye"
					title={disabled ? $labels.enabled() : $labels.disabled()}
					aria-pressed={!disabled}
					onclick={() => updateAnimation(scope, family, { ...animation, enabled: disabled })}
					>{disabled ? 'visibility_off' : 'visibility'}</button
				>{/if}
		</div>
	{/each}
</div>

<style>
	.schedule :global(.style-info-trigger) {
		overflow: clip;
	}
	.lanes {
		overflow-y: auto;
		max-height: 16vh;
		flex-shrink: 0;
		padding: 0 calc(var(--studio-pad) - 7px) 6px;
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
	.card-timing .track {
		margin-bottom: 16px;
	}
	.card-timing .bar,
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
	/* Keep adjacent phoneme handles inside their own intervals. */
	[data-animation='11-20'] .handle {
		left: -1px;
		width: 22px;
		max-width: calc(50% + 1px);
	}
	[data-animation='11-20'] .handle.right {
		left: auto;
		right: -1px;
	}
	[data-animation='11-20'] .handle::before {
		left: 1px;
		right: auto;
	}
	[data-animation='11-20'] .handle.right::before {
		left: auto;
		right: 1px;
	}
	.handle:hover::before {
		height: 17px;
		top: 4px;
		width: 3px;
	}
</style>
