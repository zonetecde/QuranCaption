<script lang="ts">
	import { tick, type Snippet } from 'svelte';
	import { on } from 'svelte/events';
	import { display } from '$lib/runes/display.svelte';
	import Icon from './Icon.svelte';
	import { currentMenu } from '$lib/components/shared/contextMenu';
	import { shortcutLabel } from '$lib/i18n/shortcutKey';

	let {
		children,
		submenu,
		submenuLabel,
		onclick,
		shortcut,
		autoclose = true,
		disabled,
		title
	}: {
		children: Snippet;
		submenu?: Snippet;
		submenuLabel?: string;
		onclick?: (event: MouseEvent) => void;
		shortcut?: string | string[];
		autoclose?: boolean;
		disabled?: boolean;
		title?: string;
	} = $props();

	const label = $derived(shortcutLabel(shortcut));
	let expanded = $state(false);
	let timer: ReturnType<typeof setTimeout>;
	const inline = $derived(display.touchControls);

	/** Gère le survol et les flèches uniquement sur les lignes avec sous-menu.
	 * @param {HTMLElement} row Ligne parente.
	 * @returns {void | { destroy: () => void }} Libération des écouteurs et du délai.
	 */
	function branch(row: HTMLElement) {
		if (!submenu) return;
		const controller = new AbortController();
		const { signal } = controller;
		on(
			row,
			'pointerenter',
			(event) => {
				if (inline || disabled || event.pointerType === 'touch') return;
				clearTimeout(timer);
				timer = setTimeout(() => (expanded = true), 150);
			},
			{ signal }
		);
		on(
			row,
			'pointerleave',
			(event) => {
				if (inline || event.pointerType === 'touch') return;
				clearTimeout(timer);
				timer = setTimeout(() => (expanded = false), 150);
			},
			{ signal }
		);
		on(
			row,
			'focusout',
			(event) => {
				if (event.relatedTarget instanceof Node && !row.contains(event.relatedTarget)) {
					clearTimeout(timer);
					expanded = false;
				}
			},
			{ signal }
		);
		on(
			row,
			'keydown',
			async (event) => {
				if (disabled || event.isComposing || !(event.target instanceof Element)) return;
				const parent = row.querySelector<HTMLButtonElement>('[role=menuitem]')!;
				const rtl = row.matches(':dir(rtl)');
				const enter = event.key === (rtl ? 'ArrowLeft' : 'ArrowRight') && event.target === parent;
				if (
					!enter &&
					!(
						expanded &&
						(event.key === (rtl ? 'ArrowRight' : 'ArrowLeft') || event.key === 'Escape')
					)
				)
					return;
				event.preventDefault();
				event.stopPropagation();
				clearTimeout(timer);
				expanded = enter;
				if (!enter) return parent.focus({ preventScroll: true });
				await tick();
				row.querySelector<HTMLElement>(':scope > ul [role=menuitem]:not(:disabled)')?.focus();
			},
			{ signal }
		);
		return {
			/** @returns {void} Arrête le survol à la fermeture du menu. */
			destroy() {
				controller.abort();
				clearTimeout(timer);
			}
		};
	}

	/** Place la liste hors du panneau défilant, du côté où elle tient.
	 * @param {HTMLElement} list Sous-menu visible.
	 * @returns {void | { destroy: () => void }} Nettoyage lors du repli.
	 */
	function position(list: HTMLElement) {
		if (inline) {
			list.scrollIntoView({ block: 'nearest' });
			return;
		}
		const row = list.parentElement!;
		const menu = row.closest('ul')!;
		/** @returns {void} Suit le défilement du menu parent. */
		function place(): void {
			const rect = row.getBoundingClientRect();
			const bounds = menu.getBoundingClientRect();
			if (rect.bottom <= bounds.top || rect.top >= bounds.bottom) {
				expanded = false;
				return;
			}
			const right = window.innerWidth - bounds.right;
			const left =
				right >= list.offsetWidth + 6 || right >= bounds.left
					? bounds.right - 1
					: bounds.left - list.offsetWidth + 1;
			list.style.left =
				Math.max(6, Math.min(left, window.innerWidth - list.offsetWidth - 6)) + 'px';
			list.style.top =
				Math.max(6, Math.min(rect.top - 5, window.innerHeight - list.offsetHeight - 6)) + 'px';
		}
		place();
		return { destroy: on(menu, 'scroll', place) };
	}
</script>

<li role="presentation" use:branch class:branch={!!submenu}>
	<button
		type="button"
		role="menuitem"
		tabindex="-1"
		class="context-menu-item"
		aria-haspopup={submenu ? 'menu' : undefined}
		aria-expanded={submenu ? expanded : undefined}
		{disabled}
		{title}
		onclick={(event) => {
			if (submenu && !onclick) {
				clearTimeout(timer);
				expanded = true;
				return;
			}
			if (autoclose) currentMenu.set(null);
			onclick?.(event);
		}}
	>
		{@render children()}
		{#if label}<kbd dir="ltr">{label}</kbd>{/if}
	</button>
	{#if submenu}
		<button
			type="button"
			class="context-menu-item toggle"
			tabindex="-1"
			{disabled}
			aria-label={submenuLabel}
			aria-haspopup="menu"
			aria-expanded={expanded}
			onclick={() => {
				clearTimeout(timer);
				expanded = !expanded;
			}}
			><Icon
				name={inline ? (expanded ? 'ChevronUp' : 'ChevronDown') : 'ChevronRight'}
				size={15}
			/></button
		>
		{#if expanded && !disabled}
			<ul
				role="menu"
				aria-label={submenuLabel}
				class={inline ? 'inline-submenu' : 'context-menu'}
				use:position
			>
				{@render submenu()}
			</ul>
		{/if}
	{/if}
</li>

<style>
	.branch {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
	}
	.branch > .context-menu-item:first-child {
		border-start-end-radius: 0;
		border-end-end-radius: 0;
	}
	.branch .toggle {
		border-start-start-radius: 0;
		border-end-start-radius: 0;
		width: 32px;
		justify-content: center;
		padding: 0;
	}
	:global(.touch) .branch .toggle {
		width: 44px;
	}
	.inline-submenu {
		grid-column: 1 / -1;
		margin-inline-start: 16px;
		padding-inline-start: 6px;
		border-inline-start: 1px solid var(--ctx-menu-divider-color);
	}
</style>
