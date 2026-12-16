<script lang="ts">
	import { textClipIds } from '$lib/editor/selection/textSelection.svelte';
	import { display } from '$lib/runes/display.svelte';
	import type { Style, StyleName } from '$lib/classes/styles';
	import StyleComponent from '$lib/components/projectEditor/tabs/styleEditor/Style.svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { get } from 'svelte/store';
	import { tick } from 'svelte';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import OverlayLayerActions from './OverlayLayerActions.svelte';

	type StyleMenuEntry = {
		id: string;
		labelId: string;
		icon: string;
		styles: Style[];
	};

	const sharedStyleIds: StyleName[] = [
		'font-size',
		'font-family',
		'text-color',
		'horizontal-text-alignment',
		'vertical-text-alignment',
		'show-verse-number'
	];
	const arabicStyleIds: StyleName[] = ['riwayah', 'mushaf-style', 'show-decorative-brackets'];
	const wbwStyleIds: StyleName[] = [
		'wbw-enable',
		'wbw-show-current-word-only',
		'wbw-reveal-on-recitation',
		'enable-wbw-highlight',
		'wbw-color'
	];

	let { target }: { target: string } = $props();
	let contextMenu: ReturnType<typeof ContextMenu> | undefined = $state();
	let activeEntryId: string | null = $state(null);
	let menuElement: HTMLLIElement | undefined = $state();
	let controlElement: HTMLDivElement | undefined = $state();
	let controlLeft = $state(0);
	let controlTop = $state(0);

	const entries = $derived.by((): StyleMenuEntry[] => {
		const targetStyles = globalState.getVideoStyle.getStylesOfTarget(target);
		const wbwStyles = wbwStyleIds.flatMap((styleId) => {
			if (target !== 'arabic' && styleId === 'wbw-show-current-word-only') return [];
			const style = targetStyles.findStyle(styleId);
			return style ? [style] : [];
		});
		const styleIds: StyleName[] =
			globalState.currentProject?.kind === 'speech'
				? sharedStyleIds
						.filter((id): boolean => id !== 'show-verse-number')
						.concat(target === 'arabic' ? ['text-orientation', 'salawat-as-symbol'] : [])
				: target === 'arabic'
					? [...sharedStyleIds, ...arabicStyleIds]
					: sharedStyleIds;
		const styleEntries = styleIds.flatMap((styleId) => {
			const style = targetStyles.findStyle(styleId);
			if (!style) return [];
			const selectedClipIds = textClipIds(globalState.currentProject!, target);
			const decorativeBracketsEnabled =
				styleId === 'show-decorative-brackets' &&
				(selectedClipIds.length > 0
					? selectedClipIds.some((clipId) =>
							Boolean(targetStyles.getEffectiveValue(styleId, clipId))
						)
					: Boolean(style.value));
			const decorativeBracketsStyle = decorativeBracketsEnabled
				? targetStyles.findStyle('decorative-brackets-font-family')
				: undefined;
			return [
				{
					id: style.id,
					labelId: style.id,
					icon: style.icon,
					styles: decorativeBracketsStyle ? [style, decorativeBracketsStyle] : [style]
				}
			];
		});
		return [
			...(wbwStyles.length > 0
				? [
						{
							id: 'wbw-effect',
							labelId: 'word-by-word-highlight',
							icon: 'lyrics',
							styles: wbwStyles
						}
					]
				: []),
			...styleEntries
		];
	});
	const activeEntry = $derived(entries.find((entry) => entry.id === activeEntryId));

	/**
	 * Affiche les contrôles associés à l'entrée survolée ou sélectionnée.
	 * @param {string} entryId Identifiant de l'entrée à modifier.
	 * @param {HTMLButtonElement} trigger Élément servant d'ancrage au contrôle.
	 * @returns {Promise<void>} Promesse résolue après le positionnement du contrôle.
	 */
	async function activateEntry(entryId: string, trigger: HTMLButtonElement): Promise<void> {
		activeEntryId = entryId;
		await tick();
		if (!menuElement || !controlElement) return;
		if (display.touchControls) {
			controlElement.scrollIntoView({ block: 'nearest' });
			return;
		}
		const menuRect = menuElement.getBoundingClientRect();
		const triggerRect = trigger.getBoundingClientRect();
		const viewportTop = Math.min(
			triggerRect.top,
			window.innerHeight - controlElement.offsetHeight - 8
		);
		controlTop = Math.max(8, viewportTop);
		const width = controlElement.offsetWidth;
		controlLeft =
			menuRect.right + width > window.innerWidth - 6
				? Math.max(6, menuRect.left - width)
				: menuRect.right;
	}

	/**
	 * Ouvre les réglages essentiels du texte à la position du clic droit.
	 * @param {MouseEvent} event Clic droit effectué sur le sous-titre.
	 * @returns {void}
	 */
	export function show(event: MouseEvent): void {
		event.preventDefault();
		activeEntryId = null;
		contextMenu?.show(event);
	}
</script>

<ContextMenu bind:this={contextMenu}>
	<OverlayLayerActions layerId={target} />
	<li
		bind:this={menuElement}
		role="presentation"
		class="whitespace-normal"
		class:w-56={!display.touchControls}
		onmouseleave={() => {
			if (!display.touchControls) activeEntryId = null;
		}}
	>
		{#each entries as entry (entry.id)}
			<button
				type="button"
				class="context-menu-item"
				role="menuitem"
				tabindex="-1"
				aria-expanded={activeEntryId === entry.id}
				onkeydown={async (event) => {
					if (event.key !== 'ArrowRight') return;
					event.preventDefault();
					await activateEntry(entry.id, event.currentTarget);
					controlElement?.querySelector<HTMLElement>('input, select, button, textarea')?.focus();
				}}
				onmouseenter={(event) =>
					!display.touchControls && void activateEntry(entry.id, event.currentTarget)}
				onfocus={(event) =>
					!display.touchControls && void activateEntry(entry.id, event.currentTarget)}
				onclick={(event) => void activateEntry(entry.id, event.currentTarget)}
			>
				<span class="material-icons-outlined text-secondary">{entry.icon}</span>
				<span class="min-w-0 flex-1 truncate">{getStyleName(entry.labelId, get(LL))}</span>
				<span class="material-icons-outlined text-secondary">chevron_right</span>
			</button>
		{/each}

		{#if activeEntry}
			<div
				bind:this={controlElement}
				class="z-1 rounded-md border border-color bg-[var(--ctx-menu-background)] px-3 py-1 shadow-xl"
				class:fixed={!display.touchControls}
				class:overflow-y-auto={!display.touchControls}
				style:max-height={display.touchControls ? undefined : 'calc(100dvh - 16px)'}
				class:w-88={!display.touchControls}
				style:top={display.touchControls ? undefined : `${controlTop}px`}
				style:left={display.touchControls ? undefined : `${controlLeft}px`}
			>
				{#each activeEntry.styles as style (style.id)}
					<StyleComponent
						{style}
						{target}
						disabled={false}
						showControl
						showKeyframeControls={false}
						applyValueSimple={(value) => (style.value = value as typeof style.value)}
					/>
				{/each}
			</div>
		{/if}
	</li>
</ContextMenu>
