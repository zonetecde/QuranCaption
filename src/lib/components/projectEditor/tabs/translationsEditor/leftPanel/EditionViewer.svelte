<script lang="ts">
	import { confirmTranslationEdit } from '../../confirmTranslationEdit';
	import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
	import { display } from '$lib/runes/display.svelte';
	import type { Edition } from '$lib/classes/translations/Edition';
	import Section from '$lib/components/projectEditor/Section.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { fetchTranslationsFromOtherProjects } from '$lib/services/translations/TranslationFetchService';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { synchronizeBatchTranslationEditorVisibility } from '$lib/services/batch/BatchTranslationService';
	import toast from 'svelte-5-french-toast';
	import ModalManager from '$lib/components/modals/ModalManager';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';

	const LL_ = get(LL);

	let { edition }: { edition: Edition } = $props();
	let skipLegacy = $state(false);
	const skipLabel = $derived($LL.editor.skipLegacyProjects);
	let showInEditorId = $derived(`showInTranslationsEditor-${edition.name}`);
	const translationMetadata = $derived(() =>
		translationCatalog.getTranslationMetadata(edition.language)
	);

	async function fetchFromOtherProjects(event: MouseEvent): Promise<void> {
		const project = globalState.currentProject!;
		const skipQC1Projects = event.ctrlKey || event.metaKey || skipLegacy;
		const fetchPromise = fetchTranslationsFromOtherProjects({
			editor: true,
			targetProject: project,
			edition,
			sourceProjectDetails: globalState.userProjectsDetails,
			skipQC1Projects
		});

		toast.promise(fetchPromise, {
			loading: LL_.editor.fetchingTranslations() + (skipQC1Projects ? ' · ' + skipLabel() : ''),
			success: () => LL_.editor.successfullyFetched(),
			error: LL_.editor.failedToFetchTranslations()
		});
	}

	/**
	 * Modifie puis partage la visibilité de l'édition avec les projets du même Batch.
	 * @param {boolean} visible Nouvelle visibilité dans l'éditeur.
	 * @returns {Promise<void>} Résolution après la sauvegarde des projets concernés.
	 */
	async function setShowInTranslationsEditor(visible: boolean): Promise<void> {
		const project = globalState.currentProject!;
		if (project.detail.batchId !== null) {
			await synchronizeBatchTranslationEditorVisibility(
				project.detail.batchId,
				edition.name,
				visible,
				false,
				project
			);
		} else {
			const { history } = getProjectSession(project);
			history.track('show translation in editor', () =>
				history.assign(edition, 'showInTranslationsEditor', visible)
			);
		}
	}
</script>

<div
	class="bg-accent border border-color rounded-lg p-2 hover:border-accent-primary transition-all duration-200"
>
	<Section
		name={edition.author}
		icon={translationMetadata()?.flag || ''}
		classes="flex items-center"
	>
		{#if edition?.provider}<p class="mb-2 text-xs text-thirdly break-words">
				{edition.title} · {edition.provider} · v{edition.version}<br />{edition.source}
			</p>{/if}
		<!-- Toggle pour afficher dans l'éditeur -->
		<div class="bg-secondary rounded-lg px-3 py-2 border border-color">
			<label
				class="text-sm font-medium text-secondary cursor-pointer flex items-center gap-3"
				for={showInEditorId}
			>
				<div class="relative">
					<input
						id={showInEditorId}
						type="checkbox"
						checked={edition.showInTranslationsEditor}
						onchange={(event) =>
							void setShowInTranslationsEditor((event.currentTarget as HTMLInputElement).checked)}
						class="w-5 h-5 rounded"
					/>
				</div>

				<div class="flex-1">
					<span class="block font-medium">
						{$LL.editor.showInEditor()}
					</span>
				</div>
			</label>
		</div>

		<!-- Boutons d'action -->
		<div class="grid grid-cols-2 gap-x-2 mt-1.5">
			<button
				class="btn btn-icon px-4 py-2 text-sm font-medium flex-1 flex-row justify-center"
				onclick={() => confirmTranslationEdit(globalState.currentProject!, edition, 'remove')}
			>
				<span class="material-icons text-base me-1">delete</span>
				{$LL.common.remove()}
			</button>

			<button
				class="btn btn-icon px-4 py-2 text-sm flex-1 flex flex-row justify-center"
				onclick={() => confirmTranslationEdit(globalState.currentProject!, edition, 'reset')}
			>
				<span class="material-icons text-base me-1">refresh</span>
				{$LL.common.reset()}
			</button>

			<!-- IA -->
			<button
				class="btn btn-icon w-full px-4 py-2 text-sm flex-1 flex flex-row justify-center mt-1.5"
				onclick={(e) => {
					fetchFromOtherProjects(e);
				}}
				title={$LL.editor.fetchTranslations()}
			>
				<span class="material-icons text-base me-2"> cloud_sync </span>
				{$LL.editor.fetchButton()}
			</button>
			<button
				class="btn btn-icon w-full px-4 py-2 text-sm flex-1 flex flex-row justify-center mt-1.5"
				onclick={() => void ModalManager.askTranslationModal(edition)}
			>
				<span class="material-icons text-base me-2">auto_awesome</span>
				{$LL.editor.askAi()}
			</button>
		</div>

		{#if display.touchControls}
			<label class="flex items-center gap-2 min-h-11 text-xs text-secondary">
				<input type="checkbox" class="size-5" bind:checked={skipLegacy} />
				{$LL.editor.fetchButton()} · {skipLabel()}
			</label>
		{/if}

		{#if globalState.currentProject!.detail.translations[edition.name]?.percentage}
			<div class="flex justify-between text-xs text-[var(--text-secondary)] mb-1 mt-3">
				<span>{$LL.editor.percentageReviewed()}</span>
				<span class="font-medium text-[var(--text-primary)]"
					>{globalState.currentProject!.detail.translations[edition.name]?.percentage}%</span
				>
			</div>
			<div class="bg-[var(--border-color)] rounded h-2 overflow-hidden">
				<div
					class="bg-[var(--accent-primary)] h-full rounded transition-all duration-300 ease-in-out"
					style="width: {globalState.currentProject!.detail.translations[edition.name]
						?.percentage}%;"
				></div>
			</div>
		{/if}
	</Section>
</div>
