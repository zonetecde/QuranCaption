<script lang="ts">
	import { getContext as readContext } from 'svelte';
	const view = readContext<() => number>('timeline-zoom');
	const timelineZoom = $derived(view?.() ?? globalState.getTimelineState.zoom);
	import { isClipLocked } from '$lib/services/styles/OverlayLayerService';

	import type { CustomTextClip, AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { type Track } from '$lib/classes/timeline/tracks';
	import { TrackType } from '$lib/classes/enums';
	import {
		clipParameters,
		clipValue,
		setClipValue,
		setFade,
		clipFades,
		fadeEdges,
		fadeCrossing,
		setFadeCurve,
		type ClipKey,
		type Fade,
		type ClipFades
	} from '$lib/core/clipParameters';
	import { normalizeTimeMs } from '$lib/core/time';
	import { timeToPixels } from '$lib/editor/timeline/timelineGeometry';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import LL from '$lib/i18n/i18n-svelte';
	import { touchTimeline as copy } from '$lib/i18n/touchTimeline';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { macShortcuts } from '$lib/services/shortcuts/shortcutKeys';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { selectTimelineClip } from '../timelineAssetClipboard.svelte';
	import { createTimelineDrag, suppressTimelineClick } from '../timelineDrag';

	let {
		clip,
		track,
		duration,
		selected,
		selectAnimation,
		projected
	}: {
		clip: AssetClip | CustomTextClip | Record<Fade, number>;
		selectAnimation?: () => void;
		track: Track;
		duration: number;
		selected: boolean;
		projected: boolean;
	} = $props();

	const drag = createTimelineDrag();
	const history = $derived(getProjectSession(globalState.currentProject!).history);
	const audio = $derived(track.type === TrackType.Audio && 'curves' in clip ? clip : undefined);
	const media = $derived('adjustments' in clip ? clip : undefined);
	const editable = $derived(
		(!media || !isClipLocked(globalState.currentProject!.content, track, media.id)) &&
			!projected &&
			duration > 0
	);
	const settings: ClipFades = $derived('adjustments' in clip ? clip.adjustments : clip);
	const fades = $derived(clipFades(settings, duration));
	const crossing = $derived(fadeCrossing(fades, duration));
	const keys = $derived(audio?.curves.volumePercent ?? []);
	const crowded = $derived(
		Math.abs(timeToPixels(duration - fades.fadeIn - fades.fadeOut, timelineZoom)) < 28
	);
	const deleteKey = $derived(globalState.settings?.shortcuts.MONTAGE.DELETE_SELECTION);
	const [, minimum, maximum] = clipParameters.volumePercent;
	const curveLabel = $derived($LL.editor.styleName['background-overlay-fade-curve']());
	const volumeLabel = $derived($LL.editor.volumeLabel());
	let panel: HTMLDivElement;
	let level = $state<HTMLDivElement>()!;
	let focused = $state.raw<ClipKey>();
	let hint = $state<{ x: number; y: number; text: string }>();

	/** @param {number} gain Linear percentage. @returns {string} Relative amplitude in decibels. */
	function decibels(gain: number): string {
		return (gain > 0 ? (20 * Math.log10(gain / 100)).toFixed(2) : '−∞') + ' dB';
	}

	/** @param {number} ms Local position. @returns {string} Exact duration in seconds and milliseconds. */
	function seconds(ms: number): string {
		return (ms / 1000).toFixed(3) + ' s';
	}

	/** @param {PointerEvent} event Current pointer. @param {string} text Feedback during the gesture. @returns {void} */
	function show(event: PointerEvent, text: string): void {
		hint = {
			x: Math.max(75, Math.min(innerWidth - 75, event.clientX)),
			y: Math.max(6, event.clientY - 38),
			text
		};
	}

	/** @returns {void} Release feedback on commit and cancellation. */
	function clear(): void {
		hint = undefined;
	}

	/** @param {PointerEvent} event Initial press. @returns {boolean} Whether the gesture may edit this clip. */
	function begin(event: PointerEvent): boolean {
		if (!editable || event.button !== 0 || (event.pointerType === 'touch' && !event.isPrimary))
			return false;
		event.preventDefault();
		event.stopPropagation();
		panel.closest<HTMLElement>('.tracks-content')?.focus({ preventScroll: true });
		if (media) selectTimelineClip(track, media.id, false, true);
		else selectAnimation?.();
		return true;
	}

	/** @param {Fade} edge Edited side. @param {number} value Duration in ms.
	 * @returns {number} Duration stored in the clip or animation inspector. */
	function updateFade(edge: Fade, value: number): number {
		if (media) return setFade(settings, edge, value, duration);
		// Animation styles require explicit zeros and allow up to ten seconds.
		return (settings[edge] = Math.max(0, Math.min(duration, 10000, Math.round(value))));
	}

	/**
	 * @param {PointerEvent} down Initial press.
	 * @param {Fade} edge Clip boundary.
	 * @param {number} [phase] Relative position of the bend handle, omitted for a duration drag.
	 * @returns {void}
	 */
	function fade(down: PointerEvent, edge: Fade, phase = 0): void {
		if (!begin(down)) return;
		const curve = `${edge}Curve` as const;
		const initial = fades[edge];
		const bend = fades[curve];
		const { width, height } = panel.getBoundingClientRect();
		drag(down, {
			label: phase ? curve : edge,
			vertical: !!phase,
			end: clear,
			cancel: clear,
			move: (event) => {
				if (phase) {
					const value = setFadeCurve(
						settings,
						edge,
						bend + ((down.clientY - event.clientY) * 100) / (height * phase * (1 - phase))
					);
					show(event, value + '%');
				} else {
					const delta = ((event.clientX - down.clientX) * duration) / width;
					const value = updateFade(edge, initial + (edge === 'fadeIn' ? delta : -delta));
					if (value && bend && settings[curve] !== bend) setFadeCurve(settings, edge, bend);
					show(event, seconds(value));
				}
			}
		});
	}

	/** @param {number} value Linear gain. @returns {number} Vertical percentage in the volume lane. */
	function y(value: number): number {
		return 100 - (100 * value) / maximum;
	}

	// Include interpolated endpoints when trimming has left keys outside the visible clip.
	const points = $derived.by(() => {
		if (!audio || !duration) return '';
		const path = ['0,' + y(clipValue(audio, 'volumePercent', 0))];
		for (const key of keys) {
			if (key.time > 0 && key.time < duration)
				path.push((100 * key.time) / duration + ',' + y(key.value));
		}
		path.push('100,' + y(clipValue(audio, 'volumePercent', duration)));
		return path.join(' ');
	});

	/** @param {MouseEvent} event Pointer on the volume line. @returns {number} Local time bounded by the clip. */
	function localTime(event: MouseEvent): number {
		const rect = level.getBoundingClientRect();
		return normalizeTimeMs(
			Math.max(0, Math.min(duration, ((event.clientX - rect.left) * duration) / rect.width))
		);
	}

	/** @param {number} time Local time. @returns {ClipKey} New or existing volume point. */
	function addKey(time: number): ClipKey | undefined {
		if (!audio) return;
		if (!keys.some((k) => k.time === time))
			setClipValue(audio, 'volumePercent', time, clipValue(audio, 'volumePercent', time), 'toggle');
		return audio.curves.volumePercent!.find((k) => k.time === time)!;
	}

	/** @param {ClipKey} key Focused volume point. @returns {void} Delete only this point. */
	function removeKey(key: ClipKey): void {
		if (!audio || !editable || !keys.includes(key)) return;
		const target = audio;
		history.track('remove volume keyframe', () =>
			setClipValue(target, 'volumePercent', key.time, key.value, 'toggle')
		);
		focused = undefined;
		panel.closest<HTMLElement>('.tracks-content')?.focus({ preventScroll: true });
	}

	$effect(() => {
		const key = focused;
		if (key && editable && desktopShortcuts && deleteKey && keys.includes(key)) {
			return ShortcutService.registerShortcut({
				key: deleteKey,
				priority: 45,
				onKeyDown: () => removeKey(key)
			});
		}
	});

	/**
	 * @param {PointerEvent} down Initial press on the line or a point.
	 * @param {ClipKey} [point] A single point, otherwise move the segment under the pointer.
	 * @returns {void}
	 */
	function volume(down: PointerEvent, point?: ClipKey): void {
		if (!audio || !begin(down)) return;
		const target = audio;
		if (point) (down.currentTarget as HTMLElement).focus({ preventScroll: true });
		const time = point?.time ?? localTime(down);
		const initial = clipValue(audio, 'volumePercent', time);
		const { width, height } = level.getBoundingClientRect();
		const right = keys.findIndex((k) => k.time > time);
		const segment = right < 0 ? keys.slice(-1) : keys.slice(Math.max(0, right - 1), right + 1);
		const values = segment.map((key) => key.value);
		let axis: 'x' | 'y' | undefined;
		drag(down, {
			label: 'clip volume',
			vertical: true,
			bothAxes: !!point || down.altKey,
			end: clear,
			cancel: () => {
				clear();
				if (down.altKey) suppressTimelineClick();
			},
			start: () => {
				if (!point && down.altKey) point = addKey(time);
			},
			move: (event) => {
				const dx = event.clientX - down.clientX;
				const dy = down.clientY - event.clientY;
				const delta = (dy * maximum) / height;
				if (point) {
					const index = keys.indexOf(point);
					if (index < 0) return;
					if (event.shiftKey) axis ??= Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
					else axis = undefined;
					const min = Math.max(0, (keys[index - 1]?.time ?? -1) + 0.001);
					const max = Math.min(duration, (keys[index + 1]?.time ?? Infinity) - 0.001);
					point.time = normalizeTimeMs(
						Math.max(min, Math.min(max, time + (axis === 'y' ? 0 : (dx * duration) / width)))
					);
					point.value = Math.max(minimum, Math.min(maximum, initial + (axis === 'x' ? 0 : delta)));
					show(event, seconds(point.time) + ' · ' + decibels(point.value));
				} else {
					const change = Math.max(
						minimum - Math.min(initial, ...values),
						Math.min(maximum - Math.max(initial, ...values), delta)
					);
					if (!segment.length) setClipValue(target, 'volumePercent', time, initial + change);
					else segment.forEach((key, i) => (key.value = values[i] + change));
					show(event, decibels(initial + change));
				}
			}
		});
	}

	/** @param {HTMLElement} node Feedback bubble. @returns {{destroy: () => void}} Keep it outside scrolling panes. */
	function portal(node: HTMLElement) {
		document.body.append(node);
		return { destroy: () => node.remove() };
	}
</script>

<div
	class="envelope"
	bind:this={panel}
	class:clip-selected={selected}
	class:editing={!!hint}
	inert={!editable}
	dir="ltr"
>
	{#each fadeEdges as edge (edge)}
		{@const incoming = edge === 'fadeIn'}
		{@const value = fades[edge]}
		{@const curve = `${edge}Curve` as const}
		{@const bend = fades[curve]}
		{@const width = duration ? (100 * value) / duration : 0}
		{@const title = $copy[edge]() + ' · ' + seconds(value)}
		{@const transition = track.transitions.some(
			(t) => (incoming ? t.incomingId : t.outgoingId) === media?.id
		)}
		{#if value > 0}
			{@const visible =
				crossing === undefined ? 1 : (incoming ? crossing : duration - crossing) / value}
			{@const phase = visible / 2}
			<div class="shade" class:out={!incoming} style:width={width + '%'}>
				<svg
					viewBox="0 0 100 100"
					preserveAspectRatio="none"
					aria-hidden="true"
					style:clip-path={visible < 1 ? 'inset(0 ' + (100 - 100 * visible) + '% 0 0)' : undefined}
				>
					<path d={'M0 0 V100 Q50 ' + (50 - bend / 2) + ' 100 0'} />
				</svg>
				{#if media}
					<button
						type="button"
						class="bend"
						data-curve={curve}
						style:left={100 * phase + '%'}
						style:top={(1 - phase) * (100 - bend * phase) + '%'}
						title={curveLabel + ' · ' + bend + '%'}
						aria-label={title + ' · ' + curveLabel}
						onpointerdown={(e) => fade(e, edge, phase)}
						ondblclick={() =>
							history.track('reset fade curve', () => {
								setFadeCurve(settings, edge, 0);
							})}
					></button>
				{/if}
			</div>
		{/if}
		<button
			type="button"
			class="fade"
			class:atCut={transition}
			class:lower={!incoming && crowded}
			data-fade={edge}
			style:left={'clamp(14px, ' + (incoming ? width : 100 - width) + '%, 100% - 14px)'}
			{title}
			aria-label={title}
			onpointerdown={(e) => fade(e, edge)}
			ondblclick={() => history.track('reset fade', () => updateFade(edge, 0))}
		></button>
	{/each}
	{#if audio}
		{@const asset = audio}
		<div class="level" bind:this={level}>
			<button
				class="line"
				type="button"
				aria-label={volumeLabel}
				title={volumeLabel +
					(desktopShortcuts
						? ' · ' + $copy.volumeKeyHint().replace('Alt', macShortcuts ? '⌥' : 'Alt')
						: '')}
				onpointerdown={(e) => volume(e)}
				onclick={(e) => {
					if (e.altKey && editable)
						history.track('add volume keyframe', () => {
							addKey(localTime(e));
						});
				}}
				ondblclick={(e) => {
					if (!e.altKey)
						history.track('reset volume', () =>
							setClipValue(asset, 'volumePercent', 0, 100, 'reset')
						);
				}}
			>
				<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
					<polyline {points} />
					<polyline class="hit" {points} />
				</svg>
			</button>
			{#each keys as key (key)}
				{#if key.time >= 0 && key.time <= duration}
					<button
						class="point"
						type="button"
						data-volume-key={key.time}
						data-shortcut-surface
						style:left={(100 * key.time) / duration + '%'}
						style:top={y(key.value) + '%'}
						title={shortcutTitle(
							seconds(key.time) + ' · ' + decibels(key.value) + ' · ' + $LL.common.delete(),
							deleteKey?.keys
						)}
						aria-label={volumeLabel + ' · ' + seconds(key.time) + ' · ' + decibels(key.value)}
						onfocus={() => (focused = key)}
						onblur={() => (focused = undefined)}
						onpointerdown={(e) => volume(e, key)}
						ondblclick={() => removeKey(key)}
					></button>
				{/if}
			{/each}
		</div>
	{/if}
</div>

{#if hint}
	<div class="gain-hint" use:portal dir="ltr" style:left={hint.x + 'px'} style:top={hint.y + 'px'}>
		{hint.text}
	</div>
{/if}

<style>
	.envelope {
		position: absolute;
		inset: 0 -1px;
		z-index: 35;
		pointer-events: none;
		container-type: size;
	}
	.envelope button {
		padding: 0;
		border: none;
		background: transparent;
		position: absolute;
		touch-action: none;
	}
	svg {
		width: 100%;
		height: 100%;
		display: block;
	}
	path,
	polyline {
		vector-effect: non-scaling-stroke;
		stroke: white;
		stroke-width: 1.4;
		fill: none;
	}
	.shade {
		z-index: 1;
		position: absolute;
		inset: 0 auto 0 0;
		container-type: inline-size;
	}
	.out {
		left: auto;
		right: 0;
		transform: scaleX(-1);
	}
	path {
		fill: rgb(0 0 0 / 46%);
	}
	.fade,
	.bend,
	.point {
		width: 14px;
		height: 14px;
		transform: translate(-50%, -50%);
		pointer-events: auto;
	}
	.fade,
	.bend {
		opacity: 0;
	}
	.fade {
		top: 8px;
		cursor: ew-resize;
		z-index: 3;
	}
	.lower {
		top: 22px;
	}
	.atCut {
		top: 29px;
	}
	.atCut.lower {
		top: 43px;
	}
	.bend {
		cursor: ns-resize;
	}
	.fade::after,
	.bend::after,
	.point::after {
		content: '';
		position: absolute;
		inset: 3px;
		border-radius: 2px;
		background: white;
		box-shadow:
			0 0 0 1px #1119,
			0 1px 3px #000b;
	}
	.bend::after,
	.point::after {
		border-radius: 50%;
	}
	.bend::after {
		background: #182232;
		border: 1.5px solid white;
	}
	.point::after {
		background: var(--accent-primary);
		border: 1px solid white;
	}
	.envelope:not([inert]):is(.clip-selected, .editing, :focus-within) :is(.fade, .bend),
	:global(:is([data-edit-clip], [data-animation-clip]):hover)
		.envelope:not([inert])
		:is(.fade, .bend) {
		opacity: 1;
	}
	button:is(:hover, :focus, :active)::after {
		inset: 2px;
		background: var(--accent-primary);
		outline: 1px solid white;
	}
	.level {
		position: absolute;
		inset: 6px 0;
	}
	.line {
		inset: 0;
		width: 100%;
		height: 100%;
		cursor: ns-resize;
		pointer-events: none;
	}
	.line svg {
		overflow: visible;
	}
	polyline {
		stroke: #fffd;
		filter: drop-shadow(0 1px 1px #000b);
	}
	.line:hover polyline:not(.hit) {
		stroke: white;
		stroke-width: 2;
	}
	.hit {
		clip-path: inset(-5px 8px);
		pointer-events: stroke;
		stroke: transparent;
		stroke-width: 8;
		filter: none;
	}
	.point {
		z-index: 2;
		cursor: move;
	}
	@container (width < 27px) {
		.bend {
			display: none;
		}
	}
	@container (width < 42px) or (height < 32px) {
		.fade,
		.point,
		.hit {
			display: none;
		}
	}
	@container (height < 52px) {
		.atCut.lower {
			top: 29px;
		}
	}
	@container (height < 40px) {
		.atCut {
			display: none;
		}
	}
	@container (height < 32px) {
		.level {
			inset-block: 4px;
		}
		.bend {
			display: none;
		}
	}
	@media (hover: none) {
		.envelope:not(.clip-selected) button:not(.line) {
			visibility: hidden;
		}
		.envelope:not(.clip-selected) .hit {
			pointer-events: none;
		}
	}
	.gain-hint {
		position: fixed;
		transform: translateX(-50%);
		z-index: 1300;
		padding: 4px 8px;
		border-radius: 5px;
		background: #10151ef5;
		border: 1px solid #ffffff38;
		color: white;
		pointer-events: none;
		font: 12px/1.4 monospace;
		white-space: nowrap;
		box-shadow: 0 2px 6px #0004;
	}
</style>
