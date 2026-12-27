<script lang="ts">
	import { onDestroy, tick, type Snippet } from 'svelte';
	import { display } from '$lib/runes/display.svelte';
	import { createCardPreview, libraryPreview } from '../cardPreview';
	import StudioHeading from '../StudioHeading.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { normalizeTimeMs } from '$lib/core/time';
	import { ProjectHistoryManager as history } from '$lib/services/project/ProjectHistoryManager';
	import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
	import { groups, newZone, readZones, type Zone } from '$lib/classes/styles/overlayZones';
	import type { StyleName } from '$lib/classes/styles';
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { studioLabels as copy } from './studioLabels';
	import { effectPreview } from './effectPreview.svelte';
	import BezierEditor from '../BezierEditor.svelte';
	import ColorControl from './controls/ColorControl.svelte';
	import NumberControl from './controls/NumberControl.svelte';

	let {
		disabled,
		toggle,
		gallery = $bindable(false)
	}: { disabled: boolean; toggle: Snippet; gallery?: boolean } = $props();
	const cardPreview = createCardPreview();
	let panel: HTMLFieldSetElement;
	const mode = 'background-overlay-mode';
	const opacity = 'overlay-opacity';
	const color = 'overlay-color';
	const coverage = 'background-overlay-fade-coverage';
	const softness = 'background-overlay-fade-softness';
	const curve = 'background-overlay-fade-curve';
	const fields = Object.keys(newZone('uniform')) as (keyof Zone & StyleName)[];
	const styles = $derived(globalState.getVideoStyle.getStylesOfTarget('global'));
	const clips = $derived(globalState.selectedStyleVideos.map((c) => c.id));
	const time = $derived(Math.max(0, normalizeTimeMs(globalState.getTimelineState.cursorPosition)));
	const enabled = $derived(styles.getEffectiveValue('overlay-enable', clips[0]));
	const zones = $derived(enabled ? current(clips[0]) : []);
	const available = $derived(
		(styles.findStyle(mode)?.options ?? [])
			.map(String)
			.filter((id) => (groups[id] ?? [id]).some((name) => !zones.some((z) => z[mode] === name)))
	);
	const edges = $derived(
		zones.some((z) => !z.hidden && groups['fade-four-sides'].includes(z[mode]))
	);
	const choosing = $derived(!enabled || gallery);
	let active = $state(0);
	let guides = $state(true);
	let comparing = $state(false);
	let dragging = false;

	/** @param {number} [clip] Clip sélectionné. @param {number} [cursor] Instant de la mutation.
	 * @returns {Zone[]} Zones éditables du clip ou du projet. */
	function current(clip?: number, cursor?: number): Zone[] {
		const [meta, ...rest] = readZones(styles.getEffectiveValue('overlay-zones', clip, cursor));
		const first = newZone('uniform');
		for (const id of fields)
			Object.assign(first, { [id]: styles.getEffectiveValue(id, clip, cursor) });
		return [
			{ ...first, hidden: meta?.hidden, bezier: meta?.bezier },
			...rest.map((z) => ({ ...newZone('uniform'), ...z }))
		];
	}

	/** @param {Zone[]} list Zones affichées. @returns {Partial<Record<StyleName, string | number | boolean>>} Valeurs communes au survol et à l’application. */
	function values(list: Zone[]) {
		const [first, ...rest] = list;
		const patch: Partial<Record<StyleName, string | number | boolean>> = {
			'overlay-enable': !!first,
			'overlay-zones':
				first && (first.hidden || first.bezier || rest.length)
					? JSON.stringify([{ hidden: first.hidden, bezier: first.bezier }, ...rest])
					: ''
		};
		if (first) for (const id of fields) patch[id] = first[id];
		return patch;
	}

	/** @param {(list: Zone[]) => void} edit Modification commune aux clips sélectionnés.
	 * @returns {void} Regroupe les changements de propriétés en une seule annulation. */
	function update(edit: (list: Zone[]) => void): void {
		if (disabled) return;
		compare(false);
		history.track('edit overlay zones', () => {
			for (const clip of clips.length ? clips : [undefined]) {
				const applied = styles.getEffectiveValue('overlay-enable', clip, time);
				const list = applied ? current(clip, time) : [];
				edit(list);
				if (!applied && !list.length) continue;
				const patch = values(list);
				for (const [key, value] of Object.entries(patch)) {
					const id = key as StyleName;
					if (styles.getEffectiveValue(id, clip, time) === value) continue;
					const style = styles.findStyle(id)!;
					applyStyleMutation({
						videoStyle: globalState.getVideoStyle,
						style,
						target: 'global',
						clipIds: clip === undefined ? [] : [clip],
						time,
						value,
						applyBaseValue: (next) => (style.value = next)
					});
				}
			}
		});
	}

	/** @param {Zone[]} list Zones existantes. @param {string} id Zone ou groupe.
	 * @returns {void} N'ajoute que les bords manquants. */
	function append(list: Zone[], id: string): void {
		for (const name of groups[id] ?? [id])
			if (!list.some((z) => z[mode] === name)) list.push(newZone(name));
	}

	/** @param {string} id Zone survolée. @returns {void} Prévisualise l'ajout sans modifier le projet. */
	function previewZone(id: string): void {
		const list = [...zones];
		append(list, id);
		const patch = values(list);
		patch['overlay-enable'] = 1;
		effectPreview.value = (style, clip) =>
			!clips.length || clips.includes(clip ?? -1) ? patch[style.id as StyleName] : undefined;
	}

	/** @param {string} id Zone ou groupe. @returns {Promise<void>} Affiche les réglages de la première zone ajoutée. */
	async function add(id: string): Promise<void> {
		active = zones.length;
		update((list) => append(list, id));
		gallery = false;
		await tick();
		panel?.querySelector('section.active')?.scrollIntoView({ block: 'nearest' });
	}

	/** @param {number} index Carte. @param {Partial<Zone>} patch Propriétés à changer. @returns {void} */
	function change(index: number, patch: Partial<Zone>): void {
		active = index;
		const name = zones[index][mode];
		update((list) => {
			const zone = list[index]?.[mode] === name ? list[index] : list.find((z) => z[mode] === name);
			if (zone) Object.assign(zone, patch);
		});
	}

	/** @param {number} [index] Carte à supprimer, toutes si absent. @returns {void} */
	function remove(index?: number): void {
		update((list) => {
			if (index === undefined) list.length = 0;
			else {
				const i =
					list[index]?.[mode] === zones[index][mode]
						? index
						: list.findIndex((z) => z[mode] === zones[index][mode]);
				if (i >= 0) list.splice(i, 1);
			}
		});
		active = 0;
		gallery = false;
	}

	/** @param {Zone} zone Masque. @returns {number} Part de l'image couverte depuis le bord. */
	function size(zone: Zone): number {
		return groups['fade-top-bottom'].includes(zone[mode])
			? 1 - zone[coverage] * (1 - zone[softness])
			: zone[coverage];
	}

	/** @param {number} i Carte. @param {number} value Hauteur ou largeur normalisée. @returns {void} */
	function resize(i: number, value: number): void {
		change(
			i,
			groups['fade-top-bottom'].includes(zones[i][mode])
				? { [coverage]: 1, [softness]: value }
				: { [coverage]: value }
		);
	}

	/** @param {HTMLElement} node Repères exclus du rendu. @returns {{destroy:()=>void}} Nettoyage à la fermeture. */
	function preview(node: HTMLElement) {
		document.getElementById('preview')?.appendChild(node);
		return { destroy: () => node.remove() };
	}

	/** @param {PointerEvent} event Début du glissement. @param {number} index Bord choisi. @returns {void} */
	function start(event: PointerEvent, index: number): void {
		if (event.button !== 0 || !event.isPrimary || dragging) return;
		event.stopPropagation();
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		active = index;
		history.begin('resize overlay zone');
		dragging = true;
	}

	/** @param {PointerEvent} event Position du doigt ou de la souris. @param {number} i Bord choisi. @returns {void} */
	function move(event: PointerEvent, i: number): void {
		const button = event.currentTarget as HTMLElement;
		if (!button.hasPointerCapture(event.pointerId)) return;
		const rect = button.parentElement!.getBoundingClientRect();
		const id = zones[i][mode];
		const pos = groups['fade-left-right'].includes(id)
			? (event.clientX - rect.left) / rect.width
			: (event.clientY - rect.top) / rect.height;
		resize(
			i,
			Math.max(
				0.01,
				Math.min(
					1,
					Math.round((id === 'fade-up' || id === 'fade-right' ? 1 - pos : pos) * 100) / 100
				)
			)
		);
	}

	/** @returns {void} Termine l'édition même en cas de fermeture du panneau. */
	function finish(): void {
		if (dragging) history.commit();
		dragging = false;
	}

	/** @param {boolean} show Suspend les fondus uniquement dans l'aperçu. @returns {void} */
	function compare(show: boolean): void {
		if (show === comparing) return;
		comparing = show;
		effectPreview.value = show
			? (style) => (style.id === 'overlay-enable' ? 0 : undefined)
			: undefined;
	}
	$effect(() => {
		if (!enabled) {
			compare(false);
			gallery = false;
		}
	});
	onDestroy(() => {
		finish();
		compare(false);
		gallery = false;
	});

	/** @param {string} id Masque. @param {boolean} grouped Bord d’un groupe. @returns {string} Dégradé miniature sur la même photo. */
	function mask(id: string, grouped = false): string {
		const edge: Record<string, string> = {
			'fade-up': 'top',
			'fade-down': 'bottom',
			'fade-left': 'right',
			'fade-right': 'left'
		};
		if (Object.hasOwn(groups, id)) return groups[id].map((name) => mask(name, true)).join(',');
		if (edge[id])
			return 'linear-gradient(to ' + edge[id] + ',#000,transparent ' + (grouped ? 42 : 70) + '%)';
		if (id === 'uniform') return 'linear-gradient(#0008,#0008)';
		if (id === 'fade-vignette') return 'radial-gradient(ellipse,transparent 24%,#000 85%)';
		if (id === 'fade-center') return 'linear-gradient(transparent,#000,transparent)';
		return (
			'radial-gradient(at ' +
			id.slice(5).replace('-', ' ') +
			',#000,transparent ' +
			(grouped ? 45 : 65) +
			'%)'
		);
	}
</script>

{#snippet slider(label: string, value: number, apply: (n: number) => void, min = 0, max = 100)}
	<div class="field">
		<span>{label}</span>
		<NumberControl
			inspectorLabel={label}
			style={{ valueMin: min, valueMax: max, step: 1 }}
			sliderMax={max}
			unit="%"
			value={Math.round(100 * value)}
			onChange={(v) => {
				if (v !== '' && Number.isFinite(Number(v)))
					apply(Math.max(min, Math.min(max, Number(v))) / 100);
			}}
		/>
	</div>
{/snippet}

<fieldset {disabled} data-style="overlay-zones" bind:this={panel}>
	<StudioHeading
		title={getStyleName('overlay', $LL)}
		layer="global"
		multiple
		preview={choosing}
		open={!choosing && available.length
			? () => {
					compare(false);
					gallery = true;
				}
			: undefined}
		back={gallery ? () => (gallery = false) : undefined}
	>
		{#if choosing}{@render toggle()}{/if}
	</StudioHeading>
	{#if choosing}
		<div class="studio-presets">
			<strong>{available.length} {$copy.models()}</strong>
			{#if !display.compact && libraryPreview().hover}<span class="font-normal text-secondary"
					>{$copy.hoverPreview()}</span
				>{/if}
		</div>
		<div class="gallery">
			{#each available as id (id)}
				<button
					type="button"
					class="library-choice"
					data-zone-add={id}
					use:cardPreview={{
						show: () => previewZone(id),
						clear: () => {
							effectPreview.value = undefined;
						},
						apply: () => add(id)
					}}
				>
					<span class="thumb" style:--mask={mask(id)}></span>
					<span class="caption">{getStyleName(id, $LL)}</span>
				</button>
			{/each}
		</div>
	{:else}
		<div class="buttons">
			{#if edges}<button
					type="button"
					aria-pressed={guides}
					title={$copy.guideHint()}
					onclick={() => (guides = !guides)}
					><i class="material-icons-outlined">tune</i>{$copy.guides()}</button
				>{/if}
			<button type="button" aria-pressed={comparing} onclick={() => compare(!comparing)}
				>{$copy.originalVideo()}</button
			>
			<div class="ms-auto">{@render toggle()}</div>
		</div>
		{#each zones as z, i (i)}
			{@const id = z[mode]}
			{@const title = getStyleName(id, $LL)}
			{@const vertical = groups['fade-top-bottom'].includes(id)}
			{@const horizontal = groups['fade-left-right'].includes(id)}
			{@const custom = z.bezier}
			<section class:active={active === i} data-zone={id}>
				<header>
					<span class="thumb" style:--mask={mask(id)}></span>
					<strong>{title}</strong>
					<div class="swatch">
						<ColorControl
							compact
							value={z[color]}
							onChange={(v) => change(i, { [color]: String(v) })}
						/>
					</div>
					<button
						type="button"
						aria-pressed={!z.hidden}
						title={z.hidden ? $copy.showZone() : $copy.hideZone()}
						onclick={() => change(i, { hidden: !z.hidden })}
					>
						<i class="material-icons-outlined">{z.hidden ? 'visibility_off' : 'visibility'}</i
						></button
					>
					<button type="button" title={$copy.removeZone()} onclick={() => remove(i)}
						><i class="material-icons-outlined">delete</i></button
					>
				</header>
				{#if !z.hidden}
					<div class="settings">
						{@render slider($copy.zoneOpacity(), z[opacity], (v) => change(i, { [opacity]: v }))}
						{#if id !== 'uniform'}
							{@render slider(
								vertical ? $copy.zoneHeight() : horizontal ? $copy.zoneWidth() : $copy.zoneSize(),
								size(z),
								(v) => resize(i, v),
								1
							)}
							<div class="field">
								<span
									>{$copy.gradient()}{#if !custom && (z[curve] === 'ease-in' || z[curve] === 'ease-out')}<small
											class="block text-secondary">{getStyleName(z[curve], $LL)}</small
										>{/if}</span
								>
								<div class="segments">
									{#each ['smooth', 'linear', 'sharp', 'custom'] as key, j}
										{@const label = [
											$copy.zoneSoft(),
											$copy.linear(),
											$copy.sharp(),
											$copy.customCurve()
										][j]}
										<button
											type="button"
											title={label}
											aria-label={label}
											aria-pressed={custom ? key === 'custom' : z[curve] === key}
											onclick={() =>
												change(
													i,
													key === 'custom'
														? { bezier: custom ?? [0.42, 0, 0.58, 1] }
														: { bezier: undefined, [curve]: key }
												)}
										>
											{#if j === 3}<i class="material-icons-outlined">edit</i>{:else}
												<svg
													viewBox="0 0 16 12"
													fill="none"
													stroke="currentColor"
													aria-hidden="true"
													><path
														d={['M1 11 C10 11 6 1 15 1', 'M1 11 L15 1', 'M1 11 H8 V1 H15'][j]}
													/></svg
												>
												{label}{/if}</button
										>
									{/each}
								</div>
							</div>
							{#if custom}
								<BezierEditor value={custom} onChange={(bezier) => change(i, { bezier })} />
							{/if}
							{#if i > 0 && (id === 'fade-vignette' || groups['fade-four-corners'].includes(id))}
								<details>
									<summary>{$copy.positionSize()}</summary>
									{#each ['background-overlay-fade-position-x', 'background-overlay-fade-position-y', 'background-overlay-fade-width', 'background-overlay-fade-height'] as property, j}
										{#if j >= 2 || id === 'fade-vignette'}
											{@render slider(
												getStyleName(property, $LL),
												Number(z[property as keyof Zone]),
												(v) => change(i, { [property]: v }),
												j >= 2 ? 10 : 0,
												j >= 2 ? 200 : 100
											)}
										{/if}
									{/each}
								</details>
							{/if}
						{/if}
					</div>
				{/if}
			</section>
		{/each}
		{#if zones.length > 1}
			<button type="button" class="clear" onclick={() => remove()}
				><i class="material-icons-outlined">delete</i>{$copy.removeZones()}</button
			>
		{/if}
	{/if}
</fieldset>

{#if !choosing && guides && edges && !disabled && !comparing}
	<div class="guides" use:preview>
		{#each zones as z, i (i)}
			{@const id = z[mode]}
			{@const horizontal = groups['fade-left-right'].includes(id)}
			{@const end = id === 'fade-up' || id === 'fade-right'}
			{#if !z.hidden && (horizontal || groups['fade-top-bottom'].includes(id))}
				<button
					type="button"
					class:horizontal
					class:end
					class:active={active === i}
					style:--pos={(end ? 1 - size(z) : size(z)) * 100 + '%'}
					title={$copy.guideHint()}
					onpointerdown={(e) => start(e, i)}
					onpointermove={(e) => move(e, i)}
					onlostpointercapture={finish}
					onkeydown={(e) => {
						if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
						e.preventDefault();
						e.stopPropagation();
						const positive = e.key === 'ArrowRight' || e.key === 'ArrowDown';
						resize(i, Math.max(0.01, Math.min(1, size(z) + (positive !== end ? 0.01 : -0.01))));
					}}
				>
					<span>{getStyleName(id, $LL)} {Math.round(size(z) * 100)} %</span>
				</button>
			{/if}
		{/each}
	</div>
{/if}

<style>
	fieldset {
		min-width: 0;
		border: 0;
		margin: 0;
		padding: 0 0 12px;
		container-type: inline-size;
		font-size: 12px;
	}
	button,
	header,
	.buttons,
	.segments {
		display: flex;
		align-items: center;
	}
	button {
		justify-content: center;
		gap: 4px;
		padding: 0 7px;
		min-height: 30px;
		border-radius: 6px;
		cursor: pointer;
		color: var(--text-secondary);
	}
	button:hover,
	.buttons [aria-pressed='true'],
	.segments [aria-pressed='true'] {
		background: color-mix(in srgb, var(--accent-primary) 14%, transparent);
		color: var(--accent-primary);
	}
	i {
		font-size: 16px;
	}
	.buttons {
		gap: 3px;
		flex-wrap: wrap;
		margin: 0 0 10px;
	}
	.gallery {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
		margin: 10px 0;
	}
	.gallery button,
	section {
		overflow: hidden;
		border: 1px solid var(--border-color);
		border-radius: 9px;
		background: var(--bg-primary);
	}
	.gallery button {
		flex-direction: column;
		padding: 0;
		gap: 0;
		color: var(--text-primary);
		height: 100%;
	}
	.caption {
		display: grid;
		place-items: center;
		min-height: 28px;
		padding: 4px;
		line-height: 14px;
		overflow-wrap: anywhere;
		flex: 1;
	}
	.gallery button:hover {
		border-color: var(--accent-primary);
	}
	.thumb {
		display: block;
		position: relative;
		overflow: hidden;
	}
	.thumb::before,
	.thumb::after {
		content: '';
		position: absolute;
		inset: 0;
	}
	.thumb::before {
		background: url('/styles/animations/thumb-mountainValley.jpg') center top / 100% 2000%;
		filter: brightness(1.45);
	}
	.thumb::after {
		background: var(--mask);
	}
	.gallery .thumb {
		width: 100%;
		aspect-ratio: 5/3;
		flex: none;
	}
	section {
		background: color-mix(in srgb, var(--bg-accent) 40%, var(--bg-secondary));
		margin-top: 10px;
	}
	header {
		gap: 3px;
		background: color-mix(in srgb, var(--text-secondary) 5%, transparent);
		padding: 10px;
	}
	.active header {
		background: color-mix(in srgb, var(--accent-primary) 10%, transparent);
	}
	header strong {
		flex: 1;
		min-width: 0;
	}
	header .thumb {
		width: 50px;
		height: 32px;
		border-radius: 5px;
		margin-inline-end: 6px;
	}
	.swatch {
		width: 24px;
		margin-inline: 4px;
	}
	.swatch :global(.style-color-picker) {
		height: 22px;
		border-radius: 50%;
		overflow: hidden;
		padding: 0;
		border-color: var(--text-secondary);
	}
	.swatch :global(input::-webkit-color-swatch-wrapper) {
		padding: 0;
	}
	.swatch :global(input::-webkit-color-swatch) {
		border: 0;
	}
	.settings {
		padding: 10px 12px;
	}
	.field {
		display: grid;
		grid-template-columns: 27% minmax(0, 1fr) 64px;
		align-items: center;
		gap: 9px;
		min-height: 39px;
	}
	.segments {
		grid-column: 2/-1;
		padding: 3px;
		background: var(--bg-primary);
		border-radius: 7px;
		gap: 2px;
	}
	.segments button {
		flex: 1;
		font-size: 11px;
		min-height: 26px;
		padding: 0 3px;
		line-height: 1.15;
	}
	.segments button:last-child {
		flex: 0 0 26px;
	}
	svg {
		width: 14px;
		height: 12px;
	}
	summary {
		cursor: pointer;
		padding: 7px 0;
	}
	.clear {
		margin-top: 8px;
	}
	.guides {
		/* Les repères restent à la taille de l'interface quand la vidéo est réduite. */
		zoom: calc(1 / var(--preview-scale, 1));
		position: absolute;
		inset: 0;
		z-index: 9996;
		pointer-events: none;
	}
	.guides button {
		position: absolute;
		pointer-events: auto;
		background: none;
		padding: 0;
		touch-action: none;
		left: 0;
		top: var(--pos);
		width: 100%;
		height: 28px;
		transform: translateY(-50%);
		cursor: ns-resize;
		justify-content: start;
		padding-inline: 12px;
		color: #ffffff99;
	}
	.guides button::before {
		content: '';
		position: absolute;
		inset: 50% 0 auto;
		border-top: 1px dashed currentColor;
	}
	.guides .end {
		justify-content: end;
	}
	.guides .horizontal {
		top: 0;
		left: var(--pos);
		height: 100%;
		width: 28px;
		transform: translateX(-50%);
		cursor: ew-resize;
		flex-direction: column;
		padding: 12px 0;
	}
	.guides .horizontal::before {
		inset: 0 auto 0 50%;
		border: 0;
		border-left: 1px dashed currentColor;
	}
	.guides span {
		position: relative;
		white-space: nowrap;
		border-radius: 5px;
		background: #111b26ed;
		color: white;
		padding: 5px 8px;
		font-size: 11px;
	}
	.guides .active,
	.guides button:hover {
		color: var(--accent-primary);
	}
	.guides .active span {
		background: var(--accent-primary);
		color: var(--bg-primary);
	}
	@container (max-width:350px) {
		.segments svg {
			display: none;
		}
		.field {
			grid-template-columns: 24% minmax(0, 1fr) 57px;
			gap: 5px;
		}
		.settings {
			padding: 8px;
		}
		.segments button {
			font-size: 10px;
		}
		header {
			padding: 7px;
		}
	}
	@media (any-pointer: coarse) {
		button,
		.segments button {
			min-height: 38px;
		}
		.guides button {
			height: 36px;
		}
		.guides .horizontal {
			width: 36px;
			height: 100%;
		}
	}
</style>
