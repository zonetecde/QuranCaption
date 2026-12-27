import { mount, unmount } from 'svelte';
import { isAndroid } from '$lib/platform/capabilities';
import MobileColorPicker from './MobileColorPicker.svelte';

// Laisser le nuancier suivre le pointeur sans reconstruire la scène à chaque mouvement.
const PREVIEW_INTERVAL_MS = isAndroid ? 100 : 80;

/** @param {HTMLInputElement} input Nuancier de l'inspecteur.
 * @param {(color: string) => void} apply Mise à jour du document et de la prévisualisation.
 * @returns {{destroy: () => void}} Nettoyage du nuancier et de la mise à jour différée.
 */
export function pickColor(input: HTMLInputElement, apply: (color: string) => void) {
	let dismiss: (() => void) | undefined;
	let timer: number | undefined;
	let pending: string | undefined;
	let last: string | undefined;
	let lastTime = -Infinity;

	/** Publie seulement la dernière teinte du geste. @returns {void} */
	function flush(): void {
		window.clearTimeout(timer);
		timer = undefined;
		const color = pending;
		pending = undefined;
		if (!color || color === last || !input.isConnected) return;
		last = color;
		lastTime = performance.now();
		apply(color);
	}

	/** Affiche immédiatement la première teinte, puis espace les suivantes. @returns {void} */
	function queue(): void {
		pending = input.value;
		const delay = lastTime + PREVIEW_INTERVAL_MS - performance.now();
		if (delay <= 0) flush();
		else timer ??= window.setTimeout(flush, delay);
	}

	/** Abandonne la valeur en attente et prépare le prochain geste. @returns {void} */
	function reset(): void {
		window.clearTimeout(timer);
		timer = undefined;
		pending = last = undefined;
		lastTime = -Infinity;
	}

	/** Applique la valeur finale avant la clôture de la transaction d'historique. @returns {void} */
	function finish(): void {
		flush();
		reset();
	}

	/** @param {MouseEvent} event Ouverture du nuancier. @returns {void} */
	function open(event: MouseEvent): void {
		event.preventDefault();
		if (dismiss) return;
		const initial = input.value;
		let edited = false;

		/** @param {string} color Couleur affichée dans la roue. @returns {void} */
		function preview(color: string): void {
			if (!input.isConnected || input.value === color) return;
			edited = true;
			input.value = color;
			input.dispatchEvent(new Event('input', { bubbles: true }));
		}

		/** @param {string} [color] Valeur validée, absente en cas d'annulation. @returns {void} */
		function close(color?: string): void {
			if (!dismiss) return;
			dismiss = undefined;
			void unmount(picker);
			if (color) preview(color);
			if (!edited) return;
			if (!color || color === initial) {
				input.value = initial;
				input.dispatchEvent(new Event('cancel'));
			} else input.dispatchEvent(new Event('change', { bubbles: true }));
		}

		const picker = mount(MobileColorPicker, {
			target: document.body,
			props: { value: initial, preview, close }
		});
		dismiss = close;
	}

	const listeners = new AbortController();
	const options = { signal: listeners.signal };
	if (isAndroid) input.addEventListener('click', open, options);
	input.addEventListener('input', queue, options);
	input.addEventListener('change', finish, { ...options, capture: true });
	input.addEventListener('blur', finish, { ...options, capture: true });
	input.addEventListener('cancel', reset, options);
	input.addEventListener('scrubcancel', reset, options);
	return {
		/** Ferme aussi la roue si le champ disparaît. @returns {void} */
		destroy() {
			listeners.abort();
			reset();
			dismiss?.();
		}
	};
}
