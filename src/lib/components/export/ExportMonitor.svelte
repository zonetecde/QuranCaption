<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import QuranReflectionPrompt from '../reflection/QuranReflectionPrompt.svelte';
	import Testimonial from './Testimonial.svelte';
	import ExportDetails from './ExportDetails.svelte';
	import ExportRow from './ExportRow.svelte';
	import ExportControls from './ExportControls.svelte';
	import ContextMenu from '../shared/ContextMenu.svelte';
	import Item from '../shared/MenuItem.svelte';
	import { deleteMediaFile } from '$lib/platform/mediaRemoval';
	import HistoryBlock from './HistoryBlock.svelte';
	import ExportBatchGroup from './ExportBatchGroup.svelte';
	import { batchRuns, plannedCount } from '$lib/services/export/batchRuns';
	import { promptSession } from '$lib/services/app/promptSession.svelte';
	import { choosePrompt } from '$lib/services/app/SupportPromptService';
	import { androidBackButton } from '$lib/platform/android/back';
	import { isAndroid, isWindows } from '$lib/platform/capabilities';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		type default as Exportation,
		ExportKind,
		ExportState as E
	} from '$lib/classes/export/Exportation.svelte';
	import { mkdir } from '@tauri-apps/plugin-fs';
	import { invoke } from '@tauri-apps/api/core';
	import ModalManager from '../modals/ModalManager';
	import Icon from '../shared/Icon.svelte';
	import StyleToggle from '../projectEditor/tabs/styleEditor/controls/StyleToggle.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { setContext, tick, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import ExportQueue from '$lib/services/export/ExportQueue';
	import ExportService from '$lib/services/export/ExportService';
	import {
		labels as t,
		type Publication,
		format,
		openExportedFile,
		copyExportText
	} from './monitor';

	const phone = new MediaQuery('(max-width: 710px)');
	const cache = setContext('export-previews', new Map());
	const shown = $derived(globalState.uiState.showExportMonitor);
	const jobs = $derived(globalState.exportations);
	const active = $derived(jobs.filter((j) => j.isOnGoing()).reverse());
	const running = $derived(active.filter((j) => j.currentState !== E.WaitingForRecord));
	const pending = $derived(active.filter((j) => j.currentState === E.WaitingForRecord));
	const finished = $derived(
		jobs.filter((j) => !j.isOnGoing()).sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
	);
	const runs = $derived([...batchRuns.values()]);
	const count = $derived(active.length + plannedCount());
	$effect(() => {
		const request = globalState.uiState.searchPanel;
		if (shown && (request === 'history' || request === 'queue')) history = request === 'history';
	});
	let history = $state(false),
		big = $state(false),
		allPending = $state(false);
	let picked = $state<Exportation | null>(null);
	let menu = $state<ReturnType<typeof ContextMenu>>();
	let menuJob = $state<Exportation | null>(null);
	let query = $state(''),
		filter = $state(''),
		clean = $state<string | null>(null);
	let feed = $state<HTMLDivElement>()!,
		dialog = $state<HTMLElement>()!,
		gripY = 0;
	const publications = $state<Record<number, Publication>>({});
	const filters = $derived([
		[E.Exported, $t.done()],
		[E.Error, $t.failed()],
		[E.Canceled, $t.cancelled()]
	]);
	const filterOptions = $derived(filters.map(([value, label]) => ({ value, label })));
	const needle = $derived(query.trim().normalize('NFC').toLowerCase());
	const matches = $derived(
		finished.filter(
			(j) =>
				(!filter || j.currentState === filter) &&
				(!needle ||
					[
						j.finalFileName,
						j.exportLabel,
						j.sourceName,
						j.sourceSpeaker,
						j.verseRange,
						j.batch?.name,
						j.batch?.variant
					]
						.join(' ')
						.normalize('NFC')
						.toLowerCase()
						.includes(needle))
		)
	);
	const selected = $derived(
		picked && jobs.includes(picked) && (!history || matches.includes(picked))
			? picked
			: big && !phone.current
				? history
					? matches[0]
					: active[0]
				: undefined
	);
	const full = $derived(big && phone.current && !!selected);
	// Le tiroir masque la liste pendant la consultation d'un fichier.
	let savedScroll = 0;
	$effect.pre(() => {
		if (!shown) return;
		const list = feed;
		if (!list) return;
		if (full) savedScroll = list.scrollTop;
		else if (big || untrack(() => picked) || savedScroll) {
			const top = list.offsetHeight ? list.scrollTop : savedScroll;
			savedScroll = 0;
			void tick().then(() => {
				list.scrollTop = top;
			});
		}
	});
	const errors = $derived(
		finished.filter((j) => j.currentState === E.Error && (history || period(j) === 'today')).length
	);
	const chunks = $derived(
		Array.from({ length: Math.ceil(matches.length / 20) }, (_, i) =>
			matches.slice(i * 20, i * 20 + 20)
		)
	);
	let testimony = $state(false);
	let writer = $state<Exportation | null>(null);
	let invited = $state<Exportation | null>(null);
	const prefs = $derived(globalState.settings?.persistentUiState);
	const candidate = $derived(running.find((job) => job.reflectionContext));
	const prompt = $derived(
		prefs && shown && !writer
			? choosePrompt(prefs, {
					blocked: promptSession.failed || globalState.uiState.isSettingsOpen,
					reflection: !!candidate && !promptSession.reflectionSeen,
					success:
						!active.length &&
						!promptSession.groups &&
						promptSession.success &&
						!promptSession.queueReflected &&
						!promptSession.testimonialSeen &&
						jobs.some(
							(job) => job.exportKind === ExportKind.Video && job.currentState === E.Exported
						)
				})
			: null
	);
	const reflection = $derived(
		writer ?? (invited?.isOnGoing() ? invited : prompt === 'reflection' ? candidate : null)
	);
	$effect(() => {
		if (!shown) {
			savedScroll = 0;
			menuJob = null;
			big = false;
			picked = null;
			invited = null;
			testimony = false;
			clean = null;
			query = '';
			filter = '';
			allPending = false;
			cache.clear();
			return;
		}
		history = untrack(() => !count);
		void tick().then(() => dialog?.focus({ preventScroll: true }));
	});
	let hadQueue = false;
	$effect(() => {
		if (!shown) {
			hadQueue = false;
			return;
		}
		const busy = count > 0 || runs.length > 0;
		if (!busy && hadQueue && writer) return;
		if (busy) testimony = false;
		if (hadQueue && !busy && !history) {
			history = true;
			picked = null;
			feed.scrollTop = 0;
		}
		hadQueue = busy;
	});
	$effect(() => {
		if (shown && history) {
			void query;
			void filter;
			feed.scrollTop = 0;
		}
	});
	/** @param {Exportation} job Résultat à classer. @returns {'today'|'yesterday'|'week'|'older'} Période locale. */
	function period(job: Exportation) {
		const day = new Date();
		day.setHours(0, 0, 0, 0);
		const date = Date.parse(job.date);
		if (date >= day.getTime()) return 'today';
		const monday = new Date(day);
		monday.setDate(day.getDate() - ((day.getDay() + 6) % 7));
		if (date >= day.setDate(day.getDate() - 1)) return 'yesterday';
		return date >= monday.getTime() ? 'week' : 'older';
	}
	/** @param {boolean} past Affiche les résultats. @returns {void} */
	function tab(past: boolean) {
		history = past;
		picked = null;
		clean = null;
		feed.scrollTop = 0;
	}
	/** @param {Exportation} job Entrée à sélectionner. @returns {Promise<void>} Détails rendus. */
	async function select(job: Exportation) {
		picked = picked === job && (!big || phone.current) ? null : job;
		await tick();
		if (big || !picked || !feed) return;
		const extra = feed.querySelector('.extra');
		const parent = extra?.previousElementSibling;
		if (!extra || !parent) return;
		// Révéler les détails sans faire sortir leur ligne du haut de la liste.
		const bounds = feed.getBoundingClientRect();
		feed.scrollTop += Math.min(
			parent.getBoundingClientRect().top - bounds.top,
			Math.max(0, extra.getBoundingClientRect().bottom - bounds.bottom)
		);
	}
	/** @param {MouseEvent} event Clic droit. @param {Exportation} job Entrée visée. @returns {void} */
	function context(event: MouseEvent, job: Exportation) {
		menuJob = job;
		menu?.show(event);
	}
	/** @returns {void} Ferme le niveau actif du tiroir. */
	function back() {
		if (clean !== null) clean = null;
		else if (picked && (!big || phone.current)) picked = null;
		else if (big) big = false;
		else globalState.uiState.showExportMonitor = false;
	}
	/** @returns {Promise<void>} Ouverture du dossier global. */
	async function folder() {
		try {
			const directoryPath = await ExportService.getExportFolder();
			await mkdir(directoryPath, { recursive: true });
			await invoke('open_directory', { directoryPath });
		} catch {
			toast.error($t.failedToOpenExportFolder());
		}
	}
	/** @param {Exportation} job Élément à protéger. @returns {boolean} Suppression autorisée. */
	function removable(job: Exportation) {
		return (
			!job.isOnGoing() &&
			job !== writer &&
			publications[job.exportId]?.status !== 'uploading' &&
			(!job.batch || !batchRuns.has(job.batch.runId))
		);
	}
	/** @param {string} path Destination enregistrée. @returns {string} Chemin comparable sur la plateforme. */
	function destination(path: string) {
		return isWindows ? path.replaceAll('\\', '/').toLowerCase() : path;
	}
	/** @param {Exportation} job Sortie à vérifier. @returns {boolean} Fichier individuel encore associé à cette entrée. */
	function canDeleteFile(job: Exportation) {
		if (
			isAndroid ||
			job.exportKind === ExportKind.Image ||
			job.currentState !== E.Exported ||
			!job.finalFilePath ||
			!removable(job)
		)
			return false;
		// Une destination peut avoir été réutilisée par un export plus récent.
		const path = destination(job.finalFilePath);
		return !jobs.some(
			(other) =>
				other !== job &&
				destination(other.finalFilePath) === path &&
				(!removable(other) || (other.currentState === E.Exported && other.date >= job.date))
		);
	}
	const targets = $derived(
		clean === null
			? []
			: finished.filter((job) => (!clean || job.currentState === clean) && removable(job))
	);
	/** Ne retire que les entrées confirmées et encore disponibles.
	 * @param {Exportation[]} items Sélection au moment de la demande.
	 * @returns {Promise<void>} Mise à jour de l'index.
	 */
	async function remove(items: Exportation[]) {
		clean = null;
		if (
			!items.length ||
			!(await ModalManager.confirmModal(
				(items.length > 1 && items.every((job) => job.currentState === E.Exported)
					? $LL.export.clearCompleted()
					: $t.removeHistory()) +
					' (' +
					items.length +
					') ?\n' +
					(items.length === 1 ? items[0].finalFileName + '\n' : '') +
					$t.keepFiles()
			))
		)
			return;
		await removeEntries(items);
	}
	/** Supprime uniquement le fichier confirmé avant de retirer son entrée.
	 * @param {Exportation} job Sortie terminée.
	 * @returns {Promise<void>} Fin de la suppression ou de son annulation.
	 */
	async function deleteFile(job: Exportation) {
		const path = job.finalFilePath;
		if (
			!canDeleteFile(job) ||
			!(await ModalManager.confirmModal(
				$t.deleteFileConfirm() + '\n' + path + '\n' + $LL.editor.actionCannotBeUndone()
			))
		)
			return;
		if (!jobs.includes(job) || path !== job.finalFilePath || !canDeleteFile(job)) return;
		try {
			await deleteMediaFile(path);
		} catch (error) {
			toast.error(
				$LL.editor.failedToDeleteFile({
					error: error instanceof Error ? error.message : String(error)
				})
			);
			return;
		}
		await removeEntries([job]);
	}
	/** @param {Exportation[]} items Entrées confirmées. @returns {Promise<void>} Enregistrement de l’historique. */
	async function removeEntries(items: Exportation[]) {
		const ids = new Set(items.filter(removable));
		globalState.exportations = jobs.filter((j) => !ids.has(j));
		if (picked && ids.has(picked)) picked = null;
		await ExportService.saveExports();
	}
	/** @param {Exportation} job Rendu à interrompre. @returns {Promise<void>} Confirmation et annulation. */
	async function cancel(job: Exportation) {
		if (
			!job.isOnGoing() ||
			!(await ModalManager.confirmModal(job.finalFileName + '\n' + $t.cancelExportConfirm())) ||
			!job.isOnGoing()
		)
			return;
		await ExportQueue.cancel(job);
		await ExportService.saveExports();
	}
	/** @param {Exportation} job Contexte de la réflexion. @returns {void} */
	function write(job: Exportation) {
		writer = job;
		promptSession.queueReflected = true;
		if (phone.current) picked = null;
		void tick().then(() => feed.querySelector('.reflection')?.scrollIntoView({ block: 'start' }));
	}
	/** @param {Exportation} job Vidéo à publier. @returns {void} */
	function publish(job: Exportation) {
		void ModalManager.youtubeUploadModal(job, (update) => {
			publications[job.exportId] = update;
		});
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (
			!shown ||
			e.key !== 'Escape' ||
			e.defaultPrevented ||
			document.querySelector('.modal-wrapper')
		)
			return;
		e.preventDefault();
		back();
	}}
/>
{#snippet detail(job: Exportation)}
	{#key job.exportId}
		<ExportDetails
			{job}
			large={big}
			cancel={() => cancel(job)}
			remove={removable(job) ? (item) => remove([item]) : undefined}
			deleteFile={canDeleteFile(job) ? () => deleteFile(job) : undefined}
			write={writer ? undefined : write}
			{publish}
			publication={publications[job.exportId]}
		/>
	{/key}
{/snippet}
{#snippet row(job: Exportation)}
	<ExportRow
		{job}
		{context}
		write={!writer &&
		prefs &&
		!prefs.hideReflectionPromptAfterExport &&
		Date.now() >= prefs.reflectionUntil
			? write
			: undefined}
		open={selected === job}
		select={() => select(job)}
		cancel={() => cancel(job)}
	/>
	{#if !big && selected === job}<div class="extra">{@render detail(job)}</div>{/if}
{/snippet}
{#snippet empty(label: string, hint: string)}
	<div class="empty">
		<Icon name="Inbox" size={29} />
		<h3>{label}</h3>
		{hint}
	</div>
{/snippet}
{#if shown}
	<ContextMenu bind:this={menu}>
		{#if menuJob && jobs.includes(menuJob)}
			{@const job = menuJob}
			{#if job.currentState === E.Exported}
				{#if format(job) !== 'QC'}
					<Item onclick={() => openExportedFile(job)}
						><Icon
							name={job.exportKind === ExportKind.Video ? 'Play' : 'Eye'}
						/>{$t.openFile()}</Item
					>
				{/if}
				<Item onclick={() => openExportedFile(job, isAndroid ? 'share' : 'reveal')}>
					<Icon name={isAndroid ? 'Upload' : 'FolderOpen'} />{isAndroid
						? $t.shareFile()
						: $t.reveal()}
				</Item>
			{/if}
			<Item onclick={() => copyExportText(job.finalFilePath)}><Icon name="Copy" />{$t.copy()}</Item>
			{#if selected !== job}
				<Item onclick={() => select(job)}><Icon name="ChevronDown" />{$t.details()}</Item>
			{/if}
			{#if job.isOnGoing()}
				<ExportControls {job} menu cancel={() => cancel(job)} />
			{:else if removable(job)}
				<hr />
				<Item onclick={() => remove([job])}><Icon name="Minus" />{$t.removeHistory()}</Item>
				{#if canDeleteFile(job)}
					<Item onclick={() => deleteFile(job)}><Icon name="Trash2" />{$t.deleteFile()}</Item>
				{/if}
			{/if}
		{/if}
	</ContextMenu>
	{#if big || phone.current}<button
			class="scrim"
			aria-label={$t.closeExportMonitor()}
			onclick={() => (globalState.uiState.showExportMonitor = false)}
		></button>{/if}
	<div
		class="monitor"
		class:big
		bind:this={dialog}
		role="dialog"
		tabindex="-1"
		aria-labelledby="export-monitor-title"
		use:androidBackButton={back}
	>
		{#if phone.current}
			<button
				class="grip"
				aria-label={big ? $t.collapse() : $t.expand()}
				onpointerdown={(e) => {
					gripY = e.clientY;
					e.currentTarget.setPointerCapture(e.pointerId);
				}}
				onpointerup={(e) => {
					const dy = e.clientY - gripY;
					if (dy > 40) back();
					else if (dy < -40) big = true;
					else big = !big;
				}}
				onclick={(e) => {
					if (!e.detail) big = !big;
				}}
			></button>
		{/if}
		<header class="row">
			<span class="download-icon"><Icon name="Download" size={20} /></span>
			<h1 id="export-monitor-title">{$t.title()}</h1>
			<div class="tools row ms-auto">
				{#if !isAndroid}<button
						class="ico"
						aria-label={$LL.export.exportFolder()}
						title={$LL.export.exportFolder()}
						onclick={folder}><Icon name="FolderOpen" /></button
					>{/if}
				<button
					class="ico expand"
					aria-label={big ? $t.collapse() : $t.expand()}
					title={big ? $t.collapse() : $t.expand()}
					onclick={() => (big = !big)}
					>{#if big}<span class="material-icons-outlined" aria-hidden="true">close_fullscreen</span
						>{:else}<Icon name="Maximize" />{/if}</button
				>
				<button
					class="ico"
					aria-label={$t.closeExportMonitor()}
					title={$t.closeExportMonitor()}
					onclick={() => (globalState.uiState.showExportMonitor = false)}><Icon name="X" /></button
				>
			</div>
		</header>
		{#if !full}
			<nav>
				<button aria-pressed={!history} onclick={() => tab(false)}
					>{$t.queue()} <span>{count}</span></button
				>
				<button aria-pressed={history} onclick={() => tab(true)}
					>{$t.history()} <span>{finished.length}</span></button
				>
				{#if errors}<button
						class="fail"
						onclick={() => {
							tab(true);
							query = '';
							filter = E.Error;
						}}
						><span class="material-icons-outlined" aria-hidden="true">error_outline</span>{errors}
						{errors === 1 ? $t.stateError() : $t.failed()}</button
					>{/if}
			</nav>
		{/if}
		<div class="columns">
			<section class="feed" class:hidden={full}>
				{#if history}
					<div class="searchBar">
						<label class="row"
							><Icon name="Search" size={15} /><input
								type="search"
								dir="auto"
								aria-label={$t.search()}
								placeholder={$t.search()}
								bind:value={query}
								oninput={() => (picked = null)}
							/></label
						>
						<Select
							label={$t.states()}
							value={filter}
							onChange={(value) => {
								filter = value;
								picked = null;
							}}
							options={[{ value: '', label: $t.states() }, ...filterOptions]}
						/>
					</div>
				{/if}
				<div class="feedList" bind:this={feed}>
					{#if !history}
						{#each running as job (job.exportId)}{@render row(job)}{/each}
					{/if}
					{#if reflection?.reflectionContext && (writer || !history)}
						{#key reflection.exportId}
							<div class="reflection" class:invite={!writer}>
								<QuranReflectionPrompt
									job={reflection}
									writing={!!writer}
									seen={() => {
										if (!writer) {
											invited = reflection ?? null;
											promptSession.reflectionSeen = true;
										}
										promptSession.queueReflected = true;
									}}
									write={() => write(reflection!)}
									close={() => {
										writer = null;
										invited = null;
										if (!count) history = true;
									}}
								/>
							</div>
						{/key}
					{/if}
					{#if history}
						{#each chunks as chunk, k (k)}
							<HistoryBlock first={k === 0} count={chunk.length}>
								{#each chunk as job, i (job.exportId)}
									{@const previous = matches[k * 20 + i - 1]}
									{#if !previous || period(job) !== period(previous)}<div class="cap">
											{$t[period(job)]()}
										</div>{/if}
									{@render row(job)}
									{#if !previous && !query && !filter && !writer && !active.length && !promptSession.failed && (prompt === 'testimonial' || testimony)}
										<Testimonial
											presented={() => (testimony = true)}
											hide={() => (testimony = false)}
										/>
									{/if}
								{/each}
							</HistoryBlock>
						{:else}
							{#if !finished.length}{@render empty($t.empty(), $t.emptyHint())}
							{:else}{@render empty(needle ? $t.noResult() : $t.noStatus(), '')}
								<button
									class="center"
									onclick={() => {
										query = '';
										filter = '';
									}}>{$t.reset()}</button
								>{/if}
						{/each}
					{:else}
						{#each runs as run (run.id)}
							<ExportBatchGroup {run} {jobs} {select} {context} />
							{#if !big && selected?.batch?.runId === run.id && !selected.isOnGoing()}<div
									class="extra"
								>
									{@render detail(selected)}
								</div>{/if}
						{/each}
						{#if pending.length}
							<div class="cap">{$t.statePending()} ({pending.length})</div>
							{#each allPending ? pending : pending.slice(0, 3) as job (job.exportId)}{@render row(
									job
								)}{/each}
							{#if pending.length > 3}<button
									class="center"
									onclick={() => (allPending = !allPending)}
									>{allPending ? $t.collapse() : $t.all()}</button
								>{/if}
						{:else if !count && !writer && !runs.length}
							{@render empty($t.noQueue(), $LL.export.noOngoingExports())}<button
								class="center"
								onclick={() => tab(true)}>{$t.history()}</button
							>
						{:else if finished.length && !runs.length}
							<div class="cap">
								{$t.recent()}<button onclick={() => tab(true)}
									>{$t.all()}<Icon name="ChevronRight" size={14} /></button
								>
							</div>
							{#each finished.slice(0, 3) as job (job.exportId)}{@render row(job)}{/each}
						{/if}
					{/if}
				</div>
			</section>
			{#if big && (!phone.current || selected)}
				<aside>
					<div class="cap">
						{#if full}<button onclick={back}><Icon name="ArrowLeft" />{$LL.common.back()}</button
							>{:else}{$t.details()}<button
								class="ico"
								aria-label={$t.collapse()}
								onclick={() => (big = false)}><Icon name="X" /></button
							>{/if}
					</div>
					{#if selected}{@render detail(selected)}{:else}{@render empty(
							$t.details(),
							$t.choose()
						)}{/if}
				</aside>
			{/if}
		</div>
		{#if !full}
			<footer class="row">
				{#if clean !== null}
					<Select
						label={$t.clean()}
						bind:value={clean}
						options={[...filterOptions, { value: '', label: $t.clearAll() }]}
					/>
					<button class="ms-auto" disabled={!targets.length} onclick={() => remove(targets)}
						>{$LL.common.remove()} ({targets.length})</button
					>
					<button class="ico" aria-label={$LL.common.cancel()} onclick={() => (clean = null)}
						><Icon name="X" /></button
					>
				{:else}
					{#if !isAndroid && globalState.settings}
						{@const preferences = globalState.settings.exportSettings}
						<StyleToggle
							id="parallel-video-exports"
							label={$t.parallelVideoExports()}
							checked={preferences.parallelVideoExports}
							mixed={false}
							onChange={(enabled) => {
								preferences.parallelVideoExports = enabled;
								void ExportQueue.processExportQueue();
								void Settings.save();
							}}
						/>
						<label for="parallel-video-exports">{$t.parallelVideoExports()}</label>
					{:else if isAndroid}<small>{$t.oneAtTime()}</small>{/if}
					{#if history && finished.length}<button
							class="ms-auto clean"
							onclick={() => (clean = E.Exported)}><Icon name="Trash2" />{$t.clean()}</button
						>
					{:else if count}<small class="ms-auto"
							>{$LL.export.inProgressCount({
								count: running.filter((j) => j.pausedAt == null).length
							})}</small
						>{/if}
				{/if}
			</footer>
		{/if}
	</div>
{/if}

<style>
	.scrim {
		position: fixed;
		inset: 0;
		z-index: 997;
		background: #03070c88;
		backdrop-filter: blur(var(--surface-blur));
	}
	:global(body.dimmed-modal-backdrop) .scrim {
		backdrop-filter: none;
		background: #000a;
	}
	.monitor {
		position: fixed;
		z-index: 998;
		inset-inline-end: 16px;
		top: calc(var(--titlebar-height, 56px) + 6px);
		background: var(--bg-secondary);
		color: var(--text-primary);
		display: flex;
		flex-direction: column;
		width: min(528px, calc(100% - 30px));
		border-radius: 12px;
		max-height: min(clamp(360px, 70dvh, 640px), calc(100dvh - var(--titlebar-height, 56px) - 19px));
		border: 1px solid var(--border-color);
		box-shadow:
			0 18px 70px #0009,
			0 3px 12px #0005;
		overflow: hidden;
		font-size: 13px;
		line-height: 1.45;
		font-variant-numeric: tabular-nums;
		outline: none !important;
		--soft: color-mix(in srgb, var(--accent-primary) 9%, transparent);
		--ok: color-mix(in srgb, #32c8a0 78%, var(--text-primary));
		--gold: color-mix(in srgb, #eda83f 80%, var(--text-primary));
		--bad: color-mix(in srgb, #ff6266 74%, var(--text-primary));
		--row-height: 65px;
	}
	.monitor.big {
		border-radius: 16px;
		width: min(1150px, 94%);
		height: min(80dvh, 740px);
		max-height: 95dvh;
		inset: 0;
		margin: auto;
	}
	.monitor :global(.row) {
		display: flex;
		align-items: center;
		gap: 7px;
	}
	.monitor :global(.tools) {
		gap: 3px;
	}
	.monitor :global(:where(button:not(.prompt *, .panel-select))) {
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		gap: 6px;
		min-height: 32px;
		padding: 0 9px;
		border-radius: 6px;
		font-size: 12px;
		font-weight: 500;
		color: var(--text-secondary);
	}
	.monitor :global(:where(button:not(.prompt *, .panel-select)):hover:not(:disabled)) {
		background: var(--soft);
		color: var(--text-primary);
	}
	.monitor :global(button:disabled) {
		opacity: 0.5;
		cursor: default;
	}
	.monitor :global(button.ico) {
		width: 32px;
		height: 32px;
		padding: 0;
		flex: none;
	}
	.monitor :global(.material-icons-outlined) {
		font-size: 17px;
	}
	header {
		padding: 11px 14px 7px 17px;
		flex: none;
		color: var(--accent-primary);
	}
	.download-icon {
		display: grid;
		place-items: center;
	}
	@media (width >= 64rem) {
		.big .download-icon {
			width: 38px;
			height: 38px;
			border-radius: 50%;
			background: color-mix(in srgb, var(--accent-primary) 14%, transparent);
		}
		.big h1 {
			font-size: 19px;
		}
	}
	h1 {
		font-size: 16px;
		letter-spacing: -0.4px;
		font-weight: 680;
		color: var(--text-primary);
	}
	nav {
		display: flex;
		gap: 18px;
		padding: 0 17px;
		border-bottom: 1px solid var(--border-color);
		flex: none;
	}
	.monitor nav button {
		padding: 10px 0;
		border-radius: 0;
		border-bottom: 2px solid transparent;
		gap: 7px;
		font-size: 13px;
	}
	.monitor nav button[aria-pressed='true'] {
		color: var(--accent-primary);
		border-color: var(--accent-primary);
	}
	nav button[aria-pressed] span {
		background: var(--bg-accent);
		font-size: 11px;
		padding: 1px 6px;
		border-radius: 4px;
	}
	nav button[aria-pressed='true'] span {
		background: var(--soft);
	}
	.monitor nav .fail {
		margin-inline-start: auto;
		gap: 4px;
		color: var(--bad);
		font-size: 12px;
	}
	.columns {
		display: flex;
		min-height: 0;
		flex: auto;
		overflow: hidden;
	}
	.feed:not(.hidden) {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.feedList,
	aside {
		overflow: auto;
		overscroll-behavior: contain;
	}
	.feedList {
		overflow-anchor: none;
		min-height: 0;
	}
	.big .feedList {
		flex: 1;
	}
	aside,
	.extra {
		background: color-mix(in srgb, var(--bg-primary) 60%, var(--bg-secondary));
	}
	aside {
		flex: 0 0 37%;
		border-inline-start: 1px solid var(--border-color);
		min-width: 308px;
		padding: 20px 21px;
	}
	.extra {
		padding: 13px 17px 17px;
		border-bottom: 1px solid var(--border-color);
	}
	footer.row {
		border-top: 1px solid var(--border-color);
		padding: 8px 12px;
		gap: 3px;
		flex: none;
		background: color-mix(in srgb, var(--bg-primary) 25%, var(--bg-secondary));
		min-height: 45px;
	}
	footer label {
		cursor: pointer;
		font-size: 12px;
		font-weight: 500;
	}
	footer small {
		color: var(--text-secondary);
		font-size: 12px;
	}
	.cap {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 15px 17px 7px;
		font-size: 11px;
		font-weight: 650;
		color: var(--text-secondary);
		letter-spacing: 0.8px;
		text-transform: uppercase;
	}
	.monitor .cap button {
		color: var(--accent-primary);
		font-size: 12px;
		min-height: 20px;
		padding: 0;
		letter-spacing: 0;
		font-weight: 500;
	}
	aside .cap {
		padding: 0;
	}
	.searchBar {
		padding: 10px 15px;
		border-bottom: 1px solid var(--border-color);
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.searchBar label {
		padding-inline-start: 9px;
		min-width: 0;
		gap: 4px;
		background: var(--bg-primary);
		border: 1px solid var(--border-color);
		border-radius: 6px;
		color: var(--text-secondary);
		flex: auto;
	}
	.searchBar input {
		width: 100%;
		border: 0;
		min-width: 0;
		background: transparent;
		color: var(--text-primary);
		padding: 0 6px;
		height: 34px;
	}
	.monitor :global(.panel-select) {
		max-width: 145px;
	}
	.empty {
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		text-align: center;
		gap: 7px;
		min-height: 180px;
		padding: 24px;
		color: var(--text-secondary);
	}
	.empty h3 {
		color: var(--text-primary);
		font-size: 15px;
		font-weight: 600;
	}
	.center {
		margin: 0 auto 15px;
	}
	.reflection {
		padding: 13px 16px 3px;
	}
	.invite :global(.prompt) {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		padding: 11px 12px;
		background: color-mix(in srgb, #18b493 10%, var(--bg-secondary));
		margin: 0;
		border-radius: 8px;
	}
	.invite :global(.tag) {
		font-size: 13px;
		text-transform: none;
		letter-spacing: 0;
		margin: 0;
	}
	.invite :global(.prompt-title) {
		display: none;
	}
	.invite :global(p) {
		padding-inline-start: 25px;
		font-size: 11.5px;
	}
	.invite :global(.prompt-actions) {
		grid-column: 2;
		grid-row: 1/3;
		margin: 0;
		display: flex;
		flex-direction: row;
		align-items: center;
		flex-wrap: nowrap;
		justify-content: end;
		gap: 3px;
	}
	.invite :global(.prompt-actions button) {
		min-height: 30px;
		font-size: 12px;
		padding: 4px 8px;
	}
	.invite :global(.prompt-actions button:first-child) {
		background: color-mix(in srgb, #21bb94 23%, var(--bg-secondary));
		color: color-mix(in srgb, var(--ok) 60%, var(--text-primary));
	}
	.invite :global(.dismiss) {
		display: none;
	}
	.invite :global(.prompt-actions button + button) {
		padding: 3px;
		min-width: 28px;
	}
	.invite :global(.material-icons-outlined) {
		font-size: 18px;
	}
	@media (max-width: 710px) {
		.invite :global(.prompt-actions button) {
			min-height: 38px;
		}
	}
	@media (max-width: 710px) {
		.scrim {
			backdrop-filter: none;
		}
		.monitor {
			border-radius: 16px 16px 0 0;
			inset: auto 0 0;
			width: 100%;
			height: min(78dvh, var(--visible-height, 100dvh));
			bottom: max(0px, calc(100dvh - var(--visible-height, 100dvh)));
			max-height: 100dvh;
			padding-bottom: env(safe-area-inset-bottom);
			border-width: 1px 0 0;
			--row-height: 58px;
		}
		.monitor.big {
			height: var(--visible-height, 100dvh);
			bottom: auto;
			margin: 0;
			max-height: 100dvh;
			width: 100%;
			border-radius: 0;
			padding-top: var(--modal-top);
		}
		.monitor .grip {
			touch-action: none;
			padding: 9px 0 5px;
			flex: none;
			min-height: 18px;
		}
		.grip:before {
			content: '';
			width: 36px;
			border-radius: 4px;
			height: 4px;
			background: var(--border-color);
		}
		header {
			padding: 1px 11px 2px 15px;
		}
		.feedList {
			flex: 1;
		}
		nav {
			padding: 0 14px;
			gap: 16px;
		}
		.monitor nav .fail {
			font-size: 11px;
		}
		.monitor :global(button.ico) {
			width: 36px;
			height: 39px;
		}
		.monitor :global(.tools) {
			gap: 0;
		}
		.cap {
			padding: 12px 13px 4px;
		}
		.monitor .cap button {
			min-height: 28px;
		}
		footer.row {
			padding: 3px 9px;
		}
		.searchBar {
			padding: 8px 12px;
		}
		.searchBar :global(.panel-select) {
			max-width: 113px;
		}
		.searchBar input,
		.searchBar :global(.panel-select) {
			min-height: 38px;
		}
		aside {
			padding: 13px;
			flex: 1;
			min-width: 0;
		}
		footer small {
			font-size: 11px;
		}
		.reflection {
			padding: 12px 12px 0;
		}
		.invite :global(.prompt) {
			padding: 9px 8px;
			grid-template-columns: 1fr minmax(0, 50%);
		}
		.invite :global(.tag) {
			font-size: 12px;
		}
		.invite :global(p) {
			font-size: 11px;
		}
	}
	@media (max-width: 365px) {
		nav {
			gap: 12px;
		}
		.monitor nav button {
			font-size: 12px;
		}
		h1 {
			font-size: 15px;
		}
	}
	@media (max-height: 500px) and (max-width: 710px) {
		.monitor {
			height: 100dvh;
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		.monitor {
			animation: appear 0.14s ease-out;
		}
		.monitor.big {
			animation: grow 0.16s ease-out;
		}
		@keyframes appear {
			from {
				opacity: 0;
				transform: translateY(-4px);
			}
		}
		@keyframes grow {
			from {
				opacity: 0.85;
				transform: scale(0.985);
			}
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.monitor :global(progress::-webkit-progress-value) {
			transition: none;
		}
	}
</style>
