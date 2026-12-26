/** @param {boolean} speech Lot de transcriptions. @returns {string[][]} Rubriques et commandes disponibles dans le catalogue. */
export function batchActionGroups(speech: boolean): string[][] {
	return [
		[
			'projectsTab',
			'newRows',
			'renameRows',
			speech ? 'personSpeech' : 'reciter',
			'resolutionRows',
			'statusRows',
			'duplicateRow',
			'detachRows',
			'deleteSelectedProjects'
		],
		['media', 'importMedia', 'setBackground'],
		[
			'subtitlesGroup',
			...(speech
				? ['transcribe', 'detectRefs']
				: ['aiSegmentation', 'timingRows', 'importSeg', 'manualSplit', 'aiSplitLongSubtitles']),
			'reviewEditor'
		],
		[
			'translations',
			...(!speech ? ['addEdition', 'fetchTranslationsFromProjects', 'aiTrimTranslations'] : []),
			'emptyEdition',
			'importEdition',
			'moveEdition',
			'removeEdition',
			'reviewTranslationProjects',
			'syncEditor',
			'syncFilters',
			'visibility'
		],
		['appearance', 'presetAction', 'copyAction'],
		['exportGroup', 'exportBatch', 'variantsTab', 'dataRows', 'imageRows']
	];
}

let state = $state({
	id: null as number | null,
	query: '',
	sort: false,
	alerts: false,
	scope: 'selection' as import('$lib/services/batch/BatchWorkspaceWorkflow.svelte').Scope,
	scroll: 0,
	category: 'translations',
	action: 'addEdition',
	value: '',
	search: '',
	editions: new Set<string>()
});
/** @param {number|null} id Lot affiché. @returns {typeof state} État de consultation conservé au retour de l'éditeur. */
export function batchView(id: number | null): typeof state {
	if (state.id !== id)
		state = {
			id,
			query: '',
			sort: false,
			alerts: false,
			scope: 'selection' as import('$lib/services/batch/BatchWorkspaceWorkflow.svelte').Scope,
			scroll: 0,
			category: 'translations',
			action: 'addEdition',
			value: '',
			search: '',
			editions: new Set()
		};
	return state;
}
