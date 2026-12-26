import { createContext } from 'svelte';
import { display } from '$lib/runes/display.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { panelContext } from '../panelContext.svelte';
import { holdTouch } from '../timeline/timelineDrag';

export type CardActions = { inspect: () => void; remove?: () => void };
type Menu = (event: MouseEvent, actions: CardActions) => void;
const [getCardMenu, setCardMenu, hasCardMenu] = createContext<Menu>();
export { setCardMenu };

// Un seul aperçu par projet, même quand la souris et le clavier visent deux cartes.
const owners = new WeakMap<object, () => void>();

/** @returns {ReturnType<typeof panelContext>} Préférence commune aux bibliothèques du projet. */
export function libraryPreview() {
	return panelContext(globalState.currentProject!, 'library-preview');
}

/** @returns {void} Arrête aussi un survol dont le délai n’est pas encore écoulé. */
export function toggleLibraryPreview(): void {
	const preview = libraryPreview();
	preview.hover = !preview.hover;
	if (!preview.hover) owners.get(preview)?.();
}

/** @param {MouseEvent} event Activation de la vignette. @returns {boolean} Geste tactile ou commande compacte. */
export function isCardTap(event: MouseEvent): boolean {
	return display.compact || (event instanceof PointerEvent && event.pointerType === 'touch');
}

type Preview = {
	clear: () => void;
	disabled?: boolean;
	/** Le clic transforme cet aperçu en brouillon sans interrompre son chargement. */
	preserveOnClick?: boolean;
	apply?: () => void;
	actions?: CardActions;
} & (
	| { show: (held: boolean) => void; scrub?: never }
	| { scrub: (position: number) => void; show?: never }
);

/** @returns {ReturnType<typeof cardPreview.bind>} Action liée au menu de l’éditeur qui contient les vignettes. */
export function createCardPreview() {
	const menu = hasCardMenu() ? getCardMenu() : undefined;
	return cardPreview.bind(null, menu);
}

/**
 * @param {Menu|undefined} menu Menu des effets appliqués.
 * @param {HTMLButtonElement} node Vignette interactive.
 * @param {Preview} options Gestionnaires de la vignette.
 * @returns {{update:(next:Preview)=>void,destroy:()=>void}} Arrêt au démontage.
 */
function cardPreview(menu: Menu | undefined, node: HTMLButtonElement, options: Preview) {
	const preview = libraryPreview();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let cancelHold: (() => void) | undefined;
	let active: (() => void) | undefined;

	/** @returns {boolean} Tient compte des verrous posés sur la carte ou son groupe. */
	function available(): boolean {
		return (
			!options.disabled &&
			node.isConnected &&
			!node.matches(':disabled') &&
			!node.closest('[inert]')
		);
	}

	/** @param {Event} [event] Fin du geste. @returns {void} Arrête uniquement la projection de cette carte. */
	function stop(event?: Event): void {
		if (
			active &&
			!cancelHold &&
			options.preserveOnClick &&
			event &&
			['pointerdown', 'pointerup', 'click'].includes(event.type)
		)
			return;
		if (owners.get(preview) === stop) owners.delete(preview);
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

	/** @returns {void} Libère la carte précédente avant de programmer l’aperçu. */
	function claim(): void {
		owners.get(preview)?.();
		owners.set(preview, stop);
		window.addEventListener('blur', stop, { once: true });
		window.addEventListener('orientationchange', stop, { once: true });
	}

	/** @param {boolean} held Contact maintenu. @param {number} [position] Progression d’une transition. @returns {boolean} Aperçu démarré. */
	function show(held: boolean, position = 0.5): boolean {
		if (!available() || (!held && !preview.hover)) return false;
		active = options.clear;
		if (options.scrub) options.scrub(position);
		else options.show(held);
		return true;
	}

	/** @param {PointerEvent|FocusEvent} event Survol ou focus clavier. @returns {void} */
	function enter(event: PointerEvent | FocusEvent): void {
		if (!preview.hover || options.disabled || cancelHold) return;
		if (event instanceof PointerEvent) {
			if (event.pointerType === 'touch' || event.buttons) return;
			if (options.scrub) {
				const rect = node.getBoundingClientRect();
				if (!rect.width) return;
				if (owners.get(preview) !== stop) claim();
				clearTimeout(timer);
				show(false, (event.clientX - rect.left) / rect.width);
				return;
			}
		} else if (!node.matches(':focus-visible')) return;
		claim();
		timer = setTimeout(() => show(false), 110);
	}

	/** @param {PointerEvent} event Premier contact. @returns {void} */
	function down(event: PointerEvent): void {
		stop(event.pointerType === 'touch' ? undefined : event);
		if (event.pointerType !== 'touch' || !event.isPrimary || options.scrub || !available()) return;
		// Empêche le focus simulé au relâchement de refermer le menu tactile.
		if (options.actions && menu) event.preventDefault();
		claim();
		cancelHold = holdTouch(event, node, 400, (signal) => {
			signal.addEventListener('abort', stop, { once: true });
			if (!available()) return false;
			if (options.actions && menu) {
				// Le menu prend le focus. Le maintien doit continuer à consommer le clic jusqu’au relâchement.
				cancelHold = undefined;
				menu(event, options.actions);
				return true;
			}
			return show(true);
		});
	}

	/** @param {MouseEvent} event Clic ou activation au clavier. @returns {void} Ne retire que la sélection active. */
	function activate(event: MouseEvent): void {
		if (event.defaultPrevented || !available()) return;
		const { actions, apply } = options;
		if (!actions || node.ariaPressed !== 'true') apply?.();
		else if (actions.remove && isCardTap(event)) actions.remove();
		else actions.inspect();
	}

	/** @param {Preview} next État courant. @returns {void} Le menu annoncé correspond aux actions disponibles. */
	function update(next: Preview): void {
		if (next.disabled || !!options.actions !== !!next.actions) stop();
		options = next;
		if (options.actions && menu) node.setAttribute('aria-haspopup', 'menu');
		else node.removeAttribute('aria-haspopup');
	}

	const binding = new AbortController();
	const listeners = { signal: binding.signal };
	update(options);
	node.addEventListener(options.scrub ? 'pointermove' : 'pointerenter', enter, listeners);
	node.addEventListener('focus', enter, listeners);
	node.addEventListener('pointerdown', down, listeners);
	node.addEventListener(
		'contextmenu',
		(event) => {
			if (event.defaultPrevented || !options.actions || !menu || !available()) return;
			stop();
			menu(event, options.actions);
		},
		listeners
	);
	for (const type of ['pointerleave', 'pointerup', 'pointercancel', 'blur', 'click'])
		node.addEventListener(type, stop, listeners);
	if (options.apply) node.addEventListener('click', activate, listeners);
	return {
		update,
		destroy() {
			binding.abort();
			stop();
		}
	};
}
