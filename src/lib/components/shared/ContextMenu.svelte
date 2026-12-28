<script lang="ts">
	import type { Snippet } from 'svelte';
	import { on } from 'svelte/events';
	import { get } from 'svelte/store';
	import LL from '$lib/i18n/i18n-svelte';
	import { display } from '$lib/runes/display.svelte';
	import { isMobile } from '$lib/platform/capabilities';
	import MobileSheetHeader from './MobileSheetHeader.svelte';
	import { currentMenu } from '$lib/components/shared/contextMenu';

	let {
		children,
		matchTriggerWidth = false,
		typeahead = false
	}: { children: Snippet; matchTriggerWidth?: boolean; typeahead?: boolean } = $props();
	type Anchor = { trigger: HTMLElement | null; x: number; y: number; keyboard: boolean };
	let anchor = $state.raw<Anchor | null>(null);
	const sheet = $derived(isMobile && display.touchControls);
	let expanded = $state(false);
	let sheetOffset = $state(0);

	/**
	 * Bascule le menu au clic sur son bouton ou le place au point du clic droit.
	 * @param {MouseEvent} event Événement d'ouverture.
	 * @returns {void}
	 */
	export function show(event: MouseEvent): void {
		event.preventDefault();
		expanded = false;
		sheetOffset = 0;
		const trigger =
			event.type === 'click' && event.currentTarget instanceof HTMLElement
				? event.currentTarget
				: null;
		anchor =
			trigger && trigger === anchor?.trigger
				? null
				: {
						trigger,
						x: event.clientX,
						y: event.clientY,
						keyboard: !!trigger && event.detail === 0
					};
	}

	/** Ferme ce menu depuis son composant parent.
	 * @returns {void}
	 */
	export function close(): void {
		anchor = null;
	}

	/**
	 * Isole le menu des conteneurs défilants et limite les écouteurs à sa durée de vie.
	 * @param {HTMLElement} node Liste des actions ouvertes.
	 * @returns {{ destroy: () => void }} Nettoyage lors de la fermeture ou du démontage.
	 */
	function mount(node: HTMLElement): { destroy: () => void } {
		const origin = anchor!;
		const { trigger, x, y } = origin;
		const previous = trigger ?? document.activeElement;
		const controller = new AbortController();
		const { signal } = controller;
		// Une boîte de dialogue modale rend inaccessibles les menus placés dans le reste de la page.
		// Un sélecteur imbriqué conserve le menu parent ouvert après le choix.
		const parent = typeahead ? trigger?.closest<HTMLElement>('.context-menu') : null;
		(parent ?? trigger?.closest('dialog[open]') ?? document.body).appendChild(node);
		trigger?.setAttribute('aria-expanded', 'true');
		if (!parent) currentMenu.set(node);
		const unsubscribe = currentMenu.subscribe((active) => {
			if (active !== (parent ?? node) && anchor === origin) anchor = null;
		});

		/** Ajuste le menu aux bords de la fenêtre, y compris si son contenu change.
		 * @returns {void}
		 */
		function position(): void {
			if (display.touchControls) return;
			const rect = trigger?.getBoundingClientRect();
			if (matchTriggerWidth && rect) node.style.width = rect.width + 'px';
			const left = rect?.left ?? x;
			let top = rect ? rect.bottom + 3 : y;
			if (rect && top + node.offsetHeight > window.innerHeight - 6) {
				top = rect.top - node.offsetHeight - 3;
			}
			node.style.left =
				Math.max(6, Math.min(left, window.innerWidth - node.offsetWidth - 6)) + 'px';
			node.style.top =
				Math.max(6, Math.min(top, window.innerHeight - node.offsetHeight - 6)) + 'px';
		}

		/** Laisse le bouton gérer lui-même le second clic.
		 * @param {Event} event Interaction capturée avant les gestionnaires de l'éditeur.
		 * @returns {void}
		 */
		function dismissOutside(event: Event): void {
			// L'appui long est déjà traité avant le menu natif d'Android.
			if (
				event.type === 'contextmenu' &&
				event instanceof PointerEvent &&
				event.pointerType === 'touch'
			)
				return;
			const path = event.composedPath();
			if (path.includes(node)) return;
			if (trigger && path.includes(trigger) && event.type !== 'contextmenu') return;
			// Le suivi de lecture fait défiler la timeline sans déplacer les boutons des autres panneaux.
			if (
				event.type === 'scroll' &&
				trigger &&
				event.target instanceof Element &&
				!event.target.contains(trigger)
			)
				return;
			close();
		}

		let prefix = '';
		let lastKey = 0;
		/** Parcourt les actions disponibles sans détourner les touches des champs intégrés.
		 * @param {KeyboardEvent} event Touche reçue par le menu.
		 * @returns {void}
		 */
		function navigate(event: KeyboardEvent): void {
			event.stopPropagation();
			if (event.defaultPrevented || event.isComposing) return;
			if (
				event.key === 'Escape' ||
				(event.key === 'Tab' &&
					(typeahead || !node.querySelector('input, select, textarea, [contenteditable=true]')))
			) {
				if (event.key === 'Escape') event.preventDefault();
				close();
				if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
				return;
			}
			const search = typeahead && event.target instanceof HTMLInputElement;
			const typing =
				typeahead &&
				!search &&
				event.key.length === 1 &&
				event.key !== ' ' &&
				!event.ctrlKey &&
				!event.metaKey &&
				!event.altKey;
			if (search) {
				if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
			} else {
				if (!typing && !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
				if (
					event.target !== node &&
					!(event.target instanceof Element && event.target.matches('[role=menuitem]'))
				)
					return;
			}
			event.preventDefault();
			const menu =
				event.target instanceof Element ? (event.target.closest('[role=menu]') ?? node) : node;
			const items = Array.from(
				menu.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)')
			).filter((item) => item.closest('[role=menu]') === menu);
			const index = items.findIndex((item) => item === document.activeElement);
			if (!items.length) return;
			if (typing) {
				const letter = event.key.toLocaleLowerCase();
				prefix = (event.timeStamp - lastKey < 800 ? prefix : '') + letter;
				lastKey = event.timeStamp;
				const match = items.find((item) =>
					item.textContent?.trim().toLocaleLowerCase().startsWith(prefix)
				);
				match?.focus();
				return;
			}
			prefix = '';
			if (search && event.key === 'Enter') return items[0].click();
			const last = items.length - 1;
			let next = index + 1;
			if (event.key === 'Home') next = 0;
			if (event.key === 'End') next = last;
			if (event.key === 'ArrowUp') next = index <= 0 ? last : index - 1;
			items[next % items.length].focus();
		}

		for (const type of ['pointerdown', 'click', 'contextmenu', 'focusin', 'scroll']) {
			window.addEventListener(type, dismissOutside, { capture: true, signal });
		}
		window.addEventListener('blur', close, { signal });
		window.addEventListener('resize', close, { signal });
		document.addEventListener('visibilitychange', close, { signal });
		on(node, 'keydown', navigate, { signal });
		on(node, 'keyup', (event) => event.stopPropagation(), { signal });
		const observer = new ResizeObserver(position);
		observer.observe(node);
		position();
		const first =
			origin.keyboard &&
			((typeahead && node.querySelector<HTMLElement>('input[type=search]')) ||
				node.querySelector<HTMLElement>('[role=menuitem]:not(:disabled)'));
		(first || node).focus({ preventScroll: true });

		return {
			/** Libère les ressources du menu. @returns {void} */
			destroy() {
				controller.abort();
				observer.disconnect();
				unsubscribe();
				if (get(currentMenu) === node) currentMenu.set(null);
				trigger?.setAttribute('aria-expanded', 'false');
				node.remove();
			}
		};
	}
</script>

{#if anchor}
	{#key anchor}
		<ul
			use:mount
			role="menu"
			tabindex="-1"
			aria-label={$LL.common.actions()}
			class="context-menu"
			class:touch={display.touchControls}
			class:mobile-editor-sheet={sheet}
			class:expanded={sheet && expanded}
			class:is-dragging={!!sheetOffset}
			style:transform={sheetOffset ? 'translateY(' + sheetOffset + 'px)' : undefined}
		>
			{#if sheet}
				<li role="presentation" class="menu-header">
					<MobileSheetHeader
						title={anchor.trigger?.getAttribute('aria-label') ||
							anchor.trigger?.title ||
							$LL.common.actions()}
						{close}
						bind:expanded
						bind:sheetOffset
					/>
				</li>
			{/if}
			{@render children()}
		</ul>
	{/key}
{/if}
