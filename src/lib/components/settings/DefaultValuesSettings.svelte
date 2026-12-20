<script lang="ts">
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { DEFAULT_EXPORT_FILE_NAME_FORMAT } from '$lib/constants/export';
	import LL from '$lib/i18n/i18n-svelte';
	import { transitionLabels } from '$lib/i18n/touchTimeline';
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
		if (!settings.defaultValuesSettings.exportFileNameFormat.trim()) {
			settings.defaultValuesSettings.exportFileNameFormat = DEFAULT_EXPORT_FILE_NAME_FORMAT;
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
</script>

<div class="space-y-5">
	<div class="space-y-2">
		<h3 class="text-lg font-medium text-primary">{copy.defaultValues()}</h3>
		<p class="text-sm text-thirdly">{copy.defaultValuesDescription()}</p>
	</div>

	<label
		class="flex items-center justify-between gap-4 rounded-xl border border-color bg-primary p-4"
	>
		<div>
			<p class="text-sm font-medium text-primary">{copy.showTimelineVideoThumbnails()}</p>
			<p class="mt-1 text-xs text-thirdly">{copy.showTimelineVideoThumbnailsDescription()}</p>
		</div>
		<input
			type="checkbox"
			class="h-5 w-5 shrink-0 accent-accent-primary"
			bind:checked={globalState.settings!.defaultValuesSettings.showTimelineVideoThumbnails}
			onchange={() => Settings.save()}
		/>
	</label>

	<label
		class="flex items-center justify-between gap-4 rounded-xl border border-color bg-primary p-4"
	>
		<span class="text-sm font-medium text-primary">{$transitionLabels.defaultDuration()}</span>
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

	<div class="space-y-4 rounded-2xl border border-color bg-primary p-5">
		<div class="space-y-2">
			<label for="default-export-file-name" class="text-sm font-semibold text-primary">
				{copy.defaultExportFileName()}
			</label>
			<p class="text-sm text-thirdly">{copy.defaultExportFileNameDescription()}</p>
			<input
				id="default-export-file-name"
				type="text"
				class="input w-full"
				bind:value={globalState.settings!.defaultValuesSettings.exportFileNameFormat}
				onchange={saveExportFileNameFormat}
			/>
		</div>

		<div class="space-y-2">
			<p class="text-xs font-semibold uppercase tracking-wider text-thirdly">
				{copy.fileNamePlaceholders()}
			</p>
			<div class="grid gap-2">
				{#each placeholders as placeholder (placeholder.token)}
					<div class="flex items-center gap-3 text-sm">
						<code class="rounded bg-accent px-2 py-1 text-accent-secondary">
							{placeholder.token}
						</code>
						<span class="text-thirdly">{copy[placeholder.description]()}</span>
					</div>
				{/each}
			</div>
		</div>
	</div>

	<div class="space-y-4 rounded-2xl border border-color bg-primary p-5">
		<div class="space-y-2">
			<h4 class="text-sm font-semibold text-primary">{copy.defaultYouTubeMetadata()}</h4>
			<p class="text-sm text-thirdly">{copy.defaultYouTubeMetadataDescription()}</p>
		</div>

		<label class="block space-y-2">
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
