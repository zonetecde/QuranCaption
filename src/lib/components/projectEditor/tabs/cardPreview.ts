import { holdTouch } from '../timeline/timelineDrag';

type Preview = {
	hover: boolean;
	show: (held: boolean) => void;
	clear: () => void;
	disabled?: boolean;
};
/**
 * Un aperçu appartient à la carte qui l’a lancé. Le maintien tactile reste
 * disponible sur les tablettes qui utilisent la disposition de bureau.
 * @param {HTMLButtonElement} node Vignette interactive.
 * @param {Preview} options Gestionnaires temporaires, sans écriture dans le projet.
 * @returns {{update:(next:Preview)=>void,destroy:()=>void}} Arrêt au démontage.
 */
export function cardPreview(node: HTMLButtonElement, options: Preview) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let cancelHold: (() => void) | undefined;
	let active: (() => void) | undefined;
	/** @returns {void} Arrête uniquement la projection lancée par cette carte. */
	function stop(): void {
		clearTimeout(timer);
		window.removeEventListener('blur', stop);
		window.removeEventListener('orientationchange', stop);
		const clear = active;
		active = undefined;
		clear?.();
		const cancel = cancelHold;
		cancelHold = undefined;
		cancel?.();
	}
	/** @param {boolean} held Contact maintenu. @returns {boolean} Aperçu démarré. */
	function show(held: boolean): boolean {
		if (
			options.disabled ||
			!node.isConnected ||
			node.matches(':disabled') ||
			node.closest('[inert]')
		)
			return false;
		active = options.clear;
		options.show(held);
		return true;
	}
	/** @param {PointerEvent|FocusEvent} event Survol ou focus clavier. @returns {void} */
	function enter(event: PointerEvent | FocusEvent): void {
		if (
			!options.hover ||
			options.disabled ||
			cancelHold ||
			(event instanceof PointerEvent
				? event.pointerType === 'touch' || event.buttons
				: !node.matches(':focus-visible'))
		)
			return;
		stop();
		window.addEventListener('blur', stop, { once: true });
		window.addEventListener('orientationchange', stop, { once: true });
		timer = setTimeout(() => show(false), 110);
	}
	/** @param {PointerEvent} event Premier contact. @returns {void} */
	function down(event: PointerEvent): void {
		stop();
		if (event.pointerType !== 'touch' || !event.isPrimary || options.disabled) return;
		cancelHold = holdTouch(event, node, 400, (signal) => {
			signal.addEventListener('abort', stop, { once: true });
			return show(true);
		});
	}
	const binding = new AbortController();
	const listeners = { signal: binding.signal };
	node.addEventListener('pointerenter', enter, listeners);
	node.addEventListener('focus', enter, listeners);
	node.addEventListener('pointerdown', down, listeners);
	for (const type of ['pointerleave', 'pointerup', 'pointercancel', 'blur', 'click'])
		node.addEventListener(type, stop, listeners);
	return {
		update(next: Preview) {
			if (options.hover !== next.hover || next.disabled) stop();
			options = next;
		},
		destroy() {
			binding.abort();
			stop();
		}
	};
}
