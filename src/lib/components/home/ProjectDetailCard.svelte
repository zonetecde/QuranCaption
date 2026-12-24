<script lang="ts">
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
	import { changeProjectDetail } from './changeProjectDetail';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { capabilities } from '$lib/platform/capabilities';
	import { join } from '@tauri-apps/api/path';
	import { copyExportText } from '$lib/components/export/monitor';
	import Icon from '../shared/Icon.svelte';
	import ProjectThumbnail from './ProjectThumbnail.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import { getStatusLabel } from '$lib/i18n/statusMapper';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import EditableText from '../shared/EditableText.svelte';
	import ModalManager from '../modals/ModalManager';
	import { Status } from '$lib/classes/project/Status';
	import { slide } from 'svelte/transition';
	import { openProject } from '$lib/editor/session/openProject';
	import { discordService } from '$lib/services/app/DiscordService';
	import Exporter, { resolveProjectVideoExportRange } from '$lib/services/export/Exporter';
	import { retainedRanges } from '$lib/services/export/exportRanges';
	import toast from 'svelte-5-french-toast';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';

	let contextMenu: ReturnType<typeof ContextMenu> | undefined = $state(undefined);

	let {
		projectDetail = $bindable(),
		selectedIds = $bindable<number[]>([]),
		selectionMenu,
		featured = false,
		draggable = false,
		isActiveDrag = false,
		onProjectDragStart
	}: {
		projectDetail: ProjectDetail;
		selectedIds?: number[];
		selectionMenu?: ReturnType<typeof ContextMenu>;
		featured?: boolean;
		draggable?: boolean;
		isActiveDrag?: boolean;
		onProjectDragStart?: (projectDetail: ProjectDetail, event: PointerEvent) => void;
	} = $props();

	const selected = $derived(selectedIds.includes(projectDetail.id));

	/** Ouvre le menu de la sélection ou celui du projet ciblé.
	 * @param {MouseEvent} event Clic sur la carte ou son menu.
	 * @returns {void}
	 */
	function showMenu(event: MouseEvent): void {
		if (!selected) selectedIds = [];
		if (selectedIds.length > 1) selectionMenu?.show(event);
		else contextMenu?.show(event);
	}

	let isListView = $derived(
		(globalState.settings?.persistentUiState.projectCardView ?? 'grid') === 'list'
	);
	const person = $derived(
		['not set', 'Unknown speaker'].includes(projectDetail.reciter)
			? $LL.home.library.unassigned()
			: projectDetail.reciter
	);
	const elapsed = $derived(Math.max(0, Date.now() - projectDetail.updatedAt.getTime()));
	const age = $derived(
		new Intl.RelativeTimeFormat($locale, { numeric: 'auto', style: 'short' }).format(
			-Math.floor(elapsed / (elapsed < 3600000 ? 60000 : elapsed < 86400000 ? 3600000 : 86400000)),
			elapsed < 3600000 ? 'minute' : elapsed < 86400000 ? 'hour' : 'day'
		)
	);
	let statusMenu: ReturnType<typeof ContextMenu>;
	let showProjectDetails = $state(false);

	async function deleteProjectButtonClick(e: MouseEvent) {
		if (e.button !== 0) return; // Only handle left click
		if (
			await ModalManager.confirmModal(
				get(LL).home.deleteProjectConfirm({ name: projectDetail.name })
			)
		) {
			try {
				await ProjectService.delete(projectDetail.id);
			} catch (error) {
				toast.error(error instanceof Error ? error.message : String(error));
			}
		}
	}

	/** @returns {Promise<void>} Copie le chemin absolu du fichier JSON du projet ciblé. */
	async function copyProjectPath(): Promise<void> {
		try {
			const filename = projectDetail.id + '.json';
			const path = await join(await ProjectService.getProjectsFolderPath(), filename);
			await copyExportText(path);
		} catch {
			toast.error($LL.exporterMonitor.copyFailed());
		}
	}

	/** Lance l'export depuis la carte sans ouvrir l'éditeur.
	 * @param {'json'|'package'|'video'} format Type de fichier demandé.
	 * @returns {Promise<void>} Fin de l'enregistrement ou de la mise en file.
	 */
	async function exportProject(format: 'json' | 'package' | 'video'): Promise<void> {
		try {
			const project = await ProjectService.load(projectDetail.id);
			if (format === 'json') await Exporter.exportProjectData(project);
			else if (format === 'package') await Exporter.exportProjectPackage(project);
			else {
				const settings = project.projectEditorState.export;
				const [start, end] = resolveProjectVideoExportRange(
					settings.videoStartTime,
					settings.videoEndTime,
					project.content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms
				);
				if (!retainedRanges(project, start, end).length)
					return void toast.error($LL.export.desk.empty());
				await Exporter.exportVideo(project, { start, end });
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			toast.error(message === 'INVALID_EXPORT_DURATION' ? $LL.export.desk.empty() : message);
		}
	}

	async function duplicateProjectButtonClick(e: MouseEvent) {
		if (e.button !== 0) return; // Only handle left click
		const loadingToast = toast.loading(get(LL).home.duplicatingProject());
		try {
			await ProjectService.duplicate(projectDetail.id);
			AnalyticsService.trackProjectDuplicated(projectDetail.kind);

			toast.success(get(LL).home.projectDuplicated(), { id: loadingToast });
		} catch (error) {
			console.error(error);
			toast.error(get(LL).home.failedToDuplicate(), { id: loadingToast });
		}
	}

	async function openProjectButtonClick() {
		if (await openProject(projectDetail.id)) discordService.setEditingState();
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape') showProjectDetails = false;
	}}
/>
<article
	class:featured
	class:list={!featured && isListView}
	class:opacity-60={isActiveDrag}
	data-project-card={projectDetail.id}
>
	<button
		class="open"
		aria-pressed={selected}
		aria-label={(featured ? $LL.home.library.resume() : $LL.home.openProject()) +
			' ' +
			projectDetail.name}
		onclick={(event) => {
			if (event.ctrlKey || event.metaKey) {
				selectedIds = selected
					? selectedIds.filter((id) => id !== projectDetail.id)
					: [...selectedIds, projectDetail.id];
				return;
			}
			selectedIds = [];
			void openProjectButtonClick();
		}}
		oncontextmenu={showMenu}
		onpointerdown={(event) => {
			if (
				draggable &&
				!event.ctrlKey &&
				!event.metaKey &&
				event.button === 0 &&
				event.pointerType === 'mouse'
			) {
				event.preventDefault();
				onProjectDragStart?.(projectDetail, event);
			}
		}}
	></button>
	<section class="thumb" dir="ltr">
		<ProjectThumbnail detail={projectDetail} {featured} />
		{#if !featured}
			<div class="timing">
				{#if !isListView}
					<span class="age">
						<Icon name="Clock" size={12} /><bdi class="truncate">{age}</bdi>
					</span>
				{/if}
				<span class="duration">{projectDetail.duration.getFormattedTime(false)}</span>
			</div>
			{#if projectDetail.kind === 'speech'}<span class="speech"
					><Icon name="Mic" size={12} />{$LL.home.library.speechTab()}</span
				>{/if}
		{/if}
	</section>
	{#if featured}
		<div class="veil"></div>
		<div class="copy">
			<div class="kicker flex items-center gap-2">
				<Icon name="RotateCcw" size={15} />{$LL.home.library.continueEditing()}
			</div>
			<h2 dir="auto" class="truncate">{projectDetail.name}</h2>
			<p class="flex items-center gap-4">
				{#if person && person !== $LL.home.library.unassigned()}
					<span class="flex min-w-0 items-center gap-1.5">
						<Icon name="Mic" size={14} /><bdi class="truncate">{person}</bdi>
					</span>
				{/if}
				<span class="flex items-center gap-1.5" title={$LL.home.durationLabel()}>
					<Icon name="Clock" size={14} /><bdi dir="ltr"
						>{projectDetail.duration.getFormattedTime(false)}</bdi
					>
				</span>
				<span
					class="flex items-center gap-1.5"
					title={projectDetail.kind === 'speech'
						? $LL.editor.transcriptionProgress()
						: $LL.home.captioning()}
				>
					<Icon name="Subtitles" size={15} /><bdi>{projectDetail.percentageCaptioned}%</bdi>
				</span>
			</p>
			<span class="resume inline-flex items-center gap-2"
				><Icon name="Play" size={15} />{$LL.home.library.resume()}</span
			>
		</div>
		<button
			class="fold"
			title={$LL.home.collapse()}
			onclick={() => {
				if (globalState.settings) {
					globalState.settings.persistentUiState.homeResumeCollapsed = true;
					void Settings.save();
				}
			}}><span class="material-icons-outlined">expand_less</span></button
		>
	{:else}
		<div class="desc">
			<div class="flex items-center justify-between gap-1">
				<strong dir="auto" class="truncate">{projectDetail.name}</strong>
				<button
					class="more"
					aria-label={$LL.common.actions()}
					aria-haspopup="menu"
					onclick={showMenu}><Icon name="Ellipsis" /></button
				>
			</div>
			<div data-project-reciter dir="auto" class="by truncate">{person}</div>
			<div class="below flex items-center gap-2">
				<button class="flex items-center gap-1.5 truncate" onclick={(e) => statusMenu.show(e)}
					><span
						class="size-1.5 rounded-full shrink-0"
						style:background={projectDetail.status.color}
					></span><span class="truncate">{getStatusLabel(projectDetail.status, $LL)}</span></button
				>
				{#if isListView}<span class="truncate">{age}</span>{/if}
			</div>
		</div>
	{/if}
	<button
		class="star"
		class:yes={projectDetail.starred}
		aria-label={projectDetail.starred ? $LL.home.library.unstar() : $LL.home.library.star()}
		aria-pressed={projectDetail.starred}
		onclick={() => changeProjectDetail(projectDetail.id, 'toggleStar')}
		><span class="material-icons">{projectDetail.starred ? 'star' : 'star_outline'}</span></button
	>
	{#if featured}<button
			class="more banner-menu"
			aria-label={$LL.common.actions()}
			onclick={showMenu}><Icon name="Ellipsis" /></button
		>{/if}
</article>
{#if showProjectDetails}
	<div class="modal-wrapper">
		<div class="modal-surface p-5 space-y-3 w-[420px] max-w-full max-h-[85dvh] overflow-auto">
			<div class="-mx-5 -mt-5">
				<ModalHeader
					icon="folder"
					title={$LL.home.showDetails()}
					close={() => (showProjectDetails = false)}
				/>
			</div>
			<EditableText
				text={$LL.home.projectNamePlaceholder()}
				bind:value={
					() => projectDetail.name, (name) => changeProjectDetail(projectDetail.id, { name })
				}
				maxLength={ProjectDetail.NAME_MAX_LENGTH}
				placeholder={projectDetail.name}
				parentClasses="text-accent max-w-[80%]"
				textClasses="text-lg font-semibold truncate"
			/>
			<div class="text-sm text-secondary">
				{projectDetail.kind === 'speech' ? $LL.home.speakerLabel() : $LL.home.reciterLabel()}
			</div>
			<EditableText
				text={projectDetail.kind === 'speech'
					? $LL.home.projectSpeakerPlaceholder()
					: $LL.home.projectReciterPlaceholder()}
				bind:value={
					() => projectDetail.reciter,
					(reciter) => changeProjectDetail(projectDetail.id, { reciter })
				}
				maxLength={projectDetail.kind === 'speech'
					? ProjectDetail.SPEAKER_MAX_LENGTH
					: ProjectDetail.RECITER_MAX_LENGTH}
				placeholder={projectDetail.reciter}
				textClasses="font-semibold"
				inputType={projectDetail.kind === 'speech' ? 'speakers' : 'reciters'}
			/>
			<div>{$LL.home.durationLabel()} {projectDetail.duration.getFormattedTime(false)}</div>
			{#if projectDetail.kind === 'recitation'}<div>
					{$LL.home.versesLabel()}
					{projectDetail.verseRange.toString()}
				</div>{/if}
			<div>{$LL.home.createdLabel()} {projectDetail.createdAt.toLocaleDateString()}</div>
			<div>{$LL.home.updatedLabel()} {projectDetail.updatedAt.toLocaleDateString()}</div>
			<div
				class="project-details space-y-2 mt-3 pb-3 pt-3 border-t border-[var(--border-color)]"
				transition:slide={{ duration: 300 }}
			>
				<div>
					<div class="flex justify-between text-xs text-[var(--text-secondary)] mb-1">
						<span
							>{projectDetail.kind === 'speech'
								? $LL.editor.transcriptionProgress()
								: $LL.home.captioning()}</span
						>
						<span class="font-medium text-[var(--text-primary)]"
							>{projectDetail.percentageCaptioned}%</span
						>
					</div>
					<div class="bg-[var(--border-color)] rounded h-2 overflow-hidden">
						<div
							class="bg-[var(--accent-primary)] h-full rounded transition-all duration-300 ease-in-out"
							style="width: {projectDetail.percentageCaptioned}%;"
						></div>
					</div>
				</div>
				<div class="space-y-2">
					{#each Object.entries(projectDetail.translations) as [id, { label: language, percentage }] (id)}
						<div class="flex justify-between text-xs text-[var(--text-secondary)] mb-1">
							<span>{$LL.home.translationProgress({ language })} </span>
							<span class="font-medium text-[var(--text-primary)]">{percentage}%</span>
						</div>
						<div class="bg-[var(--border-color)] rounded h-2 overflow-hidden">
							<div
								class="bg-[var(--accent-primary)] h-full rounded transition-all duration-300 ease-in-out"
								style="width: {percentage}%;"
							></div>
						</div>
					{/each}
				</div>
			</div>
		</div>
	</div>
{/if}
{#snippet statusItems()}
	{#each Status.getAllStatuses() as status (status.status)}
		<Item onclick={() => changeProjectDetail(projectDetail.id, { status })}
			><span class="inline-block size-2 me-2 rounded-full" style:background={status.color}
			></span>{getStatusLabel(status, $LL)}</Item
		>
	{/each}
{/snippet}
{#snippet menuLabel(icon: string, label: string)}
	<div class="btn-icon">
		<span class="material-icons-outlined" aria-hidden="true">{icon}</span>{label}
	</div>
{/snippet}
{#snippet exportItems()}
	<Item onclick={() => exportProject('json')}
		>{@render menuLabel('data_object', $LL.home.exportProjectDataOnly())}</Item
	>
	<Item onclick={() => exportProject('package')}
		>{@render menuLabel('archive', $LL.home.exportProjectWithAsset())}</Item
	>
	<Item onclick={() => exportProject('video')}
		>{@render menuLabel('movie', $LL.status.video())}</Item
	>
{/snippet}
<ContextMenu bind:this={statusMenu}>{@render statusItems()}</ContextMenu>
<ContextMenu bind:this={contextMenu}>
	<Item onclick={openProjectButtonClick}
		>{@render menuLabel('folder_open', $LL.home.openProject())}</Item
	>
	<Item onclick={() => (showProjectDetails = true)}
		>{@render menuLabel('info', $LL.home.showDetails())}</Item
	>
	{#if capabilities.desktopFileManager}
		<Item onclick={copyProjectPath}>{@render menuLabel('link', $LL.exporterMonitor.copy())}</Item>
	{/if}
	<Item onclick={() => changeProjectDetail(projectDetail.id, 'toggleStar')}>
		{@render menuLabel(
			projectDetail.starred ? 'star' : 'star_outline',
			projectDetail.starred ? $LL.home.library.unstar() : $LL.home.library.star()
		)}
	</Item>
	{#if featured}
		{@const label = $LL.home.changeStatus({ status: getStatusLabel(projectDetail.status, $LL) })}
		{#if display.touchControls}
			<Item onclick={(e) => statusMenu.show(e)}>{@render menuLabel('flag', label)}</Item>
		{:else}
			<Item submenu={statusItems} submenuLabel={label}>{@render menuLabel('flag', label)}</Item>
		{/if}
	{/if}
	<Item submenu={exportItems} submenuLabel={$LL.common.export()}
		>{@render menuLabel('file_download', $LL.common.export())}</Item
	>
	<Item onclick={duplicateProjectButtonClick}
		>{@render menuLabel('content_copy', $LL.home.duplicateProject())}</Item
	>
	<Item onclick={deleteProjectButtonClick}>
		<div class="danger-color">{@render menuLabel('delete', $LL.home.deleteProject())}</div>
	</Item>
</ContextMenu>

<style>
	article {
		position: relative;
		min-width: 0;
		isolation: isolate;
	}
	button {
		position: relative;
		cursor: pointer;
		z-index: 2;
	}
	.open[aria-pressed='true'] {
		outline: 2px solid var(--accent-primary);
		outline-offset: 2px;
	}
	.open {
		position: absolute;
		inset: 0;
		z-index: 1;
		border-radius: 10px;
	}
	.thumb {
		position: relative;
		width: 100%;
		aspect-ratio: 16/9;
		overflow: hidden;
		border-radius: 10px;
	}
	.speech,
	.star,
	.fold,
	.banner-menu {
		position: absolute;
	}
	.age,
	.duration,
	.speech,
	.star,
	.fold,
	.banner-menu {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		padding: 2px 5px;
		color: white;
		background: #060b13bb;
		border-radius: 5px;
		font-weight: 600;
		font-size: 11px;
	}
	.timing {
		position: absolute;
		inset: auto 8px 8px;
		display: flex;
		gap: 6px;
	}
	.age {
		min-width: 0;
	}
	.duration {
		margin-inline-start: auto;
		flex: none;
	}
	.speech {
		top: 8px;
		inset-inline-start: 8px;
	}
	.star,
	.fold,
	.banner-menu {
		top: 8px;
		inset-inline-end: 8px;
		width: 27px;
		height: 27px;
	}
	.star span,
	.fold span {
		font-size: 17px;
	}
	.star.yes {
		color: #ffda80;
	}
	.desc {
		min-width: 0;
		padding-top: 7px;
	}
	article:not(.list) .desc {
		display: grid;
		grid-template-columns: minmax(0, 1fr) fit-content(55%);
		align-items: center;
		column-gap: 8px;
	}
	article:not(.list) .desc > :first-child {
		grid-column: 1 / -1;
		min-width: 0;
	}
	article:not(.list) .below {
		min-width: 0;
		margin-top: 0;
	}
	.desc strong {
		font-size: 15px;
		font-weight: 600;
		letter-spacing: -0.4px;
	}
	.more {
		height: 26px;
		width: 27px;
		color: var(--text-secondary);
	}
	.by {
		font-size: 12.5px;
		text-align: start;
	}
	.below {
		font-size: 11.5px;
		color: var(--text-secondary);
		margin-top: 5px;
		line-height: 22px;
	}
	.below button {
		color: var(--text-primary);
	}
	.list {
		display: flex;
		align-items: center;
		gap: 16px;
	}
	.list .thumb {
		width: 140px;
		flex: none;
	}
	.list .desc {
		flex: 1;
		padding: 0;
	}
	.list .star {
		inset-inline-start: 8px;
		inset-inline-end: auto;
		top: auto;
		bottom: 6px;
	}
	.featured {
		border-radius: 14px;
		overflow: hidden;
		height: clamp(195px, 15.8vw, 285px);
		background: #121f31;
		color: white;
		display: flex;
		align-items: center;
	}
	.featured .thumb {
		position: absolute;
		inset-inline-end: 0;
		width: 53%;
		mask-image: linear-gradient(to right, transparent, #000 38%);
		height: 100%;
		border-radius: 0;
	}
	.featured:dir(rtl) .thumb {
		left: 0;
		right: auto;
		mask-image: linear-gradient(to left, transparent, #000 38%);
	}
	.veil {
		position: absolute;
		inset: 0;
		background:
			linear-gradient(90deg, #0b1525 0%, #102139e6 29%, #10213900 68%),
			linear-gradient(transparent 55%, #07101d66);
	}
	.veil:dir(rtl) {
		transform: scaleX(-1);
	}
	.copy {
		position: relative;
		padding-inline: 3.5%;
		width: 55%;
	}
	.copy p {
		color: #c3d4e7;
		font-size: 13px;
		font-variant-numeric: tabular-nums;
	}
	.kicker {
		text-transform: uppercase;
		letter-spacing: 1.35px;
		font-size: 10.5px;
		color: #93ccff;
		font-weight: 700;
	}
	h2 {
		font-size: clamp(25px, 2.45vw, 44px);
		font-weight: 700;
		letter-spacing: -1.3px;
		margin: 10px 0;
		line-height: 1.1;
		text-align: left;
	}
	.featured:dir(rtl) h2 {
		text-align: right;
	}
	.resume {
		font-weight: 600;
		background: #f1f6ff;
		color: #101927;
		border-radius: 7px;
		padding: 10px 19px;
		margin-top: 22px;
	}
	@media (hover: hover) and (prefers-reduced-motion: no-preference) {
		.resume {
			transition:
				transform 160ms ease,
				box-shadow 160ms ease;
		}
		.open:is(:hover, :focus-visible) ~ .copy .resume {
			transform: translateY(-2px);
			box-shadow: 0 4px 20px #81bdff40;
		}
	}
	.featured .star {
		inset-inline-end: 44px;
	}
	.banner-menu {
		inset-inline-end: 78px;
		color: white;
	}
	@media (hover: hover) {
		article:not(:hover, :focus-within) .age,
		article:not(:hover, :focus-within) .star:not(.yes),
		article:not(:hover, :focus-within) .banner-menu {
			opacity: 0;
		}
		.open:hover ~ .desc strong {
			color: var(--accent-primary);
		}
	}
	@media (hover: none) {
		.star:not(.yes) {
			display: none;
		}
	}
	@media (max-width: 760px) {
		.featured {
			height: 158px;
			border-radius: 11px;
		}
		.featured .thumb {
			width: 51%;
		}
		.veil {
			background: linear-gradient(90deg, #0b1525, #102139df 45%, transparent 85%);
		}
		.copy {
			width: 62%;
			padding-inline: 16px;
		}
		.kicker {
			font-size: 9px;
			letter-spacing: 1px;
		}
		h2 {
			font-size: 21px;
			letter-spacing: -0.6px;
		}
		.copy p {
			gap: 8px;
			font-size: 11px;
		}
		.resume {
			font-size: 12px;
			padding: 7px 12px;
			margin-top: 15px;
		}
		.thumb {
			border-radius: 8px;
		}
		.star,
		.fold,
		.banner-menu {
			top: 5px;
			inset-inline-end: 5px;
			width: 24px;
			height: 24px;
		}
		.featured .star {
			inset-inline-end: 61px;
		}
		.banner-menu {
			inset-inline-end: 33px;
		}
		.speech,
		.age,
		.duration {
			font-size: 9.5px;
			padding: 2px 4px;
		}
		.speech {
			top: 5px;
			inset-inline-start: 5px;
		}
		.duration {
			bottom: 5px;
			inset-inline-end: 5px;
		}
		.desc {
			padding-top: 5px;
		}
		.desc strong {
			font-size: 13px;
		}
		.by {
			font-size: 11px;
		}
		.below {
			font-size: 10px;
			gap: 5px;
			margin-top: 1px;
		}
		.list .thumb {
			width: 105px;
		}
		.list {
			gap: 10px;
		}
	}
</style>
