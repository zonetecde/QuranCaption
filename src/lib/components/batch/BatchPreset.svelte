<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import { studioPresets } from '$lib/i18n/studioPresets';
	import type { PresetGroup } from '$lib/classes/styles/types';
	let choicesOfGroups = $state<PresetGroup[]>([]);
	import type { Batch, BatchProjectItem } from '$lib/classes/project/Batch';
	import type { SavedVideoStylePreset } from '$lib/classes/settings/Settings.svelte';
	import {
		presetProduct,
		VideoStylePresetSerializer,
		editionInfo
	} from '$lib/classes/styles/VideoStylePresetSerializer';
	import { resolution } from '$lib/services/styles/presetFiles';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		assignments,
		applyAppearance,
		preview,
		type Matching
	} from '$lib/services/batch/batchAppearance';
	import {
		listCommunityPresets,
		type CommunityStylePreset
	} from '$lib/services/styles/StylePresetLibraryService';
	import { download } from '../projectEditor/tabs/styleEditor/presets/actions/communityActions';
	import {
		buildCommunityPresetData,
		checkMissingFonts
	} from '../projectEditor/tabs/styleEditor/presets/actions/presetUtils';
	import { batchMessage as m } from './batchProjectPresentation';
	import { onDestroy, onMount } from 'svelte';
	let {
		batch,
		items,
		local,
		copy = false,
		preset = $bindable(),
		matching = $bindable(),
		reference = $bindable(),
		busy = $bindable(false)
	}: {
		batch: Batch;
		items: BatchProjectItem[];
		local: SavedVideoStylePreset[];
		copy?: boolean;
		preset: SavedVideoStylePreset | null;
		matching: Matching;
		reference?: number;
		busy?: boolean;
	} = $props();
	let source = $state('libraryLocal'),
		search = $state(''),
		group = $state('bothGroups'),
		community = $state<CommunityStylePreset[]>([]),
		cursor = $state<string | null>(null),
		query = $state(''),
		error = $state(''),
		cover = $state(''),
		fonts = $state<string[]>([]);
	let rows = $state<
		{
			id: number;
			name: string;
			ratio: boolean;
			pairs: { name: string; label: string; language: string; auto: string }[];
		}[]
	>([]);
	let choices = $derived([
		...new Map(rows.flatMap((r) => r.pairs).map((p) => [p.name, p])).values()
	]);
	let summary = $derived.by(() => {
		const groups = new Map<string, string[]>();
		for (const row of rows) {
			const label =
				row.pairs
					.map((p) => {
						const id =
							matching.mode === 'matchAuto'
								? p.auto
								: matching.mode === 'matchCustom'
									? matching.choices[p.name]
									: '';
						const s = preset?.data.translations.find((t) => t.name === id);
						return (
							p.label +
							' (' +
							p.language +
							') ← ' +
							(s
								? s.label + ' (' + s.language + ')' + (p.language !== s.language ? ' ⚠' : '')
								: m('matchKeep'))
						);
					})
					.join(' · ') + (row.ratio ? ' ⚠ ' + m('ratioWarning') : '');
			groups.set(label, [...(groups.get(label) ?? []), row.name]);
		}
		return [...groups];
	});
	const control = new AbortController();
	onMount(() => {
		if (preset) void select(preset, true);
	});
	onDestroy(() => {
		control.abort();
		URL.revokeObjectURL(cover);
	});
	/** @param {SavedVideoStylePreset|null} selected Preset choisi. @param {boolean} restore Conserver les choix enregistrés. @returns {Promise<void>} Résumés sans conserver les documents. */
	async function select(selected: SavedVideoStylePreset | null, restore = false): Promise<void> {
		if (!restore) {
			preset = null;
			matching.choices = {};
		}
		rows = [];
		fonts = [];
		error = '';
		URL.revokeObjectURL(cover);
		cover = '';
		if (!selected) return;
		busy = true;
		try {
			const data = selected.data;
			if (data.product !== presetProduct(batch.kind)) throw new Error(m('blockedRows'));
			const inspected: typeof rows = [];
			for (const item of items) {
				if (item.projectId === reference) continue;
				control.signal.throwIfAborted();
				try {
					const p = await ProjectService.load(item.projectId);
					const map = assignments(p, data, { mode: 'matchAuto', choices: {} });
					const dim = p.content.videoStyle.getStylesOfTarget('global').findStyle('video-dimension')
						?.value as { width: number; height: number };
					inspected.push({
						id: item.projectId,
						name: item.projectName,
						ratio:
							dim.width * selected.resolution.height !== dim.height * selected.resolution.width,
						pairs: p.content.projectTranslation.addedTranslationEditions.map((e) => ({
							...editionInfo(e),
							auto: map[e.name]
						}))
					});
				} catch (e) {
					error += item.projectName + ' ' + String(e);
				}
			}
			rows = inspected;
			fonts = await checkMissingFonts(data);
			control.signal.throwIfAborted();
			preset = selected;
		} catch (e) {
			error = String(e);
		} finally {
			if (!control.signal.aborted) busy = false;
		}
	}
	/** @param {number} id Projet de référence. @returns {Promise<void>} Seules les propriétés choisies sont copiées. */
	async function fromProject(id: number): Promise<void> {
		reference = id;
		busy = true;
		preset = null;
		try {
			const p = await ProjectService.load(id);
			const data = VideoStylePresetSerializer.serialize(p.content.videoStyle, new Set(), p.content);
			data.groups = data.groups.filter(
				(g) =>
					!['layers', 'elements'].includes(g) &&
					(group === 'bothGroups' ||
						(group === 'animationOnly') === (g === 'animations' || g === 'screen'))
			);
			choicesOfGroups = [...data.groups];
			await select({
				id,
				name: p.detail.name,
				data,
				resolution: resolution(data),
				updatedAt: '',
				createdAt: ''
			});
		} catch (e) {
			error = String(e);
		} finally {
			if (!control.signal.aborted) busy = false;
		}
	}
	/** @param {CommunityStylePreset} [entry] Preset à télécharger. @param {boolean} more Charger la page suivante. @returns {Promise<void>} Catalogue ou preset vérifié. */
	async function browse(entry?: CommunityStylePreset, more = false): Promise<void> {
		busy = true;
		error = '';
		try {
			if (entry)
				await select(buildCommunityPresetData(entry, await download(entry, control.signal)));
			else {
				if (!more) {
					community = [];
					query = search;
					cursor = null;
				}
				const page = await listCommunityPresets(
					{ search: query, cursor: cursor ?? undefined },
					control.signal
				);
				const ids = new Set(community.map((p) => p.id));
				community.push(
					...page.items.filter((p) => p.product === presetProduct(batch.kind) && !ids.has(p.id))
				);
				cursor = page.nextCursor;
			}
		} catch (e) {
			error = String(e);
		} finally {
			if (!control.signal.aborted) busy = false;
		}
	}
	/** @returns {Promise<void>} Aperçu natif sans écriture sur le projet. */
	async function show(): Promise<void> {
		if (!preset || !rows.length) return;
		busy = true;
		try {
			const p = await ProjectService.load(rows[0].id);
			await applyAppearance(p, preset.data, matching);
			URL.revokeObjectURL(cover);
			cover = await preview(p, control.signal);
		} catch (e) {
			error = String(e);
		} finally {
			if (!control.signal.aborted) busy = false;
		}
	}
</script>

<fieldset disabled={busy}>
	{#if copy}<Select
			label={m('copyAction')}
			class="w-full"
			value={group}
			onChange={(value) => {
				group = value;
				if (reference) void fromProject(reference);
			}}
			options={['bothGroups', 'styleOnly', 'animationOnly'].map((value) => ({
				value,
				label: m(value)
			}))}
		/>
		<Select
			label={m('project')}
			class="w-full"
			value={reference}
			onChange={(value) => {
				if (value !== undefined) void fromProject(value);
				else {
					reference = undefined;
					preset = null;
				}
			}}
			options={[
				{ value: undefined, label: m('project') },
				...globalState.userProjectsDetails
					.filter((p) => p.kind === batch.kind)
					.map((p) => ({ value: p.id, label: p.name }))
			]}
		/>
		{#if preset}
			<details>
				<summary>{m('copyAction')} ({preset.data.groups.length})</summary>
				{#each choicesOfGroups as k (k)}<label
						><input type="checkbox" value={k} bind:group={preset.data.groups} />{$studioPresets[
							k
						]()}</label
					>{/each}
			</details>
		{/if}
	{:else}
		<Select
			label={m('libraryRows')}
			class="w-full"
			value={source}
			onChange={(value) => {
				source = value;
				void select(null);
				if (value === 'libraryPublic') void browse();
			}}
			options={[
				{ value: 'libraryLocal', label: m('libraryLocal') },
				{ value: 'libraryPublic', label: m('libraryPublic') }
			] as const}
		/>
		<input
			type="search"
			aria-label={m('findRow')}
			bind:value={search}
			placeholder={m('findRow')}
			onkeydown={(e) => {
				if (e.key === 'Enter' && !e.isComposing && source === 'libraryPublic') void browse();
			}}
		/>
		<div class="max-h-44 overflow-auto">
			{#if source === 'libraryLocal'}
				{#each local.filter((p) => p.name
						.toLowerCase()
						.includes(search.toLowerCase())) as p (p.id)}<button
						class="btn"
						aria-pressed={preset?.id === p.id}
						onclick={() => select(p)}>{p.name} · {p.resolution.width}×{p.resolution.height}</button
					>{:else}<p class="text-secondary my-2">{m('noSavedPresets')}</p>{/each}
			{:else}<button class="btn" onclick={() => browse()}>{m('findRow')}</button>
				{#each community as p (p.id)}<button class="btn" onclick={() => browse(p)}
						><img alt="" src={p.previewUrl} loading="lazy" width="60" />{p.name}</button
					>{/each}
				{#if cursor}<button class="btn" onclick={() => browse(undefined, true)}
						>{$studioPresets.more()}</button
					>{/if}
			{/if}
		</div>{/if}
	{#if preset}<strong>{preset.name}</strong>
		<p class="mt-3 text-secondary">{m('matchStyles')}</p>
		<Select
			label={m('matchStyles')}
			class="w-full"
			bind:value={matching.mode}
			options={['matchAuto', 'matchCustom', 'matchKeep'].map((value) => ({
				value,
				label: m(value)
			}))}
		/>
		{#if matching.mode === 'matchCustom'}{#each choices as c (c.name)}<label
					>{c.label} · {c.name}<Select
						class="w-full"
						bind:value={matching.choices[c.name]}
						options={[
							{ value: '', label: m('matchKeep') },
							...preset.data.translations.map((t) => ({
								value: t.name,
								label: t.label + ' (' + t.language + ') ' + t.name
							}))
						]}
					/></label
				>{/each}{/if}
		{#each summary as [label, names] (label)}<details>
				<summary>{names.length} · {label || m('projectsTab')}</summary>{names.join(', ')}
			</details>{/each}
		{#if fonts.length}<p>⚠ {fonts.join(', ')}</p>{/if}
		<button class="btn" onclick={show}>{m('preview')}</button>
		{#if cover}<img src={cover} alt={m('preview')} />{/if}
	{/if}
	{#if busy}{m('processing')}{/if}{#if error}<p role="alert">{error}</p>{/if}
</fieldset>

<style>
	fieldset :global(.panel-select) {
		margin: 6px 0;
		min-height: 40px;
	}
	input:not([type='checkbox']),
	button {
		display: block;
		width: 100%;
		margin: 6px 0;
		padding: 7px;
		border-radius: 8px;
		border: 1px solid var(--border-color);
		min-height: 40px;
		background-color: var(--bg-primary);
		text-align: start;
	}
	button[aria-pressed='true'] {
		color: var(--accent-primary);
	}
	fieldset {
		min-width: 0;
		overflow-wrap: anywhere;
		font-size: 13px;
	}
	button:has(img) {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	button[aria-pressed='true'] {
		border-color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 12%, var(--bg-primary));
	}
	label {
		display: block;
		margin-block: 8px;
	}
	summary {
		cursor: pointer;
		padding: 7px;
	}
	details {
		border-radius: 8px;
		background: var(--bg-primary);
		padding-inline: 6px;
		margin-block: 8px;
	}
</style>
