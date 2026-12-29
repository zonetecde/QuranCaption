import { desktopShortcuts } from '$lib/platform/capabilities';
import { captureKey, shortcutPriority } from './shortcutKeys';

interface Shortcut {
	key: { keys: string[]; readonly id?: string };
	onKeyDown: (event: KeyboardEvent) => void;
	onKeyUp?: (event: KeyboardEvent) => void;
	cancel?: () => void;
	enabled?: (event: KeyboardEvent) => boolean;
	priority?: number | ((event: KeyboardEvent) => number);
	repeat?: boolean;
	allowInInput?: boolean;
	allowOnButton?: boolean;
	overlay?: boolean;
	modal?: boolean;
}

/** @param {string} selector Surfaces susceptibles de capter les raccourcis.
 * @returns {boolean} Au moins une surface est visible et interactive. */
function hasActiveSurface(selector: string): boolean {
	return Array.from(document.querySelectorAll(selector)).some((surface) => {
		if (surface.closest('[hidden],[inert],[aria-hidden="true"],dialog:not([open])')) return false;
		if (getComputedStyle(surface).visibility !== 'visible') return false;
		// Une modale en display: contents peut ne pas avoir de rectangle propre.
		for (let node: Element | null = surface; node; node = node.parentElement) {
			if (getComputedStyle(node).display === 'none') return false;
		}
		return true;
	});
}

/** Routage des commandes montées. Chaque inscription garde sa propre durée de vie. */
class ShortcutService {
	private static bindings = new Set<Shortcut>();
	private static held = new Map<string, Shortcut>();
	private static listeners?: AbortController;

	/** @returns {void} Installe un seul jeu d'écouteurs desktop après les contrôles locaux. */
	static init(): void {
		if (!desktopShortcuts || this.listeners || typeof window === 'undefined') return;
		this.listeners = new AbortController();
		const { signal } = this.listeners;
		window.addEventListener('keydown', (event) => this.handleKeyDown(event), { signal });
		window.addEventListener('keyup', (event) => this.handleKeyUp(event), { capture: true, signal });
		window.addEventListener('blur', () => this.cancelHeld(), { signal });
		document.addEventListener(
			'visibilitychange',
			() => {
				if (document.hidden) this.cancelHeld();
			},
			{ signal }
		);
	}

	/** @returns {void} Annule les appuis et retire les écouteurs. */
	static cleanup(): void {
		this.listeners?.abort();
		this.listeners = undefined;
		this.cancelHeld();
		this.bindings.clear();
	}

	/** @param {Shortcut} [binding] Inscription retirée, ou toutes lors d'une interruption. @returns {void} */
	private static cancelHeld(binding?: Shortcut): void {
		for (const [code, active] of this.held) {
			if (binding && binding !== active) continue;
			this.held.delete(code);
			if (![...this.held.values()].includes(active)) active.cancel?.();
		}
	}

	/** @param {KeyboardEvent} event Appui natif. @returns {void} Exécute la commande active la plus spécifique. */
	private static handleKeyDown(event: KeyboardEvent): void {
		if (event.defaultPrevented || !this.bindings.size) return;
		const key = captureKey(event);
		if (!key) return;
		const node = event.target instanceof Element ? event.target : null;
		const button =
			(key === 'space' || key === 'enter') &&
			node
				?.closest('button,[role=button]')
				?.matches(':not([data-bin-asset],[data-shortcut-surface])');
		if (
			node?.closest(
				'[data-shortcut-capture], [role="menu"], [role="listbox"]:not([data-shortcut-surface])'
			) ||
			hasActiveSurface('[role="menu"],[data-shortcut-capture]')
		)
			return;
		const modal = hasActiveSurface('.modal-wrapper,[role="dialog"],dialog[open]');
		const overlay = hasActiveSurface('[data-shortcut-overlay]');
		const input = !!node?.closest(
			'input,textarea,select,[contenteditable]:not([contenteditable=false]),[role="textbox"],[role="combobox"]'
		);
		let winner: Shortcut | undefined;
		let best = -Infinity;
		let ambiguous = false;
		for (const binding of this.bindings) {
			if (!binding.key.keys.some((value) => value.toLowerCase() === key)) continue;
			// Sur le fond d’une modale, Espace reste disponible si elle n’a pas sa propre commande.
			const playInDialog =
				modal &&
				key === 'space' &&
				binding.key.id === 'PLAY_PAUSE' &&
				(!node || node.matches('body,dialog,.modal-wrapper,[role="dialog"]'));
			if (
				(!playInDialog && binding.key.id !== 'FIND_FEATURE' && modal !== !!binding.modal) ||
				(overlay && !binding.overlay && !modal) ||
				(input && !binding.allowInInput) ||
				(button && !binding.allowOnButton) ||
				(binding.enabled && !binding.enabled(event))
			)
				continue;
			const priority = playInDialog
				? Number.MIN_SAFE_INTEGER
				: typeof binding.priority === 'function'
					? binding.priority(event)
					: (binding.priority ?? shortcutPriority(binding.key.id ?? ''));
			// À priorité égale, l’identifiant stable prime sur l’ordre de montage des composants.
			const id = binding.key.id;
			const current = winner?.key.id;
			if (
				priority > best ||
				(priority === best && id !== undefined && (current === undefined || id < current))
			) {
				winner = binding;
				best = priority;
				ambiguous = false;
			} else if (priority === best && id === current) {
				// Deux inscriptions indiscernables ne doivent pas déclencher une action arbitraire.
				ambiguous = true;
			}
		}
		if (!winner || ambiguous) return;
		event.preventDefault();
		if (event.repeat && !winner.repeat) return;
		if (winner.onKeyUp || winner.cancel) {
			const code = event.code || event.key.toLowerCase();
			if (this.held.has(code)) return;
			const active = [...this.held.values()].includes(winner);
			this.held.set(code, winner);
			if (active) return;
		}
		winner.onKeyDown(event);
	}

	/** @param {KeyboardEvent} event Relâchement, même après changement de focus ou de modificateurs. @returns {void} */
	private static handleKeyUp(event: KeyboardEvent): void {
		const code = event.code || event.key?.toLowerCase();
		const binding = this.held.get(code);
		if (!binding) return;
		this.held.delete(code);
		if (![...this.held.values()].includes(binding)) binding.onKeyUp?.(event);
	}

	/** @param {Shortcut} binding Action et gardes locales. @returns {() => void} Désinscription ciblée. */
	static registerShortcut(binding: Shortcut): () => void {
		if (!desktopShortcuts) return () => {};
		this.init();
		this.bindings.add(binding);
		return () => {
			this.bindings.delete(binding);
			this.cancelHeld(binding);
		};
	}

	/** @param {Shortcut[]} bindings Commandes d'un composant. @returns {() => void} Nettoyage au démontage. */
	static registerShortcuts(bindings: Shortcut[]): () => void {
		const remove = bindings.map((binding) => this.registerShortcut(binding));
		return () => remove.forEach((dispose) => dispose());
	}
}

export default ShortcutService;
