<script lang="ts">
	import { onMount } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { androidBackButton } from '$lib/platform/android/back';

	let {
		value,
		preview,
		close
	}: { value: string; preview: (color: string) => void; close: (color?: string) => void } =
		$props();
	let dialog: HTMLDialogElement;
	let hue = $state(0);
	let saturation = $state(0);
	let brightness = $state(255);
	let hex = $state('');
	const angle = $derived((hue * Math.PI) / 180);
	const color = $derived(toHex(brightness));

	/** @param {number} level Luminosité de 0 à 255. @returns {string} Couleur RVB du point choisi. */
	function toHex(level: number): string {
		// Les trois composantes suivent la même rampe, décalée de deux secteurs de 60°.
		return (
			'#' +
			[5, 3, 1]
				.map((offset) => {
					const k = (offset + hue / 60) % 6;
					const channel = level * (1 - saturation * Math.max(0, Math.min(k, 4 - k, 1)));
					return Math.round(channel).toString(16).padStart(2, '0');
				})
				.join('')
		);
	}

	/** @param {string} code Couleur initiale ou saisie manuellement. @returns {void} */
	function readHex(code: string): void {
		hex = code.replace(/^#/, '').toLowerCase();
		if (!/^[\da-f]{6}$/.test(hex)) return;
		const rgb = Number.parseInt(hex, 16);
		const r = rgb >> 16,
			g = (rgb >> 8) & 255,
			b = rgb & 255;
		brightness = Math.max(r, g, b);
		const delta = brightness - Math.min(r, g, b);
		saturation = brightness ? delta / brightness : 0;
		if (delta) {
			const sector =
				brightness === r
					? (g - b) / delta
					: brightness === g
						? 2 + (b - r) / delta
						: 4 + (r - g) / delta;
			hue = (sector * 60 + 360) % 360;
		}
	}

	/** @param {PointerEvent & {currentTarget: HTMLButtonElement}} event Appui ou glissement sur la roue. @returns {void} */
	function pick(event: PointerEvent & { currentTarget: HTMLButtonElement }): void {
		const wheel = event.currentTarget;
		if (!event.isPrimary) return;
		if (event.type === 'pointerdown') wheel.setPointerCapture(event.pointerId);
		else if (!wheel.hasPointerCapture(event.pointerId)) return;
		const box = wheel.getBoundingClientRect();
		const x = event.clientX - box.left - box.width / 2;
		const y = event.clientY - box.top - box.height / 2;
		const distance = Math.hypot(x, y);
		saturation = distance < 6 ? 0 : Math.min(1, (distance * 2) / box.width);
		hue = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
		// Depuis le noir, le premier appui doit déjà produire une couleur visible.
		if (!brightness) brightness = 255;
		hex = color.slice(1);
	}

	onMount(() => {
		readHex(value);
		dialog.showModal();
	});

	$effect(() => {
		const next = color;
		const frame = requestAnimationFrame(() => preview(next));
		return () => cancelAnimationFrame(frame);
	});
</script>

<dialog
	bind:this={dialog}
	use:androidBackButton={() => close()}
	oncancel={() => close()}
	aria-label={$LL.editor.color()}
	class="modal-surface p-4"
>
	<div class="panel">
		<button
			type="button"
			class="wheel"
			aria-label={$LL.editor.color() + ' ' + color}
			onpointerdown={pick}
			onpointermove={pick}
		>
			<span
				style:left={50 + 50 * saturation * Math.cos(angle) + '%'}
				style:top={50 + 50 * saturation * Math.sin(angle) + '%'}
				style:background={color}
			></span>
		</button>
		<div class="flex flex-col gap-3 min-w-0">
			<label class="text-sm flex items-center justify-between" for="picker-light">
				{$LL.editor.styleName.brightness()}<span class="text-secondary tabular-nums"
					>{Math.round((brightness * 100) / 255)} %</span
				>
			</label>
			<input
				id="picker-light"
				dir="ltr"
				type="range"
				min="0"
				max="255"
				value={brightness}
				style:--tint={toHex(255)}
				oninput={(e) => {
					brightness = e.currentTarget.valueAsNumber;
					hex = color.slice(1);
				}}
			/>
			<div class="flex gap-3 items-center">
				<button
					type="button"
					class="swatches"
					aria-label={$LL.common.reset()}
					onclick={() => readHex(value)}
				>
					<span style:background={value}></span><span style:background={color}></span>
				</button>
				<label dir="ltr" class="flex items-center gap-1 font-mono text-secondary"
					>#
					<input
						type="text"
						class="uppercase text-primary"
						aria-label={$LL.editor.color() + ' HEX'}
						maxlength="7"
						spellcheck="false"
						autocapitalize="off"
						autocomplete="off"
						value={hex}
						onfocus={(e) => e.currentTarget.select()}
						oninput={(e) => readHex(e.currentTarget.value)}
					/>
				</label>
			</div>
			<div class="flex gap-2 text-sm">
				<button type="button" class="btn flex-1 min-h-11" onclick={() => close()}
					>{$LL.common.cancel()}</button
				>
				<button
					type="button"
					class="btn-accent flex-1 min-h-11"
					disabled={'#' + hex !== color}
					onclick={() => close(color)}>{$LL.common.apply()}</button
				>
			</div>
		</div>
	</div>
</dialog>

<style>
	dialog {
		color: var(--text-primary);
		margin: auto auto calc(12px + env(safe-area-inset-bottom));
		width: min(94vw, 23rem);
		max-height: 94dvh;
		overscroll-behavior: contain;
	}
	dialog::backdrop {
		background: transparent;
	}
	.panel {
		display: grid;
		align-items: center;
		gap: 20px;
	}
	.wheel {
		position: relative;
		justify-self: center;
		width: min(90%, 32dvh);
		aspect-ratio: 1;
		margin-top: 8px;
		border-radius: 50%;
		touch-action: none;
		background:
			radial-gradient(circle closest-side, white, transparent),
			conic-gradient(from 90deg, red, yellow, lime, cyan, blue, magenta, red);
	}
	.wheel span,
	input[type='range']::-webkit-slider-thumb {
		width: 25px;
		height: 25px;
		border-radius: 50%;
		border: 3px solid white;
		box-shadow:
			0 0 0 1px #0008,
			0 2px 6px #0006;
	}
	.wheel span {
		position: absolute;
		transform: translate(-50%, -50%);
		pointer-events: none;
	}
	input[type='range'] {
		height: 40px;
		margin-block: -6px;
		border: 8px solid transparent;
		border-inline: 0;
		border-radius: 14px;
		background: linear-gradient(to right, black, var(--tint)) padding-box;
		touch-action: none;
	}
	.swatches {
		display: flex;
		flex: 1;
		height: 44px;
		border: 1px solid var(--border-color);
		border-radius: 9px;
		overflow: hidden;
	}
	.swatches span {
		flex: 1;
	}
	input[type='text'] {
		width: 6rem;
		height: 44px;
		text-align: center;
	}
	@media (orientation: landscape) {
		dialog {
			margin: auto;
			width: min(94vw, 37rem);
		}
		.panel {
			grid-template-columns: minmax(0, 1fr) minmax(14rem, 1.15fr);
		}
		.wheel {
			margin-top: 0;
			width: min(90%, 66dvh);
		}
	}
</style>
