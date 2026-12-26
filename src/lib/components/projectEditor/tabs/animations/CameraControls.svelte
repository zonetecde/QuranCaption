<script lang="ts">
	import {
		cameraLayouts,
		cameraControls,
		type CameraKey
	} from '$lib/classes/styles/definitions/animations';
	import { changeCamera, getAnimation } from '$lib/editor/styles/animations';
	import { property, effectTargets, type EffectScope } from '$lib/editor/styles/styleEffects';
	import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { needsWordTiming } from '$lib/services/segmentation/review';
	import LL from '$lib/i18n/i18n-svelte';
	import NumberControl from '../styleEditor/controls/NumberControl.svelte';
	import StyleInfo from '../styleEditor/StyleInfo.svelte';
	import StyleToggle from '../styleEditor/controls/StyleToggle.svelte';
	import StyleControl from '../styleEditor/Style.svelte';
	import WordTimingActions from '../subtitlesEditor/WordTimingActions.svelte';
	import { animationLabels as labels } from './animationLabels';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import { hasMapping } from '../styleEditor/styleDependencies';
	import InspectorHeading from '../../InspectorHeading.svelte';
	let { scope }: { scope: EffectScope } = $props();
	const prefix = $props.id();
	const scenes = $derived(
		effectTargets(scope)
			.flatMap((target) =>
				target.clips.length ? target.clips.map((id) => ({ ...target, clips: [id] })) : [target]
			)
			.map((target) => getAnimation(target, 13))
	);
	const scene = $derived(scenes.find(Boolean));
	const layout = $derived(
		scene && scenes.every((s) => s?.variant === scene?.variant) ? cameraLayouts[scene.variant] : []
	);
	const rhythm = $derived(value('rhythm'));
	const direction = $derived(value('reverse'));
	const transition = $derived(value('transition'));
	const missing = $derived(
		rhythm === 1
			? []
			: scope.project.content.timeline.getSubtitleTrack().clips.filter((c) => {
					if ((scope.clips.length && !scope.clips.includes(c.id)) || !isTimedSubtitle(c))
						return false;
					const current = getAnimation({ ...scope, clips: [c.id] }, 13);
					if (!current || current.enabled === false || current.camera?.rhythm === 1) return false;
					return (
						needsWordTiming(scope.project, c) ||
						c.alignmentMetadata?.words.some(
							(w, i, words) => w.start >= w.end || (i > 0 && words[i - 1].end > w.start)
						) ||
						(scope.layer !== 'arabic' && !hasMapping(c, scope.layer))
					);
				})
	);
	type FieldKey = Exclude<CameraKey, 'neighbors' | 'past' | 'future'>;
	const sections = $derived<[string, readonly FieldKey[]][]>([
		[$labels.cameraTab(), layout],
		[
			$labels.cameraDepthMotion(),
			[
				...(scene && scene.variant < 15 ? (['zTravel'] as const) : []),
				'entryDepth',
				'exitDepth',
				'spacingZ',
				'crossing',
				'backwards',
				'depthFade',
				'focusBlur'
			]
		],
		[
			$labels.cameraView(),
			['fov', 'distance', 'cameraX', 'cameraY', 'tilt', 'yaw', 'roll', 'x', 'y']
		],
		[
			$labels.cameraPath(),
			[
				'relative',
				value('relative') ? 'ratio' : 'travel',
				'anticipate',
				'persist',
				...(transition ? (['fadeDuration', 'fadeIntensity'] as const) : []),
				'ease',
				'hold',
				'drift'
			]
		],
		[
			$labels.cameraLook(),
			[
				'fit',
				...(value('fit') ? ['margin' as const] : []),
				'light',
				'warmth',
				...(rhythm === 1 ? [] : (['previous', 'following'] as const)),
				...(rhythm !== 1 && (value('previous') || value('following'))
					? (['opacity', 'small', 'falloff', 'blur'] as const)
					: [])
			]
		]
	]);
	/** @param {CameraKey} key Requested parameter. @returns {number|null} Mixed values have no common slider position. */
	function value(key: CameraKey): number | null {
		const values = scenes.map((s) => {
			const camera = s?.camera;
			if (key === 'reverse') return camera?.reverse ?? -1;
			if (key === 'previous' || key === 'following') {
				const visible = key === 'previous' ? camera?.past : camera?.future;
				const fallback = camera?.transition === 1 ? 0 : cameraControls[key][0];
				return camera?.[key] ?? (visible === 0 ? 0 : (camera?.neighbors ?? fallback));
			}
			return camera?.[key] ?? cameraControls[key][0];
		});
		return values.every((v) => v === values[0]) ? values[0] : null;
	}
</script>

{#snippet field(key: FieldKey)}
	{@const [initial, min, max, step] = cameraControls[key]}
	{@const label = $labels[`camera${key}`]()}
	{@const current = value(key)}
	<div class="my-2" data-field={key}>
		<div class="flex items-center gap-1">
			<span class="flex grow items-center gap-1 min-w-0">
				<label for={prefix + key}>{label} {current === null ? $LL.style.mixedValue() : ''}</label>
				<StyleInfo description={$labels[`camera${key}Help`]()} />
			</span>
			{#if max === 1}
				<StyleToggle
					{label}
					id={prefix + key}
					checked={!!current}
					mixed={current === null}
					onChange={(v) => changeCamera(scope, { [key]: Number(v) })}
				/>
			{/if}
			<button
				type="button"
				class="material-icons-outlined text-secondary text-sm! p-1"
				title={$LL.common.reset() + ' ' + label}
				onclick={() =>
					changeCamera(scope, {
						[key]: transition === 1 && (key === 'previous' || key === 'following') ? 0 : initial
					})}>restart_alt</button
			>
		</div>
		{#if max !== 1}
			<div class="grid grid-cols-[minmax(0,1fr)_80px] items-center gap-2">
				<NumberControl
					inspectorLabel={label}
					style={{ valueMin: min, valueMax: max, step: step ?? 1 }}
					sliderMax={max}
					id={prefix + key}
					value={current ?? initial}
					unit=""
					onChange={(v) => {
						if (v !== '' && Number.isFinite(Number(v)))
							changeCamera(scope, {
								[key]: Math.min(
									max,
									Math.max(min, step ? Math.round(Number(v) * 10) / 10 : Math.round(Number(v)))
								)
							});
					}}
				/>
			</div>
		{/if}
	</div>
{/snippet}
{#if scene}
	<div class="flex items-center gap-2 mt-1">
		<label for={prefix + 'rhythm'}>{$labels.camerarhythm()}</label>
		<StyleInfo description={$labels.camerarhythmHelp()} />
		<select
			class="min-w-0 flex-1 rounded bg-primary p-2"
			id={prefix + 'rhythm'}
			value={rhythm ?? -1}
			onchange={(event) => changeCamera(scope, { rhythm: Number(event.currentTarget.value) })}
		>
			{#if rhythm === null}<option value={-1} disabled>{$LL.style.mixedValue()}</option>{/if}
			{#each [$labels.cameraAuto(), $labels.cameraBlock(), $labels.cameraWord(), $labels.cameraGroup()] as name, i}
				<option value={i}>{name}</option>
			{/each}
		</select>
	</div>
	{#if rhythm === 3}{@render field('count')}{/if}
	<div class="flex items-center gap-2 mt-2">
		<label for={prefix + 'reverse'}>{$labels.camerareverse()}</label>
		<StyleInfo description={$labels.camerareverseHelp()} />
		<select
			class="min-w-0 flex-1 rounded bg-primary p-2"
			id={prefix + 'reverse'}
			value={direction ?? -2}
			onchange={(event) => {
				const reverse = Number(event.currentTarget.value);
				changeCamera(scope, { reverse: reverse === -1 ? undefined : reverse });
			}}
		>
			{#if direction === null}<option value={-2} disabled>{$LL.style.mixedValue()}</option>{/if}
			<option value={-1}>{$labels.cameraAuto()}</option>
			<option value={1}>{$labels.ltr()}</option>
			<option value={0}>{$labels.rtl()}</option>
		</select>
	</div>
	<div class="flex items-center gap-2 mt-2">
		<label for={prefix + 'transition'}>{$labels.cameratransition()}</label>
		<StyleInfo description={$labels.cameratransitionHelp()} />
		<select
			class="min-w-0 flex-1 rounded bg-primary p-2"
			id={prefix + 'transition'}
			value={transition ?? -1}
			onchange={(event) => changeCamera(scope, { transition: Number(event.currentTarget.value) })}
		>
			{#if transition === null}<option value={-1} disabled>{$LL.style.mixedValue()}</option>{/if}
			{#each [$labels.cameraNatural(), $labels.cameraFade(), $labels.cameraBoth()] as name, i}
				<option value={i}>{name}</option>
			{/each}
		</select>
	</div>
	{#if rhythm !== 1}{@render field('groupHighlight')}{/if}
	{#if missing.length}
		<details class="py-2 text-secondary">
			<summary>{missing.length} {$labels.cameraMissing()}</summary>
			{#each missing as clip}
				<button
					class="p-2 text-accent"
					type="button"
					onclick={() =>
						(scope.project.projectEditorState.timeline.movePreviewTo =
							scope.project.projectEditorState.timeline.cursorPosition =
								clip.startTime)}>{(clip.startTime / 1000).toFixed(2)} s</button
				>
			{/each}
			{#if scope.layer !== 'arabic'}
				<button
					class="text-accent"
					type="button"
					onclick={() =>
						(scope.project.projectEditorState.currentTab = ProjectEditorTabs.Translations)}
					>{$LL.status.translations()} ↗</button
				>
			{:else if scope.project.kind === 'speech'}
				<button
					class="text-accent"
					type="button"
					onclick={() =>
						(scope.project.projectEditorState.currentTab = ProjectEditorTabs.SubtitlesEditor)}
					>{$LL.status.subtitlesEditor()} ↗</button
				>
			{:else}<WordTimingActions
					inline
					disabled={scope.project.content.timeline.getRecitationTrack().isLocked()}
				/>{/if}
		</details>
	{/if}
	{@render field('strength')}
	{@render field('size')}
	{#each sections as [title, keys], index}
		{#if keys.length}
			<details
				open={index === 0 || (index === 1 && scene.variant >= 15)}
				class="border-t border-color"
			>
				<InspectorHeading {title} />
				{#each keys as key (key)}{@render field(key)}{/each}
				{#if index === 2}
					<p class="mb-2 text-secondary">{$labels.cameraGuide()}</p>
					{#each ['horizontal-position', 'vertical-position', 'rotation', 'scale'] as id}
						{@const style = property(scope, id as import('$lib/classes/styles').StyleName)}
						{#if style}<StyleControl
								{style}
								target={scope.styles?.target}
								disabled={false}
								applyValueSimple={(v) => (style.value = v)}
							/>{/if}
					{/each}
				{/if}
			</details>
		{/if}
	{/each}
	<button class="text-accent py-3" type="button" onclick={() => changeCamera(scope, null)}
		>{$LL.common.reset()}</button
	>
{/if}
