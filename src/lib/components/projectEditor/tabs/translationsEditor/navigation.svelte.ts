import { globalState } from '$lib/runes/globalState.svelte';
import { untrack } from 'svelte';
import type { Project } from '$lib/classes/project/Project';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import { VerseTranslation, SpeechTranslation } from '$lib/classes/translations/Translation.svelte';
import type { Edition } from '$lib/classes/translations/Edition';
import {
	coverage,
	translationRows,
	type Passage,
	type Row
} from '$lib/editor/translations/coverage';

export type Issues = Map<string, 'gap' | 'duplicate' | 'mismatch' | 'ai error'>;
export type Criterion = Project['projectEditorState']['translationsEditor']['rangeFilter'];
/**
 * @param {Project} project Projet ouvert.
 * @returns {object} Navigation commune au bureau et au téléphone.
 */
export function navigation(project: Project) {
	const editor = project.projectEditorState.translationsEditor;
	const { timeline, projectTranslation: catalog } = project.content;
	const speech = project.kind === 'speech';
	const track = timeline.getSubtitleTrack();
	const statuses = speech
		? [
				'to translate',
				'to review',
				'ai translated',
				'reviewed',
				'ai error',
				'error',
				'completed by default',
				'undefined'
			]
		: [
				'to translate',
				'to review',
				'ai error',
				'error',
				'ai trimmed',
				'automatically trimmed',
				'community',
				'fetched',
				'reviewed',
				'completed by default',
				'undefined'
			];
	const pending = speech
		? ['to review', 'ai error', 'error', 'undefined']
		: ['to review', 'ai error', 'error'];
	const aiStatuses = ['ai trimmed', 'ai error', 'error'];
	const partialStatuses = ['to review', 'ai error', 'error', 'reviewed', 'automatically trimmed'];
	const rows = $derived(translationRows(track.clips));
	const visible = $derived(
		catalog.addedTranslationEditions.filter(
			(e) =>
				e.showInTranslationsEditor ||
				(globalState.shared.batchReview.active &&
					globalState.shared.batchReview.currentProjectId === project.detail.id &&
					globalState.shared.batchReview.editionName === e.name)
		)
	);

	let pinned = $state<number | null>(null);
	let target = $state<{ id: number } | null>(null);
	const scope = $derived(
		visible.some((e) => e.name === editor.editionFilter)
			? visible.filter((e) => e.name === editor.editionFilter)
			: visible
	);
	const query = $derived(editor.searchQuery.trim().toLowerCase());
	const all = $derived(
		!editor.rangeFilter &&
			!editor.onlyShowOverlappingSubtitles &&
			statuses.every((s) => editor.filters[s])
	);
	const reviewing = $derived(
		!editor.rangeFilter &&
			!editor.onlyShowOverlappingSubtitles &&
			statuses.every((s) => !!editor.filters[s] === pending.includes(s))
	);
	const checking = $derived(
		editor.rangeFilter === 'issues' ||
			editor.rangeFilter === 'gap' ||
			editor.rangeFilter === 'duplicate'
	);
	const context = $derived.by(() => {
		const ids = new Set<number>();
		for (const row of rows)
			if (row.overlap !== null) {
				ids.add(row.clip.id);
				ids.add(rows[row.index - 1].clip.id);
			}
		return ids;
	});
	const problems = $derived.by(() => {
		const map = new Map<number, Map<string, Issues>>();
		/** @param {number} id Sous-titre. @param {string} name Édition. @returns {Issues} Alertes de cette traduction. */
		function issues(id: number, name: string): Issues {
			if (!map.has(id)) map.set(id, new Map());
			const editions = map.get(id)!;
			if (!editions.has(name)) editions.set(name, new Map());
			return editions.get(name)!;
		}
		for (const row of rows) {
			for (const e of scope) {
				const t = row.clip.translations[e.name];
				if (t?.status === 'ai error') {
					const key = JSON.stringify(['ai error', text(row.clip, e), t.reviewReason]);
					if (t instanceof SpeechTranslation || !t.ignoredIssues?.includes(key))
						issues(row.clip.id, e.name).set(key, 'ai error');
				}
				if (row.part !== 1 || (row.parts.length === 1 && !row.parts[0].isFullVerse)) continue;
				const source = catalog.versesTranslations[e.name]?.[row.reference] ?? '';
				for (const p of coverage(row.parts, e, source)) {
					const clips = p.indices.map((i) => row.parts[i]);
					// Une alerte partagée est ignorée des deux côtés tant que les sélections restent identiques.
					const ranges = clips.map((clip) => {
						const tr = clip.translations[e.name] as VerseTranslation;
						return [
							clip.id,
							clip.startWordIndex,
							clip.endWordIndex,
							tr.startWordIndex,
							tr.endWordIndex
						];
					});
					const key = JSON.stringify([p.kind, p.start, p.end, source, ranges]);
					if (clips.some((clip) => clip.translations[e.name].ignoredIssues?.includes(key)))
						continue;
					for (const clip of clips) issues(clip.id, e.name).set(key, p.kind);
				}
			}
		}
		return map;
	});
	/** @param {Passage} clip Passage examiné. @param {Edition} e Édition. @returns {string} Texte affiché. */
	function text(clip: Passage, e: Edition): string {
		const t = clip.translations[e.name];
		if (!t) return '';
		return t instanceof SpeechTranslation && clip instanceof SpeechClip
			? catalog.resolveStructuredTranslationText(e, clip, t)
			: t instanceof SpeechTranslation
				? ''
				: t.text;
	}
	/** @param {Passage} clip Sous-titre. @param {Edition} e Langue. @returns {string} Statut effectif des portions requises. */
	function status(clip: Passage, e: Edition) {
		const t = clip.translations[e.name];
		return clip instanceof SpeechClip &&
			t instanceof SpeechTranslation &&
			(t.isStatusComplete() || t.status === 'ai translated') &&
			!catalog.hasSpeechTranslation(e, clip, t)
			? 'to translate'
			: t?.status;
	}
	let revision = $state(0);
	const unfinished = $derived(
		new Set(
			rows
				.filter(({ clip }) =>
					scope.some((e) => {
						const t = clip.translations[e.name];
						return t && pending.includes(status(clip, e));
					})
				)
				.map((r) => r.clip.id)
		)
	);
	/** @param {Row} row Passage. @param {Edition} edition Édition examinée. @param {Criterion} kind Filtre. @returns {boolean} Correspondance pour cette édition. */
	function matches(row: Row, edition: Edition, kind: Criterion): boolean {
		const t = row.clip.translations[edition.name];
		if (!t) return false;
		if (kind === 'manual')
			return t.manuallyEdited || (t instanceof VerseTranslation && t.isBruteForce);
		if (kind === 'split') return row.group.size > 1;
		if (kind === 'gap' || kind === 'duplicate' || kind === 'issues') {
			const kinds = problems.get(row.clip.id)?.get(edition.name);
			return !!kinds && (kind === 'issues' || [...kinds.values()].includes(kind));
		}
		return true;
	}
	/** @param {Criterion} kind Préréglage. @returns {string[]} Statuts à cocher dans les éditions ciblées. */
	function presetStatuses(kind: Criterion): string[] {
		if (!kind) return statuses;
		if (kind === 'partial') return partialStatuses;
		const found = new Set<string>();
		for (const row of rows)
			for (const e of scope) if (matches(row, e, kind)) found.add(status(row.clip, e));
		return [...found];
	}
	const filtered = $derived.by(() => {
		void revision;
		const passages = rows;
		const editions = scope;
		const filters = { ...editor.filters };
		const kind = editor.rangeFilter;
		const overlap = editor.onlyShowOverlappingSubtitles;
		const search = query;
		/** @param {Row} row Passage examiné. @returns {boolean} Correspondance avec les filtres actifs. */
		function include(row: Row): boolean {
			const { clip, reference } = row;
			if (speech && clip.id === pinned) return true;
			if (editions.length && overlap && !context.has(clip.id)) return false;

			const sourceMatch =
				!search ||
				(/^\d+:\d+$/.test(search)
					? reference === search ||
						(clip instanceof SpeechClip &&
							clip.parts.some(
								(part) =>
									part.type === 'quran' &&
									part.reference &&
									part.reference.surah + ':' + part.reference.verse === search
							))
					: reference.includes(search) || clip.text.toLowerCase().includes(search));
			if (!editions.length) return sourceMatch;
			return editions.some((e) => {
				const t = clip.translations[e.name];
				if (!t || !filters[status(clip, e)] || !matches(row, e, kind)) return false;
				return sourceMatch || text(clip, e).toLowerCase().includes(search);
			});
		}
		if (speech) return passages.filter(include);
		const hideCommunity = reviewing && !editor.focus && editions.length > 0;

		// Figer les passages, sans figer leur contenu, jusqu’au prochain changement de filtre.
		return untrack(() => {
			const result: Row[] = [];
			for (let start = 0; start < passages.length; ) {
				const end = start + passages[start].group.size;
				const group = passages.slice(start, end);
				// La vue par verset garde le contexte. Dans la liste, masquer les fragments déjà fournis.
				if (
					hideCommunity &&
					group.some(({ clip }) => editions.some((e) => status(clip, e) === 'community'))
				)
					result.push(...group.filter(include));
				else if (group.some(include)) result.push(...group);
				start = end;
			}
			return result;
		});
	});
	const indices = $derived(new Map(filtered.map((row, i) => [row.clip.id, i])));
	const index = $derived.by(() => {
		const id = editor.lastReadClipId;
		if (id === null) return 0;
		const exact = indices.get(id);
		if (exact !== undefined) return exact;
		const previous = rows.findIndex((r) => r.clip.id === id);
		const next = filtered.findIndex((r) => r.index >= previous);
		return next >= 0 ? next : Math.max(0, filtered.length - 1);
	});
	const current = $derived(filtered[index] as Row | undefined);
	/** @param {number} id Sous-titre à activer. @param {boolean} scroll Déplacer la vue. @returns {void} */
	function select(id: number, scroll = true): void {
		if (editor.lastReadClipId !== id) {
			editor.lastReadClipId = id;
		}
		if (scroll) target = { id };
	}
	/** @returns {void} Actualise les résultats de cet éditeur. */
	function sync(): void {
		revision++;
		pinned = null;
	}
	/** @param {string[]} list Statuts actifs. @param {Criterion} kind Diagnostic. @returns {void} */
	function filter(list = statuses, kind: Criterion = ''): void {
		editor.onlyShowOverlappingSubtitles = false;
		editor.checkOnlyFilters(list);
		editor.rangeFilter = kind;
		sync();
	}
	/** @param {number} id Passage demandé hors filtre. @returns {void} */
	function jump(id: number): void {
		if (!filtered.some((r) => r.clip.id === id)) {
			editor.editionFilter = '';
			editor.searchQuery = '';
			filter();
		}
		select(id);
	}
	/** @returns {void} Ouvre la vérification sur le premier passage en attente. */
	function review(): void {
		editor.searchQuery = '';
		filter(pending);
		editor.focus = true;
		const first = filtered.find((r) => unfinished.has(r.clip.id));
		if (first) select(first.clip.id);
	}
	/** @param {Row} row Passage affiché. @returns {boolean} Toutes les éditions ciblées sont terminées. */
	function isComplete(row: Row): boolean {
		return (
			scope.length > 0 &&
			scope.every((e) => {
				const t = row.clip.translations[e.name];
				return (
					(t?.isStatusComplete() || t?.status === 'ai translated') &&
					status(row.clip, e) !== 'to translate'
				);
			})
		);
	}
	return {
		editor,
		project,
		catalog,
		speech,
		statuses,
		pending,
		select,
		sync,
		filter,
		jump,
		review,
		isComplete,
		matches,
		status,
		get target() {
			return target;
		},
		get rows() {
			return rows;
		},
		get filtered() {
			return filtered;
		},
		get current() {
			return current;
		},
		get index() {
			return index;
		},
		get visible() {
			return visible;
		},
		get scope() {
			return scope;
		},
		get unfinished() {
			return unfinished;
		},
		get problems() {
			return problems;
		},
		get all() {
			return all;
		},
		get checking() {
			return checking;
		},
		get reviewing() {
			return reviewing;
		},
		get criterion() {
			return editor.rangeFilter;
		},
		get preset() {
			if (editor.rangeFilter) return editor.rangeFilter;
			if (reviewing) return 'review';
			if (!speech && statuses.every((s) => !!editor.filters[s] === aiStatuses.includes(s)))
				return 'ai';
			return statuses.every((s) => editor.filters[s]) ? '' : 'custom';
		},
		set preset(value: Criterion | 'ai' | 'review' | 'custom') {
			if (value === 'custom') return;
			editor.onlyShowOverlappingSubtitles = false;
			if (value === 'ai' || value === 'review')
				editor.checkOnlyFilters(value === 'ai' ? aiStatuses : pending);
			else {
				editor.checkOnlyFilters(presetStatuses(value));
				editor.rangeFilter = value;
			}
			sync();
		},
		get edition() {
			return scope.length === 1 && scope[0].name === editor.editionFilter
				? editor.editionFilter
				: '';
		},
		set edition(value: string) {
			editor.editionFilter = value;
			const kind = editor.rangeFilter;
			if (kind) {
				editor.checkOnlyFilters(presetStatuses(kind));
				editor.rangeFilter = kind;
				sync();
			}
		},
		get pinned() {
			return pinned;
		},
		set pinned(id: number | null) {
			pinned = id;
		}
	};
}
export type Navigation = ReturnType<typeof navigation>;

/**
 * Affiche le premier passage restant après application des lots de traduction.
 * @param {Project} project Projet traité.
 * @param {Edition} edition Édition découpée.
 * @param {Navigation} [nav] Navigation active si la modale vient de l’éditeur.
 * @returns {void}
 */
export function reviewAfterTrim(
	project: Project,
	edition: Edition,
	nav: Navigation = navigation(project)
): void {
	if (globalState.currentProject !== project || nav.project !== project) return;
	if (
		nav.edition &&
		nav.edition !== edition.name &&
		nav.visible.some((e) => e.name === edition.name) &&
		nav.rows.some(({ clip }) => nav.pending.includes(nav.status(clip, edition)))
	) {
		nav.edition = edition.name;
	}
	if (!nav.unfinished.size) {
		if (nav.reviewing) nav.filter();
		return;
	}
	nav.editor.searchQuery = '';
	nav.filter(nav.pending);
	const first = nav.unfinished.values().next().value;
	if (first !== undefined) nav.select(first);
}
