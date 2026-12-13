<script lang="ts">
	import { AssetType, TrackType, Duration, type Track, type AssetClip } from '$lib/classes';
	import {
		clipParameters,
		clipValue,
		setClipValue,
		type ClipParameter
	} from '$lib/core/clipParameters';
	import { normalizeTimeMs } from '$lib/core/time';
	import { globalState } from '$lib/runes/main.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { touchTimeline as copy } from '$lib/i18n/touchTimeline';
	import { ProjectHistoryManager as history } from '$lib/services/undoRedo/ProjectHistoryManager';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { inputHistory } from '../../inputHistory';
	import { inspector } from '../../timeline/timelineAssetClipboard.svelte';
	import KeyframeControls from '../styleEditor/KeyframeControls.svelte';

	let { selected }: { selected?: { track: Track; clip: AssetClip } } = $props();
	const project = $derived(globalState.currentProject!);
	const clip = $derived(selected?.clip);
	const asset = $derived(clip && project.content.getAssetById(clip.assetId));
	const audio = $derived(selected?.track.type === TrackType.Audio);
	const image = $derived(asset?.type === AssetType.Image);
	const locked = $derived(!!selected?.track.locked);
	const start = $derived(
		selected
			? selected.track.getVisualClipStartTime(selected.track.clips.indexOf(selected.clip))
			: 0
	);
	const duration = $derived(
		clip && (clip.loopUntilAudioEnd || !clip.duration)
			? project.content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms - start
			: (clip?.duration ?? 0)
	);
	const local = $derived(normalizeTimeMs(globalState.getTimelineState.cursorPosition - start));
	const inside = $derived(local >= 0 && local < duration);
	const time = $derived(Math.max(0, Math.min(duration, local)));
	const chroma = $derived($LL.editor.nativePreview);
	const style = $derived($LL.editor.styleName);
	const effects = {
		denoise: 'hearing',
		clarity: 'record_voice_over',
		echo: 'graphic_eq',
		reverb: 'surround_sound'
	} as const;
	const transform = ['x', 'y', 'zoomX', 'zoomY', 'rotation', 'anchorX', 'anchorY'] as const;
	const crop = ['left', 'right', 'top', 'bottom'] as const;
	const key = ['tolerance', 'softness', 'spill'] as const;

	/** @param {number} ms Temps local en millisecondes. @returns {void} Recale la prévisualisation. */
	function seek(ms: number): void {
		globalState.getTimelineState.cursorPosition = start + ms;
		globalState.getTimelineState.movePreviewTo = start + ms;
	}

	/**
	 * @param {AssetClip} target Plan sélectionné.
	 * @param {ClipParameter} id Axe manipulé.
	 * @returns {'zoomX'|'zoomY'|undefined} Axe dont les proportions sont liées au contrôle.
	 */
	function linkedAxis(target: AssetClip, id: ClipParameter): 'zoomX' | 'zoomY' | undefined {
		if (!target.adjustments.unlinked) {
			if (id === 'zoomX') return 'zoomY';
			if (id === 'zoomY') return 'zoomX';
		}
	}

	/**
	 * Conserve le rapport X/Y et limite les deux axes ensemble aux bornes du zoom.
	 * @param {ClipParameter} id Propriété modifiée.
	 * @param {number} value Valeur demandée.
	 * @param {'edit'|'toggle'|'reset'} action Geste de l'inspecteur.
	 * @returns {void}
	 */
	function edit(
		id: ClipParameter,
		value: number,
		action: 'edit' | 'toggle' | 'reset' = 'edit'
	): void {
		if (!clip || locked || !Number.isFinite(value)) return;
		const target = clip;
		const other = linkedAxis(target, id);
		if (
			!inside &&
			(action === 'toggle' ||
				(action === 'edit' && (target.curves[id] || (other && target.curves[other]))))
		)
			return;
		history.track('clip ' + id, () => {
			if (other) {
				const ratio = clipValue(target, other, time) / clipValue(target, id, time);
				const [, min, max] = clipParameters.zoomX;
				value = Math.max(min, min / ratio, Math.min(max, max / ratio, value));
				const active = target.curves[id]?.some((k) => k.time === time) ?? false;
				const paired = target.curves[other]?.some((k) => k.time === time) ?? false;
				const animated = action === 'edit' && !!(target.curves[id] || target.curves[other]);
				if (action !== 'toggle' || active === paired) {
					setClipValue(
						target,
						other,
						time,
						value * ratio,
						animated && !target.curves[other] ? 'toggle' : action
					);
				}
				if (animated && !target.curves[id]) action = 'toggle';
			}
			setClipValue(target, id, time, value, action);
		});
	}

	/**
	 * Restaure les valeurs et retire les courbes de la seule section visée.
	 * @param {readonly ClipParameter[]} ids Contrôles de la section.
	 * @returns {void}
	 */
	function reset(ids: readonly ClipParameter[]): void {
		if (!clip || locked) return;
		const target = clip;
		history.track('reset clip section', () => {
			for (const id of ids) setClipValue(target, id, time, 0, 'reset');
			const p = target.adjustments;
			if (ids === transform) {
				delete p.fill;
				delete p.flipX;
				delete p.flipY;
				delete p.unlinked;
			} else if (ids === key) {
				delete p.chroma;
				delete p.color;
			} else if (ids !== crop) {
				delete p.fadeIn;
				delete p.fadeOut;
			}
		});
	}

	/** @param {'fill'|'flipX'|'flipY'|'unlinked'|'chroma'} id Option du plan. @returns {void} */
	function toggle(id: 'fill' | 'flipX' | 'flipY' | 'unlinked' | 'chroma'): void {
		if (!clip || locked) return;
		const p = clip.adjustments;
		history.track('clip ' + id, () => {
			if (p[id]) delete p[id];
			else p[id] = true;
		});
	}
</script>

{#snippet resetButton(label: string, run: () => void)}
	<button
		type="button"
		class="reset"
		disabled={locked}
		title={label}
		aria-label={label}
		onclick={(e) => {
			e.preventDefault();
			run();
		}}
	>
		<span class="material-icons-outlined">restart_alt</span>
	</button>
{/snippet}

{#snippet section(icon: string, label: string, ids: readonly ClipParameter[])}
	<summary>
		<span class="material-icons-outlined arrow">chevron_right</span>
		<span class="material-icons-outlined">{icon}</span>
		<span class="grow">{label}</span>
		{@render resetButton($copy.resetSection() + ' · ' + label, () => reset(ids))}
	</summary>
{/snippet}

{#snippet property(target: AssetClip, id: ClipParameter, label: string)}
	{@const [initial, min, max] = clipParameters[id]}
	{@const value = clipValue(target, id, time)}
	{@const keys = target.curves[id] ?? []}
	{@const previous = keys.findLast((k) => k.time >= 0 && k.time < duration && k.time < local)}
	{@const next = keys.find((k) => k.time >= 0 && k.time < duration && k.time > local)}
	{@const unit = id === 'rotation' ? '°' : '%'}
	{@const other = linkedAxis(target, id)}
	{@const blocked = !inside && !!(keys.length || (other && target.curves[other]))}
	<div class="property" class:changed={value !== initial || !!keys.length} data-property={id}>
		<span class="caption" title={label} ondblclick={() => edit(id, initial, 'reset')}>{label}</span>
		{#if id === 'zoomX'}
			<button
				class="mini"
				type="button"
				aria-label={$copy.linkZoom()}
				title={$copy.linkZoom()}
				aria-pressed={!target.adjustments.unlinked}
				onclick={() => toggle('unlinked')}
			>
				<span class="material-icons-outlined"
					>{target.adjustments.unlinked ? 'link_off' : 'link'}</span
				>
			</button>
		{/if}
		<input
			type="range"
			{min}
			{max}
			step="0.1"
			{value}
			disabled={blocked}
			aria-label={label}
			use:inputHistory={'clip ' + id}
			oninput={(e) => edit(id, e.currentTarget.valueAsNumber)}
		/>
		<label class="number" dir="ltr">
			<input
				type="number"
				{min}
				{max}
				step="0.1"
				value={Number(value.toFixed(2))}
				disabled={blocked}
				aria-label={label}
				use:inputHistory={'clip ' + id}
				oninput={(e) => edit(id, e.currentTarget.valueAsNumber)}
				onblur={(e) =>
					(e.currentTarget.value = String(Number(clipValue(target, id, time).toFixed(2))))}
			/>
			{unit}
		</label>
		<div
			class="keys"
			class:animated={!!keys.length}
			title={inside ? undefined : $copy.animationHint()}
		>
			<KeyframeControls
				active={keys.some((k) => k.time === local)}
				hasPrevious={!!previous}
				hasNext={!!next}
				disabled={locked}
				toggleDisabled={!inside}
				onPrevious={() => previous && seek(previous.time)}
				onNext={() => next && seek(next.time)}
				onToggle={() => edit(id, value, 'toggle')}
			/>
		</div>
		{@render resetButton($LL.common.reset() + ' · ' + label, () => edit(id, initial, 'reset'))}
	</div>
{/snippet}

{#snippet fades(target: AssetClip)}
	{#each ['fadeIn', 'fadeOut'] as const as id}
		{@const value = target.adjustments[id] ?? 0}
		{@const label = $copy[id]()}
		{@const max = Math.max(1, Math.ceil(duration))}
		<div class="property" class:changed={value > 0} data-property={id}>
			<span class="caption">{label}</span>
			<input
				type="range"
				min="0"
				max={Math.min(max, 5000)}
				step="1"
				{value}
				aria-label={label}
				use:inputHistory={id}
				oninput={(e) => (target.adjustments[id] = e.currentTarget.valueAsNumber)}
			/>
			<label class="number" dir="ltr">
				<input
					type="number"
					min="0"
					{max}
					step="1"
					{value}
					aria-label={label}
					use:inputHistory={id}
					oninput={(e) => {
						const n = e.currentTarget.valueAsNumber;
						if (Number.isFinite(n)) target.adjustments[id] = Math.min(max, Math.max(0, n));
					}}
					onblur={(e) => (e.currentTarget.value = String(target.adjustments[id] ?? 0))}
				/>
				{$LL.common.ms()}
			</label>
			{@render resetButton($LL.common.reset() + ' · ' + label, () =>
				history.track('reset fade', () => {
					delete target.adjustments[id];
				})
			)}
		</div>
	{/each}
{/snippet}

<aside class="inspector" aria-label={$copy.inspector()}>
	<header>
		<span class="material-icons-outlined text-accent">tune</span>
		<strong>{$copy.inspector()}</strong>
		<button
			class="ms-auto"
			type="button"
			aria-label={$LL.common.close()}
			title={$LL.common.close()}
			onclick={() => (inspector.open = false)}
		>
			<span class="material-icons-outlined">close</span>
		</button>
	</header>
	{#if clip && asset}
		{#key clip}
			{@const target = clip}
			{@const p = target.adjustments}
			<div class="identity">
				<span class="material-icons-outlined"
					>{audio ? 'graphic_eq' : image ? 'image' : 'movie'}</span
				>
				<span class="truncate grow" title={asset.fileName}>{asset.fileName}</span>
				{#if locked}<span class="material-icons-outlined" title={$copy.locked()}>lock</span>{/if}
				<button type="button" dir="ltr" title={$copy.centerPlayhead()} onclick={() => seek(0)}
					>{new Duration(duration).getFormattedTime(false, true)}</button
				>
			</div>
			<div class="scroll">
				{#if locked}<p>{$copy.locked()}</p>{:else if !inside}<p>{$copy.animationHint()}</p>{/if}
				<fieldset disabled={locked}>
					{#if audio}
						<details open>
							{@render section('equalizer', $copy.mix(), ['volumePercent', 'balance'])}
							{@render property(target, 'volumePercent', $LL.editor.volumeLabel())}
							{@render property(target, 'balance', $copy.balance())}
							{@render fades(target)}
						</details>
						<details open>
							<summary
								><span class="material-icons-outlined arrow">chevron_right</span><span
									class="material-icons-outlined">graphic_eq</span
								>{$copy.effects()}</summary
							>
							<div class="effects">
								{#each Object.keys(effects) as id}
									{@const effect = id as keyof typeof effects}
									<button
										type="button"
										onclick={() => void ModalManager.audioEffectsModal(target.id, effect)}
									>
										<span class="material-icons-outlined">{effects[effect]}</span>
										{$LL.tools[effect]()}
									</button>
								{/each}
							</div>
						</details>
					{:else}
						<details open>
							{@render section('open_with', $copy.transform(), transform)}
							{@render property(target, 'x', $copy.position() + ' X')}
							{@render property(target, 'y', $copy.position() + ' Y')}
							{@render property(target, 'zoomX', style['media-scale']() + ' X')}
							{@render property(target, 'zoomY', style['media-scale']() + ' Y')}
							{@render property(target, 'rotation', style['media-rotation']())}
							{@render property(target, 'anchorX', $copy.anchor() + ' X')}
							{@render property(target, 'anchorY', $copy.anchor() + ' Y')}
							<div class="options">
								<label
									><input
										type="checkbox"
										checked={!!p.fill}
										onchange={() => toggle('fill')}
									/>{style['media-fill']()}</label
								>
								{#each ['flipX', 'flipY'] as const as axis}
									<button
										type="button"
										title={$copy[axis]()}
										aria-label={$copy[axis]()}
										aria-pressed={!!p[axis]}
										onclick={() => toggle(axis)}
									>
										<span class="material-icons-outlined" class:rotate-90={axis === 'flipY'}
											>flip</span
										>
									</button>
								{/each}
							</div>
						</details>
						<details open>
							{@render section('layers', $copy.composition(), ['opacity'])}
							{@render property(target, 'opacity', chroma.opacity())}
							{@render fades(target)}
						</details>
						<details>
							{@render section('crop', $copy.crop(), crop)}
							{#each crop as id}{@render property(target, id, $copy[id]())}{/each}
						</details>
						<details open={!!p.chroma}>
							{@render section('colorize', chroma.key(), key)}
							<div class="options">
								<label
									><input
										type="checkbox"
										checked={!!p.chroma}
										onchange={() => toggle('chroma')}
									/>{chroma.key()}</label
								>
								<input
									type="color"
									aria-label={chroma.key()}
									value={p.color ?? '#00ff00'}
									use:inputHistory={'chroma color'}
									oninput={(e) => (p.color = e.currentTarget.value)}
								/>
								{@render resetButton($LL.common.reset() + ' · ' + chroma.key(), () =>
									history.track('reset chroma color', () => {
										delete p.color;
									})
								)}
							</div>
							{#each key as id}{@render property(target, id, chroma[id]())}{/each}
						</details>
						{#if image}
							<details open={target.animateImageZoom}>
								<summary
									><span class="material-icons-outlined arrow">chevron_right</span><span
										class="material-icons-outlined">zoom_in</span
									>{$LL.editor.animateImageZoom()}</summary
								>
								<div class="options">
									<label
										><input
											type="checkbox"
											checked={target.animateImageZoom}
											onchange={() =>
												history.track('image zoom', () => {
													target.animateImageZoom = !target.animateImageZoom;
												})}
										/>{$LL.editor.animateImageZoom()}</label
									>
								</div>
								<div class="property" data-property="imageZoomEnd">
									<span class="caption">{$LL.editor.imageZoomEnd()}</span>
									<input
										type="range"
										min="1"
										max="3"
										step="0.1"
										value={target.imageZoomEnd}
										aria-label={$LL.editor.imageZoomEnd()}
										use:inputHistory={'image zoom'}
										oninput={(e) => (target.imageZoomEnd = e.currentTarget.valueAsNumber)}
									/>
									<label class="number"
										><input
											type="number"
											min="1"
											max="3"
											step="0.1"
											value={target.imageZoomEnd}
											aria-label={$LL.editor.imageZoomEnd()}
											use:inputHistory={'image zoom'}
											oninput={(e) => {
												if (e.currentTarget.validity.valid && e.currentTarget.value)
													target.imageZoomEnd = e.currentTarget.valueAsNumber;
											}}
											onblur={(e) => (e.currentTarget.value = String(target.imageZoomEnd))}
										/>×</label
									>
									{@render resetButton($LL.common.reset(), () =>
										history.track('reset image zoom', () => {
											target.imageZoomEnd = 1.5;
											target.animateImageZoom = false;
										})
									)}
								</div>
							</details>
						{/if}
					{/if}
				</fieldset>
			</div>
		{/key}
	{:else}
		<div class="empty">
			<span class="material-icons-outlined">video_settings</span>
			<p>{$copy.inspectHint()}</p>
		</div>
	{/if}
</aside>

<style>
	.inspector {
		container-type: inline-size;
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
		background: var(--bg-secondary);
		color: var(--text-primary);
		border: 1px solid var(--border-color);
		border-radius: 8px;
		font-size: 12px;
		font-variant-numeric: tabular-nums;
		--control: 24px;
	}
	header,
	.identity,
	summary,
	.property,
	.options,
	.options label,
	button,
	.number {
		display: flex;
		align-items: center;
	}
	header,
	.identity,
	summary {
		gap: 8px;
		padding: 5px 10px;
		min-height: 34px;
	}
	header {
		font-size: 14px;
		border-bottom: 1px solid var(--border-color);
	}
	.identity {
		color: var(--text-secondary);
		background: var(--bg-primary);
	}
	.identity button {
		padding: 0 4px;
		font-size: 11px;
	}
	.material-icons-outlined {
		font-size: 17px;
	}
	.scroll {
		overflow: auto;
		min-height: 0;
		flex: 1;
		overscroll-behavior: contain;
		scrollbar-width: thin;
	}
	.empty {
		display: grid;
		margin: auto;
		justify-items: center;
		max-width: 240px;
		text-align: center;
		color: var(--text-secondary);
	}
	.empty .material-icons-outlined {
		font-size: 32px;
		opacity: 0.65;
	}
	p {
		padding: 10px 12px;
		color: var(--text-secondary);
	}
	fieldset {
		min-width: 0;
		border: none;
		margin: 0;
		padding: 0;
	}
	fieldset:disabled {
		opacity: 0.62;
	}
	details {
		border-top: 1px solid var(--border-color);
	}
	details[open] {
		padding-bottom: 7px;
	}
	summary {
		list-style: none;
		user-select: none;
		cursor: pointer;
		font-weight: 600;
		font-size: 13px;
		padding-inline: 6px;
		gap: 6px;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary:hover,
	.property:hover {
		background: color-mix(in srgb, var(--text-secondary) 7%, transparent);
	}
	summary .material-icons-outlined {
		color: var(--text-secondary);
	}
	details[open] summary .arrow {
		transform: rotate(90deg);
	}
	button {
		justify-content: center;
		cursor: pointer;
		min-width: var(--control);
		min-height: var(--control);
		border-radius: 4px;
		color: var(--text-secondary);
	}
	button:enabled:hover,
	button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 12%, transparent);
	}
	button:focus-visible,
	summary:focus-visible,
	input:focus-visible {
		outline: 1px solid var(--accent-primary);
		outline-offset: -1px;
	}
	.property,
	.options {
		min-height: 34px;
		padding: 3px 6px 3px 12px;
		gap: 5px;
	}
	.caption {
		width: 27%;
		flex-shrink: 0;
		line-height: 1.15;
		user-select: none;
		overflow-wrap: anywhere;
		color: var(--text-secondary);
	}
	.changed .caption {
		color: var(--text-primary);
	}
	.changed .reset,
	.animated :global(.keyframe-toggle) {
		color: var(--accent-primary);
	}
	.property .reset {
		margin-inline-start: auto;
	}
	.property .mini {
		min-width: 18px;
		margin-inline-start: -16px;
	}
	.number {
		flex: none;
		width: 74px;
		gap: 2px;
		padding: 0 4px;
		color: var(--text-secondary);
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 5px;
		font-size: 10px;
	}
	.number:focus-within {
		border-color: var(--accent-primary);
	}
	input {
		accent-color: var(--accent-primary);
	}
	input[type='number'] {
		width: 100%;
		min-width: 0;
		height: var(--control);
		padding: 0;
		color: var(--text-primary);
		background: transparent;
		border: none;
		outline: none;
		box-shadow: none;
		text-align: right;
		font-size: 12px;
		appearance: textfield;
	}
	input::-webkit-inner-spin-button,
	input::-webkit-outer-spin-button {
		appearance: none;
	}
	input[type='range'] {
		appearance: none;
		padding: 0;
		border: 0;
		background: transparent;
		width: 0;
		flex: 1;
		min-width: 30px;
		height: var(--control);
		cursor: ew-resize;
	}
	input[type='range']::-webkit-slider-runnable-track {
		height: 3px;
		border-radius: 2px;
		background: var(--border-color);
	}
	input[type='range']::-webkit-slider-thumb {
		appearance: none;
		width: 11px;
		height: 11px;
		border-radius: 50%;
		margin-top: -4px;
		background: var(--text-secondary);
	}
	input[type='range']:hover::-webkit-slider-thumb,
	input[type='range']:active::-webkit-slider-thumb {
		background: var(--accent-primary);
	}
	input[type='checkbox'] {
		width: 15px;
		height: 15px;
		border-radius: 3px;
		color: var(--accent-primary);
	}
	input[type='color'] {
		width: 50px;
		height: var(--control);
		padding: 0;
		cursor: pointer;
	}
	.options label {
		gap: 8px;
		flex: 1;
		cursor: pointer;
	}
	.keys {
		display: flex;
		justify-content: center;
		min-width: calc(3 * var(--control));
	}
	.keys :global(.keyframe-controls) {
		background: transparent;
		border: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(3, var(--control));
	}
	.keys :global(.keyframe-toggle) {
		grid-column: 2;
	}
	.keys :global(.keyframe-controls button) {
		width: var(--control);
		height: var(--control);
	}
	.effects {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 6px;
		padding: 4px 10px;
	}
	.effects button {
		justify-content: start;
		text-align: start;
		gap: 6px;
		min-height: 34px;
		padding: 4px 8px;
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
	}
	@media (any-pointer: coarse) {
		.inspector {
			--control: 36px;
			font-size: 14px;
		}
		.property,
		.options,
		summary {
			min-height: 44px;
		}
	}
	@container (width < 28em) {
		.property {
			flex-wrap: wrap;
		}
		.property input[type='range'] {
			order: 1;
			flex-basis: 100%;
			height: 24px;
		}
		.caption {
			flex: 1;
			min-width: 44px;
		}
		.property .mini {
			margin: 0;
		}
		.effects {
			grid-template-columns: 1fr;
		}
	}
</style>
