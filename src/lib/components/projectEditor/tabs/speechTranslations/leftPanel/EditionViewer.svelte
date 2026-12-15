<script lang="ts">
	import { confirmTranslationEdit } from '../../confirmTranslationEdit';
	import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
	import type { Edition } from '$lib/classes/translations/Edition';
	import Section from '$lib/components/projectEditor/Section.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	const project = globalState.currentProject!;
	const { history } = getProjectSession(project);

	let {
		edition,
		onTranslateWithAi
	}: {
		edition: Edition;
		onTranslateWithAi: () => void;
	} = $props();
	const copy = $derived($LL.translations);
	const translationMetadata = $derived(() =>
		translationCatalog.getTranslationMetadata(edition.language)
	);
	const percentageTranslated = $derived(
		Math.round(project.detail.translations[edition.name]?.percentage ?? 0)
	);

	/**
	 * Réinitialise une langue dans une transaction undo/redo.
	 * @returns {Promise<void>} Promesse résolue après la réinitialisation.
	 */
	async function resetLanguage(): Promise<void> {
		await confirmTranslationEdit(project, edition, 'reset');
	}

	/**
	 * Supprime une langue dans une transaction undo/redo.
	 * @returns {Promise<void>} Promesse résolue après la suppression.
	 */
	async function removeLanguage(): Promise<void> {
		await confirmTranslationEdit(project, edition, 'remove');
	}
</script>

<div
	class="bg-accent border border-color rounded-lg p-2 hover:border-accent-primary transition-all duration-200"
>
	<Section
		name={edition.language}
		icon={translationMetadata()?.flag || ''}
		classes="flex items-center"
	>
		{#if edition.quranEdition?.provider}<p class="mb-2 text-xs text-thirdly break-words">
				{edition.quranEdition.title} · {edition.quranEdition.provider} · v{edition.quranEdition
					.version}<br />{edition.quranEdition.source}
			</p>{/if}
		<div class="rounded-lg border border-color bg-secondary px-3 py-2">
			<p class="text-xs text-thirdly">{copy.quranEdition()}</p>
			<p class="mt-1 text-sm font-medium text-primary">{edition.quranEdition?.author ?? ''}</p>
		</div>

		<label
			class="mt-2 flex cursor-pointer items-center gap-3 rounded-lg border border-color bg-secondary px-3 py-2"
		>
			<input
				type="checkbox"
				checked={edition.showInTranslationsEditor}
				onchange={(event) => {
					history.track('toggle translation language visibility', () => {
						history.assign(edition, 'showInTranslationsEditor', event.currentTarget.checked);
					});
				}}
			/>
			<span class="text-sm text-secondary">{$LL.editor.showInEditor()}</span>
		</label>

		<div class="mt-2 grid grid-cols-2 gap-2">
			<button class="btn btn-icon px-3 py-2 text-sm" onclick={() => void removeLanguage()}>
				<span class="material-icons text-base">delete</span>
				{$LL.common.remove()}
			</button>
			<button class="btn btn-icon px-3 py-2 text-sm" onclick={() => void resetLanguage()}>
				<span class="material-icons text-base">refresh</span>
				{$LL.common.reset()}
			</button>
		</div>

		<button
			class="btn-accent mt-2 flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold"
			onclick={onTranslateWithAi}
		>
			<span class="material-icons text-base">auto_awesome</span>
			{copy.translateVideoWithAi()}
		</button>

		<div class="mt-3">
			<div class="mb-1 flex justify-between text-xs text-secondary">
				<span>{copy.percentageTranslated()}</span>
				<span>{percentageTranslated}%</span>
			</div>
			<div class="h-2 overflow-hidden rounded bg-[var(--border-color)]">
				<div
					class="h-full rounded bg-[var(--accent-primary)]"
					style={`width: ${percentageTranslated}%;`}
				></div>
			</div>
		</div>
	</Section>
</div>
