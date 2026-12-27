<script lang="ts">
	import { pickColor } from '../../../colorPicker';
	import { androidBackButton } from '$lib/platform/android/back';
	import { isWindows } from '$lib/platform/capabilities';
	import { captureColorPickerImage, samplePreviewPixel } from '$lib/platform/styleCapture';
	import { onDestroy } from 'svelte';
	import { get } from 'svelte/store';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import type { ApplyStyleControlValue, StyleControlValue } from './types';

	let {
		value,
		onChange,
		compact = false
	}: { value: StyleControlValue; onChange: ApplyStyleControlValue; compact?: boolean } = $props();
	let historyTransactionOpen = false;
	let pickerFrame: number | undefined;
	let pendingColor: string;
	let isCapturingScreen = $state(false);
	let preview = $state<HTMLElement>();
	let videoBounds = $state<DOMRectReadOnly>();
	let cursor = $state<PointerEvent>();
	let hoverColor = $state<string>();
	let sampling = false;
	let screenCaptureUrl = $state<string>();
	let screenCaptureImage = $state<HTMLImageElement>();
	let colorSampleCanvas: HTMLCanvasElement;
	let magnifier = $state<{
		x: number;
		y: number;
		backgroundSize: string;
		backgroundPosition: string;
		color: string;
	}>();

	/**
	 * Démarre une transaction unique pendant le glissement dans le sélecteur.
	 * @returns {void}
	 */
	function beginHistoryTransaction(): void {
		if (historyTransactionOpen) return;
		ProjectHistoryManager.begin('set color style');
		historyTransactionOpen = true;
	}

	/**
	 * Termine la transaction du sélecteur de couleur.
	 * @returns {void}
	 */
	function commitHistoryTransaction(): void {
		if (pickerFrame !== undefined) {
			cancelAnimationFrame(pickerFrame);
			flushPickerValue();
		}
		if (!historyTransactionOpen) return;
		ProjectHistoryManager.commit();
		historyTransactionOpen = false;
	}

	/**
	 * Applique la couleur en direct pendant l'interaction.
	 * @param {string} nextValue Couleur sélectionnée.
	 * @returns {void}
	 */
	function applyPickerValue(nextValue: string): void {
		beginHistoryTransaction();
		onChange(nextValue);
	}

	/** Applique la dernière couleur reçue avant le rendu ou la validation. @returns {void} */
	function flushPickerValue(): void {
		pickerFrame = undefined;
		applyPickerValue(pendingColor);
	}

	/**
	 * Regroupe les mouvements du nuancier en une modification par image.
	 * @param {string} color Dernière couleur sélectionnée.
	 * @returns {void}
	 */
	function queuePickerValue(color: string): void {
		pendingColor = color;
		pickerFrame ??= requestAnimationFrame(flushPickerValue);
	}

	/**
	 * Place l'overlay dans le body pour échapper aux conteneurs de l'éditeur.
	 * @param {HTMLElement} node Overlay à placer au niveau global.
	 * @returns {{destroy: () => void}} Nettoyage de l'overlay.
	 */
	function portal(node: HTMLElement): { destroy: () => void } {
		document.body.appendChild(node);
		return { destroy: () => node.remove() };
	}

	/**
	 * Ferme le sélecteur sur capture et libère son URL temporaire.
	 * @returns {void}
	 */
	function closeScreenColorPicker(): void {
		cursor = undefined;
		hoverColor = undefined;
		preview = undefined;
		videoBounds = undefined;
		if (!screenCaptureUrl) return;
		URL.revokeObjectURL(screenCaptureUrl);
		screenCaptureUrl = undefined;
		magnifier = undefined;
	}

	/**
	 * Lit la couleur située sous le curseur dans la capture.
	 * @param {MouseEvent} event Événement de souris sur la capture affichée.
	 * @returns {string | undefined} Couleur du pixel au format hexadécimal.
	 */
	function readCapturedColor(event: MouseEvent): string | undefined {
		if (!screenCaptureImage) return;
		const rect = screenCaptureImage.getBoundingClientRect();
		if (
			event.clientX < rect.left ||
			event.clientX >= rect.right ||
			event.clientY < rect.top ||
			event.clientY >= rect.bottom
		)
			return;

		const x = ((event.clientX - rect.left) / rect.width) * screenCaptureImage.naturalWidth;
		const y = ((event.clientY - rect.top) / rect.height) * screenCaptureImage.naturalHeight;
		const canvas = colorSampleCanvas ?? document.createElement('canvas');
		if (!colorSampleCanvas) {
			canvas.width = 1;
			canvas.height = 1;
			colorSampleCanvas = canvas;
		}
		const context = canvas.getContext('2d');
		if (!context) return;
		context.drawImage(screenCaptureImage, x, y, 1, 1, 0, 0, 1, 1);
		const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
		return `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
	}

	/**
	 * Positionne la loupe et actualise son aperçu agrandi.
	 * @param {MouseEvent} event Mouvement sur la capture affichée.
	 * @returns {void}
	 */
	function updateMagnifier(event: MouseEvent): void {
		const color = readCapturedColor(event);
		if (!color || !screenCaptureImage) {
			magnifier = undefined;
			return;
		}

		const rect = screenCaptureImage.getBoundingClientRect();
		const zoom = 8;
		magnifier = {
			x: event.clientX,
			y: event.clientY < 144 ? event.clientY + 80 : event.clientY - 80,
			backgroundSize: `${rect.width * zoom}px ${rect.height * zoom}px`,
			backgroundPosition: `${56 - (event.clientX - rect.left) * zoom}px ${56 - (event.clientY - rect.top) * zoom}px`,
			color
		};
	}

	/**
	 * Limit picking to the visible portion of the native video.
	 * @param {HTMLDialogElement} dialog Modal blocking editor interactions.
	 * @returns {{destroy: () => void}} Observer cleanup.
	 */
	function showPreviewPicker(dialog: HTMLDialogElement): { destroy: () => void } {
		const observer = new IntersectionObserver(([entry]) => {
			if (!dialog.open) return;
			if (entry.isIntersecting) videoBounds = entry.intersectionRect;
			else closeScreenColorPicker();
		});
		dialog.showModal();
		observer.observe(preview!);
		return { destroy: () => observer.disconnect() };
	}

	/**
	 * Sample the latest pointer position with at most one hover request in flight.
	 * @param {PointerEvent} event Pointer over the video.
	 * @returns {void}
	 */
	function previewColor(event: PointerEvent): void {
		cursor = event;
		if (sampling) return;
		sampling = true;
		requestAnimationFrame(async () => {
			const point = cursor;
			const bounds = videoBounds;
			try {
				if (!point || !bounds || isCapturingScreen) return;
				const color = await samplePreviewPixel(point);
				if (cursor && bounds === videoBounds) hoverColor = color;
			} catch {
				hoverColor = undefined;
			} finally {
				sampling = false;
				if (cursor && cursor !== point) previewColor(cursor);
			}
		});
	}

	/**
	 * Apply a single sample unless the user cancelled the picker.
	 * @param {MouseEvent} event Click inside the visible video.
	 * @returns {Promise<void>}
	 */
	async function pickPreviewColor(event: MouseEvent): Promise<void> {
		const bounds = videoBounds;
		if (!bounds || isCapturingScreen) return;
		if (
			event.clientX < bounds.left ||
			event.clientX >= bounds.right ||
			event.clientY < bounds.top ||
			event.clientY >= bounds.bottom
		)
			return;
		isCapturingScreen = true;
		try {
			const color = await samplePreviewPixel(event);
			if (bounds !== videoBounds) return;
			applyPickerValue(color);
			commitHistoryTransaction();
		} catch (error) {
			console.error(error);
			if (preview) toast.error(get(LL).common.unexpectedError());
		} finally {
			isCapturingScreen = false;
			closeScreenColorPicker();
		}
	}

	/**
	 * Open the live picker on Windows or capture an image on other platforms.
	 * @returns {Promise<void>}
	 */
	async function openScreenColorPicker(): Promise<void> {
		if (isCapturingScreen) return;
		if (isWindows) {
			preview = document.getElementById('preview') ?? undefined;
			if (preview) return;
		}
		isCapturingScreen = true;
		const loadingToast = toast.loading(get(LL).common.loading(), { position: 'bottom-left' });
		try {
			screenCaptureUrl = URL.createObjectURL(await captureColorPickerImage());
		} catch (error) {
			console.error('Could not capture the screen for color selection.', error);
		} finally {
			toast.dismiss(loadingToast);
			isCapturingScreen = false;
		}
	}

	/**
	 * Lit la couleur du pixel cliqué dans la capture.
	 * @param {MouseEvent} event Clic sur la capture affichée.
	 * @returns {void}
	 */
	function applyCapturedColor(event: MouseEvent): void {
		const color = readCapturedColor(event);
		if (!color) return;
		applyPickerValue(color);
		commitHistoryTransaction();
		closeScreenColorPicker();
	}

	onDestroy(commitHistoryTransaction);
	onDestroy(closeScreenColorPicker);
</script>

<svelte:window
	onresize={() => preview && closeScreenColorPicker()}
	onkeydown={(event) => event.key === 'Escape' && closeScreenColorPicker()}
/>

<div class="flex items-center gap-x-2">
	<input
		type="color"
		onclick={pickColor}
		value={String(value)}
		class="style-color-picker"
		aria-label={$LL.style.groupColors()}
		oninput={(event) => queuePickerValue(event.currentTarget.value)}
		onblur={commitHistoryTransaction}
		onchange={commitHistoryTransaction}
	/>
	{#if !compact}<button
			type="button"
			class="style-eyedropper flex size-8 shrink-0 items-center justify-center rounded-md border border-(--border-color) bg-(--bg-accent)"
			title={$LL.style.groupColors()}
			aria-label={$LL.style.groupColors()}
			disabled={isCapturingScreen}
			onclick={() => void openScreenColorPicker()}
		>
			<span class="material-icons text-base">colorize</span>
		</button>
		<div class="relative w-24 shrink-0">
			<input
				type="text"
				value={String(value)}
				class="w-full mono"
				oninput={(event) => onChange((event.target as HTMLInputElement).value)}
			/>
		</div>
	{/if}
</div>

{#if preview}
	<dialog
		use:showPreviewPicker
		class="preview-picker"
		oncancel={closeScreenColorPicker}
		aria-label={$LL.style.groupColors()}
	>
		{#if videoBounds}
			<button
				type="button"
				aria-label={$LL.style.groupColors()}
				style:left="{videoBounds.left}px"
				style:top="{videoBounds.top}px"
				style:width="{videoBounds.width}px"
				style:height="{videoBounds.height}px"
				onpointermove={previewColor}
				onpointerleave={() => {
					cursor = undefined;
					hoverColor = undefined;
				}}
				onclick={pickPreviewColor}
			></button>
		{/if}
		{#if cursor && hoverColor}
			<span
				aria-hidden="true"
				class="preview-swatch pointer-events-none fixed size-8 -translate-x-1/2 rounded-full border-2 border-white shadow-lg"
				style:left="clamp(1rem, {cursor.clientX}px, calc(100vw - 1rem))"
				style:top="{cursor.clientY < 48 ? cursor.clientY + 16 : cursor.clientY - 48}px"
				style:background-color={hoverColor}
			></span>
		{/if}
	</dialog>
{:else if screenCaptureUrl}
	<button
		use:portal
		use:androidBackButton={closeScreenColorPicker}
		type="button"
		class="screen-color-picker touch-none fixed inset-0 z-1000 flex cursor-crosshair items-center justify-center bg-black"
		title={$LL.style.groupColors()}
		aria-label={$LL.style.groupColors()}
		onclick={applyCapturedColor}
		onmousemove={updateMagnifier}
		onpointermove={(event) => {
			if (event.pointerType !== 'mouse') updateMagnifier(event);
		}}
		onpointerdown={(event) => {
			if (event.pointerType === 'touch') updateMagnifier(event);
		}}
		onpointerup={(event) => {
			if (event.pointerType === 'touch') applyCapturedColor(event);
		}}
		onpointercancel={() => (magnifier = undefined)}
		onmouseleave={() => (magnifier = undefined)}
	>
		<img
			bind:this={screenCaptureImage}
			src={screenCaptureUrl}
			alt=""
			class="max-h-full max-w-full object-contain"
			draggable="false"
		/>
		{#if magnifier}
			<div
				class="screen-color-magnifier pointer-events-none fixed size-28 overflow-hidden rounded-full border-2 border-white shadow-lg"
				style:left="clamp(3.5rem, {magnifier.x}px, calc(100vw - 3.5rem))"
				style:top="{magnifier.y}px"
				style:background-image="url({screenCaptureUrl})"
				style:background-size={magnifier.backgroundSize}
				style:background-position={magnifier.backgroundPosition}
				aria-hidden="true"
			>
				<span class="magnifier-target absolute start-1/2 top-1/2 size-2 -translate-1/2"></span>
				<span
					class="absolute bottom-0 start-0 w-full border-t border-white bg-black/80 py-1 text-xs text-white"
				>
					{magnifier.color}
				</span>
			</div>
		{/if}
	</button>
	<button
		type="button"
		class="material-icons fixed end-3 z-[1001] size-11 rounded-full bg-black/70 text-white"
		style:top="calc(env(safe-area-inset-top) + 0.75rem)"
		aria-label={$LL.common.close()}
		use:portal
		onclick={closeScreenColorPicker}>close</button
	>
{/if}

<style>
	.preview-picker,
	.preview-picker::backdrop {
		background: transparent;
	}

	.preview-picker {
		inset: 0;
		width: 100%;
		height: 100%;
		max-width: none;
		max-height: none;
		padding: 0;
		border: none;
		overflow: hidden;
	}

	.preview-picker button {
		position: fixed;
		background: transparent;
		border: none;
		border-radius: 0;
		cursor: crosshair !important;
		box-shadow: 0 0 0 100vmax rgb(0 0 0 / 65%);
	}

	:global(body:has(.preview-picker) #preview > *) {
		visibility: hidden;
	}

	.style-color-picker {
		width: auto;
		min-width: 0;
		height: 2.1rem;
		flex: 1;
		cursor: pointer;
		border: 1px solid var(--border-color);
		border-radius: 0.5rem;
		background: var(--bg-accent);
		padding: 0.15rem;
	}

	.screen-color-magnifier {
		transform: translate(-50%, -50%);
		background-repeat: no-repeat;
		image-rendering: pixelated;
	}

	.magnifier-target {
		border: 1px solid white;
		box-shadow: 0 0 0 1px black;
	}
</style>
