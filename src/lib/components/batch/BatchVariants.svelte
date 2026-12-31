<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import type { BatchWorkspaceWorkflow } from '$lib/services/batch/BatchWorkspaceWorkflow.svelte';
	import { startRun, finishRun, type BatchRun } from '$lib/services/export/batchRuns';
	import { isAndroid } from '$lib/platform/capabilities';
	import { androidVideoFormats } from '$lib/services/export/videoEncoding';
	import ExportFolderPicker from '../projectEditor/tabs/export/ExportFolderPicker.svelte';
	import { invoke } from '@tauri-apps/api/core';
	import Icon from '../shared/Icon.svelte';
	import {
		createDefaultBatchExportState,
		type Batch,
		type BatchProjectItem,
		type BatchVariant
	} from '$lib/classes/project/Batch';
	import type { SavedVideoStylePreset } from '$lib/classes/settings/Settings.svelte';
	import { BatchService } from '$lib/services/batch/BatchService';
	import {
		BatchExportService,
		runBatchVideos,
		inspectBatchExportEligibility
	} from '$lib/services/batch/BatchExportService';
	import { variantName, issues, overlay, preview } from '$lib/services/batch/batchAppearance';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { videoFileExtension } from '$lib/constants/export';
	import { open } from '@tauri-apps/plugin-dialog';
	import { join } from '@tauri-apps/api/path';
	import { exists } from '@tauri-apps/plugin-fs';
	import { onDestroy, onMount } from 'svelte';
	import BatchPreset from './BatchPreset.svelte';
	import ModalManager from '../modals/ModalManager';
	import { batchMessage as m } from './batchProjectPresentation';
	let {
		workflow,
		batch,
		items,
		chooseScope,
		draft = $bindable(),
		editions,
		savedStylePresets,
		running = $bindable(false)
	}: {
		batch: Batch;
		workflow: BatchWorkspaceWorkflow;
		chooseScope: import('svelte').Snippet;
		draft?: BatchVariant[];
		items: BatchProjectItem[];
		editions: string[];
		savedStylePresets: SavedVideoStylePreset[];
		running?: boolean;
	} = $props();
	let stop = $state(false);
	let variants = $state<BatchVariant[]>([]),
		index = $state(0),
		projectId = $state<number>(),
		busy = $state(false),
		message = $state(''),
		pictures = $state<string[]>([]),
		report = $state<string[]>([]),
		include = $state(false);
	let variant = $derived(variants[index]),
		enabled = $derived(variants.filter((v) => v.enabled !== false));
	/**
	 * Identifie la destination demandée avant ajout éventuel d'un suffixe anti-collision.
	 * @param {BatchVariant} v Variante. @param {BatchProjectItem} item Projet.
	 * @returns {string} Dossier et nom calculé.
	 */
	function destination(v: BatchVariant, item: BatchProjectItem): string {
		const folder = isAndroid
			? globalState.settings?.persistentUiState.androidExportFolder
			: v.folder;
		return JSON.stringify([folder, variantName(item, v)]);
	}
	/** @param {BatchVariant} v Variante. @param {BatchProjectItem} item Projet.
	 * @param {number} [stamp] Date du document chargé lors du précontrôle.
	 * @returns {boolean} Sortie dont la source ou la destination a changé. */
	function stale(v: BatchVariant, item: BatchProjectItem, stamp?: number): boolean {
		const output = v.outputs[item.projectId];
		return (
			output?.status === 'completed' &&
			(!!output.stale ||
				!output.sourceStamp ||
				output.destinationKey !== destination(v, item) ||
				output.sourceStamp !==
					(stamp ??
						globalState.userProjectsDetails
							.find((p) => p.id === item.projectId)
							?.updatedAt.getTime()))
		);
	}
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import ExportService from '$lib/services/export/ExportService';
	$effect(() => {
		if (!items.some((i) => i.projectId === projectId)) projectId = items[0]?.projectId;
	});
	let preset = $state<SavedVideoStylePreset | null>(null);

	let formats = $state.raw<string[]>();
	onMount(() => {
		// Les dimensions de chaque projet seront vérifiées à l'export.
		if (isAndroid)
			void androidVideoFormats(1280, 720, 30, 0)
				.then((result) => (formats = result))
				.catch(console.warn);
		variants = draft ?? $state.snapshot(batch.variants);
		projectId = items[0]?.projectId;
		pick(0);
	});
	const controller = new AbortController();
	onDestroy(() => {
		update();
		draft = variants;
		controller.abort();
		pictures.forEach((p) => URL.revokeObjectURL(p));
	});
	/** @param {number} i Position active. @returns {void} */
	function pick(i: number): void {
		index = i;
		const v = variants[i];
		preset = v?.preset
			? {
					id: v.presetId ?? 0,
					name: v.presetName ?? '',
					data: v.preset,
					resolution: { width: v.width ?? 0, height: v.height ?? 0 },
					createdAt: '',
					updatedAt: ''
				}
			: null;
	}
	/** @returns {void} Retient le preset uniquement dans le brouillon. */
	function update(): void {
		if (!variant) return;
		variant.preset = preset?.data;
		variant.presetId = preset?.id ?? null;
		variant.presetName = preset?.name;
	}
	/** @param {boolean} duplicate Copier la configuration active. @returns {void} */
	function add(duplicate = false): void {
		update();
		const id = Date.now();
		variants.push(
			duplicate
				? { ...$state.snapshot(variant), name: variant.name + ' (2)', id, outputs: {} }
				: {
						id,
						name: m('variantsTab') + ' ' + (variants.length + 1),
						editions: null,
						presetId: null,
						folder: '',
						pattern: '{name} - {variant}',
						fps: 0,
						matching: { mode: 'matchAuto', choices: {} },
						outputs: {}
					}
		);
		pick(variants.length - 1);
	}
	/** @returns {Promise<void>} Persistance du manifeste seulement. */
	async function save(): Promise<void> {
		update();
		for (const v of variants) {
			const saved = batch.variants.find((old) => old.id === v.id);
			if (
				saved &&
				JSON.stringify({ ...saved, enabled: undefined, outputs: undefined }) !==
					JSON.stringify({ ...v, enabled: undefined, outputs: undefined })
			) {
				for (const output of Object.values(v.outputs))
					if (output.status === 'completed') output.stale = true;
			}
		}
		batch.variants = $state.snapshot(variants);
		await BatchService.save(batch);
	}
	/** @param {boolean} compare Comparer les rendus. @returns {Promise<void>} Vignettes natives. */
	async function show(compare = false): Promise<void> {
		if (!projectId || !items.some((i) => i.projectId === projectId) || busy || running) return;
		busy = true;
		message = '';
		update();
		pictures.forEach((p) => URL.revokeObjectURL(p));
		pictures = [];
		try {
			for (const v of compare ? variants : [variant]) {
				const p = await ProjectService.load(projectId);
				await overlay(p, v);
				pictures.push(await preview(p, controller.signal));
			}
		} catch (e) {
			message = String(e);
		} finally {
			busy = false;
		}
	}
	/** @param {'all'|'failed'|'stale'} mode Sorties demandées. @returns {Promise<void>} Précontrôle puis export séquentiel. */
	export async function run(mode: 'all' | 'failed' | 'stale' = 'all'): Promise<void> {
		if (!items.length || !enabled.length || running || busy) return;
		const targets = [...items];
		if (
			!workflow.begin(
				'variants',
				targets.map((item) => item.projectId)
			)
		)
			return;
		running = true;
		stop = false;
		message = '';
		report = [];
		let run: BatchRun | undefined;
		let skipped = 0,
			blocked = 0;
		try {
			await save();
			const mobileFolder = isAndroid ? await ExportService.getExportFolder() : null;
			const paths = new Set<string>();
			const planner = new BatchExportService();
			const jobs: {
				item: BatchProjectItem;
				v: BatchVariant;
				path: string;
				stamp: number;
				destinationKey: string;
			}[] = [];
			const counts = new Map<number, number>();
			for (const item of targets) {
				await workflow.waitFor('variants', item.projectId);
				for (const v of enabled) {
					if (stop) return;
					if (mode === 'stale' && v.outputs[item.projectId]?.status !== 'completed') continue;
					if (mode === 'failed' && v.outputs[item.projectId]?.status !== 'failed') continue;
					try {
						const [entry] = await inspectBatchExportEligibility([item]);
						const p = entry.project;
						const folder = mobileFolder ?? v.folder;
						if (
							!p ||
							p.detail.batchId !== batch.id ||
							!folder ||
							!v.name.trim() ||
							!v.pattern.trim() ||
							(entry.reason && !(include && entry.reason === 'SUBTITLES_MISSING'))
						)
							throw new Error(entry.reason ?? m('blockedRows'));
						await overlay(p, v);
						const visible = p.content.projectTranslation.addedTranslationEditions
							.filter((e) => !layerFlags(p.content, e.name).hidden)
							.map((e) => e.name);
						const warnings = issues(item, visible);
						if (!include && warnings.length)
							throw new Error(m('reviewRows') + ' ' + warnings.join(', '));
						const name = variantName(item, v);
						const original = await ExportService.constrainFilePathLength(
							await join(folder, name + '.' + videoFileExtension(p.projectEditorState.export))
						);
						const previous = v.outputs[item.projectId];
						if (
							previous?.status === 'completed' &&
							!stale(v, item, p.detail.updatedAt.getTime()) &&
							previous.outputPath &&
							(isAndroid && previous.outputPath.startsWith('content://')
								? await invoke<string>('android_export_name', { uri: previous.outputPath }).catch(
										(error) => {
											// Une réponse lente ne prouve pas que le fichier publié a disparu.
											if (String(error).includes('Android export provider timeout')) throw error;
											return '';
										}
									)
								: await exists(previous.outputPath))
						) {
							skipped++;
							report.push(m('completed') + '\n' + previous.outputPath);
							continue;
						}
						const path = await planner.reserveOutputPath(
							folder,
							name,
							videoFileExtension(p.projectEditorState.export),
							paths
						);
						if (path !== original) report.push(m('conflicting') + '\n' + original + ' → ' + path);
						counts.set(item.projectId, (counts.get(item.projectId) ?? 0) + 1);
						jobs.push({
							item,
							v,
							path,
							destinationKey: destination(v, item),
							stamp: p.detail.updatedAt.getTime()
						});
					} catch (e) {
						blocked++;
						report.push(item.projectName + ' (' + v.name + ')\n' + String(e));
					}
				}
				if (!counts.has(item.projectId)) workflow.release('variants', item.projectId);
			}
			if (
				!jobs.length ||
				!(await ModalManager.confirmModal(
					m('exportGroup') +
						' (' +
						jobs.length +
						')\n' +
						report.join('\n') +
						'\n' +
						jobs
							.slice(0, 8)
							.map((j) => j.path)
							.join('\n')
				))
			)
				return;
			const plan = startRun(batch, jobs, blocked, skipped);
			run = plan;
			await runBatchVideos(jobs, async ({ item, v, path, stamp, destinationKey }, i, submitted) => {
				if (stop) return;
				v.outputs[item.projectId] = createDefaultBatchExportState();
				const output = v.outputs[item.projectId];
				output.sourceStamp = stamp;
				output.destinationKey = destinationKey;
				message = i + 1 + ' / ' + jobs.length + '\u2003' + item.projectName + ' (' + v.name + ')';
				try {
					const [entry] = await inspectBatchExportEligibility([item], false, plan.id);
					const p = entry.project;
					if (
						!p ||
						p.detail.batchId !== batch.id ||
						p.detail.updatedAt.getTime() !== stamp ||
						output.destinationKey !== destination(v, item) ||
						(await exists(path)) ||
						(entry.reason && !(include && entry.reason === 'SUBTITLES_MISSING'))
					)
						throw new Error(m('blockedRows'));
					await overlay(p, v);
					const service = new BatchExportService({
						saveBatch: save,
						onUpdate: () => {
							message = item.projectName + ' (' + v.name + ')\u2003' + output.progress + '%';
						}
					});
					await service.run(
						batch,
						[{ ...entry, item: { ...item, export: output }, outputPath: path }],
						mobileFolder ?? v.folder,
						include,
						false,
						{ run: plan, index: i, submitted }
					);
				} catch (e) {
					output.status = 'failed';
					output.error = String(e);
					plan.failures.set(i, String(e));
				}
				report.push(
					item.projectName +
						' (' +
						v.name +
						')\n' +
						(output.error ?? output.outputPath ?? m(output.status))
				);
				await save();
				const left = counts.get(item.projectId)! - 1;
				counts.set(item.projectId, left);
				if (!left) workflow.release('variants', item.projectId);
			});
		} catch (e) {
			message = String(e);
		} finally {
			if (run) finishRun(run);
			workflow.finish('variants');
			running = false;
		}
	}
</script>

<fieldset class:blank={!variants.length} disabled={busy || running}>
	<section class="tabs">
		{#if !variants.length}<Icon name="Grid3x3" size={34} />
			<h2>{m('emptyVariants')}</h2>
			<p class="text-secondary">{m('variantHint')}</p>{:else}<h3>
				{m('variantsTab')}
				<span class="ms-1 rounded bg-accent px-1.5 text-xs tabular-nums">{variants.length}</span>
			</h3>{/if}
		{#each variants as v, i (v.id)}<div class="flex items-center gap-1">
				<input
					type="checkbox"
					aria-label={v.name}
					checked={v.enabled !== false}
					onchange={(e) => (v.enabled = e.currentTarget.checked)}
				/><button
					class="btn"
					aria-pressed={i === index}
					onclick={() => {
						update();
						pick(i);
					}}>{v.name}</button
				>
			</div>{/each}
		<button class="btn-accent" onclick={() => add()}><Icon name="Plus" />{m('newVariant')}</button>
	</section>
	{#if variant}
		<section class="scene">
			<h2>
				{variant.name}
				<small class="ms-2 text-secondary" dir="ltr">{items.length} × {enabled.length}</small>
			</h2>
			{@render chooseScope()}
			<div class="flex flex-wrap">
				{#each pictures as url, i (url)}<figure>
						<img src={url} alt={m('preview')} />
						<figcaption>{pictures.length > 1 ? variants[i]?.name : variant.name}</figcaption>
					</figure>{/each}
			</div>
			<Select
				label={m('project')}
				bind:value={projectId}
				options={items.map((item) => ({ value: item.projectId, label: item.projectName }))}
			/>
			<div class="commands">
				<button class="btn" disabled={!items.length} onclick={() => show()}>{m('preview')}</button
				><button
					class="btn"
					disabled={!items.length || variants.length < 2}
					onclick={() => show(true)}>{m('compareRows')}</button
				>
			</div>
			{#each items as item (item.projectId)}<div class="row">
					<strong>{item.projectName}</strong>{#each enabled as v (v.id)}<span
							title={variantName(item, v)}
							><bdi>{v.name}</bdi>
							<small class="ms-1 text-secondary"
								>{stale(v, item)
									? m('staleRows')
									: v.outputs[item.projectId]?.status === 'failed'
										? m('failed')
										: v.outputs[item.projectId]?.status === 'completed'
											? '✓'
											: issues(item, v.editions ?? []).length
												? m('reviewRows')
												: v.editions
													? m('valid')
													: '—'}</small
							></span
						>{/each}
				</div>{/each}
		</section>
		<section class="options">
			<h3>{m('variantName')}</h3>
			<input aria-label={m('variantName')} bind:value={variant.name} />
			<div class="commands">
				<button class="btn" onclick={() => add(true)}
					><Icon name="Copy" />{m('duplicateRow')}</button
				>
				<button
					class="btn danger-color"
					onclick={async () => {
						if (await ModalManager.confirmModal(m('deleteRow') + ' ' + variant.name + ' ?')) {
							variants.splice(index, 1);
							pick(0);
							await save();
						}
					}}><Icon name="Trash2" />{m('deleteRow')}</button
				>
			</div>
			<h3>{m('appearance')}</h3>
			{#key variant.id + ':' + items.map((item) => item.projectId).join(',')}<BatchPreset
					{batch}
					{items}
					local={savedStylePresets}
					bind:preset
					bind:matching={variant.matching}
					bind:busy
				/>{/key}
			{#if preset}<button class="btn" onclick={() => (preset = null)}>× {preset.name}</button>{/if}
			<label
				><input
					type="checkbox"
					checked={variant.editions !== null}
					onchange={(e) =>
						(variant.editions = e.currentTarget.checked ? ['arabic', ...editions] : null)}
				/>
				{variant.editions ? m('visibleTexts') : m('inheritTexts')}</label
			>
			{#if variant.editions}{#each [...new Set( ['arabic', ...editions, ...variant.editions] )] as name (name)}<label
						><input
							type="checkbox"
							checked={variant.editions.includes(name)}
							onchange={(e) =>
								(variant.editions = e.currentTarget.checked
									? [...variant.editions!, name]
									: variant.editions!.filter((n) => n !== name))}
						/>
						{name === 'arabic' ? m('subtitlesGroup') : name}
						{name !== 'arabic' && !editions.includes(name)
							? '⚠ ' + m('missingEdition')
							: ''}</label
					>{/each}{/if}
			<h3>{m('outputOptions')}</h3>
			<label class="param"
				>{$LL.export.videoCodec()}<Select
					bind:value={variant.codec}
					options={[
						{ value: undefined, label: '—' },
						{ value: 'h264', label: 'H.264', disabled: !!formats && !formats.includes('h264') },
						{ value: 'h265', label: 'H.265', disabled: !!formats && !formats.includes('h265') }
					] as const}
				/></label
			>
			<label class="param"
				>Mb/s <input
					type="number"
					min="0"
					max="200"
					step="0.1"
					bind:value={variant.bitrate}
				/></label
			>
			<label class="param"
				>FPS <input type="number" min="0" max="120" bind:value={variant.fps} /></label
			>
			<label
				>{m('resolutionRows')}
				<span
					><input
						aria-label={$LL.home.library.width()}
						type="number"
						min="2"
						bind:value={variant.width}
					/>
					×
					<input
						aria-label={$LL.home.library.height()}
						type="number"
						min="2"
						bind:value={variant.height}
					/></span
				></label
			>
			<label>{m('filePattern')}<input bind:value={variant.pattern} /></label>
			{#if isAndroid}<ExportFolderPicker />{:else}<button
					class="btn"
					onclick={async () => {
						const f = await open({ directory: true });
						if (typeof f === 'string') variant.folder = f;
					}}>{variant.folder || m('folderRows')}</button
				>{/if}
			<button
				class="btn"
				onclick={() =>
					save()
						.then(() => (message = m('completed')))
						.catch((e) => (message = String(e)))}>{m('saveRows')}</button
			>
			<label><input type="checkbox" bind:checked={include} />{m('exportNonReadyProjects')}</label>
			<button class="btn-accent" disabled={!items.length || !enabled.length} onclick={() => run()}
				>{m('exportFiles', { count: items.length * enabled.length })}</button
			>
			<button class="btn" onclick={() => run('failed')}>{m('retryFailed')}</button><button
				class="btn"
				onclick={() => run('stale')}>{m('staleRows')}</button
			>
		</section>
	{/if}
</fieldset>
<div role="status">
	{#if running}<button class="btn" disabled={stop} onclick={() => (stop = true)}
			>{$LL.common.cancel()}</button
		>{/if}{message}{#each report as line, index (index)}<p>{line}</p>{/each}
</div>

<style>
	fieldset {
		min-width: 0;
		margin: 0;
		display: grid;
		grid-template-columns: 225px minmax(0, 1fr) 336px;
		flex: 1;
		min-height: 0;
	}
	section,
	[role='status'] {
		min-width: 0;
		padding: 18px;
		overflow: auto;
		overflow-wrap: anywhere;
	}
	section:not(.scene) {
		border-inline: 1px solid var(--border-color);
		background: var(--bg-secondary);
	}
	[role='status'] {
		max-height: 22vh;
		white-space: pre-line;
	}
	input:not([type='checkbox']),
	button {
		padding: 7px;
		max-width: 100%;
		margin-block: 4px;
		min-height: 38px;
		border-radius: 8px;
	}

	input:not([type='checkbox']) {
		background-color: var(--bg-primary);
		border: 1px solid var(--border-color);
	}
	input[type='number'] {
		width: 75px;
	}
	button[aria-pressed='true'] {
		color: var(--accent-primary);
	}
	.tabs button,
	label {
		display: block;
	}
	.row {
		content-visibility: auto;
		contain-intrinsic-size: auto 50px;
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
		flex-wrap: wrap;
		gap: 14px;
		border-bottom: 1px solid var(--border-color);
		padding: 14px 0;
	}
	img {
		max-width: 100%;
		max-height: 38vh;
	}
	.btn-accent {
		border-radius: 6px;
		padding: 10px;
	}
	.options > button {
		width: 100%;
		margin-block: 5px;
	}
	.tabs button {
		text-align: start;
		flex: 1;
	}
	.tabs button[aria-pressed='true'] {
		background: var(--bg-accent);
	}
	.scene :global(label .panel-select) {
		margin-inline-start: 6px;
		max-width: 65%;
		padding: 5px;
		border: 1px solid var(--border-color);
		border-radius: 5px;
		background: var(--bg-primary);
	}
	.scene > :global(.panel-select) {
		width: 100%;
	}
	h2 {
		font-size: 18px;
		font-weight: bold;
	}
	@media (max-width: 900px) {
		fieldset {
			display: block;
			overflow: auto;
		}
		.tabs {
			display: flex;
			overflow: auto;
			gap: 10px;
		}
		.tabs button,
		.tabs > div {
			flex: none;
		}
		.row {
			display: flex;
			font-size: 12px;
			gap: 8px;
		}
		.row strong {
			flex-basis: 100%;
		}
		.tabs {
			position: sticky;
			top: 0;
			z-index: 1;
		}
		.scene {
			max-height: 45vh;
		}
	}

	fieldset.blank {
		display: grid;
		grid-template-columns: 1fr;
		place-items: center;
		overflow: auto;
	}
	.blank .tabs {
		position: static;
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: 12px;
		background: none;
		border: none;
		max-width: 380px;
		color: var(--text-primary);
	}
	.blank .tabs :global(svg) {
		color: var(--accent-primary);
	}
	.tabs button.btn-accent,
	.commands button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		flex: auto;
		padding-inline: 10px;
	}
	.tabs button.btn-accent :global(svg) {
		color: inherit;
	}
	.tabs .btn-accent {
		margin-top: 14px;
		width: 100%;
	}
	.tabs > div {
		gap: 9px;
	}
	.tabs .btn {
		min-width: 0;
		overflow-wrap: anywhere;
		border-color: transparent;
	}
	.tabs button[aria-pressed='true'] {
		border-color: var(--accent-primary);
		background: var(--wash);
	}
	.scene {
		padding: 24px;
	}
	.scene h2 {
		margin-bottom: 14px;
		font-size: 20px;
	}
	.scene :global(.panel-select) {
		background: var(--bg-secondary);
	}
	.commands {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	.scene .commands {
		margin-bottom: 15px;
	}
	.row {
		align-items: center;
		background: var(--bg-secondary);
		padding: 13px;
		border: 1px solid var(--border-color);
		border-radius: 9px;
		margin-bottom: 8px;
	}
	.row span {
		font-size: 12px;
		color: var(--text-secondary);
	}
	.options > input,
	.options label > input:not([type='checkbox']) {
		width: 100%;
	}
	h3 {
		font-weight: 600;
		font-size: 14px;
		padding-bottom: 8px;
	}
	.options h3:not(:first-child) {
		border-top: 1px solid var(--border-color);
		margin-top: 16px;
		padding-top: 16px;
	}
	.options label {
		padding-block: 5px;
	}
	.options .param {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.options .param input:not([type='checkbox']),
	.options .param :global(.panel-select) {
		width: 100px;
	}
	.options label span {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.options label:has(input[type='checkbox']) {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 36px;
	}
	[role='status']:empty {
		display: none;
	}
	@media (max-width: 900px) {
		.scene,
		.options {
			padding: 14px;
		}
		.tabs {
			padding: 8px 12px;
			align-items: center;
			border-bottom: 1px solid var(--border-color);
		}
		.tabs h3 {
			display: none;
		}
		.tabs .btn-accent {
			width: auto;
			margin: 0;
			flex: none;
		}
		.tabs button,
		.commands button,
		.options > button {
			min-height: 42px;
		}
		.scene h2 {
			font-size: 17px;
			margin: 0 0 8px;
		}
		.row {
			padding: 10px;
			gap: 6px;
		}
		.scene {
			max-height: 52vh;
		}
	}
</style>
