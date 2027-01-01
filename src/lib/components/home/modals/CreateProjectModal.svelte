<script lang="ts">
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { openProject } from '$lib/editor/session/openProject';
	import { display } from '$lib/runes/display.svelte';
	import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
	import { Batch } from '$lib/classes/project/Batch';
	import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
	import { Utilities } from '$lib/core/Utilities';
	import {
		getProjectVideoDimensions,
		ProjectService,
		type ProjectVideoQuality
	} from '$lib/services/project/ProjectService';
	import { globalState } from '$lib/runes/globalState.svelte';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import AutocompleteInput from '$lib/components/shared/AutocompleteInput.svelte';
	import SpeakersManager from '$lib/classes/project/Speaker';
	import type { ProjectKind } from '$lib/classes/project/Project';
	import RecitersManager from '$lib/classes/quran/Reciter';
	import { discordService } from '$lib/services/app/DiscordService';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import Icon from '../../shared/Icon.svelte';
	import { onMount } from 'svelte';

	type VideoFormat = 'landscape' | 'portrait' | 'square' | 'custom';

	let {
		close,
		name = $bindable(''),
		kind = $bindable('recitation'),
		batch
	}: {
		close: () => void;
		name?: string;
		kind?: ProjectKind;
		batch?: {
			create: () => Promise<void>;
			canCreate: boolean;
			unsafe: boolean;
			busy: boolean;
			error: string;
		};
	} = $props();

	let reciter: string = $state('');
	let speaker = $state('');
	const kinds = ['recitation', 'speech'] as const;
	let selectedVideoFormat = $state<VideoFormat>('landscape');
	let selectedVideoQuality = $state<ProjectVideoQuality>('1080p');
	let customVideoDimensions = $state({ width: 1920, height: 1080 });
	let videoDimensions = $derived(
		selectedVideoFormat === 'custom'
			? customVideoDimensions
			: getProjectVideoDimensions(selectedVideoFormat, selectedVideoQuality)
	);
	let videoFormats = $derived([
		{
			value: 'landscape' as const,
			ratio: '16:9',
			icon: 'crop_landscape',
			label: $LL.style.orientationLandscape()
		},
		{
			value: 'portrait' as const,
			ratio: '9:16',
			icon: 'crop_portrait',
			label: $LL.style.orientationPortrait()
		},
		{
			value: 'square' as const,
			ratio: '1:1',
			icon: 'crop_square',
			label: $LL.style.orientationSquare()
		},
		{
			value: 'custom' as const,
			ratio: 'W×H',
			icon: 'tune',
			label: $LL.export.customDimensions()
		}
	]);
	const videoQualities: Array<{ value: ProjectVideoQuality; label: string }> = [
		{ value: '720p', label: '720p' },
		{ value: '1080p', label: '1080p' },
		{ value: '1440p', label: '1440p' },
		{ value: '2160p', label: '4K' }
	];
	let nameInput: HTMLInputElement;
	onMount(() => {
		if (!display.compact) nameInput.focus();
	});
	const validDimensions = $derived(
		Number.isInteger(videoDimensions.width) &&
			Number.isInteger(videoDimensions.height) &&
			videoDimensions.width >= 256 &&
			videoDimensions.width <= 7680 &&
			videoDimensions.height >= 144 &&
			videoDimensions.height <= 4320
	);
	let opening = $state(false);

	async function createProjectButtonClick() {
		// Vérifie que le nom du projet n'est pas vide
		if (name.trim() === '') {
			toast.error(get(LL).home.projectNameCannotBeEmpty());
			return;
		}

		// Vérifie que ni le nom ni le récitateur contiennent des chars interdit
		// par windows pour les noms de fichiers
		if (
			Utilities.isPathNotSafe(name) ||
			Utilities.isPathNotSafe(kind === 'speech' ? speaker : reciter)
		) {
			toast.error(get(LL).home.projectNameInvalidCharacters());
			return;
		}

		if (!validDimensions || opening) return;
		opening = true;
		const project = ProjectService.createEmptyProject({
			name,
			kind,
			speaker,
			reciter,
			videoDimensions
		});
		if (!(await openProject(project))) {
			opening = false;
			return;
		}
		AnalyticsService.trackProjectCreated(
			kind,
			(kind === 'speech' ? speaker : reciter).trim().length > 0
		);

		// Discord Rich Presence
		discordService.setEditingState();

		close();
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape') close();
	}}
/>
<div use:modalSheet={close} class="modal-surface panel text-primary flex flex-col">
	<ModalHeader
		icon={batch ? 'layers' : 'create_new_folder'}
		title={batch ? $LL.batch.newBatch() : $LL.home.newProject()}
		disabled={batch?.busy}
		{close}
	/>
	<div class="body overflow-y-auto min-h-0">
		<div
			class="grid grid-cols-2 gap-2.5"
			role="group"
			data-sheet-tabs
			aria-label={$LL.home.projectKind()}
		>
			{#each kinds as value (value)}
				<button
					class="choice flex flex-col text-start gap-1.5"
					aria-pressed={kind === value}
					disabled={batch?.busy}
					onclick={() => (kind = value)}
				>
					<span class="flex items-center justify-between w-full">
						<img
							src={value === 'speech' ? '/minbar-caption.png' : '/favicon.png'}
							alt=""
							width="28"
							height="28"
						/>
						{#if kind === value}
							<span class="material-icons-outlined text-accent-primary text-base!"
								>check_circle</span
							>
						{/if}
					</span>
					<strong>{$LL.home[value]()}</strong><small
						>{value === 'speech' ? $LL.home.speechHint() : $LL.home.recitationHint()}</small
					>
				</button>
			{/each}
		</div>
		<label for="name">{batch ? $LL.batch.batchName() : $LL.home.projectName()}</label>
		<input
			id="name"
			name="name"
			bind:this={nameInput}
			bind:value={name}
			maxlength={batch ? Batch.NAME_MAX_LENGTH : ProjectDetail.NAME_MAX_LENGTH}
			disabled={batch?.busy}
			aria-invalid={batch?.unsafe}
			placeholder={kind === 'speech'
				? $LL.home.speechExample()
				: batch
					? $LL.batch.batchNamePlaceholder()
					: $LL.home.taraweehExample()}
			autocomplete="off"
			onkeydown={(e) => {
				if (e.key === 'Enter' && !e.isComposing) void (batch?.create ?? createProjectButtonClick)();
			}}
		/>
		{#if batch}
			{#if batch.unsafe || batch.error}
				<p class="danger-color mt-2 break-words" role="alert">
					{batch.unsafe ? $LL.batch.errorBatchNameUnsafe() : batch.error}
				</p>
			{/if}
		{:else}
			<div class="relative z-10">
				<div class="label">
					{kind === 'speech' ? $LL.home.speaker() : $LL.home.reciter()}
					<small>{$LL.home.library.optional()}</small>
				</div>
				{#if kind === 'speech'}
					<AutocompleteInput
						bind:value={speaker}
						showEverything
						suggestions={SpeakersManager.getSpeakersWithCustomOnes(globalState.userProjectsDetails)}
						placeholder={$LL.home.searchSpeakers()}
						maxlength={ProjectDetail.SPEAKER_MAX_LENGTH}
						icon=""
						onEnterPress={createProjectButtonClick}
					/>
				{:else}
					<AutocompleteInput
						bind:value={reciter}
						showEverything
						suggestions={RecitersManager.getRecitersWithCustomOnes(globalState.userProjectsDetails)}
						placeholder={$LL.home.searchReciters()}
						maxlength={ProjectDetail.RECITER_MAX_LENGTH}
						icon=""
						onEnterPress={createProjectButtonClick}
					/>
				{/if}
			</div>
			<div class="label flex justify-between">
				{$LL.home.library.videoFormat()}
				<small dir="ltr">{videoDimensions.width ?? ''} × {videoDimensions.height ?? ''} px</small>
			</div>
			<div class="grid grid-cols-4 gap-2">
				{#each videoFormats as format (format.value)}
					<button
						class="choice ratio flex flex-col items-center justify-center gap-1"
						title={format.label}
						aria-pressed={selectedVideoFormat === format.value}
						class:border-accent-primary={selectedVideoFormat === format.value}
						onclick={() => (selectedVideoFormat = format.value)}
					>
						<span class="material-icons-outlined text-xl!">{format.icon}</span>
						{format.value === 'custom' ? $LL.common.custom() : format.ratio}
					</button>
				{/each}
			</div>
			{#if selectedVideoFormat === 'custom'}
				<div class="flex items-center gap-3 mt-2" dir="ltr">
					<input
						type="number"
						bind:value={customVideoDimensions.width}
						min="256"
						max="7680"
						aria-label={$LL.home.library.width()}
					/>
					×
					<input
						type="number"
						bind:value={customVideoDimensions.height}
						min="144"
						max="4320"
						aria-label={$LL.home.library.height()}
					/>
				</div>
			{:else}
				<div class="quality grid grid-cols-4 bg-primary rounded-lg p-1 mt-2.5">
					{#each videoQualities as quality (quality.value)}
						<button
							class="rounded-md font-semibold"
							aria-pressed={selectedVideoQuality === quality.value}
							onclick={() => (selectedVideoQuality = quality.value)}>{quality.label}</button
						>
					{/each}
				</div>
			{/if}
		{/if}
	</div>
	<footer class="modal-footer flex items-center justify-end gap-3">
		<button disabled={batch?.busy} onclick={close}>{$LL.common.cancel()}</button>
		<button
			class="create bg-accent-primary text-black flex justify-center items-center gap-2 rounded-lg disabled:opacity-45"
			disabled={batch ? !batch.canCreate : !name.trim() || !validDimensions || opening}
			aria-busy={batch?.busy}
			onclick={batch?.create ?? createProjectButtonClick}
			><Icon name="Plus" />{batch
				? batch.busy
					? $LL.batch.creatingBatch()
					: $LL.batch.createBatch()
				: $LL.home.createProject()}</button
		>
	</footer>
</div>

<style>
	.panel {
		width: min(532px, 100%);
		max-height: 95dvh;
		overflow: hidden;
		font-size: 13px;
		letter-spacing: -0.25px;
		line-height: 1.45;
		--space: 24px;
	}
	button {
		cursor: pointer;
	}
	.body {
		padding: var(--space);
	}
	.choice {
		border: 1px solid var(--border-color);
		border-radius: 10px;
		padding: 15px;
		background: color-mix(in srgb, var(--bg-primary) 60%, transparent);
		font-size: 14px;
	}
	.choice[aria-pressed='true'],
	.choice:hover {
		border-color: var(--accent-primary);
	}
	button[aria-pressed='true'] {
		background: color-mix(in srgb, var(--accent-primary) 16%, var(--bg-primary));
	}
	small {
		font-size: 11.5px;
		font-weight: 400;
		color: var(--text-secondary);
	}
	label,
	.label {
		display: block;
		font-weight: 600;
		margin: 18px 0 7px;
	}
	.label.flex {
		display: flex;
	}
	.label small {
		margin-inline-start: 5px;
	}
	.body input,
	.body :global(input) {
		background: var(--bg-primary);
		font-size: 13px;
		width: 100%;
		height: 41px;
		border-radius: 8px;
		padding: 0 12px;
		border: 1px solid var(--border-color);
	}
	.body :global(input:focus) {
		border-color: var(--accent-primary);
	}
	.body :global(.autocomplete-dropdown) {
		max-height: 168px;
	}
	.ratio,
	.quality button {
		font-size: 12px;
		color: var(--text-secondary);
		font-weight: 600;
	}
	.ratio {
		min-height: 65px;
		padding: 4px;
		overflow-wrap: anywhere;
	}
	.quality button {
		height: 30px;
	}
	.ratio[aria-pressed='true'],
	.quality button[aria-pressed='true'] {
		color: var(--accent-primary);
	}
	footer {
		padding: 16px var(--space);
		font-weight: 500;
	}
	.create {
		min-height: 38px;
		padding: 0 15px;
	}
	.panel:global(.compact-sheet-panel) {
		height: auto !important;
		--space: 17px;
	}
	@media (max-width: 760px) {
		.choice {
			padding: 12px;
			font-size: 13px;
		}
		.ratio {
			padding: 3px;
			font-size: 11px;
		}
		.create {
			flex: 1;
			min-height: 42px;
		}
	}
</style>
