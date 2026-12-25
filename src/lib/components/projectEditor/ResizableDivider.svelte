<script lang="ts">
	import { onDestroy } from 'svelte';
	import MinimizeOverlay from './MinimizeOverlay.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { WaveformService } from '$lib/services/media/WaveformService.svelte.js';

	type DividerOrientation = 'horizontal' | 'vertical';
	type DividerUnit = 'percent' | 'pixels';

	type Props = {
		orientation: DividerOrientation;
		value: number;
		min: number;
		max: number;
		unit?: DividerUnit;
		step?: number;
		reverse?: boolean;
		persist?: boolean;
		onResizeEnd?: (cancelled: boolean) => void;
		onMinimize?: () => void;
		displayedValue?: number;
		referenceSize?: number;
		class?: string;
		dataTestId?: string;
	};

	let {
		orientation,
		value = $bindable(),
		min,
		max,
		unit = 'pixels',
		step,
		reverse = false,
		persist = true,
		onResizeEnd,
		onMinimize,
		displayedValue,
		referenceSize,
		class: className = '',
		dataTestId
	}: Props = $props();

	let isDragging = $state(false);
	let reducing = $state(false);
	let initialValue = 0;
	let resizeStartPosition = 0;
	let resizeStartValue = 0;
	let resizeDirection = 1;
	let resizeContainerSize = 1;
	let previousBodyCursor = '';
	let previousBodyUserSelect = '';
	let currentValue = $derived(displayedValue ?? value);

	/**
	 * Maintient la taille demandée entre les bornes du diviseur.
	 * @param {number} nextValue Taille demandée.
	 * @returns {number} Taille utilisable.
	 */
	function clampValue(nextValue: number): number {
		return Math.max(min, Math.min(max, nextValue));
	}

	/**
	 * Retourne la position du pointeur sur l’axe de redimensionnement.
	 * @param {PointerEvent} event Événement du pointeur.
	 * @returns {number} Position en pixels.
	 */
	function getPointerPosition(event: PointerEvent): number {
		return orientation === 'vertical' ? event.clientX : event.clientY;
	}

	/**
	 * Retourne la taille du conteneur utile aux valeurs en pourcentage.
	 * @param {HTMLElement} divider Élément séparateur.
	 * @returns {number} Taille du conteneur en pixels.
	 */
	function getContainerSize(divider: HTMLElement): number {
		const rect = divider.parentElement?.getBoundingClientRect();
		return Math.max(1, orientation === 'vertical' ? (rect?.width ?? 1) : (rect?.height ?? 1));
	}

	/**
	 * Applique une nouvelle taille et sauvegarde les préférences utilisateur.
	 * @param {number} nextValue Taille demandée.
	 * @returns {void}
	 */
	function setKeyboardValue(nextValue: number): void {
		value = clampValue(nextValue);
		onResizeEnd?.(false);
		if (!persist) return;
		void Settings.save();
		if (orientation === 'horizontal') WaveformService.clearAllCache();
	}

	/**
	 * @param {Event} event Interaction sur le séparateur.
	 * @returns {number} Sens du mouvement dans la direction locale du panneau.
	 */
	function direction(event: Event): number {
		const rtl = orientation === 'vertical' && (event.currentTarget as Element).matches(':dir(rtl)');
		return reverse !== rtl ? -1 : 1;
	}

	/**
	 * Démarre le redimensionnement du séparateur.
	 * @param {PointerEvent} event Événement initial du pointeur.
	 * @returns {void}
	 */
	function startResize(event: PointerEvent): void {
		if (event.button !== 0 || isDragging) return;

		isDragging = true;
		resizeStartPosition = getPointerPosition(event);
		resizeDirection = direction(event);
		resizeStartValue = currentValue;
		initialValue = value;
		resizeContainerSize = referenceSize || getContainerSize(event.currentTarget as HTMLElement);
		previousBodyCursor = document.body.style.cursor;
		previousBodyUserSelect = document.body.style.userSelect;
		document.body.style.cursor = orientation === 'vertical' ? 'col-resize' : 'row-resize';
		document.body.style.userSelect = 'none';
		document.addEventListener('pointermove', resize);
		document.addEventListener('pointerup', stopResize);
		document.addEventListener('pointercancel', stopResize);
		event.preventDefault();
	}

	/**
	 * Met à jour la taille pendant le glissement.
	 * @param {PointerEvent} event Événement de déplacement du pointeur.
	 * @returns {void}
	 */
	function resize(event: PointerEvent): void {
		if (!isDragging) return;

		const pixelDelta = (getPointerPosition(event) - resizeStartPosition) * resizeDirection;
		const delta = unit === 'percent' ? (pixelDelta / resizeContainerSize) * 100 : pixelDelta;
		const requested = resizeStartValue + delta;
		reducing = !!onMinimize && requested < min;
		value = clampValue(requested);
	}

	/**
	 * Termine le redimensionnement et restaure les styles globaux.
	 * @param {PointerEvent} [event] Relâchement ou annulation du pointeur.
	 * @returns {void}
	 */
	function stopResize(event?: PointerEvent): void {
		if (!isDragging) return;

		isDragging = false;
		document.body.style.cursor = previousBodyCursor;
		document.body.style.userSelect = previousBodyUserSelect;
		document.removeEventListener('pointermove', resize);
		document.removeEventListener('pointerup', stopResize);
		document.removeEventListener('pointercancel', stopResize);
		if (event && onMinimize && (reducing || event.type === 'pointercancel')) {
			// Rouvrir le volet à sa largeur d’avant le geste.
			value = initialValue;
			if (reducing && event.type === 'pointerup') onMinimize();
		}
		reducing = false;
		onResizeEnd?.(event?.type !== 'pointerup');
		if (!persist) return;
		void Settings.save();
		if (orientation === 'horizontal') WaveformService.clearAllCache();
	}

	/**
	 * Redimensionne avec le clavier lorsque le séparateur est focalisé.
	 * @param {KeyboardEvent} event Événement clavier.
	 * @returns {void}
	 */
	function handleKeydown(event: KeyboardEvent): void {
		const sign = direction(event);
		const keyboardStep = step ?? (unit === 'percent' ? 2 : 20);
		let nextValue: number | null = null;

		if (event.key === 'Home') nextValue = min;
		else if (event.key === 'End') nextValue = max;
		else if (orientation === 'vertical' && event.key === 'ArrowLeft')
			nextValue = currentValue - keyboardStep * sign;
		else if (orientation === 'vertical' && event.key === 'ArrowRight')
			nextValue = currentValue + keyboardStep * sign;
		else if (orientation === 'horizontal' && event.key === 'ArrowUp')
			nextValue = currentValue - keyboardStep * sign;
		else if (orientation === 'horizontal' && event.key === 'ArrowDown')
			nextValue = currentValue + keyboardStep * sign;

		if (nextValue === null) return;
		event.preventDefault();
		setKeyboardValue(nextValue);
	}

	onDestroy(stopResize);
</script>

<div
	class="resizable-divider {orientation} {className}"
	class:active={isDragging}
	role="separator"
	aria-orientation={orientation}
	aria-valuemin={min}
	aria-valuemax={max}
	aria-valuenow={Math.round(currentValue)}
	tabindex="0"
	data-testid={dataTestId}
	onpointerdown={startResize}
	onkeydown={handleKeydown}
>
	{#if reducing}
		<div class="panel-preview" class:reverse style:width={currentValue + 'px'}>
			<MinimizeOverlay />
		</div>
	{/if}
</div>

<style>
	.panel-preview {
		position: absolute;
		inset-block: 0;
		inset-inline-end: 100%;
		pointer-events: none;
	}
	.panel-preview.reverse {
		inset-inline: 100% auto;
	}
	.resizable-divider:has(.panel-preview) {
		z-index: 100;
	}
	.resizable-divider {
		position: relative;
		z-index: 10;
		flex-shrink: 0;
		touch-action: none;
	}

	.resizable-divider {
		background: var(--border-color);
		transition: background-color 0.13s;
	}
	.vertical {
		width: 1px;
		cursor: col-resize;
	}
	.horizontal {
		height: 1px;
		cursor: row-resize;
	}
	.resizable-divider::before {
		content: '';
		position: absolute;
		inset: 0 -4px;
	}
	.horizontal::before {
		inset: -4px 0;
	}
	.resizable-divider:is(:hover, :focus-visible, .active) {
		background: var(--accent-primary);
	}
	@media (pointer: coarse) {
		.resizable-divider::before {
			inset: 0 -6px;
		}
		.horizontal::before {
			inset: -6px 0;
		}
	}
</style>
