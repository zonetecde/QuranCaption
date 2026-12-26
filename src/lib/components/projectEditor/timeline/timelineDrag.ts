import toast from 'svelte-5-french-toast';
import { actionDescription } from '$lib/i18n/shortcutKey';
import ShortcutService from '$lib/services/shortcuts/ShortcutService';
import { desktopShortcuts } from '$lib/platform/capabilities';
import { getContext, onDestroy } from 'svelte';
import type { Clip } from '$lib/classes/timeline/clips/Clip.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { editorSignal, getProjectSession } from '$lib/editor/session/projectSession';

export interface TimelineTools {
	multiple: boolean;
	transferWords: boolean;
	resizingSubtitleId?: number;
	hoveredClip?: Clip;
}

/** Lit les modes de sélection et de redimensionnement de cette timeline.
 * @returns {TimelineTools | undefined} Modes actifs, absents sur un clip isolé.
 */
export function timelineTools(): TimelineTools | undefined {
	return getContext<TimelineTools>('timeline-tools');
}

type Drag = {
	vertical?: boolean;
	bothAxes?: boolean;
	cancel?: () => void;
	label?: string;
	keepCursor?: boolean;
	start?: () => void;
	move: (event: PointerEvent) => void;
	end?: (up?: PointerEvent) => void;
};

/**
 * Suit un seul pointeur. Le second doigt rend la main au zoom, sans ouvrir de transaction
 * pour un simple toucher. La virtualisation peut démonter le clip avant le relâchement.
 * @returns {(down: PointerEvent, drag: Drag) => void} Gestionnaire d'appui du clip.
 */
export function createTimelineDrag() {
	let release: (() => void) | undefined;
	onDestroy(() => release?.());
	return (down: PointerEvent, drag: Drag): void => {
		if (down.button !== 0 || (down.pointerType === 'touch' && !down.isPrimary) || release) return;
		const listeners = new AbortController();
		const options = { signal: listeners.signal, capture: true };
		const project = globalState.currentProject;
		if (!project) return;
		const { history } = getProjectSession(project);
		let active = false;

		const state = globalState.getTimelineState;
		/** Finishes once, even if the clip disappears.
		 * @param {PointerEvent} [up] Present only for an actual release.
		 * @returns {void}
		 */
		function finish(up?: PointerEvent): void {
			if (listeners.signal.aborted) return;
			const cancelled = !up;
			listeners.abort();
			release = undefined;
			if (!active) return;
			try {
				if (cancelled && drag.cancel) drag.cancel();
				else drag.end?.(up);
			} finally {
				state.showCursor = true;
				if (drag.label) {
					if (cancelled) history.cancel();
					else history.commit();
				}
			}
		}
		release = finish;
		editorSignal(project)?.addEventListener('abort', () => finish(), { signal: listeners.signal });
		document.addEventListener(
			'pointermove',
			(event) => {
				if (event.pointerId !== down.pointerId || event.defaultPrevented) return;
				if (!active) {
					const dx = Math.abs(event.clientX - down.clientX);
					const dy = Math.abs(event.clientY - down.clientY);
					const distance = drag.bothAxes ? Math.max(dx, dy) : drag.vertical ? dy : dx;
					if (distance < (down.pointerType === 'touch' ? 6 : 1)) return;
					active = true;
					if (drag.label) history.begin(drag.label);
					if (!drag.keepCursor) state.showCursor = false;
					drag.start?.();
				}
				drag.move(event);
			},
			options
		);
		/** Termine uniquement le geste du pointeur propriétaire.
		 * @param {PointerEvent} event Relâchement ou annulation système.
		 * @returns {void}
		 */
		function up(event: PointerEvent): void {
			if (event.pointerId !== down.pointerId) return;
			// Le clic synthétique qui suit un glissement ne doit ni sélectionner ni déplacer le curseur.

			if (active && event.type === 'pointerup') suppressTimelineClick();
			finish(event.type === 'pointerup' ? event : undefined);
		}
		document.addEventListener('pointerup', up, options);
		document.addEventListener('pointercancel', up, options);
		document.addEventListener(
			'pointerdown',
			(event) => {
				if (event.pointerId !== down.pointerId) finish();
			},
			options
		);
		if (desktopShortcuts && globalState.settings && (drag.label || drag.cancel)) {
			const unregister = ShortcutService.registerShortcut({
				key: globalState.settings.shortcuts.MONTAGE.CANCEL_DRAG,
				priority: 50,
				enabled: () => active,
				onKeyDown: () => {
					finish();
				}
			});
			listeners.signal.addEventListener('abort', unregister);
		}
		// Un transfert de focus entre contrôles ne termine pas le glissement.
		window.addEventListener('blur', () => finish(), { signal: listeners.signal });
	};
}

let helpTimeout: ReturnType<typeof setTimeout>;

/** Affiche l'aide d'une commande tactile sans activer le bouton au relâchement.
 * @param {PointerEvent} down Appui initial sur la barre ou le panneau.
 * @returns {void}
 */
export function holdHelp(down: PointerEvent): void {
	if (down.pointerType !== 'touch' || !down.isPrimary || !(down.target instanceof Element)) return;
	const button = down.target.closest<HTMLElement>('button, label[data-help]');
	if (!button) return;
	holdTouch(down, button, 450, () => {
		const command = button.dataset.command;
		const help =
			button.dataset.help ||
			(command && actionDescription(command)) ||
			button.title ||
			button.getAttribute('aria-label') ||
			button.innerText;
		if (!help) return false;
		// La bibliothèque ne réarme pas son délai quand on réutilise le même identifiant.
		clearTimeout(helpTimeout);
		const id = toast(help, { id: 'editor-touch-help', duration: Infinity });
		helpTimeout = setTimeout(() => toast.remove(id), 3000);
		return true;
	});
}

/** Partage le délai et l’annulation des appuis longs entre l’aide et les aperçus.
 * @param {PointerEvent} down Contact initial.
 * @param {HTMLElement} button Commande visée.
 * @param {number} delay Délai en millisecondes.
 * @param {(signal: AbortSignal) => boolean} show Indique si l’appui doit consommer le clic.
 * @returns {()=>void} Annule le maintien si sa cible disparaît.
 */
export function holdTouch(
	down: PointerEvent,
	button: HTMLElement,
	delay: number,
	show: (signal: AbortSignal) => boolean
): () => void {
	const session = new AbortController();
	const options = { capture: true, signal: session.signal };
	let shown = false;
	const timer = setTimeout(() => {
		if (!button.isConnected) return session.abort();
		shown = show(session.signal);
		// Intercepter le clic avant que le menu tactile ne monte ses écouteurs.
		if (shown) suppressTimelineClick(session.signal);
	}, delay);
	session.signal.onabort = () => clearTimeout(timer);
	window.addEventListener(
		'pointermove',
		(event) => {
			if (!shown && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 8)
				session.abort();
		},
		options
	);
	window.addEventListener(
		'pointerup',
		() => {
			session.abort();
		},
		options
	);
	window.addEventListener('contextmenu', (event) => event.preventDefault(), options);
	window.addEventListener('blur', () => session.abort(), { signal: session.signal });
	for (const type of ['pointercancel', 'pointerdown', 'orientationchange'])
		window.addEventListener(type, () => session.abort(), options);
	return () => session.abort();
}

/** Ignore le clic de compatibilité après édition, jusqu'à la prochaine interaction.
 * @param {AbortSignal} [hold] Attend la fin du maintien avant de démarrer le délai de sécurité.
 * @returns {void}
 */
export function suppressTimelineClick(hold?: AbortSignal): void {
	const controller = new AbortController();
	const options = { capture: true, signal: controller.signal };
	window.addEventListener(
		'click',
		(event) => {
			controller.abort();
			if (event.detail === 0 && !(event instanceof PointerEvent && event.pointerType)) return;
			event.stopImmediatePropagation();
			event.preventDefault();
		},
		options
	);
	window.addEventListener('pointerdown', () => controller.abort(), options);
	if (hold)
		hold.addEventListener('abort', () => setTimeout(() => controller.abort(), 500), { once: true });
	else setTimeout(() => controller.abort(), 500);
}

/** Conserve le défilement natif jusqu’à l’appui long, puis réserve le geste au glissement.
 * @param {PointerEvent} down Contact initial.
 * @param {() => void} start Active le déplacement.
 * @param {() => void} [finish] Nettoyage au relâchement ou à l’annulation.
 * @returns {void}
 */
export function holdForDrag(down: PointerEvent, start: () => void, finish?: () => void): void {
	if (!down.isPrimary || down.button !== 0 || !(down.target instanceof Element)) return;
	const source = down.target;
	const session = new AbortController();
	const options = { capture: true, signal: session.signal };
	let held = false;
	const timer = setTimeout(() => {
		if (!source.isConnected) return session.abort();
		held = true;
		start();
	}, 270);
	session.signal.onabort = () => {
		clearTimeout(timer);
		finish?.();
	};
	window.addEventListener(
		'pointermove',
		(event) => {
			if (!held && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 8)
				session.abort();
		},
		options
	);
	source.addEventListener(
		'touchmove',
		(event) => {
			if (held && event.cancelable) event.preventDefault();
		},
		{ ...options, passive: false }
	);
	window.addEventListener(
		'contextmenu',
		(event) => {
			event.preventDefault();
			event.stopImmediatePropagation();
		},
		options
	);
	window.addEventListener(
		'pointerup',
		() => {
			if (held) suppressTimelineClick();
			session.abort();
		},
		options
	);
	window.addEventListener('blur', () => session.abort(), { signal: session.signal });
	for (const type of ['pointercancel', 'pointerdown'])
		window.addEventListener(type, () => session.abort(), options);
}
