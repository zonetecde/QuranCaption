<script lang="ts">
	import StyleToggle from '../styleEditor/controls/StyleToggle.svelte';
	import TextScope from './TextScope.svelte';
	import OverlayLayerControl from '../styleEditor/controls/OverlayLayerControl.svelte';
	import type { Snippet } from 'svelte';
	import { subtitleLayout } from '$lib/classes/styles/VideoStyleFactory';
	import customText from '$lib/classes/styles/definitions/customText';
	import globalStyles from '$lib/classes/styles/definitions/globalStyles';
	import type { Style } from '$lib/classes/styles';
	import { textDefaults, type TextProperty as Property } from '$lib/classes/styles/textProperties';
	import { normalizeTimeMs } from '$lib/core/time';
	import {
		isSubtitleLayer,
		selectedTextClipIds,
		textClipIds,
		textSelection,
		textStyle
	} from '$lib/editor/selection/textSelection.svelte';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { highlightCategory } from '$lib/editor/styles/styleNavigation';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { touchTimeline as copy } from '$lib/i18n/touchTimeline';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
	import { inputHistory, scrubNumber } from '../../inputHistory';
	import KeyframeControls from '../styleEditor/KeyframeControls.svelte';
	import { lineConstraint, styleLabelId } from '../styleEditor/styleDependencies';

	let {
		layer,
		children,
		embedded = false,
		sections
	}: {
		layer: string;
		children: Snippet;
		embedded?: boolean;
		sections: {
			icon: string;
			label: string;
			ids: readonly Property[];
			visible: Property[];
			layerOrder?: boolean;
		}[];
	} = $props();
	const project = $derived(globalState.currentProject!);
	const history = $derived(getProjectSession(project).history);
	const videoStyle = $derived(project.content.videoStyle);
	const subtitle = $derived(isSubtitleLayer(project, layer));
	const custom = $derived(layer.startsWith('custom:') && !subtitle);
	const styles = $derived(subtitle ? videoStyle.getStylesOfTarget(layer) : undefined);
	const selection = $derived(textSelection(project));
	const selected = $derived(selectedTextClipIds(project, layer));
	const clipIds = $derived(textClipIds(project, layer));
	const time = $derived(
		Math.max(0, normalizeTimeMs(project.projectEditorState.timeline.cursorPosition))
	);
	const title = $derived(
		custom
			? $LL.editor.customText()
			: layer === 'arabic'
				? project.kind === 'speech'
					? $LL.editor.normalText()
					: $LL.editor.arabic()
				: subtitle
					? (project.content.projectTranslation.addedTranslationEditions.find(
							(e) => e.name === layer
						)?.author ?? layer)
					: getStyleName(styleLabelId(layer, project.kind === 'speech'), $LL)
	);

	const options = $derived<Record<string, string>>({
		left: $copy.left(),
		right: $copy.right(),
		center: $copy.center(),
		justify: $copy.justify(),
		top: $copy.top(),
		bottom: $copy.bottom(),
		Infinite: $copy.unlimited()
	});
	const layout = $derived(
		subtitle
			? subtitleLayout(
					layer === 'arabic' ? 'arabic' : 'translation',
					videoStyle.isPortrait(),
					project.kind
				)
			: undefined
	);
	const defaults = $derived(
		custom ? customText.styles : globalStyles.find((category) => category.id === layer)?.styles
	);
	/** @param {Property} id Inspector property. @param {Style} style Resolved layer property.
	 * @returns {Style['value']} Default of the layer, including its prefixed position or opacity.
	 */
	function initial(id: Property, style: Style): Style['value'] {
		const value =
			layout?.[id as keyof typeof layout] ??
			defaults?.find((item) => item.id === style.id)?.value ??
			textDefaults[id].value;
		return id === 'max-height' && !value && fit ? 180 : value;
	}

	let expanded = $state<Record<string, boolean>>({});
	const fit = $derived(values('fit-text-to-box').some(Boolean));

	/** @returns {void} Opens the matching typography or overlay panel with the inspector scope. */
	function editTextStyle(): void {
		const state = project.projectEditorState.stylesEditor;
		if (!subtitle) return highlightCategory(project, 'global', layer);
		state.currentSelectionArabic = 'arabic';
		state.currentSelectionTranslationContent = 'normal';
		highlightCategory(project, layer === 'arabic' ? 'arabic' : 'translation', layer);
		state.scrollAndHighlight = 'text';
	}

	/** @param {Property} id Property to inspect. @returns {Style['value'][]} Values in the active scope. */
	function values(id: Property): Style['value'][] {
		if (styles && clipIds.length)
			return clipIds.map((clip) => styles!.getEffectiveValue(id, clip, time));
		const style = textStyle(project, layer, id);
		return style ? [style.getValueAt(time)] : [];
	}

	/** @param {number} ms Absolute keyframe time. @returns {void} */
	function seek(ms: number): void {
		project.projectEditorState.timeline.cursorPosition = ms;
		project.projectEditorState.timeline.movePreviewTo = ms;
	}

	/** @param {Property} id Property to key. @param {Style} style Resolved base style.
	 * @param {boolean} remove Whether to remove the current key. @returns {void}
	 */
	function toggleKey(id: Property, style: Style, remove: boolean): void {
		history.track('toggle text keyframe', () => {
			if (styles && clipIds.length) {
				if (remove) styles.removeKeyframe(id, time, clipIds);
				else
					for (const clip of clipIds)
						styles.setKeyframe(id, time, styles.getEffectiveValue(id, clip, time), [clip]);
			} else if (remove) style.removeKeyframe(time);
			else style.setKeyframe(time, style.getValueAt(time));
		});
		globalState.updateVideoPreviewUI();
	}

	/** @param {readonly Property[]} ids Properties to restore in the active scope. @returns {void} */
	function reset(ids: readonly Property[]): void {
		history.track('reset text settings', () => {
			for (const id of ids) {
				const style = textStyle(project, layer, id);
				if (!style) continue;
				if (styles && clipIds.length) {
					styles.clearStyleForClips(clipIds, id);
					for (const ms of styles.getKeyframeTimes(id, clipIds))
						styles.removeKeyframe(id, ms, clipIds);
				} else {
					style.keyframes = [];
					style.value = initial(id, style);
				}
			}
			if (ids.includes('max-height') || ids.includes('fit-text-to-box')) {
				const heights = values('max-height');
				const fitting = values('fit-text-to-box');
				// Un cadre hérité sans hauteur ne peut pas conserver un ajustement local actif.
				if (styles && clipIds.length) {
					const invalid = clipIds.filter((_, i) => fitting[i] && !Number(heights[i]));
					if (invalid.length) styles.clearStyleForClips(invalid, 'fit-text-to-box');
				} else if (fitting[0] && !Number(heights[0])) {
					const height = textStyle(project, layer, 'max-height');
					if (height) height.value = layout?.['max-height'] || 180;
				}
			}
		});
		globalState.updateVideoPreviewUI();
	}

	/** @param {Property} id Inspector property. @param {number|string|boolean} value Requested value.
	 * @param {number[]} [clips] Local scope for this edit. @returns {void}
	 */
	function edit(id: Property, value: number | string | boolean, clips = clipIds): void {
		const style = textStyle(project, layer, id);
		if (!style || (typeof value === 'number' && !Number.isFinite(value))) return;
		applyStyleMutation({
			videoStyle,
			style,
			target: styles?.target,
			clipIds: clips,
			time,
			value,
			applyBaseValue: (next) => (style.value = next)
		});
		globalState.updateVideoPreviewUI();
	}

	/** @param {boolean} enabled New fitting mode. @returns {void} Keeps existing positive heights. */
	function toggleFit(enabled: boolean): void {
		history.track('fit text to box', () => {
			if (enabled) {
				const heights = values('max-height');
				if (clipIds.length) {
					const unset = clipIds.filter((_, index) => !Number(heights[index]));
					if (unset.length) edit('max-height', layout?.['max-height'] || 180, unset);
				} else if (!Number(heights[0])) edit('max-height', layout?.['max-height'] || 180);
			}
			edit('fit-text-to-box', enabled);
		});
	}
</script>

{#snippet resetButton(label: string, ids: readonly Property[])}
	<button
		type="button"
		class="reset"
		title={label}
		aria-label={label}
		onclick={(e) => {
			e.preventDefault();
			reset(ids);
		}}
	>
		<span class="material-icons-outlined">restart_alt</span>
	</button>
{/snippet}

{#snippet picker()}
	{@const xs = values('anchor-x')}
	{@const ys = values('anchor-y')}
	<div class="options">
		<span class="caption">{$copy.anchor()}</span>
		<div class="anchor-grid" dir="ltr">
			{#each [0, 50, 100] as y (y)}
				{#each [0, 50, 100] as x (x)}
					{@const label = $copy.anchor() + ' · ' + x + '% / ' + y + '%'}
					<button
						type="button"
						aria-label={label}
						title={label}
						aria-pressed={xs.every((v) => v === x) && ys.every((v) => v === y)}
						onclick={() =>
							history.track('text anchor', () => {
								edit('anchor-x', x);
								edit('anchor-y', y);
							})}
					>
						<span></span>
					</button>
				{/each}
			{/each}
		</div>
	</div>
{/snippet}

{#snippet property(id: Property, style: Style)}
	{@const blocked =
		id === 'max-line' &&
		styles &&
		lineConstraint(styles, clipIds, time) === 'verse-number-new-line'}
	{@const current = values(id)}
	{@const value = current[0]}
	{@const mixed = current.some((v) => v !== value)}
	{@const times = styles
		? styles.getKeyframeTimes(id, clipIds)
		: style.keyframes.map((k) => k.time)}
	{@const previous = times.findLast((t) => t < time)}
	{@const next = times.find((t) => t > time)}
	{@const active = times.includes(time)}
	{@const local = !!clipIds.length && (!!styles?.hasOverrideForAny(clipIds, id) || !!times.length)}
	{@const overridden =
		!clipIds.length &&
		selected.length &&
		(styles?.hasOverrideForAny(selected, id) ||
			selected.some((clip) => styles?.overrideKeyframes[clip]?.[id]?.length))}
	{@const label = getStyleName(id, $LL)}
	{@const caption =
		id === 'horizontal-position'
			? $copy.position() + ' X'
			: id === 'vertical-position'
				? $copy.position() + ' Y'
				: label}
	<div
		class="property"
		inert={!!blocked}
		class:opacity-50={blocked}
		class:changed={clipIds.length ? local : value !== initial(id, style) || !!times.length}
		data-property={id}
	>
		<span class="caption" title={label}>
			{caption}
			{#if overridden}
				<button
					type="button"
					class="local"
					title={$copy.selectedClips({ count: selected.length })}
					onclick={() => (selection.local = true)}
				>
					{$LL.style.localOverride()}
				</button>
			{/if}
			{#if local}<span class="local" title={$LL.style.localOverride()}
					>{$LL.style.localOverride()}</span
				>{/if}
			{#if mixed}<span class="mixed">{$LL.style.mixedValue()}</span>{/if}
		</span>
		{#if id === 'fit-text-to-box' && embedded}
			<div class="ms-auto">
				<StyleToggle {label} checked={!!value} {mixed} onChange={toggleFit} />
			</div>
		{:else if id === 'fit-text-to-box'}
			<input
				type="checkbox"
				checked={!!value}
				indeterminate={mixed}
				aria-label={label}
				onchange={(e) => toggleFit(e.currentTarget.checked)}
			/>
		{:else if embedded && (id === 'horizontal-text-alignment' || id === 'vertical-text-alignment')}
			<div class="alignment" dir="ltr">
				{#each style.options ?? [] as option (option)}
					<button
						type="button"
						class="material-icons-outlined"
						title={options[option] ?? option}
						aria-label={options[option] ?? option}
						aria-pressed={!mixed && value === option}
						onclick={() => edit(id, option)}
						>{(id === 'horizontal-text-alignment' ? 'format_align_' : 'vertical_align_') +
							option}</button
					>{/each}
			</div>
		{:else if style.valueType === 'select'}
			<select
				disabled={!!blocked}
				aria-label={label}
				value={mixed ? '' : String(value)}
				onchange={(e) => edit(id, e.currentTarget.value)}
			>
				{#if mixed}<option value="" disabled>{$LL.style.mixedValue()}</option>{/if}
				{#each style.options ?? [] as option (option)}
					<option value={option}>{options[option] ?? option}</option>
				{/each}
			</select>
		{:else}
			{@const factor = id === 'opacity' ? 100 : 1}
			{@const min = id === 'max-height' ? 1 : (style.valueMin ?? 0) * factor}
			{@const max = (style.valueMax ?? 100) * factor}
			{@const step = (style.step ?? 1) * factor}
			{@const number = Number((Number(value) * factor).toFixed(2))}
			{@const unit =
				id === 'rotation'
					? '°'
					: id === 'fade-in' || id === 'fade-out'
						? $LL.common.ms()
						: id.endsWith('position') || id === 'max-height'
							? 'px'
							: '%'}
			<input
				type="range"
				{min}
				{max}
				{step}
				value={number}
				aria-label={label}
				use:inputHistory={label}
				oninput={(e) => edit(id, e.currentTarget.valueAsNumber / factor)}
			/>
			<label class="number" dir="ltr">
				<input
					type="number"
					{min}
					{max}
					{step}
					value={mixed ? '' : number}
					placeholder="—"
					aria-label={label}
					use:inputHistory={label}
					use:scrubNumber={id === 'fade-in' || id === 'fade-out' ? 10 : 1}
					oninput={(e) =>
						edit(id, Math.min(max, Math.max(min, e.currentTarget.valueAsNumber)) / factor)}
					onblur={(e) => (e.currentTarget.value = mixed ? '' : String(number))}
				/>
				{unit}
			</label>
		{/if}
		<div class="row-actions">
			<div class="keys" class:animated={!!times.length}>
				<KeyframeControls
					{active}
					hasPrevious={previous !== undefined}
					hasNext={next !== undefined}
					onPrevious={() => previous !== undefined && seek(previous)}
					onNext={() => next !== undefined && seek(next)}
					onToggle={() => toggleKey(id, style, active)}
				/>
			</div>
			{@render resetButton(
				(local ? $LL.editor.resetOverrideSelection() : $LL.common.reset()) + ' · ' + label,
				[id]
			)}
		</div>
	</div>
	{#if blocked}
		<p role="status" class="px-4 text-xs leading-relaxed text-red-400!">
			{$LL.style.incompatibleWith({ setting: getStyleName('verse-number-new-line', $LL) })}
		</p>
	{/if}
{/snippet}

{#if !embedded}
	<div class="identity">
		<span class="material-icons-outlined">text_fields</span>
		<span class="truncate grow" {title}>{title}</span>
		<button type="button" class="edit-style" onclick={editTextStyle}>
			<span class="material-icons-outlined">style</span>{$copy.editTextStyle()}
		</button>
	</div>
	<TextScope {layer} />
{/if}
<div class:scroll={!embedded} class:embedded>
	{#if custom && !embedded}
		{@const content = textStyle(project, layer, 'text')}
		{#if content}
			<textarea
				data-text-content
				rows="3"
				dir="auto"
				aria-label={$LL.editor.customText()}
				class="block resize-y rounded border border-color bg-primary p-2 text-sm text-primary"
				style:width="calc(100% - 1.5rem)"
				style:margin=".5rem .75rem"
				use:inputHistory={$LL.editor.customText()}
				value={String(content.getValueAt(time))}
				oninput={(event) => {
					applyStyleMutation({
						videoStyle,
						style: content,
						time,
						clipIds: [],
						value: event.currentTarget.value,
						applyBaseValue: (next) => (content.value = next)
					});
					globalState.updateVideoPreviewUI();
				}}
			></textarea>
		{/if}
	{/if}
	{#each sections as section (section.icon)}
		{#if section.visible.length || section.layerOrder}
			<details
				open={!embedded || section === sections[0] || !!globalState.getStylesState.searchQuery}
				ontoggle={(e) => (expanded[section.icon] = e.currentTarget.open)}
			>
				<summary>
					<span class={'material-icons-outlined arrow' + (embedded ? ' text-[16px]!' : '')}
						>chevron_right</span
					>
					{#if !embedded}<span class="material-icons-outlined">{section.icon}</span>{/if}
					<span class="grow">{section.label}</span>
					{@render resetButton($copy.resetSection() + ' · ' + section.label, section.ids)}
				</summary>
				{#if !embedded || expanded[section.icon] || globalState.getStylesState.searchQuery}{#each section.visible as id (id)}
						{@const style = textStyle(project, layer, id)}
						{#if style && (fit || (id !== 'max-height' && id !== 'vertical-text-alignment'))}
							{@render property(id, style)}
							{#if id === 'max-height' && selection.fittedFontSize}
								<div class="px-3 text-secondary">
									{getStyleName('font-size', $LL)} · {Number(selection.fittedFontSize.toFixed(1))} px
								</div>
							{/if}
							{#if id === 'anchor-y'}{@render picker()}{/if}
						{/if}
					{/each}
					{#if section.layerOrder}<OverlayLayerControl layerId={layer} inspector />{/if}
				{/if}
			</details>
		{/if}
	{/each}
	{@render children()}
</div>

<style>
	.alignment {
		display: flex;
		background: var(--bg-primary);
		border-radius: 6px;
		flex: 1;
	}
	.alignment button {
		flex: 1;
		padding: 6px 0;
		font-size: 18px;
		border-radius: 5px;
	}
	.alignment button:hover,
	.alignment button[aria-pressed='true'] {
		color: var(--accent-primary);
		background: var(--bg-accent);
	}

	.edit-style {
		gap: 4px;
		color: var(--accent-primary);
	}
	.anchor-grid {
		display: grid;
		grid-template-columns: repeat(3, var(--control));
		background: var(--bg-primary);
		border-radius: 5px;
	}
	.anchor-grid span {
		width: 8px;
		height: 8px;
		border: 1px solid currentColor;
		border-radius: 50%;
	}
	.anchor-grid button[aria-pressed='true'] span {
		background: currentColor;
	}
	.local,
	.mixed {
		display: block;
		font-size: 10px;
	}
	.local {
		color: var(--accent-primary);
	}
	.mixed {
		color: var(--text-primary);
		font-style: italic;
	}
	select {
		flex: 1;
		min-width: 0;
		height: var(--control);
		font-size: 12px;
		padding: 0 6px;
	}
</style>
