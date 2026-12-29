<script lang="ts">
	import { onDestroy, untrack, type Snippet } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { fly } from 'svelte/transition';
	import LL from '$lib/i18n/i18n-svelte';
	import type { Navigation } from './navigation.svelte';
	import type { Row } from '$lib/editor/translations/coverage';

	let {
		nav,
		list = false,
		covered = 0,
		children
	}: { nav: Navigation; list?: boolean; covered?: number; children: Snippet<[Row]> } = $props();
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
	let viewport = $state<DOMRectReadOnly>();
	const pending = $derived(list ? [] : rows.filter((row) => nav.unfinished.has(row.clip.id)));
	// Exclure les cartes préchargées et la partie masquée par la barre rétractable.
	const firstVisible = $derived(viewport ? locate(top + covered - viewport.y) : 0);
	const lastVisible = $derived(viewport ? locate(top + viewport.height - 1) : -1);
	const review = $derived.by(() => {
		if (lastVisible < 0 || !pending.length) return;
		const next = pending.findIndex((row) => row.index > rows[lastVisible].index);
		if (next < 0) return;
		for (let i = firstVisible; i <= lastVisible; i++) {
			const clip = rows[i].clip;
			for (const edition of nav.visible) {
				const translation = clip.translations[edition.name];
				if (
					translation &&
					(!translation.isStatusComplete() || nav.status(clip, edition) === 'to translate')
				)
					return;
			}
		}
		return { id: pending[next].clip.id, count: pending.length - next };
	});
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
	const sizes = new Map<HTMLElement, number>();
	let frame: number | undefined;
	/** @returns {void} Applique les mesures après le cycle de notification et conserve la ligne visible. */
	function applySizes(): void {
		frame = undefined;
		const first = locate(top);
		let shift = 0;
		for (const [node, size] of sizes) {
			const index = Number(node.dataset.index);
			const row = rows[index];
			if (!row || !size || heights[row.clip.id] === size) continue;
			if (index < first) shift += size - (heights[row.clip.id] ?? estimate);
			heights[row.clip.id] = size;
		}
		sizes.clear();
		if (shift) top = Math.max(0, top + shift);
	}
	// Modifier les hauteurs ici remonterait de nouvelles cartes pendant le même ResizeObserver.
	const observer = new ResizeObserver((entries) => {
		for (const entry of entries)
			sizes.set(entry.target as HTMLElement, entry.borderBoxSize[0].blockSize);
		frame ??= requestAnimationFrame(applySizes);
	});
	onDestroy(() => {
		observer.disconnect();
		if (frame !== undefined) cancelAnimationFrame(frame);
		sizes.clear();
	});
	/** @param {HTMLElement} node Ligne visible. @returns {object} Suivi de la hauteur réelle. */
	function measure(node: HTMLElement) {
		observer.observe(node);
		return {
			destroy: () => {
				observer.unobserve(node);
				sizes.delete(node);
			}
		};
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

<div
	class="passages"
	bind:this={container}
	bind:clientHeight={height}
	bind:contentRect={viewport}
	onscroll={scroll}
>
	<div style:height={offsets[start] + 'px'}></div>
	{#each rows.slice(start, end) as row, i (row.clip.id)}
		<div data-index={start + i} use:measure>{@render children(row)}</div>
	{/each}
	<div style:height={offsets[rows.length] - offsets[end] + 'px'}></div>
</div>
{#if review}
	{@const { id, count } = review}
	<button
		type="button"
		transition:fly={{ y: 16, duration: prefersReducedMotion.current ? 0 : 180 }}
		class="absolute bottom-4 end-4 flex items-center gap-1.5 rounded-full bg-accent-primary text-[var(--text-on-accent)] px-4 py-2.5 text-sm font-semibold shadow-lg hover:brightness-110"
		onclick={() => nav.select(id)}
	>
		<span class="material-icons-outlined text-lg!" aria-hidden="true">arrow_downward</span>
		{$LL.editor.toReview()} ({count})
	</button>
{/if}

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
