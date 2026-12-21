<script lang="ts">
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { DEFAULT_EXPORT_FILE_NAME_FORMAT } from '$lib/constants/export';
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
	let format: HTMLInputElement;
	/** @param {string} token Variable du nom de fichier. @returns {void} Insère à la sélection. */
	function insert(token: string) {
		format.setRangeText(
			token,
			format.selectionStart ?? format.value.length,
			format.selectionEnd ?? format.value.length,
			'end'
		);
		globalState.settings!.defaultValuesSettings.exportFileNameFormat = format.value;
		format.focus();
		void Settings.save();
	}
</script>

<div class="space-y-5">
	<div class="space-y-2">
		<h3 class="text-lg font-medium text-primary">{copy.defaultValues()}</h3>
		<p class="text-sm text-thirdly">{copy.defaultValuesDescription()}</p>
	</div>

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
			<input
				id="default-export-file-name"
				bind:this={format}
				type="text"
				class="input w-full"
				bind:value={globalState.settings!.defaultValuesSettings.exportFileNameFormat}
				onchange={saveExportFileNameFormat}
			/>
			<div class="flex flex-wrap gap-2 my-3">
				{#each placeholders as placeholder (placeholder.token)}
					<button
						class="rounded-md bg-accent px-3 py-2 text-xs font-semibold"
						title={copy[placeholder.description]()}
						onclick={() => insert(placeholder.token)}>{placeholder.token}</button
					>
				{/each}
			</div>
			<output
				class="block bg-accent rounded-md p-3 text-sm text-accent-primary break-all"
				dir="auto"
				>{globalState.generateExportFileName() ||
					(
						globalState.settings!.defaultValuesSettings.exportFileNameFormat ||
						DEFAULT_EXPORT_FILE_NAME_FORMAT
					)
						.replaceAll('{project_name}', $preferences.project())
						.replaceAll('{surah}', 'Al-Fatiha')
						.replaceAll('{reciter}', copy.placeholderReciter())
						.replaceAll('{verse_range}', '1-7')
						.replaceAll('{surah_number}', '1')}.mp4</output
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
