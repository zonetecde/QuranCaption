<script lang="ts">
	import type { Layer, ResizeDirection } from './helpers/previewGeometry';
	let {
		layer,
		media = false,
		touch,
		controls,
		vertical,
		subtitle,
		collision
	}: {
		layer: Layer;
		media?: boolean;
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
		position: absolute;
		top: 0;
		left: 0;
		transform-origin: 0 0;
		z-index: 9996;
		pointer-events: none;
		box-sizing: border-box;
		outline: 4px solid var(--accent-primary);
	}
	.position-drag-collision {
		outline: 6px solid #ef4444;
	}
	.subtitle-resize-handle {
		position: absolute;
		width: 28px;
		height: 28px;
		z-index: 1;
		border: 4px solid var(--accent-primary);
		border-radius: 999px;
		background: white;
		box-shadow: 0 0 8px rgb(0 0 0 / 35%);
		pointer-events: auto;
		touch-action: none;
	}

	/* La surface de contact suit l'échelle de l'aperçu, même pour une source 4K. */
	.touch .subtitle-resize-handle {
		width: max(28px, calc(12px / var(--preview-scale, 1)));
		height: max(28px, calc(12px / var(--preview-scale, 1)));
	}
	.touch .subtitle-resize-handle::after {
		content: '';
		position: absolute;
		inset: -50%;
	}

	.subtitle-resize-edge {
		position: absolute;
		pointer-events: auto;
		touch-action: none;
	}

	.subtitle-move-handle {
		position: absolute;
		z-index: 2;
		top: 50%;
		left: 50%;
		width: 32px;
		height: 32px;
		transform: translate(-50%, -50%);
		border: 4px solid white;
		border-radius: 999px;
		background: var(--accent-primary);
		box-shadow:
			0 0 0 2px var(--accent-primary),
			0 0 8px rgb(0 0 0 / 35%);
		pointer-events: auto;
		cursor: move;
		touch-action: none;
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
		background: var(--accent-primary);
		border-color: white;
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
		--unit: calc(1px / var(--preview-scale, 1));
		outline-width: calc(2 * var(--unit));
		outline-offset: calc(-2 * var(--unit));
	}
	.media .subtitle-resize-handle,
	.media .subtitle-move-handle {
		width: calc(14 * var(--unit));
		height: calc(14 * var(--unit));
		border-width: calc(2 * var(--unit));
	}
	/* Les poignées restent accessibles quand le média occupe toute la vidéo. */
	.media .subtitle-resize-handle {
		transform: none;
		background: white;
		border-color: var(--accent-primary);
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
		width: calc(24 * var(--unit));
		height: calc(24 * var(--unit));
		border-radius: 50%;
		background: var(--accent-primary);
		color: var(--on-accent, #101820);
		font-size: calc(17 * var(--unit));
		box-shadow: 0 0 6px #0006;
		pointer-events: auto;
		touch-action: none;
		cursor: grab;
	}
</style>
