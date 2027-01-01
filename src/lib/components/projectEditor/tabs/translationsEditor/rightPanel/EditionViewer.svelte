<script lang="ts">
	import { fetchCommunitySplits } from '$lib/services/translations/communitySplits';
	import { translationLock } from '$lib/editor/translations/translationEdits';
	import { confirmTranslationEdit } from '../../confirmTranslationEdit';
	import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
	import type { Edition } from '$lib/classes/translations/Edition';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { labels } from '../labels';
	import { reviewAfterTrim, type Navigation } from '../navigation.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { fetchTranslationsFromOtherProjects } from '$lib/services/translations/TranslationFetchService';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import toast from 'svelte-5-french-toast';

	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';

	const LL_ = get(LL);

	let {
		nav,
		edition,
		ai,
		fetchOnly = false
	}: {
		nav: Navigation;
		edition: Edition;
		ai: (edition: Edition) => void;
		fetchOnly?: boolean;
	} = $props();
	const project = globalState.currentProject!;
	const speech = project.kind === 'speech';
	const details = $derived(edition.quranEdition ?? edition);
	const aiTitle = $derived(speech ? $LL.translations.translateVideoWithAi() : $labels.trim());
	const author = $derived(details.author || details.title || edition.name);
	const percentage = $derived(project.detail.translations[edition.name]?.percentage ?? 0);
	let expanded = $state(false);
	let fetching = $state(false);

	/** @returns {Promise<void>} Complète les versets encore intacts de cette édition. */
	async function fromCommunity() {
		if (fetching) return;
		fetching = true;
		try {
			const count = await fetchCommunitySplits(project, edition);
			if (count) {
				reviewAfterTrim(project, edition, nav);
				toast.success($labels.filled() + ' ' + count);
			} else toast($labels.noSplits());
		} catch {
			toast.error(
				translationLock(project, [edition.name]) || $LL.editor.failedToFetchTranslations()
			);
		} finally {
			fetching = false;
		}
	}
	const translationMetadata = $derived(() =>
		translationCatalog.getTranslationMetadata(edition.language)
	);

	/** @returns {Promise<void>} Recherche les extraits de cette édition dans les autres projets. */
	async function fetchFromOtherProjects(): Promise<void> {
		const project = globalState.currentProject!;
		const fetchPromise = fetchTranslationsFromOtherProjects({
			editor: true,
			targetProject: project,
			edition,
			sourceProjectDetails: globalState.userProjectsDetails
		});

		toast.promise(fetchPromise, {
			loading: LL_.editor.fetchingTranslations(),
			success: () => LL_.editor.successfullyFetched(),
			error: () =>
				translationLock(project, [edition.name]) || LL_.editor.failedToFetchTranslations()
		});
	}

	/**
	 * Modifie puis partage la visibilité de l'édition avec les projets du même Batch.
	 * @param {boolean} visible Nouvelle visibilité dans l'éditeur.
	 * @returns {Promise<void>} Résolution après la sauvegarde des projets concernés.
	 */
	async function setShowInTranslationsEditor(visible: boolean): Promise<void> {
		const project = globalState.currentProject!;
		const { history } = getProjectSession(project);
		history.track('show translation in editor', () =>
			history.assign(edition, 'showInTranslationsEditor', visible)
		);
	}
</script>

<div class="edition">
	{#if translationMetadata()?.flag}<img
			src={translationMetadata()!.flag}
			alt=""
			class="w-5 h-3.5 rounded-xs"
		/>{:else}<Icon name="Languages" />{/if}
	<button
		class="description"
		aria-expanded={expanded}
		onclick={() => (expanded = !expanded)}
		title={author + ' ' + edition.name + ' ' + Math.round(percentage) + '%'}
	>
		<b>{edition.language}</b>
		<small>{author}</small>
		<progress max="100" value={percentage} aria-label={$LL.editor.percentageReviewed()}></progress>
	</button>
	{#if fetchOnly}<button
			aria-label={$LL.editor.fetchTranslations()}
			title={$LL.editor.fetchTranslations()}
			onclick={fetchFromOtherProjects}
			><span class="material-icons-outlined text-lg">cloud_sync</span></button
		>
	{:else}
		<button
			aria-label={(edition.showInTranslationsEditor
				? $LL.editor.hideInEditor()
				: $LL.editor.showInEditor()) +
				' ' +
				edition.language}
			title={edition.showInTranslationsEditor
				? $LL.editor.hideInEditor()
				: $LL.editor.showInEditor()}
			onclick={() => void setShowInTranslationsEditor(!edition.showInTranslationsEditor)}
			><Icon name={edition.showInTranslationsEditor ? 'Eye' : 'EyeOff'} size={16} /></button
		>
		<button aria-label={aiTitle + ' ' + author} title={aiTitle} onclick={() => ai(edition)}
			><Icon name="WandSparkles" size={16} /></button
		>
		<button
			aria-label={$LL.common.details() + ' ' + author}
			aria-expanded={expanded}
			onclick={() => (expanded = !expanded)}
			><Icon name={expanded ? 'ChevronUp' : 'ChevronDown'} /></button
		>
	{/if}
</div>
{#if expanded}
	<div class="actions">
		<b title={edition.name}>{details.title || author}</b>
		{#if details.provider}
			<p>
				{details.provider}{#if details.version}
					v{details.version}{/if}
			</p>
			{#if details.source}<p class="source" dir="auto">{details.source}</p>{/if}
		{/if}
		<p class="completion">
			{$LL.editor.percentageReviewed()}
			<strong dir="ltr">{Math.round(percentage)}%</strong>
		</p>
		{#if !fetchOnly}
			<div class="controls">
				{#if !speech}
					<button class="fetch" onclick={fetchFromOtherProjects}>
						<span class="material-icons-outlined">cloud_sync</span>
						{$LL.editor.fetchTranslations()}
					</button>
					{#if !edition.personal}
						<button
							class="fetch"
							disabled={fetching}
							onclick={fromCommunity}
							title={$labels.shareSplits()}
						>
							<span class="material-icons-outlined">groups</span>
							{fetching ? $LL.editor.fetchingTranslations() : $labels.fetchCommunity()}
						</button>
					{/if}
				{/if}
				<button onclick={() => confirmTranslationEdit(project, edition, 'reset')}
					><Icon name="RotateCcw" size={15} />{$LL.common.reset()}</button
				>
				<button class="remove" onclick={() => confirmTranslationEdit(project, edition, 'remove')}
					><Icon name="Trash2" size={15} />{$LL.common.remove()}</button
				>
			</div>
		{/if}
	</div>
{/if}

<style>
	.edition,
	button {
		display: flex;
		align-items: center;
	}
	.edition {
		gap: 2px;
		min-height: 48px;
	}
	button {
		color: var(--text-secondary);
		border-radius: 6px;
		min-height: 32px;
		min-width: 28px;
		justify-content: center;
		gap: 6px;
	}
	button:hover,
	button[aria-expanded='true'] {
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	.description {
		display: block;
		min-width: 0;
		flex: 1;
		text-align: start;
		padding-inline: 6px;
	}
	.description > * {
		display: block;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	b {
		color: var(--text-primary);
	}
	small {
		font-size: 11px;
		margin-top: 2px;
	}
	progress {
		appearance: none;
		width: 100%;
		height: 3px;
		margin-top: 5px;
		border-radius: 3px;
	}
	progress::-webkit-progress-bar {
		background: var(--border-color);
	}
	progress::-webkit-progress-value {
		background: var(--accent-primary);
		border-radius: 3px;
	}
	.actions {
		font-size: 12px;
		line-height: 1.55;
		overflow-wrap: anywhere;
		margin: 10px 0 12px;
		padding: 12px;
		border: 1px solid var(--border-color);
		background: var(--bg-primary);
		color: var(--text-secondary);
		border-radius: 7px;
	}
	.actions b {
		display: block;
		font-size: 13px;
		margin-bottom: 3px;
	}
	.source {
		font-size: 11px;
		color: var(--text-thirdly);
	}
	.completion {
		display: flex;
		justify-content: space-between;
		gap: 6px;
		margin-top: 10px;
		padding-top: 9px;
		border-top: 1px solid var(--border-color);
	}
	.completion strong {
		color: var(--accent-primary);
	}
	.controls {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 7px;
		margin-top: 10px;
	}
	.controls button {
		padding: 6px;
		line-height: 1.3;
		font-weight: 500;
		background: var(--bg-secondary);
		border: 1px solid var(--border-color);
	}
	.controls .fetch {
		grid-column: 1 / -1;
		color: var(--accent-primary);
		background: color-mix(in srgb, currentColor 12%, transparent);
		border-color: transparent;
	}
	.fetch span {
		font-size: 17px;
	}
	.controls .remove {
		color: var(--danger-color);
	}
	.controls button:hover {
		border-color: currentColor;
	}
	@media (max-width: 1023px), (pointer: coarse) {
		button {
			min-height: 42px;
			min-width: 40px;
		}
	}
</style>
