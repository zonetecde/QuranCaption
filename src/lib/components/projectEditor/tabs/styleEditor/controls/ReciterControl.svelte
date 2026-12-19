<script lang="ts">
	import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
	import SpeakersManager from '$lib/classes/project/Speaker';
	import RecitersManager from '$lib/classes/quran/Reciter';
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
	const options = $derived.by(() => {
		const people = speech ? SpeakersManager.speakers : RecitersManager.reciters;
		const groups = [true, false].flatMap((calligraphy) => {
			const entries = people.filter((p) => (p.number !== -1) === calligraphy);
			if (!entries.length) return [];
			return [
				{
					value: calligraphy ? '\0glyph' : '\0text',
					disabled: true,
					label: calligraphy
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
		});
		void ProjectService.saveDetail(project.detail);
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
{#if !unset && reciter.arabic}
	<div
		class="mt-2 text-center text-3xl tracking-normal"
		dir="rtl"
		class:arabic={reciter.number === -1}
		class:speakers-font={speech && reciter.number !== -1}
		class:reciters-font={!speech && reciter.number !== -1}
	>
		{reciter.number === -1 ? reciter.arabic : reciter.number}
	</div>
{/if}
