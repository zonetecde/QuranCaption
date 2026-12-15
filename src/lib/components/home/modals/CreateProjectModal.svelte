<script lang="ts">
	import { openProject } from '$lib/editor/session/openProject';
	import { display } from '$lib/runes/display.svelte';
	import { modalSheet } from '$lib/components/shared/modalSheet.svelte';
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
	import {
		DEFAULT_PROJECT_TYPE,
		PROJECT_TYPE_OPTIONS,
		type ProjectType
	} from '$lib/classes/project/projectType';
	import { SettingsTab } from '$lib/classes/settings/Settings.svelte';

	type VideoFormat = 'landscape' | 'portrait' | 'square' | 'custom';

	let { close } = $props();

	let name: string = $state('');
	let reciter: string = $state('');
	let speaker = $state('');
	let kind = $state<ProjectKind>('recitation');
	const kinds = ['recitation', 'speech'] as const;
	let selectedVideoFormat = $state<VideoFormat>('landscape');
	let selectedVideoQuality = $state<ProjectVideoQuality>('1080p');
	let customVideoDimensions = $state({ width: 1920, height: 1080 });
	let videoDimensions = $derived(
		selectedVideoFormat === 'custom'
			? customVideoDimensions
			: getProjectVideoDimensions(selectedVideoFormat, selectedVideoQuality)
	);
	let projectType: ProjectType = $state(
		globalState.settings?.defaultValuesSettings.projectCategories.includes(DEFAULT_PROJECT_TYPE)
			? DEFAULT_PROJECT_TYPE
			: (globalState.settings?.defaultValuesSettings.projectCategories[0] ?? DEFAULT_PROJECT_TYPE)
	);
	let projectTypeOptions: readonly ProjectType[] = $derived(
		globalState.settings?.defaultValuesSettings.projectCategories ?? PROJECT_TYPE_OPTIONS
	);
	let homeCopy = $derived($LL.home);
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
		{ value: '1440p', label: '1440p (2K)' },
		{ value: '2160p', label: '2160p (4K)' }
	];
	const ADD_CATEGORY_VALUE = '__add_category__';

	$effect(() => {
		if (!projectTypeOptions.includes(projectType)) {
			projectType = projectTypeOptions[0] ?? DEFAULT_PROJECT_TYPE;
		}
	});

	/**
	 * Sélectionne une catégorie ou ouvre directement leur gestion dans les paramètres.
	 * @param {Event} event Événement de changement de la liste.
	 * @returns {void}
	 */
	function handleProjectTypeChange(event: Event): void {
		const value = (event.currentTarget as HTMLSelectElement).value;
		if (value === ADD_CATEGORY_VALUE) {
			(event.currentTarget as HTMLSelectElement).value = projectType;
			globalState.uiState.settingsTab = SettingsTab.DEFAULT_VALUES;
			globalState.uiState.openSettingsSectionDirectly = true;
			globalState.uiState.isSettingsOpen = true;
			return;
		}
		projectType = value;
	}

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

		const project = ProjectService.createEmptyProject({
			name,
			kind,
			speaker,
			reciter,
			projectType,
			videoDimensions
		});
		if (!(await openProject(project))) return;
		AnalyticsService.trackProjectCreated(
			projectType,
			(kind === 'speech' ? speaker : reciter).trim().length > 0
		);

		// Discord Rich Presence
		discordService.setEditingState();

		close();
	}
</script>

<div
	use:modalSheet={close}
	data-tour-id="create-project-modal"
	class="bg-secondary border-color border rounded-2xl w-[700px] max-w-full max-h-[90dvh] shadow-2xl shadow-black flex flex-col relative"
>
	<div
		class="bg-gradient-to-r from-accent to-bg-accent rounded-t-2xl p-4 lg:p-6 border-b border-color"
	>
		<div class="flex items-center justify-between">
			<div class="flex items-center gap-4">
				<div
					class="shrink-0 size-10 lg:size-12 bg-accent-primary rounded-full flex items-center justify-center shadow-lg"
				>
					<span class="material-icons text-black text-xl">add_circle</span>
				</div>
				<div>
					<h2 class="text-xl lg:text-2xl font-bold text-primary">{$LL.home.createNewProject()}</h2>
					<p class="text-sm text-thirdly">{$LL.home.startYourProject()}</p>
				</div>
			</div>

			<!-- Close button -->
			<button
				class="w-10 h-10 rounded-full hover:bg-[rgba(255,255,255,0.1)] flex items-center justify-center transition-all duration-200 text-secondary hover:text-primary group cursor-pointer"
				onclick={close}
			>
				<span class="material-icons text-lg group-hover:rotate-90 transition-transform duration-200"
					>close</span
				>
			</button>
		</div>
	</div>
	<!-- Content -->
	<div class="min-h-0 flex-1 p-4 lg:p-8 space-y-5 lg:space-y-6 overflow-y-auto">
		<div class="grid grid-cols-2 gap-2" role="group" aria-label={$LL.home.projectKind()}>
			{#each kinds as value (value)}
				<button
					type="button"
					class="rounded-xl border p-3 text-start flex flex-col gap-1 {kind === value
						? 'border-accent-primary bg-accent'
						: 'border-color bg-bg-secondary'}"
					aria-pressed={kind === value}
					onclick={() => (kind = value)}
				>
					<span class="material-icons text-accent-primary"
						>{value === 'speech' ? 'record_voice_over' : 'menu_book'}</span
					>
					<span class="text-sm font-semibold text-primary">{$LL.home[value]()}</span>
					<span class="text-xs text-thirdly"
						>{value === 'speech' ? $LL.home.speechHint() : $LL.home.recitationHint()}</span
					>
				</button>
			{/each}
		</div>
		<!-- Project Name Field -->
		<div class="space-y-2">
			<label for="name" class="flex items-center gap-2 text-sm font-semibold text-primary">
				<span class="material-icons text-accent-primary text-base">edit</span>
				{$LL.home.projectName()}
			</label>
			<div class="relative">
				<input
					bind:value={name}
					name="name"
					type="text"
					maxlength={ProjectDetail.NAME_MAX_LENGTH}
					class="w-full pe-20"
					placeholder={kind === 'speech' ? $LL.home.speechExample() : $LL.home.taraweehExample()}
					autocomplete="off"
					onkeydown={(event) => {
						if (event.key === 'Enter') {
							createProjectButtonClick();
						}
					}}
				/>
				<div class="absolute end-3 top-1/2 transform -translate-y-1/2">
					<span class="text-xs text-thirdly bg-bg-secondary px-2 py-1 rounded-md">
						{name.length}/{ProjectDetail.NAME_MAX_LENGTH}
					</span>
				</div>
			</div>
		</div>
		<!-- Reciter Field with Autocomplete -->
		<div data-tour-hide-tooltip-on-focus style="position: relative; z-index: 1000;">
			{#if kind === 'speech'}
				<AutocompleteInput
					bind:value={speaker}
					showEverything={display.compact}
					suggestions={SpeakersManager.getSpeakersWithCustomOnes(globalState.userProjectsDetails)}
					placeholder={$LL.home.searchSpeakers()}
					maxlength={ProjectDetail.SPEAKER_MAX_LENGTH}
					icon="person"
					labelIcon="record_voice_over"
					label={$LL.home.speaker()}
					onEnterPress={createProjectButtonClick}
				/>
			{:else}
				<AutocompleteInput
					bind:value={reciter}
					showEverything={display.compact}
					suggestions={RecitersManager.getRecitersWithCustomOnes(globalState.userProjectsDetails)}
					placeholder={$LL.home.searchReciters()}
					maxlength={ProjectDetail.RECITER_MAX_LENGTH}
					icon="person"
					labelIcon="record_voice_over"
					label={$LL.home.reciter()}
					onEnterPress={createProjectButtonClick}
				/>
			{/if}
		</div>
		<div data-tour-id="create-project-tour-anchor" aria-hidden="true"></div>

		<div class="space-y-3 rounded-xl border border-color bg-bg-secondary p-3">
			<div class="flex flex-wrap items-center justify-between gap-3">
				<div class="flex items-center gap-2 text-sm font-semibold text-primary">
					<span class="material-icons text-accent-primary text-base">screen_rotation</span>
					{$LL.export.videoQualityOrientation()}
				</div>
				<p class="text-xs whitespace-nowrap text-thirdly">
					{videoDimensions.width} × {videoDimensions.height}
				</p>
			</div>

			<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
				{#each videoFormats as format (format.value)}
					<button
						type="button"
						aria-pressed={selectedVideoFormat === format.value}
						class="flex min-h-20 flex-col items-center justify-center gap-0.5 rounded-lg border px-1.5 py-2 transition-all {selectedVideoFormat ===
						format.value
							? 'border-accent-primary bg-accent text-accent-primary shadow-md'
							: 'border-color bg-primary text-secondary hover:border-accent-primary hover:text-primary'}"
						onclick={() => (selectedVideoFormat = format.value)}
					>
						<span class="material-icons text-2xl">{format.icon}</span>
						<span class="text-xs font-semibold text-primary">{format.ratio}</span>
						<span class="text-xs">{format.label}</span>
					</button>
				{/each}
			</div>

			{#if selectedVideoFormat === 'custom'}
				<div class="flex items-center gap-3">
					<input
						type="number"
						bind:value={customVideoDimensions.width}
						min="256"
						max="7680"
						class="w-full pe-20"
					/>
					<span class="text-thirdly">×</span>
					<input
						type="number"
						bind:value={customVideoDimensions.height}
						min="144"
						max="4320"
						class="w-full pe-20"
					/>
				</div>
			{:else}
				<div class="space-y-1.5">
					<p class="text-xs font-medium text-thirdly">{$LL.export.quality()}</p>
					<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
						{#each videoQualities as quality (quality.value)}
							<button
								type="button"
								aria-pressed={selectedVideoQuality === quality.value}
								class="rounded-lg border px-2 py-1.5 text-xs font-medium transition-all {selectedVideoQuality ===
								quality.value
									? 'border-accent-primary bg-accent text-accent-primary'
									: 'border-color text-secondary hover:border-accent-primary hover:text-primary'}"
								onclick={() => (selectedVideoQuality = quality.value)}
							>
								{quality.label}
							</button>
						{/each}
					</div>
				</div>
			{/if}
		</div>

		<div class="space-y-2">
			<label for="project-type" class="flex items-center gap-2 text-sm font-semibold text-primary">
				<span class="material-icons text-accent-primary text-base">folder_special</span>
				{$LL.home.projectCategory()}
			</label>
			<div class="relative">
				<select
					id="project-type"
					value={projectType}
					onchange={handleProjectTypeChange}
					class="w-full rounded-xl border border-color bg-bg-secondary px-4 py-3 text-primary shadow-inner"
				>
					{#each projectTypeOptions as option (option)}
						<option value={option}>{option}</option>
					{/each}
					<option value={ADD_CATEGORY_VALUE}>{homeCopy.addCategoryOption()}</option>
				</select>
				<span
					class="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 material-icons text-thirdly"
				>
					expand_more
				</span>
			</div>
		</div>
	</div>

	<!-- Footer -->
	<div class="border-t border-color bg-primary px-4 py-3 lg:px-8 lg:py-6 rounded-b-2xl">
		<div class="flex items-center justify-between">
			<div class="hidden lg:flex items-center gap-2 text-sm text-thirdly">
				<span class="material-icons text-accent-secondary">info</span>
				<span>{$LL.home.fillInDetails()}</span>
			</div>

			<div class="flex flex-wrap gap-2 lg:gap-3 max-lg:[&>button]:px-3">
				<button
					class="px-6 py-2.5 font-medium text-primary border border-color rounded-lg hover:bg-accent hover:border-accent-primary transition-all duration-200 cursor-pointer"
					onclick={close}
				>
					{$LL.common.cancel()}
				</button>
				<button
					class="px-8 py-2.5 font-medium bg-accent-primary text-black rounded-lg hover:bg-blue-400 transition-all duration-200 flex items-center gap-2 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
					onclick={createProjectButtonClick}
					disabled={name.trim() === ''}
				>
					<span class="material-icons text-lg">add</span>
					{$LL.home.createProject()}
				</button>
			</div>
		</div>
	</div>
</div>

<style>
	/* Enhanced gradient backgrounds */
	.bg-gradient-to-r.from-accent.to-bg-accent {
		background: linear-gradient(135deg, var(--bg-accent) 0%, var(--bg-secondary) 100%);
	}

	/* Smooth button hover effects */
	button:hover:not(:disabled) {
		transform: translateY(-1px);
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
	}

	/* Primary button special effects */
	button.bg-accent-primary:hover {
		box-shadow: 0 4px 16px rgba(88, 166, 255, 0.4);
	}

	/* Disabled button override */
	button:disabled {
		transform: none !important;
		box-shadow: none !important;
	}

	/* Character counter styling */
	.absolute span {
		backdrop-filter: blur(4px);
	}

	@media (width >= 64rem) {
		div[class*='bg-secondary border-color'] {
			animation: modalSlideIn 0.3s ease-out;
		}
	}
	@keyframes modalSlideIn {
		from {
			opacity: 0;
			transform: scale(0.95) translateY(-20px);
		}
		to {
			opacity: 1;
			transform: scale(1) translateY(0);
		}
	}

	/* Icon rotation on close button hover */
	.group:hover .material-icons {
		transition: transform 0.2s ease;
	}
</style>
