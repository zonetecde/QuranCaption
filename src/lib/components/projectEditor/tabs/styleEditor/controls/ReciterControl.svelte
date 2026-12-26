<script lang="ts">
	import { untrack } from 'svelte';
	import QPCFontProvider from '$lib/services/styles/FontProvider';
	import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
	import SpeakersManager from '$lib/classes/project/Speaker';
	import RecitersManager, { reciterCalligraphies, type Reciter } from '$lib/classes/quran/Reciter';
	import SearchableSelect from '$lib/components/shared/SearchableSelect.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectService } from '$lib/services/project/ProjectService';
	import { projectTask } from '$lib/services/providers/projectTask';

	const project = $derived(globalState.currentProject!);
	const speech = $derived(project.kind === 'speech');
	const name = $derived(project.detail.reciter);
	const unset = $derived(!name || name === 'not set' || name === 'Unknown speaker');
	const reciter = $derived(
		speech ? SpeakersManager.getSpeakerObject(name) : RecitersManager.getReciterObject(name)
	);
	const calligraphy = $derived(reciterCalligraphies(reciter, project.detail.reciterCalligraphy));
	let status = $state<'loading' | 'ready' | 'failed'>('loading');
	const hasPack = $derived(calligraphy.options.some((option) => option.font === 'qc-elgharib'));

	/** @returns {Promise<void>} Les variantes intégrées restent disponibles hors ligne. */
	async function load(): Promise<void> {
		status = 'loading';
		try {
			await QPCFontProvider.loadCalligraphy();
			status = 'ready';
		} catch {
			status = 'failed';
		}
	}
	$effect(() => {
		if (hasPack) void untrack(load);
	});

	const options = $derived.by(() => {
		const people: Reciter[] = speech ? SpeakersManager.speakers : RecitersManager.reciters;
		const groups = [true, false].flatMap((hasCalligraphy) => {
			const entries = people.filter(
				(p) =>
					(p.number !== -1 ||
						!!p.alternateNumber ||
						!!p.haramayn?.length ||
						!!p.calligraphies?.length) === hasCalligraphy
			);
			if (!entries.length) return [];
			return [
				{
					value: hasCalligraphy ? '\0glyph' : '\0text',
					disabled: true,
					label: hasCalligraphy
						? $LL.style.groupArabicCalligraphy()
						: $LL.editor.arabicCalligraphyUnavailable()
				},
				...entries.map((person) => ({ value: person.latin, label: person.latin }))
			];
		});
		const projects = [project.detail, ...globalState.userProjectsDetails];
		const custom = (
			speech
				? SpeakersManager.getSpeakersWithCustomOnes(projects)
				: RecitersManager.getRecitersWithCustomOnes(projects)
		).filter((entry) => entry.isCustom && entry.label !== 'not set');
		if (custom.length) {
			groups.push(
				{ value: '\0custom', label: $LL.common.custom(), disabled: true },
				...custom.map(({ label }) => ({ value: label, label }))
			);
		}
		return groups;
	});

	/** Enregistre le nom du projet dans l’historique.
	 * @param {string} value Nom choisi ou saisi.
	 * @returns {void}
	 */
	function selectName(value: string): void {
		if (!value || value === name) return;
		getProjectSession(project).history.track(speech ? 'change speaker' : 'change reciter', () => {
			project.detail.reciter = value;
			if (!speech) project.detail.reciterCalligraphy = null;
		});
		void ProjectService.saveAndIndex(project);
	}

	/** Enregistre le dessin choisi sans changer le nom du récitateur.
	 * @param {number} id Identifiant du dessin dans le catalogue.
	 * @returns {void}
	 */
	function selectCalligraphy(id: number): void {
		if (id === calligraphy.selected.id) return;
		getProjectSession(project).history.track('change reciter calligraphy', () => {
			project.detail.reciterCalligraphy = id;
		});
		void ProjectService.saveAndIndex(project);
	}

	/** Permet de saisir un nom absent du catalogue.
	 * @returns {Promise<void>}
	 */
	async function customName(): Promise<void> {
		const current = projectTask(project);
		const value = await ModalManager.inputModal(
			speech ? $LL.home.projectSpeakerPlaceholder() : $LL.home.projectReciterPlaceholder(),
			unset || reciter.arabic ? '' : name,
			speech ? ProjectDetail.SPEAKER_MAX_LENGTH : ProjectDetail.RECITER_MAX_LENGTH
		);
		if (current()) selectName(value.trim());
	}
</script>

<div class="flex items-center gap-2">
	<div class="min-w-0 flex-1">
		<SearchableSelect
			value={unset ? '' : reciter.latin}
			{options}
			placeholder={speech ? $LL.home.searchSpeakers() : $LL.editor.selectReciter()}
			searchPlaceholder={speech
				? $LL.home.searchSpeakers()
				: $LL.common.searchRecitersPlaceholder()}
			onChange={selectName}
		/>
	</div>
	<button
		type="button"
		class="btn flex items-center gap-1 px-2 py-1.5 text-xs"
		onclick={customName}
	>
		<span class="material-icons-outlined text-[16px]!" aria-hidden="true">edit</span>
		{$LL.common.custom()}
	</button>
</div>
{#if !unset && calligraphy.options.length > 1}
	<fieldset class="@container mt-3! grid min-w-0 grid-cols-1 gap-1.5">
		<legend class="mb-1.5 text-xs text-secondary">{$LL.style.groupArabicCalligraphy()}</legend>
		{#each calligraphy.options.filter((item) => item.font !== 'qc-elgharib' || status === 'ready') as option, index (option.id)}
			{@const plain = option.font === 'Hafs'}
			{@const active = calligraphy.selected.id === option.id}
			{@const label =
				option.font === 'qc-elgharib'
					? ['Khalid', 'Diwani', 'Kufi', 'Amal'][Math.floor((option.id - 1000) / 200)]
					: plain
						? $LL.common.default()
						: option.font === 'Haramayn'
							? 'Haramayn'
							: 'Fayed'}
			<button
				type="button"
				class="relative flex min-h-16 flex-col items-center justify-center rounded-lg border px-7 text-primary transition-colors {active
					? 'border-[var(--accent-primary)] bg-[var(--active-surface)]'
					: 'border-color bg-primary hover:bg-[var(--bg-accent)]'}"
				aria-pressed={active}
				aria-label={plain ? option.text : `${$LL.style.groupArabicCalligraphy()} ${index + 1}`}
				onclick={() => selectCalligraphy(option.id)}
			>
				<span
					aria-hidden="true"
					class="material-icons-outlined absolute end-1 top-1 text-[15px]! text-[var(--accent-primary)]"
					>{active ? 'check_circle' : ''}</span
				>
				<span
					dir="rtl"
					class="leading-tight tracking-normal {plain ? 'text-xl' : 'text-[min(36px,14cqi)]'}"
					style:color="var(--text-primary)"
					style:font-family={option.font}>{option.text}</span
				>
				<span class="text-[11px] leading-4">{label}</span>
			</button>
		{/each}
		{#if hasPack && status !== 'ready'}
			<div role="status" class="text-xs text-secondary">
				{#if status === 'loading'}{$LL.common.loading()}{:else}
					{$LL.settings.resources.failure()}
					<button type="button" class="underline" onclick={load}>{$LL.common.retry()}</button>
				{/if}
			</div>
		{/if}
	</fieldset>
{:else if !unset && reciter.arabic}
	<div
		class="mt-2 text-center text-3xl tracking-normal"
		dir="rtl"
		class:arabic={reciter.number === -1}
		class:reciters-font={reciter.number !== -1}
	>
		{reciter.number === -1 ? reciter.arabic : reciter.number}
	</div>
{/if}
