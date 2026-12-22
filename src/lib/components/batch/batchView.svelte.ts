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
