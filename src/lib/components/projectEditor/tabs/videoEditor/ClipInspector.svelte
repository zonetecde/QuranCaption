<script lang="ts">
	import InspectorHeading from '../../InspectorHeading.svelte';
	import NormalizeAudioMenu from '../../timeline/NormalizeAudioMenu.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { pickColor } from '../../colorPicker';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';

	import { AssetType, ProjectEditorTabs, TrackType } from '$lib/classes/enums';
	import { Duration } from '$lib/classes/timeline/Duration';
	import { type Track } from '$lib/classes/timeline/tracks';
	import { CustomTextClip, type AssetClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import {
		clipParameters,
		clipValue,
		setClipValue,
		clipFades,
		fadeEdges,
		resetFades,
		setFade,
		setFadeCurve,
		type ClipFades,
		type ClipParameter
	} from '$lib/core/clipParameters';
	import { normalizeTimeMs } from '$lib/core/time';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import LL from '$lib/i18n/i18n-svelte';
	import { touchTimeline as copy } from '$lib/i18n/touchTimeline';
	import { ProjectHistoryManager as history } from '$lib/services/project/ProjectHistoryManager';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { inputHistory, scrubNumber } from '../../inputHistory';
	import { inspector } from '../../timeline/timelineAssetClipboard.svelte';
	import KeyframeControls from '../styleEditor/KeyframeControls.svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { textStyle } from '$lib/editor/selection/textSelection.svelte';

	import TextInspector from './TextInspector.svelte';
	import StyleEditorSettings from '../styleEditor/StyleEditorSettings.svelte';

	let {
		selected,
		studio = false,
		textLayer
	}: {
		studio?: boolean;
		selected?: { track: Track; clip: AssetClip };
		textLayer?: string;
	} = $props();
	const project = $derived(globalState.currentProject!);
	const clip = $derived(selected?.clip);
	const singleSpeechTarget = $derived(
		studio &&
			!display.compact &&
			!clip &&
			textLayer === 'arabic' &&
			project.kind === 'speech' &&
			project.projectEditorState.currentTab === ProjectEditorTabs.Style &&
			!globalState.getProjectTranslation.addedTranslationEditions.length
	);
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
		clip && !clip.duration
			? Math.max(0, project.content.timeline.getLongestTrackDuration().ms - start)
			: (clip?.duration ?? 0)
	);
	const local = $derived(normalizeTimeMs(globalState.getTimelineState.cursorPosition - start));
	const inside = $derived(local >= 0 && local < duration);
	const time = $derived(Math.max(0, Math.min(duration, local)));
	const chroma = $derived($LL.editor.nativePreview);
	const style = $derived($LL.editor.styleName);
	const query = $derived(
		studio ? globalState.getStylesState.searchQuery.toLocaleLowerCase().trim() : ''
	);
	const sections = $derived(
		(
			[
				{
					icon: 'open_with',
					label: $copy.transform(),
					ids: [
						'horizontal-position',
						'vertical-position',
						'scale',
						'rotation',
						'anchor-x',
						'anchor-y',
						'opacity'
					]
				},
				{
					icon: 'format_shapes',
					label: $LL.style.groupLayout(),
					ids: [
						'width',
						'fit-text-to-box',
						'max-height',
						'vertical-text-alignment',
						'max-line',
						'horizontal-text-alignment'
					]
				}
			] as const
		).map((section) => ({
			...section,
			visible: section.ids.filter(
				(id) =>
					textLayer &&
					textStyle(project, textLayer, id) &&
					(!query ||
						[id, getStyleName(id, $LL), section.label].some((label) =>
							label.toLocaleLowerCase().includes(query)
						))
			)
		}))
	);
	const showFades = $derived(
		textLayer?.startsWith('custom:') &&
			(!query ||
				[
					$LL.style.groupFade(),
					style['background-overlay-fade-curve'](),
					...fadeEdges.map((id) => $copy[id]())
				].some((label) => label.toLocaleLowerCase().includes(query)))
	);
	const effects = {
		denoise: 'hearing',
		clarity: 'record_voice_over',
		echo: 'graphic_eq',
		reverb: 'surround_sound'
	} as const;
	const position = ['x', 'y'] as const;
	const zoom = ['zoomX', 'zoomY'] as const;
	const transform = [...position, ...zoom, 'rotation', 'anchorX', 'anchorY'] as const;
	const crop = ['left', 'right', 'top', 'bottom'] as const;
	const key = ['tolerance', 'softness', 'spill'] as const;
	const grading = [
		'exposure',
		'contrast',
		'shadows',
		'highlights',
		'saturation',
		'temperature',
		'tint',
		'hue'
	] as const;

	/** @param {number} ms Temps local en millisecondes. @returns {void} Recale la prévisualisation. */
	function seek(ms: number): void {
		globalState.getTimelineState.cursorPosition = start + ms;
		globalState.getTimelineState.movePreviewTo = start + ms;
	}

	/**
	 * Modifie une valeur et ajoute les deux clés si la paire est animée.
	 * @param {ClipParameter} id Propriété modifiée.
	 * @param {number} value Valeur demandée.
	 * @param {ClipParameter} [other] Deuxième axe du groupe.
	 * @returns {void}
	 */
	function edit(id: ClipParameter, value: number, other?: ClipParameter): void {
		if (!clip || locked || !Number.isFinite(value)) return;
		const target = clip;
		const animated = !!(target.curves[id] || (other && target.curves[other]));
		if (!inside && animated) return;
		history.track('clip ' + id, () => {
			if (other) {
				let paired = clipValue(target, other, time);
				if ((id === 'zoomX' || id === 'zoomY') && !target.adjustments.unlinked) {
					const ratio = paired / clipValue(target, id, time);
					const [, min, max] = clipParameters.zoomX;
					value = Math.max(min, min / ratio, Math.min(max, max / ratio, value));
					paired = value * ratio;
				}
				setClipValue(
					target,
					other,
					time,
					paired,
					animated && !target.curves[other] ? 'toggle' : 'edit'
				);
			}
			setClipValue(target, id, time, value, animated && !target.curves[id] ? 'toggle' : 'edit');
		});
	}

	/**
	 * Ajoute ou retire une image clé commune aux propriétés du contrôle.
	 * @param {readonly ClipParameter[]} ids Propriétés du contrôle.
	 * @param {boolean} remove Supprime les clés présentes à cet instant.
	 * @returns {void}
	 */
	function toggleKey(ids: readonly ClipParameter[], remove: boolean): void {
		if (!clip || locked || !inside) return;
		const target = clip;
		history.track('toggle clip keyframe', () => {
			for (const id of ids) {
				if (!remove || target.curves[id]?.some((k) => k.time === time)) {
					setClipValue(target, id, time, clipValue(target, id, time), 'toggle');
				}
			}
		});
	}

	/**
	 * Restaure les valeurs et retire les courbes de la seule section visée.
	 * @param {readonly ClipParameter[]} ids Contrôles de la section.
	 * @param {boolean} [section] Réinitialise aussi les options de section.
	 * @returns {void}
	 */
	function reset(ids: readonly ClipParameter[], section = false): void {
		if (!clip || locked) return;
		const target = clip;
		history.track('reset clip settings', () => {
			for (const id of ids) setClipValue(target, id, time, 0, 'reset');
			if (!section) return;
			const p = target.adjustments;
			if (ids === transform) {
				delete p.fill;
				delete p.naturalSize;
				delete p.flipX;
				delete p.flipY;
				delete p.unlinked;
			} else if (ids === key) {
				delete p.chroma;
				delete p.color;
			} else if (ids !== crop && ids !== grading) {
				resetFades(p);
			}
		});
	}

	type Toggle = 'fill' | 'naturalSize' | 'flipX' | 'flipY' | 'unlinked' | 'chroma';
	/** @param {Toggle} id Option du plan. @returns {void} */
	function toggle(id: Toggle): void {
		if (!clip || locked) return;
		const p = clip.adjustments;
		history.track('clip ' + id, () => {
			if (p[id]) delete p[id];
			else p[id] = true;
			if (id === 'fill') delete p.naturalSize;
			if (id === 'naturalSize') delete p.fill;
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

{#snippet section(label: string, ids: readonly ClipParameter[])}
	<InspectorHeading title={label}>
		{@render resetButton($copy.resetSection() + ' · ' + label, () => reset(ids, true))}
	</InspectorHeading>
{/snippet}

{#snippet numberField(
	label: string,
	value: number,
	min: number,
	max: number,
	step: number,
	unit: string,
	blocked: boolean,
	update: (value: number) => void,
	speed = 0.5,
	axis = ''
)}
	<label class="number" dir="ltr">
		{#if axis}<span class="axis-label" aria-hidden="true">{axis}</span>{/if}
		<input
			type="number"
			{min}
			{max}
			{step}
			value={Number(value.toFixed(2))}
			disabled={blocked}
			aria-label={label}
			use:inputHistory={'adjust visual clip'}
			use:scrubNumber={speed}
			oninput={(e) => {
				const n = e.currentTarget.valueAsNumber;
				if (Number.isFinite(n)) update(Math.min(max, Math.max(min, n)));
			}}
			onblur={(e) => (e.currentTarget.value = String(Number(value.toFixed(2))))}
		/>
		{unit}
	</label>
{/snippet}

{#snippet actions(target: AssetClip, ids: readonly ClipParameter[], label: string)}
	{@const times = ids.flatMap((id) => (target.curves[id] ?? []).map((k) => k.time))}
	{@const visible = times.filter((t) => t >= 0 && t < duration).sort((a, b) => a - b)}
	{@const previous = visible.findLast((t) => t < local)}
	{@const next = visible.find((t) => t > local)}
	{@const active = times.includes(local)}
	<div class="row-actions">
		<div
			class="keys"
			class:animated={!!times.length}
			title={inside ? undefined : $copy.animationHint()}
		>
			<KeyframeControls
				{active}
				curves={ids.map((id) => target.curves[id] ?? [])}
				hasPrevious={previous !== undefined}
				hasNext={next !== undefined}
				disabled={locked}
				toggleDisabled={!inside}
				onPrevious={() => previous !== undefined && seek(previous)}
				onNext={() => next !== undefined && seek(next)}
				onToggle={() => toggleKey(ids, active)}
			/>
		</div>
		{@render resetButton($LL.common.reset() + ' · ' + label, () => reset(ids))}
	</div>
{/snippet}

{#snippet property(target: AssetClip, id: ClipParameter, label: string)}
	{@const [initial, min, max] = clipParameters[id]}
	{@const value = clipValue(target, id, time)}
	{@const blocked = !inside && !!target.curves[id]?.length}
	<div
		class="property"
		class:changed={value !== initial || !!target.curves[id]?.length}
		data-property={id}
	>
		<span class="caption" title={label} ondblclick={() => reset([id])}>{label}</span>
		<input
			type="range"
			{min}
			{max}
			step="0.1"
			{value}
			disabled={blocked}
			aria-label={label}
			use:inputHistory={'adjust visual clip'}
			oninput={(e) => edit(id, e.currentTarget.valueAsNumber)}
		/>
		{@render numberField(
			label,
			value,
			min,
			max,
			0.1,
			id === 'rotation' || id === 'hue'
				? '°'
				: id === 'blur'
					? 'px'
					: id === 'exposure'
						? 'EV'
						: '%',
			blocked,
			(value) => edit(id, value)
		)}
		{@render actions(target, [id], label)}
	</div>
{/snippet}

{#snippet pair(target: AssetClip, ids: readonly [ClipParameter, ClipParameter], label: string)}
	{@const [x, y] = ids}
	{@const linked = ids === zoom && !target.adjustments.unlinked}
	{@const blocked = !inside && !!(target.curves[x]?.length || target.curves[y]?.length)}
	<div
		class="property pair"
		class:changed={ids.some(
			(id) => !!target.curves[id]?.length || clipValue(target, id, time) !== clipParameters[id][0]
		)}
		data-property={ids === zoom ? 'zoom' : 'position'}
	>
		<span class="caption" title={label} ondblclick={() => reset(ids)}>{label}</span>
		<div class="axes">
			{#each ids as id, i (id)}
				{@const axis = i === 0 ? 'X' : 'Y'}
				{@const [, min, max] = clipParameters[id]}
				{@render numberField(
					label + ' ' + axis,
					clipValue(target, id, time),
					min,
					max,
					0.1,
					'%',
					blocked,
					(value) => edit(id, value, id === x ? y : x),
					0.5,
					axis
				)}
			{/each}
		</div>
		{#if ids === zoom}
			<button
				class="mini"
				type="button"
				aria-label={$copy.linkZoom()}
				title={$copy.linkZoom()}
				aria-pressed={linked}
				onclick={() => toggle('unlinked')}
			>
				<span class="material-icons-outlined">{linked ? 'link' : 'link_off'}</span>
			</button>
		{/if}
		{@render actions(target, ids, label)}
	</div>
{/snippet}

{#snippet fades(settings: ClipFades, max: number)}
	{@const effective = clipFades(settings, max)}
	{#each fadeEdges as id (id)}
		{@const value = effective[id]}
		{@const label = $copy[id]()}
		{@const clear = () => history.track('reset fade', () => setFade(settings, id, 0, max))}
		<div class="property" class:changed={value > 0} data-property={id}>
			<span class="caption" ondblclick={clear}>{label}</span>
			<input
				type="range"
				min="0"
				{max}
				step="1"
				{value}
				aria-label={label}
				use:inputHistory={id}
				oninput={(e) => setFade(settings, id, e.currentTarget.valueAsNumber, max)}
			/>
			{@render numberField(
				label,
				value,
				0,
				max,
				1,
				$LL.common.ms(),
				false,
				(value) => setFade(settings, id, value, max),
				10
			)}
			{@render resetButton($LL.common.reset() + ' · ' + label, clear)}
		</div>
		{#if value > 0}
			{@const curve = `${id}Curve` as const}
			{@const shape = effective[curve]}
			{@const clearCurve = () =>
				history.track('reset fade curve', () => setFadeCurve(settings, id, 0))}
			{@const name = style['background-overlay-fade-curve']()}
			{@const title = label + ' · ' + name}
			<div class="property" class:changed={shape !== 0} data-property={curve}>
				<span class="caption" {title} ondblclick={clearCurve}>{name}</span>
				<input
					type="range"
					min="-100"
					max="100"
					step="1"
					value={shape}
					aria-label={title}
					use:inputHistory={curve}
					oninput={(e) => setFadeCurve(settings, id, e.currentTarget.valueAsNumber)}
				/>
				{@render numberField(title, shape, -100, 100, 1, '%', false, (n) =>
					setFadeCurve(settings, id, n)
				)}
				{@render resetButton($LL.common.reset() + ' · ' + title, clearCurve)}
			</div>
		{/if}
	{/each}
{/snippet}

<aside class="inspector" aria-label={$copy.inspector()}>
	{#if !studio && !clip && !singleSpeechTarget}<header>
			<span class="material-icons-outlined text-accent">tune</span>
			<strong class="grow">{$copy.inspector()}</strong>

			{#if display.compact}<button
					class="ms-auto"
					type="button"
					aria-label={$LL.common.close()}
					title={shortcutTitle(
						$LL.common.close(),
						studio ? globalState.settings!.shortcuts.EDITING.TOGGLE_STYLE_INSPECTOR.keys : undefined
					)}
					onclick={() => (inspector.open = false)}
				>
					<span class="material-icons-outlined">close</span>
				</button>{/if}
		</header>{/if}

	{#snippet layout()}
		{#if textLayer}
			{@const id = Number(textLayer.slice('custom:'.length))}
			{@const track = textLayer.startsWith('custom:')
				? project.content.timeline.tracks.find(
						(t) => t.type === TrackType.CustomClip && t.getClipById(id)
					)
				: undefined}
			{@const text = track?.getClipById(id)}
			<TextInspector layer={textLayer} embedded={studio} {sections}>
				{#if showFades && text instanceof CustomTextClip}
					<fieldset disabled={layerFlags(project.content, textLayer).locked}>
						<details open>
							<InspectorHeading title={$LL.style.groupFade()}>
								{@render resetButton($copy.resetSection() + ' · ' + $LL.style.groupFade(), () =>
									history.track('reset fades', () => resetFades(text.adjustments))
								)}
							</InspectorHeading>
							{@render fades(text.adjustments, text.duration)}
						</details>
					</fieldset>
				{/if}
			</TextInspector>
		{/if}
	{/snippet}
	{#if studio && !clip}
		<StyleEditorSettings
			{layout}
			layoutMatches={showFades || sections.some((section) => section.visible.length)}
			layer={textLayer ?? 'global'}
			presetLibraryOpen={false}
			openPresetLibrary={() => {
				inspector.libraryOpen = true;
				project.projectEditorState.stylesEditor.libraryTab = 'presets';
			}}
			closePresetLibrary={() => (project.projectEditorState.stylesEditor.libraryTab = 'effects')}
		/>
	{:else if textLayer && !studio}
		{@render layout()}
	{:else if clip && asset}
		{#key clip}
			{@const target = clip}
			{@const p = target.adjustments}
			<div class="identity">
				<span class="material-icons-outlined"
					>{audio ? 'graphic_eq' : image ? 'image' : 'movie'}</span
				>
				<span dir="auto" class="min-w-0 truncate grow" title={asset.fileName}>{asset.fileName}</span
				>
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
							{@render section($copy.mix(), ['volumePercent', 'balance'])}
							{@render property(target, 'volumePercent', $LL.editor.volumeLabel())}
							{@render property(target, 'balance', $copy.balance())}
							{@render fades(p, duration)}
						</details>
						<details open>
							<InspectorHeading title={$copy.effects()} />
							<div class="effects">
								{#each Object.keys(effects) as id (id)}
									{@const effect = id as keyof typeof effects}
									<button
										type="button"
										onclick={() => void ModalManager.audioEffectsModal(target.id, effect)}
									>
										<span class="material-icons-outlined">{effects[effect]}</span>
										{$LL.tools[effect]()}
									</button>
								{/each}
								<NormalizeAudioMenu track={selected!.track}>
									{#snippet trigger(show)}
										<button type="button" class="col-span-full" aria-haspopup="menu" onclick={show}>
											<span class="material-icons-outlined" aria-hidden="true">equalizer</span>
											{$LL.tools.normalizeAudio()}
											<span class="material-icons-outlined ms-auto" aria-hidden="true"
												>expand_more</span
											>
										</button>
									{/snippet}
								</NormalizeAudioMenu>
							</div>
						</details>
					{:else}
						<details open>
							{@render section($copy.transform(), transform)}
							{@render pair(target, position, $copy.position())}
							{@render pair(target, zoom, style['media-scale']())}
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
								{#each ['flipX', 'flipY'] as const as axis (axis)}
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
							{#if image}
								<div class="options">
									<label
										><input
											type="checkbox"
											checked={!!p.naturalSize}
											onchange={() => toggle('naturalSize')}
										/>{style['media-natural-size']()}</label
									>
								</div>
							{/if}
						</details>
						<details open>
							{@render section($copy.composition(), ['opacity', 'blur'])}
							{@render property(target, 'opacity', chroma.opacity())}
							{@render property(target, 'blur', chroma.blur())}
							{@render fades(p, duration)}
						</details>
						<details class="grading">
							{@render section(chroma.grading(), grading)}
							{#each grading as id (id)}
								{@render property(target, id, chroma[id]())}
							{/each}
						</details>
						<details>
							{@render section($copy.crop(), crop)}
							{#each crop as id (id)}{@render property(target, id, $copy[id]())}{/each}
						</details>
						<details data-property="chroma" open={!!p.chroma}>
							{@render section(chroma.key(), key)}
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
									use:pickColor={(color) => (p.color = color)}
									aria-label={chroma.key()}
									value={p.color ?? '#00ff00'}
									use:inputHistory={'chroma color'}
								/>
								{@render resetButton($LL.common.reset() + ' · ' + chroma.key(), () =>
									history.track('reset chroma color', () => {
										delete p.color;
									})
								)}
							</div>
							{#each key as id (id)}{@render property(target, id, chroma[id]())}{/each}
						</details>
						{#if image}
							<details open={target.animateImageZoom}>
								<InspectorHeading title={$LL.editor.animateImageZoom()} />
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
									{@render numberField(
										$LL.editor.imageZoomEnd(),
										target.imageZoomEnd,
										1,
										3,
										0.1,
										'×',
										false,
										(value) => (target.imageZoomEnd = value),
										0.01
									)}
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
		font-size: 12px;
		font-variant-numeric: tabular-nums;
		--control: 24px;
		@media (width<64rem) {
			--control: 34px;
		}
	}
	.inspector:where(:not(:has(:global([data-effect-group]), :global([data-style='overlay-zones']))))
		:global {
		header:where(:not(.studio-title)),
		.identity,
		.property,
		.options,
		.options label,
		button,
		.number {
			display: flex;
			align-items: center;
		}
		header:where(:not(.studio-title)),
		.identity {
			gap: 8px;
			padding: 5px 10px;
			min-height: 34px;
		}
		header:where(:not(.studio-title)) {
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
		.scroll > details > summary,
		.scroll > fieldset > details > summary {
			padding-inline: 10px;
		}
		details {
			border-top: 1px solid var(--border-color);
		}
		details[open] {
			padding-bottom: 7px;
		}
		.property:hover {
			background: color-mix(in srgb, var(--text-secondary) 7%, transparent);
		}
		button:where(:not(.section-title, .panel-select, .targets > .target)) {
			justify-content: center;
			cursor: pointer;
			min-width: var(--control);
			min-height: var(--control);
			border-radius: 4px;
			color: var(--text-secondary);
		}
		button:where(:not(.section-title, .panel-select, .targets > .target)):enabled:hover,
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
			width: 23%;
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
		.animated .keyframe-toggle {
			color: var(--accent-primary);
		}
		.property .reset {
			margin-inline-start: auto;
		}
		.row-actions {
			display: flex;
			flex: none;
			align-items: center;
			margin-inline-start: auto;
		}
		.axes {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			flex: 1;
			min-width: 0;
			gap: 5px;
		}
		.axes .number {
			width: auto;
			min-width: 0;
		}
		.axis-label {
			color: var(--text-secondary);
		}
		.mini {
			min-width: 20px;
		}
		.number {
			flex: none;
			width: 60px;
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
		.number input[type='number'] {
			width: 100%;
		}
		input[type='number'] {
			min-width: 0;
			height: var(--control);
			padding: 0;
			color: var(--text-primary);
			background: transparent;
			border: none;
			outline: none;
			box-shadow: none;
			text-align: right;
			cursor: ew-resize;
			touch-action: pan-y;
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
			min-width: 24px;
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
		.grading {
			--ramp: #17191f, #80858e, #fff;
		}
		[data-property='contrast'] {
			--ramp: #888, #aaa, #333, #fff;
		}
		[data-property='shadows'] {
			--ramp: #08090d, #424759, #969fb3;
		}
		[data-property='highlights'] {
			--ramp: #656b79, #bcc4d3, #fff;
		}
		[data-property='saturation'] {
			--ramp: #878787, #c58888, #ff3030;
		}
		[data-property='temperature'] {
			--ramp: #429bff, #d6dbe2, #ffab36;
		}
		[data-property='tint'] {
			--ramp: #46cf89, #d6dbe2, #ef62ca;
		}
		[data-property='hue'] {
			--ramp: #42deda, #527bff, #d65bff, #ff5757, #ffda44, #53da79, #42deda;
		}
		.grading input[type='range']::-webkit-slider-runnable-track {
			background: linear-gradient(to right, var(--ramp));
			height: 5px;
			border-radius: 5px;
		}
		.grading input[type='range']::-webkit-slider-thumb {
			margin-top: -3px;
			border: 2px solid white;
			box-shadow: 0 0 2px #000;
			background: #303844;
		}
		.grading input[type='range'] {
			direction: ltr;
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
		.keys .keyframe-controls {
			background: transparent;
			border: 0;
			padding: 0;
		}
		.keys .keyframe-controls button {
			width: var(--control);
			height: var(--control);
		}
		.keys .keyframe-controls .keyframe-nav {
			width: calc(var(--control) - 6px);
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
			.property,
			.options {
				min-height: 44px;
			}
			@container (width < 420px) {
				.property:not(.pair) {
					flex-wrap: wrap;
				}
				.property input[type='range'] {
					order: 1;
					flex-basis: 100%;
				}
				.property:not(.pair) .caption {
					flex: 1;
				}
				.pair .caption {
					flex: 0 0 100%;
				}
				.pair {
					flex-wrap: wrap;
				}
			}
		}
		@container (width < 26em) {
			.property:not(.pair) {
				flex-wrap: wrap;
			}
			.property input[type='range'] {
				order: 1;
				flex-basis: 100%;
				height: 24px;
			}
			.property:not(.pair) .caption {
				flex: 1;
				min-width: 44px;
			}
			.effects {
				grid-template-columns: 1fr;
			}
		}
	}
	@media (any-pointer: coarse) {
		.inspector {
			--control: 36px;
			font-size: 14px;
		}
	}
</style>
