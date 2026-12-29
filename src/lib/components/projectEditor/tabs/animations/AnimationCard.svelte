<script module lang="ts">
	let motionObserver: IntersectionObserver | undefined;

	/** @param {HTMLElement} node Cadre visible de la planche d'animation.
	 * @param {boolean} movement Vignette de la bibliothèque Camera.
	 * @returns {{destroy: () => void}|undefined} Arrêt de l'observation au démontage. */
	function autoplay(node: HTMLElement, movement: boolean) {
		if (!movement) return;
		motionObserver ??= new IntersectionObserver((entries) => {
			for (const entry of entries) entry.target.classList.toggle('playing', entry.isIntersecting);
		});
		motionObserver.observe(node);
		return { destroy: () => motionObserver?.unobserve(node) };
	}
</script>

<script lang="ts">
	import { createCardPreview } from '../cardPreview';
	const cardPreview = createCardPreview();
	import DeselectButton from '$lib/components/shared/DeselectButton.svelte';
	import SceneDiagram from './SceneDiagram.svelte';
	import FavoriteButton from '$lib/components/shared/FavoriteButton.svelte';
	import {
		animationList,
		animationStack,
		progressiveReading
	} from '$lib/classes/styles/definitions/animations';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		cameraScene,
		animationName,
		animationVariant,
		applyAnimation,
		updateAnimation,
		supportsVariant,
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
		previewAnimation,
		previewCombination
	} from '../styleEditor/effectPreview.svelte';
	import { animationLabels as labels } from './animationLabels';
	import {
		animationUi,
		focusLibraryItem,
		toggleAnimationFavorite,
		browseAnimation,
		studioFamily
	} from './animationUi.svelte';
	let {
		scope,
		family,
		variant,
		quick = false,
		combo,
		full = false,
		name,
		selected = false,
		muted = false,
		onselect,
		ondeselect,
		id = family + '-' + variant,
		thumbnail
	}: {
		scope: EffectScope;
		family: number;
		variant: number | 'cut';
		quick?: boolean;
		combo?: Combination;
		full?: boolean;
		name?: string;
		selected?: boolean;
		muted?: boolean;
		onselect?: () => void;
		ondeselect?: () => void;
		id?: string;
		thumbnail?: SavedEffect['thumbnail'];
	} = $props();
	const settings = $derived(globalState.settings!);
	const favorite = $derived(settings.animationFavorites.includes(id));
	const strip = $derived(combo?.translation && !combo.camera ? 'mix-' + variant : id);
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
			: effectTargets(scope)
					.filter(
						(target) =>
							typeof variant !== 'number' || family < 0 || supportsVariant(target, family, variant)
					)
					.flatMap((target) =>
						family >= 2 && getAnimation(target, family) === null
							? target.clips.map((id) => ({ ...target, clips: [id] }))
							: [target]
					)
	);
	const choices = $derived(
		targets.map((target) => animationList(target === scope ? active : getAnimation(target, family)))
	);
	const matches = $derived(
		choices.map((items) => items.some((item) => animationVariant(family, item) === variant))
	);
	const current = $derived(
		combo ? selected : remove ? choices.every((items) => !items.length) : matches.every(Boolean)
	);
	const applied = $derived(
		current && variant !== 'cut' && !quick && (!combo || !!ondeselect || id.startsWith('motion:'))
	);
	const actions = $derived(
		applied
			? {
					inspect: () => select(),
					remove: !combo || ondeselect ? () => select(true) : undefined
				}
			: undefined
	);
	const candidates = $derived(
		choices.map((items, i) => {
			if (remove) return undefined;
			const next = defaultAnimation(family, variant);
			if (family === 13) return cameraScene(items[0], next.variant);
			if (family < 2) return applied ? items[0] : next;
			if (matches[i]) return animationStack(items);
			// Both reading modes use the same cumulative color pass.
			if (family === 11 && (variant === 1 || variant === progressiveReading.variant))
				return animationStack([
					...items.filter(
						(item) => item.variant !== 1 && item.variant !== progressiveReading.variant
					),
					next
				]);
			return animationStack([...items, next]);
		})
	);

	let patch: typeof effectPreview.value;

	/** @returns {void} Cancel pending hover work and clear only our own native preview. */
	function clear(): void {
		if (patch && patch === effectPreview.value) effectPreview.value = undefined;
		patch = undefined;
	}

	$effect(() => {
		void scope;
		void full;
		return clear;
	});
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
		// Filtered results may include a card from another effect family.
		if (!quick && family >= 3 && family <= 11 && studioFamily(scope.project) !== family)
			browseAnimation(family, true, 'text');
		if (current && !deselect && !remove && !quick) {
			animationUi.focused = family;
			animationUi.variant = typeof variant === 'number' ? variant : -1;
			focusLibraryItem(scope.project);
			return;
		}
		if (remove) {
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
			if (!deselect && variant !== 'cut') focusLibraryItem(scope.project);
			animationUi.focused = family;
			animationUi.variant = !deselect && typeof variant === 'number' ? variant : -1;
		}
	}
</script>

<div class="tile effect-card" class:quick class:revealStyles>
	<button
		type="button"
		class="sample library-choice"
		data-animation={id}
		class:muted={muted ||
			(current &&
				!combo &&
				choices.some((items) =>
					items.some((item) => animationVariant(family, item) === variant && item.enabled === false)
				))}
		class:none={variant === 'cut'}
		class:movement={id.startsWith('motion:') && !ondeselect}
		{title}
		aria-label={revealStyles || variant === 'cut' ? title : undefined}
		aria-pressed={current}
		use:cardPreview={{
			show: preview,
			clear,
			apply: select,
			actions
		}}
	>
		{#if variant === 'cut'}
			<span class="strip material-icons-outlined" aria-hidden="true">block</span>
		{:else if id === 'motion:freeCamera' || (combo?.camera?.cameraMotion?.[0]?.kind === 'freeCamera' && !combo.camera.environment && !thumbnail && !combo.translation)}
			<span class="strip camera-icon" aria-hidden="true">
				<span class="material-icons-outlined text-3xl!">control_camera</span>
			</span>
		{:else}
			<span class="strip" use:autoplay={id.startsWith('motion:')}
				><img
					alt=""
					loading="lazy"
					decoding="async"
					src={combo?.camera && !combo.translation && !thumbnail
						? '/styles/animations/thumb-' +
							(combo.camera.environment?.kind ??
								combo.camera.cameraMotion?.[0]?.kind ??
								'staticScene') +
							'.jpg'
						: combo?.translation && scope.styles && scope.project.kind === 'recitation'
							? '/styles/animations/' +
								strip +
								(scope.project.content.projectTranslation.addedTranslationEditions.length
									? '-pair.jpg'
									: '-ar.jpg')
							: thumbnailSource(scope.layer, '/styles/animations/' + strip, thumbnail)}
					style:--rest={family === 11 && typeof variant === 'number' && variant >= 14
						? '-55%'
						: family === 0
							? '-20%'
							: family === 1
								? '-70%'
								: family === 11
									? '-45%'
									: combo?.camera && combo.translation
										? '-50%'
										: '-35%'}
				/>{#if family === 13 && typeof variant === 'number'}<SceneDiagram {variant} />{/if}</span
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
	{#if actions?.remove}
		<DeselectButton name={title} onclick={actions.remove} />
	{/if}
	{#if !quick && variant !== 'cut'}<FavoriteButton
			floating
			label={$transitionLabels.favorites()}
			active={favorite}
			onclick={() => toggleAnimationFavorite(id)}
		/>{/if}
</div>

<style>
	.sample:is(:hover, :focus-visible, :active) :global(.diagram) {
		display: none;
	}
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
	.muted .strip {
		opacity: 0.5;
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
	.camera-icon,
	.none .strip {
		display: grid;
		place-items: center;
	}
	.none .strip {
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
	.strip:global(.playing) img,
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
		.revealStyles .sample:not([aria-pressed='true']):hover + .caption {
			border-color: var(--text-secondary);
			color: var(--text-primary);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.strip:global(.playing) img,
		.sample:is(:hover, :active, :focus-visible) img {
			animation: none;
		}
	}
</style>
