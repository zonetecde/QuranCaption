<script lang="ts">
	import DeselectButton from '$lib/components/shared/DeselectButton.svelte';
	import FavoriteButton from '$lib/components/shared/FavoriteButton.svelte';
	import { animationList, animationStack } from '$lib/classes/styles/definitions/animations';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { inspector } from '$lib/editor/selection/textSelection.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import {
		cameraScene,
		animationName,
		animationVariant,
		applyAnimation,
		updateAnimation,
		defaultAnimation,
		getAnimation,
		type Combination
	} from '$lib/editor/styles/animations';
	import StyleInfo from '../styleEditor/StyleInfo.svelte';
	import { wordLabels } from '../styleEditor/wordLabels';
	import { thumbnailSource } from '../styleEditor/effectThumbnail';
	import {
		effectTargets,
		type EffectScope,
		type SavedEffect
	} from '$lib/editor/styles/styleEffects';
	import LL from '$lib/i18n/i18n-svelte';
	import { transitionLabels } from '$lib/i18n/touchTimeline';
	import {
		combinePreviews,
		effectPreview,
		holdPreview,
		previewAnimation,
		previewCombination
	} from '../styleEditor/effectPreview.svelte';
	import { animationLabels as labels } from './animationLabels';
	import { animationUi } from './animationUi.svelte';
	let {
		scope,
		family,
		variant,
		hover,
		quick = false,
		combo,
		full = false,
		name,
		selected = false,
		onselect,
		ondeselect,
		id = family + '-' + variant,
		thumbnail
	}: {
		scope: EffectScope;
		family: number;
		variant: number | 'cut';
		hover: boolean;
		quick?: boolean;
		combo?: Combination;
		full?: boolean;
		name?: string;
		selected?: boolean;
		onselect?: () => void;
		ondeselect?: () => void;
		id?: string;
		thumbnail?: SavedEffect['thumbnail'];
	} = $props();
	const settings = $derived(globalState.settings!);
	const favorite = $derived(settings.animationFavorites.includes(id));
	const revealStyles = $derived(family === 11 && variant === 11);
	const title = $derived(
		name ??
			(family === 13 && variant === 'cut' ? $labels.cameraNone() : animationName(family, variant))
	);
	const active = $derived(combo ? undefined : getAnimation(scope, family));
	const remove = $derived(variant === 'cut' && family >= 2);
	const targets = $derived(
		combo
			? [scope]
			: effectTargets(scope).flatMap((target) =>
					family >= 2 && getAnimation(target, family) === null
						? target.clips.map((id) => ({ ...target, clips: [id] }))
						: [target]
				)
	);
	const choices = $derived(
		targets.map((target) => animationList(target === scope ? active : getAnimation(target, family)))
	);
	const matches = $derived(
		choices.map((items) =>
			items.some(
				(item) =>
					animationVariant(family, item) === variant && (family !== 13 || item.enabled !== false)
			)
		)
	);
	const current = $derived(
		combo ? selected : remove ? choices.every((items) => !items.length) : matches.every(Boolean)
	);
	const candidates = $derived(
		choices.map((items, i) => {
			if (remove) return undefined;
			const next = defaultAnimation(family, variant);
			if (family === 13) return cameraScene(items[0], next.variant);
			if (family < 2) return next;
			return animationStack(matches[i] ? items : [...items, next]);
		})
	);
	let timer: ReturnType<typeof setTimeout>;
	let patch: typeof effectPreview.value;

	/** @returns {void} Cancel pending hover work and clear only our own native preview. */
	function clear(): void {
		clearTimeout(timer);
		if (patch && patch === effectPreview.value) effectPreview.value = undefined;
		patch = undefined;
	}

	$effect(() => {
		void scope;
		void hover;
		void full;
		return clear;
	});
	/** @param {PointerEvent} event Hover gesture. @returns {void} */
	function audition(event: PointerEvent): void {
		clear();
		if (!hover || event.buttons || event.pointerType === 'touch') return;
		timer = setTimeout(preview, 110);
	}
	/** @returns {void} Audition this card without editing any of the selected clips. */
	function preview(): void {
		if (combo) previewCombination(scope, combo, full);
		else if (targets.length === 1) previewAnimation(targets[0], family, candidates[0]);
		else {
			const previews = targets.map((target, i) => {
				if (!current && matches[i]) return;
				previewAnimation(target, family, candidates[i]);
				return effectPreview.value;
			});
			effectPreview.value = combinePreviews(previews.filter((p) => !!p));
		}
		patch = effectPreview.value;
	}
	/** @param {boolean} deselect Remove the active variant. @returns {void} */
	function select(deselect = false): void {
		clear();
		if (family === 13) effectPreview.value = undefined;
		if (deselect && ondeselect) return ondeselect();
		if (onselect) return onselect();
		if (remove) {
			if (!quick) animationUi.inspectorHint = 0;
			if (!current || (family === 13 && scope.clips.length)) applyAnimation(scope, family);
			return;
		}
		const owners = targets;
		const present = matches;
		const next = candidates;
		getProjectSession(scope.project).history.track('apply text animation', () => {
			for (const [i, owner] of owners.entries()) {
				if (deselect && typeof variant === 'number') {
					if (family < 2) applyAnimation(owner, family, defaultAnimation(family, 'cut'));
					else updateAnimation(owner, family, undefined, variant);
				} else if (!present[i]) applyAnimation(owner, family, next[i]);
			}
		});
		if (!quick) {
			if (deselect || variant === 'cut') animationUi.inspectorHint = 0;
			else if (present.includes(false)) animationUi.inspectorHint++;
			animationUi.focused = family;
			animationUi.variant = !deselect && typeof variant === 'number' ? variant : -1;
			inspector.open = true;
		}
	}
	/** @returns {void} Store the preference outside the document. */
	function toggleFavorite(): void {
		if (favorite) settings.animationFavorites = settings.animationFavorites.filter((i) => i !== id);
		else settings.animationFavorites.push(id);
		void Settings.save();
	}
</script>

<div class="tile" class:quick class:revealStyles>
	<button
		type="button"
		class="sample"
		class:none={variant === 'cut'}
		class:movement={id.startsWith('motion:') && !ondeselect}
		{title}
		aria-label={revealStyles || variant === 'cut' ? title : undefined}
		aria-pressed={current}
		onclick={() => select(display.compact && current && typeof variant === 'number' && !combo)}
		onpointerenter={audition}
		onpointerdown={(event) => holdPreview(event, preview)}
		onpointerleave={clear}
		onpointercancel={clear}
		onblur={clear}
	>
		{#if variant === 'cut'}
			<span class="strip material-icons-outlined" aria-hidden="true">block</span>
		{:else}
			<span class="strip"
				><img
					alt=""
					loading="lazy"
					decoding="async"
					src={combo?.camera && !thumbnail
						? '/styles/animations/thumb-' +
							(combo.camera.environment?.kind ??
								combo.camera.cameraMotion?.[0]?.kind ??
								'staticScene') +
							'.jpg'
						: combo?.translation && scope.styles && scope.project.kind === 'recitation'
							? '/styles/animations/mix-' +
								variant +
								(scope.project.content.projectTranslation.addedTranslationEditions.length
									? '-pair.jpg'
									: '-ar.jpg')
							: thumbnailSource(
									scope.layer,
									'/styles/animations/' + (combo?.translation ? 'mix-' + variant : id),
									thumbnail
								)}
					style:--rest={family === 11 && typeof variant === 'number' && variant >= 14
						? '-55%'
						: family === 0
							? '-20%'
							: family === 1
								? '-70%'
								: family === 11
									? '-45%'
									: '-35%'}
				/></span
			>
		{/if}
		{#if !revealStyles}<span class="caption"
				>{variant === 'cut' && family !== 13 ? $LL.common.none() : title}</span
			>{/if}
	</button>
	{#if revealStyles}
		<div class="caption">
			<span>{title}</span>&nbsp;<StyleInfo description={$wordLabels.manual()} />
		</div>
	{/if}
	{#if current && (!combo || ondeselect) && variant !== 'cut'}
		<DeselectButton name={title} onclick={() => select(true)} />
	{/if}
	{#if !quick}<FavoriteButton
			floating
			label={$transitionLabels.favorites()}
			active={favorite}
			onclick={toggleFavorite}
		/>{/if}
</div>

<style>
	.tile {
		position: relative;
		min-width: 0;
	}
	.sample {
		display: flex;
		flex-direction: column;
		width: 100%;
		height: 100%;
		overflow: hidden;
		border: 1px solid var(--border-color);
		border-radius: 8px;
		background: var(--bg-primary);
		font-size: 12px;
		line-height: 1.15;
		cursor: pointer;
	}
	.caption {
		margin-block: auto;
		padding: 6px 4px;
		overflow-wrap: anywhere;
	}
	.revealStyles {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}
	.revealStyles .sample,
	.revealStyles .caption {
		grid-area: 1 / 1;
	}
	.revealStyles .caption {
		/* Keep the help button separate from the card button, below the 5:3 thumbnail. */
		margin-block: 60% 0;
		text-align: center;
		align-content: center;
		line-height: 1.15;
		pointer-events: none;
	}
	.revealStyles .sample[aria-pressed='true'] + .caption {
		color: var(--accent-primary);
	}
	.revealStyles :global(.style-info-trigger) {
		vertical-align: middle;
		pointer-events: auto;
	}
	.quick .sample {
		font-size: 11px;
	}
	.strip {
		width: 100%;
		flex-shrink: 0;
		position: relative;
		overflow: hidden;
		background: #304459;
		aspect-ratio: 5/3;
	}
	.none .strip {
		display: grid;
		place-items: center;
		background: transparent;
		font-size: 26px;
	}
	.none[aria-pressed='true'] {
		background: var(--bg-accent);
		box-shadow: inset 0 0 0 1px var(--accent-primary);
	}
	.movement[aria-pressed='true']::after,
	.none[aria-pressed='true']::after {
		content: '\2713';
		position: absolute;
		inset-block-start: 3px;
		inset-inline-start: 3px;
		border-radius: 50%;
		background: var(--accent-primary);
		color: var(--bg-primary);
		width: 16px;
		line-height: 16px;
	}
	img {
		width: 100%;
		max-width: none;
		transform: translateY(var(--rest));
		position: absolute;
		inset: 0;
	}
	.sample:active img,
	.sample:focus-visible img {
		animation: roll 1.65s steps(20, end) infinite;
	}
	@keyframes roll {
		from {
			transform: translateY(0);
		}
		to {
			transform: translateY(-100%);
		}
	}
	@media (hover: hover) {
		.sample:hover img {
			animation: roll 1.65s steps(20, end) infinite;
		}
		.sample:hover,
		.revealStyles .sample:hover + .caption {
			border-color: var(--accent-primary);
			color: var(--accent-primary);
		}
	}
	.sample[aria-pressed='true'] {
		border-color: var(--accent-primary);
		color: var(--accent-primary);
	}
	.sample:not(.none)[aria-pressed='true'] {
		box-shadow: 0 0 0 1px var(--accent-primary);
	}
	@media (prefers-reduced-motion: reduce) {
		.sample:is(:hover, :active, :focus-visible) img {
			animation: none;
		}
	}
</style>
