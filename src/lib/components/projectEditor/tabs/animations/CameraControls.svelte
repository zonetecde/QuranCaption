<script lang="ts">
	import { sampleCurve } from '$lib/core/keyframes';
	import Select from '$lib/components/shared/Select.svelte';
	import {
		cameraLayouts,
		cameraControls,
		type CameraKey
	} from '$lib/classes/styles/definitions/animations';
	import { changeCamera, getAnimation } from '$lib/editor/styles/animations';
	import { property, effectTargets, type EffectScope } from '$lib/editor/styles/styleEffects';
	import { isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { needsWordTiming } from '$lib/services/segmentation/review';
	import { studioLabels } from '../styleEditor/studioLabels';
	import LL from '$lib/i18n/i18n-svelte';
	import ParameterControl from './ParameterControl.svelte';

	import StyleInfo from '../styleEditor/StyleInfo.svelte';
	import StyleToggle from '../styleEditor/controls/StyleToggle.svelte';
	import StyleControl from '../styleEditor/Style.svelte';
	import WordTimingActions from '../subtitlesEditor/WordTimingActions.svelte';
	import { animationLabels as labels } from './animationLabels';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import { cameraMappingGaps, hasDiscontinuousMapping } from '../styleEditor/styleDependencies';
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
	const { missing, irregular, reasons } = $derived.by(() => {
		const clips = scope.project.content.timeline.getSubtitleTrack().clips;
		const missing: (typeof clips)[number][] = [];
		const irregular: (typeof clips)[number][] = [];
		const reasons = new Map<(typeof clips)[number], string[]>();
		const selected = new Set(scope.clips);
		for (const c of clips) {
			if ((selected.size && !selected.has(c.id)) || !isTimedSubtitle(c)) continue;
			const current = getAnimation({ ...scope, clips: [c.id] }, 13);
			if (!current || current.enabled === false || current.camera?.rhythm === 1) continue;
			const issues: string[] = [];
			const words = c.alignmentMetadata?.words ?? [];
			if (!words.length) issues.push($labels.cameraNoTimes());
			for (const [i, w] of words.entries()) {
				const word = w.word || w.location || String(i + 1);
				if (w.start >= w.end) issues.push($labels.cameraDuration() + ' «' + word + '»');
				if (i && words[i - 1].end > w.start)
					issues.push($labels.cameraOverlap() + ' «' + word + '»');
			}
			if (!issues.length && needsWordTiming(scope.project, c)) issues.push($labels.cameraReview());
			if (scope.layer !== 'arabic') {
				const gaps = cameraMappingGaps(c, scope.layer);
				if (gaps)
					issues.push(
						gaps.length
							? $labels.cameraUnlinked() + ' «' + gaps.join('», «') + '»'
							: $labels.cameraNoLinks()
					);
			}
			if (issues.length) {
				reasons.set(c, issues);
				missing.push(c);
			} else if (scope.layer !== 'arabic' && hasDiscontinuousMapping(c, scope.layer))
				irregular.push(c);
		}
		return { missing, irregular, reasons };
	});
	type FieldKey = Exclude<CameraKey, 'neighbors' | 'past' | 'future'>;
	const sections = $derived<[string, readonly FieldKey[]][]>([
		[
			$studioLabels.layout(),
			['size', ...layout, ...(rhythm !== 1 ? ['groupHighlight' as const] : [])]
		],
		[
			$studioLabels.depthSection(),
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
			$studioLabels.viewpoint(),
			['fov', 'distance', 'cameraX', 'cameraY', 'tilt', 'yaw', 'roll', 'x', 'y']
		],
		[
			$studioLabels.trajectory(),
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
			$studioLabels.lighting(),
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
			const curve = s?.parameters?.[key];
			if (curve?.length)
				return sampleCurve(
					curve,
					scope.project.projectEditorState.timeline.cursorPosition,
					camera?.[key] ?? cameraControls[key][0]
				);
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
	{@const label = key === 'strength' ? $labels.intensity() : $labels[`camera${key}`]()}
	{@const current = value(key)}
	{@const fallback = transition === 1 && (key === 'previous' || key === 'following') ? 0 : initial}
	<div class="field" class:numeric={max !== 1} data-field={key}>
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
			{#if current !== fallback}
				<button
					type="button"
					class="material-icons-outlined text-secondary text-sm! p-1"
					title={$LL.common.reset() + ' ' + label}
					onclick={() =>
						changeCamera(scope, {
							[key]: fallback
						})}>restart_alt</button
				>{/if}
		</div>
		{#if max !== 1}
			<ParameterControl
				model={scene ?? {}}
				field={key}
				animate={!!scene &&
					![
						'seed',
						'count',
						'travel',
						'ratio',
						'anticipate',
						'persist',
						'hold',
						'previous',
						'following',
						'points',
						'columns',
						'positions',
						'fadeDuration'
					].includes(key)}
				commit={(patch) => changeCamera(scope, {}, { key, keys: patch.parameters?.[key] })}
				change={(n) => changeCamera(scope, { [key]: n })}
				name={label}
				{min}
				{max}
				step={step ?? 1}
				id={prefix + key}
				value={current ?? initial}
				unit={['strength', 'size', 'radius'].includes(key)
					? '%'
					: ['angle', 'tilt', 'roll', 'yaw', 'fov'].includes(key)
						? '°'
						: ''}
			/>
		{/if}
	</div>
{/snippet}
{#if scene}<details open class="border-t border-color">
		<InspectorHeading title={$studioLabels.movement()} />{@render field('strength')}
		<div class="field dropdown">
			<div class="flex items-center gap-1">
				<label for={prefix + 'rhythm'}>{$labels.camerarhythm()}</label>
				<StyleInfo description={$labels.camerarhythmHelp()} />
			</div>
			<Select
				id={prefix + 'rhythm'}
				value={rhythm ?? -1}
				placeholder={$LL.style.mixedValue()}
				options={[
					$labels.cameraAuto(),
					$labels.cameraBlock(),
					$labels.cameraWord(),
					$labels.cameraGroup()
				].map((label, value) => ({ label, value }))}
				onChange={(rhythm) => changeCamera(scope, { rhythm })}
			/>
		</div>
		{#if rhythm === 3}{@render field('count')}{/if}
		<div class="field dropdown">
			<div class="flex items-center gap-1">
				<label for={prefix + 'reverse'}>{$labels.camerareverse()}</label>
				<StyleInfo description={$labels.camerareverseHelp()} />
			</div>
			<Select
				id={prefix + 'reverse'}
				value={direction ?? -2}
				placeholder={$LL.style.mixedValue()}
				options={[
					{ value: -1, label: $labels.cameraAuto() },
					{ value: 1, label: $labels.ltr() },
					{ value: 0, label: $labels.rtl() }
				]}
				onChange={(reverse) =>
					changeCamera(scope, { reverse: reverse === -1 ? undefined : reverse })}
			/>
		</div>
		<div class="field dropdown">
			<div class="flex items-center gap-1">
				<label for={prefix + 'transition'}>{$labels.cameratransition()}</label>
				<StyleInfo description={$labels.cameratransitionHelp()} />
			</div>
			<Select
				id={prefix + 'transition'}
				value={transition ?? -1}
				placeholder={$LL.style.mixedValue()}
				options={[$labels.cameraNatural(), $labels.cameraFade(), $labels.cameraBoth()].map(
					(label, value) => ({ label, value })
				)}
				onChange={(transition) => changeCamera(scope, { transition })}
			/>
		</div>

		{#each [missing, irregular] as affected, i}
			{#if affected.length}
				<details class="py-2 text-secondary">
					<summary class:text-amber-400={i === 1}
						>{i === 1
							? $labels.cameraNonLinear()
							: missing.length + ' ' + $labels.cameraMissing()}</summary
					>
					{#each affected as clip (clip.id)}
						<button
							class="p-2 text-accent"
							type="button"
							onclick={() =>
								(scope.project.projectEditorState.timeline.movePreviewTo =
									scope.project.projectEditorState.timeline.cursorPosition =
										clip.startTime)}>{(clip.startTime / 1000).toFixed(2)} s</button
						>
						{#each reasons.get(clip) ?? [] as reason}
							<p class="text-sm break-words">{reason}</p>
						{/each}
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
		{/each}
	</details>
	{#each sections as [title, keys], index (index)}
		{#if keys.length}
			<details open={index === 0} class="border-t border-color">
				<InspectorHeading {title}
					><span class="summary truncate"
						>{index === 3
							? $labels.cameraanticipate()
							: index === 4
								? $labels.cameralight()
								: $labels[`camera${keys[0]}`]()}</span
					></InspectorHeading
				>
				{#each keys as key (key)}{@render field(key)}{/each}
				{#if index === 2}
					<p class="mb-2 text-secondary">{$labels.cameraGuide()}</p>
					{#each ['horizontal-position', 'vertical-position', 'rotation', 'scale'] as id (id)}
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

<style>
	details {
		padding-bottom: 10px;
	}
	.summary {
		font-size: 12px;
		font-weight: 400;
		color: var(--text-secondary);
		max-width: 48%;
	}
	details[open] .summary {
		display: none;
	}
	@container (width<350px) {
		.summary {
			display: none;
		}
	}
	details:not([open]) {
		padding-bottom: 0;
	}
	.field {
		min-height: 42px;
		display: grid;
		align-items: center;
		font-size: 13px;
	}
	.numeric,
	.dropdown {
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.8fr);
		gap: 10px;
	}

	@container (width < 340px) {
		.numeric {
			grid-template-columns: 1fr;
			gap: 3px;
			padding-block: 5px;
		}
	}
</style>
