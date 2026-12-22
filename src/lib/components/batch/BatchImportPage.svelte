<script lang="ts">
	import { batchView } from './batchView.svelte';
	import Icon from '../shared/Icon.svelte';
	import { batchMessage as msg } from './batchProjectPresentation';
	import { readDir, readTextFile, writeTextFile } from '@tauri-apps/plugin-fs';
	import { join } from '@tauri-apps/api/path';
	import { isAndroid } from '$lib/platform/capabilities';
	import {
		QdcRecitationService,
		type QdcRecitation
	} from '$lib/services/quran/QdcRecitationService';
	let recitations = $state<QdcRecitation[]>([]),
		recitation = $state<number>(),
		chapters = $state<number[]>([]);
	/** @returns {void} Ajoute les sourates sans télécharger d'audio à la lecture. */
	function addChapters(): void {
		const entry = recitations.find((r) => r.id === recitation);
		if (!entry) return;
		for (const id of chapters)
			rows.push({
				line: rows.length + 1,
				source: 'https://quran.com/' + id,
				projectName: String(id).padStart(3, '0') + ' - ' + entry.reciter_name,
				reciter: entry.reciter_name,
				catalog: { recitationId: entry.id, surahId: id },
				preferredMode: 'audio_only'
			});
		chapters = [];
		panel = '';
	}
	import { onMount } from 'svelte';
	import { getCurrentWebview } from '@tauri-apps/api/webview';
	import { getLocalBatchMediaType } from '$lib/services/batch/BatchMediaService';
	import { materializeSelectedFile, withSelectedFile } from '$lib/platform/files';
	import { Batch } from '$lib/classes/project/Batch';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { BatchService } from '$lib/services/batch/BatchService';
	import { open, save } from '@tauri-apps/plugin-dialog';

	import { get } from 'svelte/store';
	import {
		parseBatchCsv,
		validateBatchName,
		validateBatchRows,
		type BatchCsvError,
		type BatchCsvErrorCode
	} from '../../services/batch/batchCsv';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';

	let { existing, close }: { existing?: Batch; close?: () => void } = $props();
	let batchName = $state('');
	const kinds = ['recitation', 'speech'] as const;
	let kind = $state<Batch['kind']>('recitation');
	let speech = $derived((existing?.kind ?? kind) === 'speech');
	let common = $state('');
	let panel = $state('');
	let loadingCatalog = $state(false);
	let libraryQuery = $state('');
	/** @param {string} source Source d’ajout choisie. @returns {Promise<void>} Ouvre les options et charge uniquement le catalogue demandé. */
	async function chooseSource(source: string): Promise<void> {
		creationError = '';
		panel = panel === source ? '' : source;
		if (panel !== 'catalogRows' || loadingCatalog || recitations.length) return;
		loadingCatalog = true;
		try {
			recitations = await QdcRecitationService.getRecitations();
		} catch (e) {
			creationError = String(e);
		} finally {
			loadingCatalog = false;
		}
	}
	let mode = $state<'audio_only' | 'audio_video'>('audio_only');
	let paste = $state(''),
		mapping = $state<string[]>([]),
		header = $state(true);
	let columns = $derived(
		paste
			.trim()
			.split(/\r?\n/)[0]
			.split(/[;,\t]/)
	);
	/** @returns {void} Réinterprète uniquement les intitulés en conservant les lignes originales. */
	function mapColumns(): void {
		const delimiter = paste.match(/[;,\t]/)?.[0] ?? ';';
		paste =
			mapping.join(delimiter) +
			'\n' +
			(header ? paste.trim().split(/\r?\n/).slice(1).join('\n') : paste);
		parse();
	}
	let rows = $state<import('$lib/services/batch/batchCsv').BatchCsvRow[]>([]);
	let template = $derived(
		speech
			? 'project_name;speaker;source\n01;Speaker;C:\\Audio\\01.mp3'
			: 'project_name;reciter;source;filepath_segmentation\n01;Reciter;C:\\Audio\\01.mp3;C:\\Audio\\01.json\n02;Reciter;C:\\Audio\\02.mp4;'
	);
	let errors = $state<BatchCsvError[]>([]);
	let isReading = $state(false);
	let isCreating = $state(false);
	let creationError = $state('');
	let templateCopy = $derived(
		$LL.batch as unknown as {
			downloadCsvTemplate: () => string;
		}
	);
	let batchNameError = $derived(validateBatchName(batchName));
	let canCreate = $derived(
		!isCreating && !isReading && (existing ? rows.length > 0 : !batchNameError)
	);

	/**
	 * Retourne à la homepage sans modifier les données importées.
	 * @returns {void}
	 */
	function backToHome(): void {
		globalState.currentPage = 'home';
	}

	/**
	 * Enregistre un modèle CSV UTF-8 contenant la colonne JSON optionnelle.
	 * @returns {Promise<void>} Promesse résolue après l'enregistrement ou l'annulation.
	 */
	async function downloadCsvTemplate(): Promise<void> {
		const filePath = await save({
			defaultPath: 'qurancaption_batch_template.csv',
			filters: [{ name: get(LL).batch.csvFile(), extensions: ['csv'] }]
		});
		if (!filePath) return;

		try {
			await writeTextFile(filePath, '\uFEFF' + template + '\n');
		} catch (error) {
			const messages = get(LL).batch as unknown as {
				templateSaveFailed: (args: { error: string }) => string;
			};
			creationError = messages.templateSaveFailed({ error: String(error) });
		}
	}

	/**
	 * Traduit un code d'erreur CSV en explication utilisateur.
	 * @param {BatchCsvErrorCode} code Code d'erreur à traduire.
	 * @returns {string} Message localisé.
	 */
	function getErrorMessage(code: BatchCsvErrorCode): string {
		const messages = get(LL).batch;
		const segmentationMessages = messages as unknown as {
			errorSegmentationJsonFileNotFound: () => string;
			errorInvalidSegmentationJson: () => string;
		};
		switch (code) {
			case 'invalid-header':
				return messages.errorInvalidHeader();
			case 'missing-column':
				return messages.errorMissingColumn();
			case 'too-many-columns':
				return messages.errorTooManyColumns();
			case 'malformed-csv':
				return messages.errorMalformedCsv();
			case 'project-name-empty':
				return messages.errorProjectNameEmpty();
			case 'reciter-empty':
				return messages.errorReciterEmpty();
			case 'source-empty':
				return messages.errorSourceEmpty();
			case 'project-name-too-long':
				return messages.errorProjectNameTooLong();
			case 'reciter-too-long':
				return messages.errorReciterTooLong();
			case 'project-name-unsafe':
				return messages.errorProjectNameUnsafe();
			case 'reciter-unsafe':
				return messages.errorReciterUnsafe();
			case 'local-media-only':
				return messages.localMediaOnly();
			case 'invalid-url':
				return messages.errorInvalidUrl();
			case 'file-not-found':
				return messages.errorFileNotFound();
			case 'unsupported-media':
				return messages.errorUnsupportedMedia();
			case 'segmentation-json-file-not-found':
				return segmentationMessages.errorSegmentationJsonFileNotFound();
			case 'invalid-segmentation-json':
				return segmentationMessages.errorInvalidSegmentationJson();
		}
	}

	/**
	 * Ouvre, parse puis valide intégralement un fichier CSV de batch.
	 * @returns {Promise<void>} Promesse résolue après la prévisualisation.
	 */
	async function selectCsv(): Promise<void> {
		isReading = true;
		creationError = '';
		try {
			const selected = await open({
				multiple: false,
				directory: false,
				// Sans filtre, Tauri ouvre les documents Android plutôt qu'un fournisseur ACTION_PICK.
				filters: isAndroid ? [] : [{ name: get(LL).batch.csvFile(), extensions: ['csv'] }]
			});
			if (!selected) return;
			const filePath = Array.isArray(selected) ? selected[0] : selected;
			paste = await withSelectedFile(filePath, readTextFile);
			parse();
		} catch (error) {
			if (isAndroid && String(error).includes('File picker cancelled')) return;
			creationError = get(LL).batch.readFailed({ error: String(error) });
		} finally {
			isReading = false;
		}
	}

	/**
	 * Crée le batch et ses projets après une validation sans erreur.
	 * @returns {Promise<void>} Promesse résolue après l'ouverture du workspace.
	 */
	async function createBatch(): Promise<void> {
		if (!canCreate) return;
		isCreating = true;
		creationError = '';
		try {
			const checked = await validateBatchRows(
				rows.map((r, i) => ({
					...r,
					line: i + 1,
					reciter: r.reciter.trim() || common.trim(),
					projectName: r.projectName.trim(),
					source: r.source.trim(),
					preferredMode: r.preferredMode ?? mode
				}))
			);
			errors = checked.errors;
			if (speech)
				for (const r of rows)
					if (r.segmentationJsonPath)
						errors.push({ line: r.line, code: 'invalid-segmentation-json' });
			if (errors.length) return;
			const batch = await BatchService.createBatch(
				existing?.name ?? batchName,
				checked.rows,
				existing?.kind ?? kind,
				existing
			);
			if (existing) {
				close?.();
				return;
			}
			AnalyticsService.trackBatchCreated({
				project_count: rows.length,
				url_source_count: rows.filter((row) => row.source.startsWith('http')).length,
				file_source_count: rows.filter((row) => !row.source.startsWith('http')).length,
				presegmented_count: rows.filter((row) => Boolean(row.segmentationJsonPath)).length
			});
			const view = batchView(batch.id);
			view.category = 'projectsTab';
			view.action = 'newRows';
			globalState.currentBatchId = batch.id;
			globalState.currentPage = 'batch-workspace';
		} catch (error) {
			creationError = get(LL).batch.createFailed({ error: String(error) });
		} finally {
			isCreating = false;
		}
	}

	/** @returns {void} Ajoute les lignes CSV valides au brouillon. */
	function parse(): void {
		const result = parseBatchCsv(paste);
		errors = result.errors;
		mapping = errors.some((e) => e.code === 'invalid-header')
			? ['project_name', 'reciter', 'source', 'filepath_segmentation'].slice(0, columns.length)
			: [];
		if (!errors.length) {
			rows.push(...result.rows);
			panel = '';
			paste = '';
		}
	}
	/** @param {string[]} paths Sélection ou dépôt. @returns {Promise<void>} Lignes ajoutées sans import. */
	async function append(paths: string[]): Promise<void> {
		for (const path of paths) {
			const source = await materializeSelectedFile(path, 0);
			if (getLocalBatchMediaType(source) === 'unknown') continue;
			rows.push({
				line: rows.length + 1,
				projectName: source
					.split(/[\\/]/)
					.at(-1)!
					.replace(/\.[^.]+$/, ''),
				source,
				reciter: ''
			});
		}
	}
	/** @param {boolean} folder Sélection d'un dossier. @returns {Promise<void>} Sources proposées. */
	async function choose(folder = false): Promise<void> {
		try {
			const paths = await open({ directory: folder, multiple: !folder });
			if (!paths) return;
			if (typeof paths === 'string' && folder) {
				for (const entry of await readDir(paths))
					if (entry.isFile) await append([await join(paths, entry.name)]);
			} else await append(Array.isArray(paths) ? paths : [paths]);
		} catch (e) {
			creationError = String(e);
		}
	}
	onMount(() => {
		if (!existing || isAndroid) return;
		const off = getCurrentWebview().onDragDropEvent(({ payload }) => {
			if (payload.type === 'drop')
				void append(payload.paths).catch((e) => (creationError = String(e)));
		});
		return () => void off.then((fn) => fn());
	});
	/** @param {number} id Projet choisi. @param {boolean} copy Copier si déjà affilié. @returns {Promise<void>} Ajout confirmé. */
	async function attach(id: number, copy: boolean): Promise<void> {
		if (
			!existing ||
			isCreating ||
			(copy && !(await ModalManager.confirmModal(msg('copyConflict'))))
		)
			return;
		isCreating = true;
		try {
			await BatchService.attach(existing, id, copy);
			close?.();
		} catch (e) {
			creationError = String(e);
		} finally {
			isCreating = false;
		}
	}
	import ModalManager from '$lib/components/modals/ModalManager';
</script>

{#if !existing}
	<div class="grid min-h-full place-items-center p-4 text-primary">
		<form
			class="w-full max-w-[540px] rounded-2xl border border-color bg-secondary shadow-xl text-sm"
			onsubmit={(e) => {
				e.preventDefault();
				void createBatch();
			}}
		>
			<div class="p-5 sm:p-6">
				<h2 class="mb-5 text-xl font-bold tracking-tight">{$LL.batch.newBatch()}</h2>
				<label for="batch-name" class="block mb-2 font-semibold">{$LL.batch.batchName()}</label>
				<input
					id="batch-name"
					class="w-full h-11 rounded-lg border border-color bg-primary px-3"
					bind:value={batchName}
					maxlength={Batch.NAME_MAX_LENGTH}
					placeholder={speech ? $LL.home.speechExample() : $LL.batch.batchNamePlaceholder()}
					autocomplete="off"
					aria-invalid={batchNameError === 'unsafe'}
					disabled={isCreating}
				/>
				{#if batchNameError === 'unsafe'}
					<p class="danger-color mt-2" role="alert">{$LL.batch.errorBatchNameUnsafe()}</p>
				{/if}
				<fieldset class="mt-5" disabled={isCreating}>
					<legend class="mb-2 font-semibold">{$LL.home.projectKind()}</legend>
					<div class="grid gap-3 min-[510px]:grid-cols-2">
						{#each kinds as value (value)}
							<label
								class="choice rounded-xl border border-color p-3.5 cursor-pointer"
								class:selected={kind === value}
							>
								<Icon name={value === 'speech' ? 'Mic' : 'BookOpen'} size={21} />
								<strong>{$LL.home[value]()}</strong>
								<span class="text-xs text-secondary"
									>{value === 'speech' ? $LL.home.speechHint() : $LL.home.recitationHint()}</span
								>
								<input type="radio" name="kind" {value} bind:group={kind} />
							</label>
						{/each}
					</div>
				</fieldset>
				{#if creationError}<p class="danger-color mt-3 break-words" role="alert">
						{creationError}
					</p>{/if}
			</div>
			<footer
				class="flex items-center justify-end gap-3 border-t border-color px-5 py-4 sm:px-6 font-medium"
			>
				<button
					type="button"
					class="px-3 min-h-11 text-secondary hover:text-primary"
					disabled={isCreating}
					onclick={close ?? backToHome}>{$LL.common.cancel()}</button
				>
				<button
					class="btn-accent disabled:opacity-65 flex flex-1 sm:flex-none items-center justify-center gap-2 min-h-11 px-4"
					disabled={!canCreate}
					aria-busy={isCreating}
				>
					<Icon name="Plus" />{isCreating ? $LL.batch.creatingBatch() : $LL.batch.createBatch()}
				</button>
			</footer>
		</form>
	</div>
{:else}
	<div class="import-panel" role="dialog" aria-modal="true" aria-labelledby="add-title">
		<header>
			<div class="min-w-0">
				<h2 id="add-title" class="font-bold text-xl">{msg('newRows')}</h2>
				<p class="truncate text-secondary">
					{existing.name}
					<span class="ms-2 rounded bg-accent px-1.5 py-0.5 text-xs"
						>{msg(speech ? 'speechBatch' : 'recitationBatch')}</span
					>
				</p>
			</div>
			<button aria-label={$LL.common.close()} disabled={isCreating} onclick={close}
				><Icon name="X" size={20} /></button
			>
		</header>
		<div class="scroll">
			<fieldset disabled={isCreating || isReading}>
				<legend class="mb-3 text-secondary"
					>{isAndroid ? msg('chooseSource') : msg('dropHint')}</legend
				>
				<div class="sources">
					<button
						onclick={() => {
							panel = '';
							rows.push({ line: rows.length + 1, projectName: '', reciter: '', source: '' });
						}}><Icon name="FilePenLine" size={21} />{msg('addRow')}</button
					>
					<button onclick={() => choose()}
						><Icon name="Upload" size={21} />{msg('filesRows')}</button
					>
					{#if !isAndroid}<button onclick={() => choose(true)}
							><Icon name="FolderOpen" size={21} />{msg('folderRows')}</button
						>{/if}
					{#each ['libraryRows', ...(!speech ? ['catalogRows'] : []), 'csvFile'] as source (source)}
						<button
							data-source={source}
							aria-expanded={panel === source}
							onclick={() => chooseSource(source)}
						>
							<Icon
								name={source === 'libraryRows'
									? 'Library'
									: source === 'catalogRows'
										? 'BookOpen'
										: 'ListChecks'}
								size={21}
							/>{msg(source)}</button
						>
					{/each}
				</div>
				{#if panel === 'libraryRows'}
					<div class="source-box">
						<input
							type="search"
							bind:value={libraryQuery}
							aria-label={msg('findRow')}
							placeholder={msg('findRow')}
						/>
						<div class="mt-2 max-h-52 overflow-auto">
							{#each globalState.userProjectsDetails.filter((p) => p.kind === existing?.kind && p.batchId !== existing?.id && p.name
										.toLowerCase()
										.includes(libraryQuery.toLowerCase())) as p (p.id)}
								<button
									class="w-full justify-between"
									onclick={() => attach(p.id, p.batchId != null)}
									><span class="truncate">{p.name}</span>{#if p.batchId != null}<small
											>{msg('duplicateRow')}</small
										>{/if}<Icon name={p.batchId != null ? 'Copy' : 'Plus'} /></button
								>
							{:else}<p class="text-secondary">{msg('noCompatible')}</p>{/each}
						</div>
					</div>
				{:else if panel === 'catalogRows'}
					<div class="source-box">
						{#if loadingCatalog}<p role="status">{$LL.batch.loadingBatch()}</p>{:else}
							<label
								>{$LL.batch.reciter()}<select bind:value={recitation}>
									<option value={undefined}>{$LL.batch.reciter()}</option>
									{#each recitations as r (r.id)}<option value={r.id}
											>{r.reciter_name} {r.style ?? ''}</option
										>{/each}</select
								></label
							>
							<div class="grid grid-cols-4 sm:grid-cols-8 gap-2 my-3 max-h-52 overflow-auto">
								{#each Array(114) as _, i (i)}<label class="chapter"
										><input type="checkbox" value={i + 1} bind:group={chapters} /> {i + 1}</label
									>{/each}
							</div>
							<button class="btn" disabled={!recitation || !chapters.length} onclick={addChapters}
								><Icon name="Plus" />{msg('addRow')} ({chapters.length})</button
							>
						{/if}
					</div>
				{:else if panel === 'csvFile'}
					<div class="source-box">
						<div class="flex flex-wrap gap-2">
							<button class="btn" onclick={selectCsv}
								><Icon name="Upload" />{isReading
									? $LL.batch.readingCsv()
									: $LL.batch.selectCsv()}</button
							>
							<button class="text-accent-primary" onclick={downloadCsvTemplate}
								><Icon name="Download" />{templateCopy.downloadCsvTemplate()}</button
							>
						</div>
						<label
							>{msg('csvData')}<textarea
								dir="ltr"
								{...{ autocorrect: 'off' }}
								autocapitalize="off"
								spellcheck="false"
								rows="4"
								placeholder={template}
								bind:value={paste}
								oninput={() => (mapping = [])}
							></textarea></label
						>
						{#if mapping.length}
							<label class="flex gap-2 items-center"
								><input type="checkbox" bind:checked={header} /> project_name · {speech
									? 'speaker'
									: 'reciter'} · source</label
							>
							<div class="fields">
								{#each columns as column, i (i)}<label
										>{column}<select bind:value={mapping[i]}>
											{#each ['project_name', 'reciter', 'source', ...(!speech ? ['filepath_segmentation'] : [])] as key (key)}<option
													value={key}>{speech && key === 'reciter' ? 'speaker' : key}</option
												>{/each}
										</select></label
									>{/each}
							</div>
						{/if}
						<button
							class="btn"
							disabled={!paste.trim()}
							onclick={() => (mapping.length ? mapColumns() : parse())}
							><Icon name="ListChecks" />{$LL.batch.preview()}</button
						>
					</div>
				{/if}
				{#if errors.length || creationError}<div role="alert" class="my-3 danger-color break-words">
						{#each errors as error (error)}<p>
								{$LL.batch.lineError({ line: error.line, message: getErrorMessage(error.code) })}
							</p>{/each}
						{creationError}
					</div>{/if}
				<h3>{msg('commonOptions')}</h3>
				<div class="fields">
					<label
						>{speech ? msg('personSpeech') : $LL.batch.reciter()}<input
							placeholder={speech ? $LL.home.speaker() : $LL.batch.reciter()}
							bind:value={common}
						/></label
					>
					<label
						>{msg('importMedia')}<select bind:value={mode}
							><option value="audio_only">{msg('audioOnly')}</option><option value="audio_video"
								>{msg('audioVideo')}</option
							></select
						></label
					>
				</div>
				{#if rows.length}
					<h3>{$LL.batch.preview()} · {rows.length}</h3>
					{#each rows as row, i (row)}
						<div class="draft">
							<div class="draft-title">
								<strong>{$LL.batch.project()} {i + 1}</strong>
								<button
									aria-label={msg('moveUp')}
									title={msg('moveUp')}
									disabled={!i}
									onclick={() => rows.splice(i - 1, 0, ...rows.splice(i, 1))}
									><Icon name="ChevronUp" /></button
								>
								<button
									aria-label={msg('duplicateRow')}
									title={msg('duplicateRow')}
									onclick={() => rows.splice(i + 1, 0, { ...row })}><Icon name="Copy" /></button
								>
								<button
									class="danger-color"
									aria-label={msg('deleteRow')}
									title={msg('deleteRow')}
									onclick={() => rows.splice(i, 1)}><Icon name="Trash2" /></button
								>
							</div>
							<div class="fields">
								<label>{msg('rowName')}<input bind:value={row.projectName} /></label>
								<label
									>{speech ? msg('personSpeech') : $LL.batch.reciter()}<input
										placeholder={common}
										bind:value={row.reciter}
									/></label
								>
								<div class="col-span-full flex items-end gap-2">
									<label class="flex-1"
										>{$LL.batch.source()}<input
											dir="auto"
											{...{ autocorrect: 'off' }}
											autocapitalize="off"
											spellcheck="false"
											bind:value={row.source}
											oninput={() => (row.catalog = undefined)}
										/></label
									>
									<button
										class="btn"
										title={msg('relinkRows')}
										aria-label={msg('relinkRows')}
										onclick={async () => {
											const p = await open();
											if (typeof p === 'string') {
												row.source = await materializeSelectedFile(p, 0);
												row.catalog = undefined;
											}
										}}><Icon name="FolderOpen" /></button
									>
								</div>
								{#if !speech}<label
										>{msg('importSeg')}<input
											{...{ autocorrect: 'off' }}
											autocapitalize="off"
											spellcheck="false"
											placeholder="JSON"
											bind:value={row.segmentationJsonPath}
										/></label
									>{/if}
								<label
									>{msg('importMedia')}<select bind:value={row.preferredMode}>
										<option value={undefined}>{msg('commonMode')}</option><option value="audio_only"
											>{msg('audioOnly')}</option
										><option value="audio_video">{msg('audioVideo')}</option></select
									></label
								>
							</div>
						</div>
					{/each}
				{/if}
			</fieldset>
		</div>
		<footer>
			<span class="text-secondary">{$LL.batch.projectsCount({ count: rows.length })}</span>
			<button disabled={isCreating} onclick={close}>{$LL.common.cancel()}</button>
			<button class="btn-accent" disabled={!canCreate} aria-busy={isCreating} onclick={createBatch}
				><Icon name="Plus" />{msg('newRows')}</button
			>
		</footer>
	</div>
{/if}

<style>
	.choice {
		display: grid;
		grid-template-columns: 1fr auto;
		grid-template-rows: auto auto 1fr;
		gap: 5px 10px;
		background: color-mix(in srgb, var(--bg-primary) 60%, transparent);
	}
	.choice input {
		grid-area: 1/2;
		align-self: center;
	}
	.choice strong,
	.choice span {
		grid-column: 1/-1;
	}
	.choice strong {
		margin-top: 5px;
	}
	.choice:hover,
	.choice.selected,
	#batch-name:focus {
		border-color: var(--accent-primary);
	}
	.choice.selected {
		background: color-mix(in srgb, var(--accent-primary) 12%, var(--bg-primary));
	}
	.choice.selected :global(svg) {
		color: var(--accent-primary);
	}
	.choice:focus-within,
	form button:focus-visible {
		outline: 2px solid var(--accent-primary);
		outline-offset: 2px;
	}
	@media (max-width: 509px) {
		.choice {
			grid-template-columns: auto 1fr auto;
			grid-template-rows: auto auto;
			align-items: center;
		}
		.choice strong,
		.choice span {
			grid-column: 2;
			margin: 0;
		}
		.choice input {
			grid-area: 1/3/3;
		}
		.choice :global(svg) {
			grid-row: 1/3;
		}
	}

	.import-panel {
		display: flex;
		flex-direction: column;
		min-width: 0;
		width: min(890px, 100%);
		max-height: 100%;
		min-height: 0;
		border: 1px solid var(--border-color);
		border-radius: 16px;
		background: var(--bg-secondary);
		box-shadow: 0 20px 70px #0005;
		font-size: 14px;
		--pad: 24px;
	}
	.import-panel header,
	.import-panel footer,
	.draft-title {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.import-panel header,
	.import-panel footer {
		padding: 16px var(--pad);
	}
	.import-panel header {
		justify-content: space-between;
		border-bottom: 1px solid var(--border-color);
	}
	.import-panel footer {
		justify-content: flex-end;
		border-top: 1px solid var(--border-color);
	}
	.import-panel footer span,
	.draft-title strong {
		margin-inline-end: auto;
	}
	.scroll {
		overflow: auto;
		overscroll-behavior: contain;
		padding: var(--pad);
	}
	.import-panel fieldset,
	.import-panel label {
		min-width: 0;
	}
	.import-panel button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-height: 40px;
		padding: 8px 13px;
		border-radius: 8px;
		font-weight: 500;
		line-height: 1.35;
	}
	.import-panel button:enabled:not(.btn-accent):hover {
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	.import-panel button:focus-visible,
	.import-panel :is(input, textarea, select):focus-visible {
		outline: 2px solid var(--accent-primary);
		outline-offset: 1px;
	}
	.sources,
	.fields {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(115px, 1fr));
		gap: 10px;
	}
	.sources button {
		flex-direction: column;
		min-height: 104px;
		background: var(--bg-primary);
		font-size: 13px;
		border: 1px solid var(--border-color);
		padding: 10px;
	}
	.sources button :global(svg) {
		color: var(--accent-primary);
	}
	.sources button:is(:hover, [aria-expanded='true']) {
		border-color: var(--accent-primary);
		background: var(--wash);
		color: var(--accent-primary);
	}
	.source-box,
	.draft {
		margin-top: 14px;
		border: 1px solid var(--border-color);
		border-radius: 12px;
		padding: 14px;
		background: color-mix(in srgb, var(--bg-primary) 40%, transparent);
	}
	.source-box textarea {
		resize: vertical;
		font: 12px/1.6 monospace;
		margin-bottom: 8px;
	}
	.source-box label {
		margin-top: 10px;
	}
	.source-box .chapter {
		display: flex;
		gap: 6px;
		align-items: center;
		min-height: 36px;
		margin: 0;
	}
	.fields {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}
	.import-panel label {
		display: block;
		color: var(--text-secondary);
		font-size: 13px;
	}
	.import-panel :is(input:not([type='checkbox']), textarea, select) {
		display: block;
		width: 100%;
		min-width: 0;
		min-height: 40px;
		margin-top: 5px;
		padding: 8px 10px;
		border: 1px solid var(--border-color);
		background-color: var(--bg-primary);
		border-radius: 8px;
		color: var(--text-primary);
	}
	.import-panel h3 {
		margin: 22px 0 10px;
		font-weight: 600;
	}
	.draft-title {
		margin-bottom: 8px;
	}
	.draft-title button {
		padding: 6px;
		min-width: 36px;
		min-height: 36px;
	}
	@media (max-width: 780px) {
		.sources {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
		.sources button {
			min-height: 86px;
			padding: 7px;
			overflow-wrap: anywhere;
		}
	}
	@media (max-width: 600px) {
		.import-panel {
			--pad: 16px;
			border: 0;
			border-radius: 0;
			height: 100%;
		}
		.import-panel header,
		.import-panel footer {
			padding-block: 12px;
		}
		.import-panel footer {
			gap: 4px;
			flex-wrap: wrap;
		}
		.import-panel button {
			min-height: 44px;
			padding-inline: 9px;
		}
		.import-panel footer span {
			font-size: 12px;
		}
		.import-panel footer .btn-accent {
			flex: auto;
		}
		.fields {
			grid-template-columns: minmax(0, 1fr);
		}
		.source-box,
		.draft {
			padding: 10px;
		}
		.sources {
			gap: 7px;
		}
	}
</style>
