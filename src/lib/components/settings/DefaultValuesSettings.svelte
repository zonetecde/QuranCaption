<script lang="ts">
	import Settings from '$lib/classes/settings/Settings.svelte';
	import Select from '$lib/components/shared/Select.svelte';
	import { isAndroid, isIOS } from '$lib/platform/capabilities';
	import { invoke } from '@tauri-apps/api/core';
	import { onMount } from 'svelte';
	import {
		DEFAULT_EXPORT_FILE_NAME_FORMAT,
		DEFAULT_SPEECH_FILE_NAME_FORMAT,
		formatVideoName,
		videoFileExtension
	} from '$lib/constants/export';
	import LL from '$lib/i18n/i18n-svelte';
	import { preferences } from '$lib/i18n/preferences';
	import { globalState } from '$lib/runes/globalState.svelte';

	let copy = $derived(
		$LL.settings as unknown as {
			defaultValues: () => string;
			defaultValuesDescription: () => string;
			defaultExportFileName: () => string;
			defaultExportFileNameDescription: () => string;
			fileNamePlaceholders: () => string;
			placeholderProjectName: () => string;
			placeholderReciter: () => string;
			placeholderVerseRange: () => string;
			placeholderSurah: () => string;
			placeholderSurahNumber: () => string;
			defaultYouTubeMetadata: () => string;
			defaultYouTubeMetadataDescription: () => string;
			defaultYouTubeTitle: () => string;
			defaultYouTubeDescription: () => string;
			showTimelineVideoThumbnails: () => string;
			showTimelineVideoThumbnailsDescription: () => string;
		}
	);

	let selected = $state<'speech' | 'recitation'>();
	let cpuAvailable = $state<boolean>();
	let intelName = $state<string | null>(null);
	let compatibility = $state<number>();
	let error = $state(false);
	let saving = $state(false);
	let status = $state<{
		preference: number;
		compatibility_rules: string;
		compatibility_recovery: number;
		compatibility_mode: number;
		basic: boolean;
	}>();

	/** @param {number} [mode] Choix local du téléphone.
	 * @returns {Promise<void>} Sépare la préférence des protections effectives de la session. */
	async function previewMode(mode?: number): Promise<void> {
		if (saving) return;
		saving = true;
		error = false;
		try {
			if (mode !== undefined) await invoke('android_preview_mode', { mode });
			status = await invoke<NonNullable<typeof status>>('android_compatibility');
			compatibility = status.preference;
		} catch {
			error = true;
		} finally {
			saving = false;
		}
	}

	onMount(() => {
		if (import.meta.env.TAURI_ENV_PLATFORM === 'macos')
			void invoke<string | null>('intel_renderer_name')
				.then((name) => (intelName = name))
				.catch(() => (intelName = null));
		if (isAndroid) void previewMode();
		if (!isIOS)
			void invoke<boolean>('cpu_renderer_available')
				.then((available) => (cpuAvailable = available))
				.catch(() => (cpuAvailable = false));
	});
	const kind = $derived(selected ?? globalState.currentProject?.kind ?? 'recitation');
	const speech = $derived(kind === 'speech');
	const key = $derived(speech ? 'speechFileNameFormat' : 'exportFileNameFormat');
	const placeholders = [
		{ token: '{project_name}', description: 'placeholderProjectName' },
		{ token: '{reciter}', description: 'placeholderReciter' },
		{ token: '{verse_range}', description: 'placeholderVerseRange' },
		{ token: '{surah}', description: 'placeholderSurah' },
		{ token: '{surah_number}', description: 'placeholderSurahNumber' }
	] as const;

	/**
	 * Sauvegarde le format de nom d'export, ou restaure le format par défaut s'il est vide.
	 * @returns {Promise<void>} Promesse résolue après la sauvegarde des paramètres.
	 */
	async function saveExportFileNameFormat(): Promise<void> {
		const settings = globalState.settings;
		if (!settings) return;
		if (!settings.defaultValuesSettings[key].trim()) {
			settings.defaultValuesSettings[key] = speech
				? DEFAULT_SPEECH_FILE_NAME_FORMAT
				: DEFAULT_EXPORT_FILE_NAME_FORMAT;
		}
		await Settings.save();
	}

	/**
	 * Sauvegarde les métadonnées YouTube utilisées lors de l'ouverture du modal.
	 * @returns {Promise<void>} Promesse résolue après la sauvegarde des paramètres.
	 */
	async function saveYouTubeMetadataDefaults(): Promise<void> {
		await Settings.save();
	}
	let format: HTMLInputElement;
	/** @param {string} token Variable du nom de fichier. @returns {void} Insère à la sélection. */
	function insert(token: string) {
		format.setRangeText(
			token,
			format.selectionStart ?? format.value.length,
			format.selectionEnd ?? format.value.length,
			'end'
		);
		globalState.settings!.defaultValuesSettings[key] = format.value;
		format.focus();
		void Settings.save();
	}
</script>

<div class="space-y-5">
	<div class="space-y-2">
		<h3 class="text-lg font-medium text-primary">{copy.defaultValues()}</h3>
		<p class="text-sm text-thirdly">{copy.defaultValuesDescription()}</p>
	</div>

	{#if !isIOS}
		<div data-setting="renderer" class="space-y-2 border-b border-color pb-4">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<span class="text-sm font-medium text-primary">{$preferences.renderer()}</span>
				<Select
					label={$preferences.renderer()}
					value={globalState.settings!.exportSettings.renderer}
					options={[
						{ value: 'auto', label: $preferences.rendererAuto() },
						{ value: 'gpu', label: 'GPU' },
						...(intelName ? [{ value: 'integrated' as const, label: intelName }] : []),
						{ value: 'cpu', label: $preferences.rendererCpu(), disabled: !cpuAvailable }
					] as const}
					onChange={(renderer) => {
						globalState.settings!.exportSettings.renderer = renderer;
						void Settings.save();
					}}
				/>
			</div>
			<p class="text-xs text-thirdly">
				{cpuAvailable === false ? $preferences.rendererUnavailable() : $preferences.rendererHelp()}
			</p>
		</div>
	{/if}

	{#if isAndroid}
		<div data-setting="preview-compatibility" class="space-y-2 border-b border-color pb-4">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<span class="text-sm font-medium text-primary">{$preferences.previewCompatibility()}</span>
				<Select
					label={$preferences.previewCompatibility()}
					value={compatibility}
					disabled={saving || compatibility === undefined}
					options={[
						{ value: 3, label: $preferences.rendererAuto() },
						{ value: 0, label: 'Vulkan' },
						{ value: 1, label: $preferences.previewLight() },
						{ value: 2, label: $preferences.previewFull() }
					]}
					onChange={(mode) => previewMode(mode)}
				/>
			</div>
			<p class="text-xs text-thirdly">{$preferences.previewCompatibilityHelp()}</p>
			{#if status?.compatibility_recovery}
				<p class="text-xs text-secondary">
					{status.compatibility_recovery === 2
						? $preferences.previewFullNotice()
						: $preferences.previewLightNotice()}
				</p>
			{:else if status?.compatibility_rules || status?.basic}
				<p class="text-xs text-secondary">{$preferences.deviceProtection()}</p>
			{/if}
			{#if error}<p role="alert">{$preferences.previewModeError()}</p>{/if}
		</div>
	{/if}

	<label
		data-setting="thumbnail"
		class="flex items-center justify-between gap-4 border-b border-color pb-4"
	>
		<div>
			<p class="text-sm font-medium text-primary">{copy.showTimelineVideoThumbnails()}</p>
			<p class="mt-1 text-xs text-thirdly">{copy.showTimelineVideoThumbnailsDescription()}</p>
		</div>
		<input
			type="checkbox"
			role="switch"
			class="h-5 w-5 shrink-0 accent-accent-primary"
			bind:checked={globalState.settings!.defaultValuesSettings.showTimelineVideoThumbnails}
			onchange={() => Settings.save()}
		/>
	</label>

	<label
		data-setting="transition"
		class="flex items-center justify-between gap-4 border-b border-color pb-4"
	>
		<span class="text-sm font-medium text-primary"
			>{$preferences.duration()}<small class="block text-thirdly"
				>{$preferences.durationHelp()}</small
			></span
		>
		<input
			type="number"
			class="input w-24"
			min={0.001}
			step="any"
			value={globalState.settings!.transitionSettings.durationSeconds}
			onchange={({ currentTarget }) => {
				const settings = globalState.settings!.transitionSettings;
				const duration = currentTarget.valueAsNumber;
				if (Number.isFinite(duration) && duration > 0) {
					settings.durationSeconds = duration;
					void Settings.save();
				}
				currentTarget.value = String(settings.durationSeconds);
			}}
		/>
	</label>

	<div class="space-y-4 pt-2">
		<div class="space-y-2">
			<label
				data-setting="filename"
				for="default-export-file-name"
				class="text-sm font-semibold text-primary"
			>
				{copy.defaultExportFileName()}
			</label>
			<p class="text-sm text-thirdly">{copy.defaultExportFileNameDescription()}</p>
			<div class="flex flex-wrap gap-2">
				{#each ['recitation', 'speech'] as option}
					<button
						type="button"
						class="rounded-md bg-accent px-3 py-2 text-sm"
						class:text-accent-primary={kind === option}
						aria-pressed={kind === option}
						onclick={() => (selected = option === 'speech' ? 'speech' : 'recitation')}
					>
						{option === 'speech' ? $LL.home.speech() : $LL.home.recitation()}
					</button>
				{/each}
			</div>
			<input
				id="default-export-file-name"
				bind:this={format}
				type="text"
				class="input w-full"
				bind:value={globalState.settings!.defaultValuesSettings[key]}
				onchange={saveExportFileNameFormat}
			/>
			<div class="flex flex-wrap gap-2 my-3">
				{#each speech ? [placeholders[0], { token: '{speaker}', description: 'speaker' } as const] : placeholders as placeholder (placeholder.token)}
					<button
						class="rounded-md bg-accent px-3 py-2 text-xs font-semibold"
						title={placeholder.description === 'speaker'
							? $LL.home.speaker()
							: copy[placeholder.description]()}
						onclick={() => insert(placeholder.token)}>{placeholder.token}</button
					>
				{/each}
			</div>
			<output
				class="block bg-accent rounded-md p-3 text-sm text-accent-primary break-all"
				dir="auto"
				>{globalState.currentProject?.kind === kind
					? globalState.generateExportFileName()
					: formatVideoName(
							globalState.settings!.defaultValuesSettings[key],
							speech
								? { project_name: $preferences.project(), speaker: $LL.home.speaker() }
								: {
										project_name: $preferences.project(),
										surah: 'Al-Fatiha',
										reciter: copy.placeholderReciter(),
										verse_range: '1-7',
										surah_number: '1'
									}
						)}.{videoFileExtension(
					globalState.currentProject?.kind === kind ? globalState.getExportState : undefined
				)}</output
			>
		</div>
	</div>

	<div class="space-y-4 pt-2">
		<div class="space-y-2">
			<h4 class="text-sm font-semibold text-primary">{copy.defaultYouTubeMetadata()}</h4>
			<p class="text-sm text-thirdly">{copy.defaultYouTubeMetadataDescription()}</p>
		</div>

		<label data-setting="youtube" class="block space-y-2">
			<span class="text-sm font-semibold text-primary">{copy.defaultYouTubeTitle()}</span>
			<input
				type="text"
				maxlength="100"
				class="input w-full"
				bind:value={globalState.settings!.defaultValuesSettings.youtubeVideoTitle}
				onchange={saveYouTubeMetadataDefaults}
			/>
		</label>

		<label class="block space-y-2">
			<span class="text-sm font-semibold text-primary">{copy.defaultYouTubeDescription()}</span>
			<textarea
				maxlength="5000"
				rows="5"
				class="min-h-28 w-full resize-y rounded-lg border border-color bg-accent px-3 py-2 text-sm text-primary outline-none focus:border-accent-primary"
				bind:value={globalState.settings!.defaultValuesSettings.youtubeVideoDescription}
				onchange={saveYouTubeMetadataDefaults}
			></textarea>
		</label>
	</div>
</div>
