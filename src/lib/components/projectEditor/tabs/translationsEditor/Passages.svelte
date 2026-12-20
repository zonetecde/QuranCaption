<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import type { Navigation } from './navigation.svelte';
	import type { Row } from '$lib/editor/translations/coverage';

	let {
		nav,
		list = false,
		children
	}: { nav: Navigation; list?: boolean; children: Snippet<[Row]> } = $props();
	let container: HTMLDivElement;
	let top = $state(0),
		height = $state(0);
	let heights = $state<Record<number, number>>({});
	const estimate = $derived(list ? 77 : 150 + nav.visible.length * 128);
	const rows = $derived(nav.filtered);
	const offsets = $derived.by(() => {
		const positions = [0];
		for (const row of rows) positions.push(positions.at(-1)! + (heights[row.clip.id] ?? estimate));
		return positions;
	});
	/** @param {number} y Position dans le défilement. @returns {number} Index de la ligne à cette hauteur. */
	function locate(y: number): number {
		let lo = 0,
			hi = rows.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (offsets[mid + 1] <= y) lo = mid + 1;
			else hi = mid;
		}
		return Math.min(lo, rows.length - 1);
	}
	let start = $state(0);
	let end = $state(0);
	$effect.pre(() => {
		const first = locate(top);
		const last = locate(top + height) + 1;
		// Garder les cartes déjà montées à proximité sans en créer davantage à l’avance.
		untrack(() => {
			const keep = list || first >= end || last <= start ? 4 : 12;
			start = Math.max(0, first - keep, Math.min(start, first - 4));
			end = Math.min(rows.length, last + keep, Math.max(end, last + 4));
		});
	});
	// Mesurer ensemble les lignes modifiées et compenser une seule fois au-dessus du visible.
	const observer = new ResizeObserver((entries) => {
		const first = locate(top);
		let shift = 0;
		for (const entry of entries) {
			const index = Number((entry.target as HTMLElement).dataset.index);
			const row = rows[index];
			const size = entry.borderBoxSize[0].blockSize;
			if (!row || !size || heights[row.clip.id] === size) continue;
			if (index < first) shift += size - (heights[row.clip.id] ?? estimate);
			heights[row.clip.id] = size;
		}
		if (shift) top = Math.max(0, top + shift);
	});
	/** @param {HTMLElement} node Ligne visible. @returns {object} Suivi de la hauteur réelle. */
	function measure(node: HTMLElement) {
		observer.observe(node);
		return { destroy: () => observer.unobserve(node) };
	}
	let lastTarget: object | null = null;
	let lastId: number | undefined;
	let anchor: number | undefined;
	let lastIndex = -1;
	$effect.pre(() => {
		const id = nav.current?.clip.id;
		const target = nav.target;
		const index = nav.index;
		const first = rows[0]?.clip.id;
		untrack(() => {
			if (id === undefined) {
				top = 0;
				lastId = undefined;
				return;
			}
			const moved = target !== lastTarget && target?.id === id;
			const resize = anchor !== first || (id === lastId && index !== lastIndex);
			const y = offsets[index];
			if (list) {
				if (y < top || offsets[index + 1] > top + height) top = Math.max(0, y - height / 3);
			} else if (
				moved ||
				lastId === undefined ||
				resize ||
				(id !== lastId && (y > top + height || offsets[index + 1] < top))
			)
				top = y;
			lastIndex = index;
			anchor = first;
			lastTarget = target;
			lastId = id;
		});
	});
	/** @returns {void} Suit le passage visible sans ramener la liste centrale sur chaque clic. */
	function scroll(): void {
		if (!container) return;
		top = container.scrollTop;
		if (list || !rows.length) return;
		const y = top + Math.min(110, height / 3);
		const active = nav.index;
		if (offsets[active] >= top - 1 && offsets[active] < top + height - 32) return;
		const row = rows[locate(y)];
		if (row) nav.select(row.clip.id, false);
	}
	$effect(() => {
		if (container && Math.abs(container.scrollTop - top) > 1) container.scrollTop = top;
	});
</script>

<div class="passages" bind:this={container} bind:clientHeight={height} onscroll={scroll}>
	<div style:height={offsets[start] + 'px'}></div>
	{#each rows.slice(start, end) as row, i (row.clip.id)}
		<div data-index={start + i} use:measure>{@render children(row)}</div>
	{/each}
	<div style:height={offsets[rows.length] - offsets[end] + 'px'}></div>
</div>

<style>
	.passages {
		position: relative;
		flex: 1;
		min-height: 0;
		overflow: auto;
		overflow-anchor: none;
		overscroll-behavior: contain;
		scrollbar-width: thin;
	}
</style>
