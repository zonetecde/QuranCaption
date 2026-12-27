<script lang="ts">
	import { createTimelineDrag } from '../timeline/timelineDrag';
	import { animationLabels as labels } from './animations/animationLabels';
	type Curve = [number, number, number, number];
	let { value: curve, onChange }: { value: Curve; onChange: (value: Curve) => void } = $props();
	const drag = createTimelineDrag();

	/** @param {PointerEvent} down Initial press. @param {number} index X coordinate in the curve.
	 * @returns {void} Update the preview during the drag and group all changes into one undo step. */
	function movePoint(down: PointerEvent, index: number): void {
		if (down.button !== 0 || !down.isPrimary) return;
		const button = down.currentTarget as HTMLButtonElement;
		button.setPointerCapture(down.pointerId);
		drag(down, {
			label: 'edit bezier curve',
			keepCursor: true,
			bothAxes: true,
			move: (event) => {
				const rect = button.parentElement!.getBoundingClientRect();
				const next: Curve = [...curve];
				next[index] = Math.max(
					0,
					Math.min(1, Math.round((100 * (event.clientX - rect.left)) / rect.width) / 100)
				);
				next[index + 1] = Math.max(
					0,
					Math.min(1, Math.round((100 * (rect.bottom - event.clientY)) / rect.height) / 100)
				);
				if (next[index] !== curve[index] || next[index + 1] !== curve[index + 1]) onChange(next);
			}
		});
	}
</script>

<div class="graph" dir="ltr">
	<svg viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" stroke="currentColor">
		<path
			vector-effect="non-scaling-stroke"
			d="M0 100 L{curve[0] * 100} {100 - curve[1] * 100} M100 0 L{curve[2] * 100} {100 -
				curve[3] * 100}"
		/>
		<path
			vector-effect="non-scaling-stroke"
			stroke="var(--accent-primary)"
			stroke-width="2"
			d="M0 100 C{curve[0] * 100} {100 - curve[1] * 100} {curve[2] * 100} {100 -
				curve[3] * 100} 100 0"
		/>
	</svg>
	{#each [0, 2] as index (index)}
		<button
			type="button"
			title={index === 0 ? $labels.firstPointHelp() : $labels.secondPointHelp()}
			style:left={curve[index] * 100 + '%'}
			style:bottom={curve[index + 1] * 100 + '%'}
			onpointerdown={(event) => movePoint(event, index)}
		></button>
	{/each}
</div>

<style>
	.graph {
		height: 105px;
		position: relative;
		margin: 18px 10px;
		color: var(--text-secondary);
		background: var(--bg-primary);
		border-radius: 5px;
	}
	.graph svg {
		width: 100%;
		height: 100%;
		overflow: visible;
	}
	.graph button {
		position: absolute;
		transform: translate(-50%, 50%);
		width: 14px;
		height: 14px;
		border: 2px solid var(--text-primary);
		border-radius: 50%;
		background: var(--accent-primary);
		cursor: grab;
		touch-action: none;
	}
	.graph button:active {
		cursor: grabbing;
	}
</style>
