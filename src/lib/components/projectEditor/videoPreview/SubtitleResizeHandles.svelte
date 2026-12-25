<script lang="ts">
	import type { Layer, ResizeDirection } from './helpers/previewGeometry';
	let {
		layer,
		media = false,
		engaged,
		touch,
		controls,
		vertical,
		subtitle,
		collision
	}: {
		layer: Layer;
		media?: boolean;
		engaged: boolean;
		touch: boolean;
		controls: boolean;
		vertical: boolean;
		subtitle: boolean;
		collision: boolean;
	} = $props();
	// Les médias utilisent des coordonnées normalisées. Garder les poignées à taille constante.
	const u = $derived(media ? Math.hypot(layer.transform[0], layer.transform[1]) : 1);
	const v = $derived(media ? Math.hypot(layer.transform[2], layer.transform[3]) : 1);
	const matrix = $derived(
		'matrix(' +
			layer.transform.join(',') +
			') translate(' +
			layer.frame[0] +
			'px,' +
			layer.frame[1] +
			'px)' +
			(media ? ` scale(${1 / u}, ${1 / v})` : '')
	);
	/** Oriente le curseur selon l'axe de la poignée après transformation.
	 * @param {ResizeDirection} direction Axe local du bord ou du coin.
	 * @returns {string} Curseur de redimensionnement le plus proche.
	 */
	function cursor({ x, y }: ResizeDirection): string {
		const [a, b, c, d] = layer.transform;
		const octant = Math.round(
			(Math.atan2((b * x) / u + (d * y) / v, (a * x) / u + (c * y) / v) * 4) / Math.PI
		);
		return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][(octant + 4) % 4];
	}
	const resizeEdges: Array<{ className: string; direction: ResizeDirection }> = [
		{ className: 'subtitle-resize-edge-top', direction: { x: 0, y: -1 } },
		{ className: 'subtitle-resize-edge-right', direction: { x: 1, y: 0 } },
		{ className: 'subtitle-resize-edge-bottom', direction: { x: 0, y: 1 } },
		{ className: 'subtitle-resize-edge-left', direction: { x: -1, y: 0 } }
	];
	const resizeHandles: Array<{ className: string; direction: ResizeDirection }> = [
		{ className: 'subtitle-resize-top-left', direction: { x: -1, y: -1 } },
		{ className: 'subtitle-resize-top', direction: { x: 0, y: -1 } },
		{ className: 'subtitle-resize-top-right', direction: { x: 1, y: -1 } },
		{ className: 'subtitle-resize-right', direction: { x: 1, y: 0 } },
		{ className: 'subtitle-resize-bottom-right', direction: { x: 1, y: 1 } },
		{ className: 'subtitle-resize-bottom', direction: { x: 0, y: 1 } },
		{ className: 'subtitle-resize-bottom-left', direction: { x: -1, y: 1 } },
		{ className: 'subtitle-resize-left', direction: { x: -1, y: 0 } }
	];
</script>

<span
	class="subtitle-resize-frame"
	class:engaged
	class:touch
	class:media
	class:position-drag-collision={collision}
	data-preview-handle={layer.id}
	aria-hidden="true"
	style:transform={matrix}
	style:width={layer.frame[2] * u + 'px'}
	style:height={layer.frame[3] * v + 'px'}
>
	{#if controls}
		{#each [...resizeEdges, ...resizeHandles].filter((handle) => vertical || !handle.direction.y || (subtitle && !handle.direction.x && !handle.className.includes('edge'))) as handle (handle.className)}
			<span
				class={handle.className +
					' ' +
					(handle.className.includes('edge') ? 'subtitle-resize-edge' : 'subtitle-resize-handle')}
				data-resize-x={handle.direction.x}
				data-resize-y={handle.direction.y}
				style:cursor={cursor(handle.direction)}
			></span>
		{/each}
		{#if media}
			<span
				class="rotate-handle material-icons-outlined"
				data-rotate
				data-resize-x="0"
				data-resize-y="0">rotate_right</span
			>
		{/if}
		<span class="subtitle-move-handle" data-media-grip={media || undefined}></span>
	{/if}
</span>

<style>
	.subtitle-resize-frame {
		--unit: calc(1px / var(--preview-scale, 1));
		--hit-padding: calc(4 * var(--unit));
		position: absolute;
		top: 0;
		left: 0;
		transform-origin: 0 0;
		z-index: 9996;
		pointer-events: none;
		box-sizing: border-box;
		outline: var(--unit) solid var(--accent-primary);
	}
	@media (hover: hover) and (pointer: fine) {
		.subtitle-resize-frame:not(.engaged, .touch, .position-drag-collision, :hover) {
			opacity: 0.45;
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		.subtitle-resize-frame {
			transition: opacity 140ms ease;
		}
	}
	.position-drag-collision {
		outline: calc(2 * var(--unit)) solid #ef4444;
	}
	.subtitle-resize-handle,
	.subtitle-move-handle {
		position: absolute;
		width: calc(9 * var(--unit));
		height: calc(9 * var(--unit));
		z-index: 1;
		box-sizing: border-box;
		border: calc(1.5 * var(--unit)) solid var(--accent-primary);
		border-radius: 50%;
		background: white;
		box-shadow: 0 var(--unit) calc(3 * var(--unit)) #0006;
		pointer-events: auto;
		touch-action: none;
	}

	/* Agrandir la cible sans masquer le contenu de l’aperçu. */
	.touch {
		--hit-padding: calc(10 * var(--unit));
	}
	.subtitle-resize-handle::after,
	.subtitle-move-handle::after,
	.rotate-handle::after {
		content: '';
		position: absolute;
		inset: calc(-1 * var(--hit-padding));
	}

	.subtitle-resize-edge {
		position: absolute;
		pointer-events: auto;
		touch-action: none;
	}

	.subtitle-move-handle {
		z-index: 2;
		top: 50%;
		left: 50%;
		width: calc(11 * var(--unit));
		height: calc(11 * var(--unit));
		transform: translate(-50%, -50%);
		border-color: white;
		background: var(--accent-primary);
		cursor: move;
	}

	.subtitle-resize-edge-top,
	.subtitle-resize-edge-bottom {
		right: 28px;
		left: 28px;
		height: 12px;
	}

	.subtitle-resize-edge-right,
	.subtitle-resize-edge-left {
		top: 28px;
		bottom: 28px;
		width: 12px;
	}

	.subtitle-resize-edge-top {
		top: -6px;
	}

	.subtitle-resize-edge-right {
		right: -6px;
	}

	.subtitle-resize-edge-bottom {
		bottom: -6px;
	}

	.subtitle-resize-edge-left {
		left: -6px;
	}

	.subtitle-resize-top,
	.subtitle-resize-bottom {
		left: 50%;
	}

	.subtitle-resize-right,
	.subtitle-resize-left {
		top: 50%;
	}

	.subtitle-resize-top,
	.subtitle-resize-top-left,
	.subtitle-resize-top-right {
		top: 0;
	}

	.subtitle-resize-right,
	.subtitle-resize-top-right,
	.subtitle-resize-bottom-right {
		right: 0;
	}

	.subtitle-resize-bottom,
	.subtitle-resize-bottom-left,
	.subtitle-resize-bottom-right {
		bottom: 0;
	}

	.subtitle-resize-left,
	.subtitle-resize-top-left,
	.subtitle-resize-bottom-left {
		left: 0;
	}

	.subtitle-resize-top {
		transform: translate(-50%, -50%);
	}

	.subtitle-resize-right {
		transform: translate(50%, -50%);
	}

	.subtitle-resize-bottom {
		transform: translate(-50%, 50%);
	}

	.subtitle-resize-left {
		transform: translate(-50%, -50%);
	}

	.subtitle-resize-top-left {
		transform: translate(-50%, -50%);
	}

	.subtitle-resize-bottom-right {
		transform: translate(50%, 50%);
	}

	.subtitle-resize-top-right {
		transform: translate(50%, -50%);
	}

	.subtitle-resize-bottom-left {
		transform: translate(-50%, 50%);
	}

	.media {
		outline-offset: calc(-1 * var(--unit));
	}
	/* Les poignées restent accessibles quand le média occupe toute la vidéo. */
	.media .subtitle-resize-handle {
		transform: none;
	}
	.media :is(.subtitle-resize-top, .subtitle-resize-bottom) {
		transform: translateX(-50%);
	}
	.media :is(.subtitle-resize-left, .subtitle-resize-right) {
		transform: translateY(-50%);
	}
	.rotate-handle {
		position: absolute;
		top: calc(20 * var(--unit));
		left: 50%;
		transform: translateX(-50%);
		display: grid;
		place-items: center;
		width: calc(20 * var(--unit));
		height: calc(20 * var(--unit));
		border-radius: 50%;
		background: var(--accent-primary);
		color: var(--on-accent, #101820);
		font-size: calc(14 * var(--unit));
		box-shadow: 0 0 6px #0006;
		pointer-events: auto;
		touch-action: none;
		cursor: grab;
	}
</style>
