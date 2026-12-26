import type { Project } from '$lib/classes/project/Project';
import {
	ClipWithTranslation,
	SubtitleClip,
	PredefinedSubtitleClip,
	type Clip
} from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import {
	SpeechTranslation,
	Translation,
	EMPTY_INLINE_STYLE_FLAGS,
	getInlineStyleFlagsForWordIndex,
	normalizeTranslationInlineStyleRuns,
	toggleInlineStyleFlags,
	tokenizeTranslationText,
	type TranslationInlineStyleFlags as Flags,
	type TranslationInlineStyleRun as Run
} from '$lib/classes/translations/Translation.svelte';
import {
	getTranscriptReferenceRenderParts,
	translatedParts
} from '$lib/render/transcriptReferences';
import { layerFlags } from '$lib/services/styles/OverlayLayerService';
import { getProjectSession } from '../session/projectSession';

type WordState = {
	active: boolean;
	multiple: boolean;
	toolsBottom: boolean;
	tool: 'select' | 'brush' | 'eraser';
	selected: string[];
	brushMode: 'toggle' | 'replace';
	brush: Flags;
};
const editors = new WeakMap<Project, WordState>();

/** @param {Project} project Document ouvert. @returns {WordState} Sélection indépendante de la tête de lecture. */
export function wordEditor(project: Project): WordState {
	let state = editors.get(project);
	if (!state) {
		const editor = $state<WordState>({
			active: false,
			multiple: false,
			toolsBottom: false,
			tool: 'brush',
			selected: [],
			brushMode: 'replace',
			brush: { ...EMPTY_INLINE_STYLE_FLAGS, color: '#ff5252' }
		});
		editors.set(project, editor);
		state = editor;
	}
	return state;
}

/** @param {Project} project Projet actif. @param {string} layer Source ou traduction. @returns {boolean} Verrou effectif de la piste ou du calque. */
export function wordsLocked(project: Project, layer: string): boolean {
	const { timeline } = project.content;
	return !!(
		timeline.getSubtitleTrack().locked ||
		timeline.translations[layer]?.locked ||
		layerFlags(project.content, layer).locked
	);
}

/** @param {Project} project Projet. @param {Clip} clip Occurrence. @param {string} layer Langue.
 * @returns {Array} Portions avec index locaux identiques aux fragments natifs. */
export function wordParts(project: Project, clip: Clip, layer: string) {
	const source = layer === 'arabic';
	if (clip instanceof SpeechClip) {
		const tr = clip.translations[layer];
		if (!source && !tr) return [];
		const parts = source
			? getTranscriptReferenceRenderParts(clip.parts, 'Uthmani', 'Hafs', false)
			: translatedParts(project.content.projectTranslation, clip, layer, tr);
		return parts.map((p, i) => ({
			id: p.id,
			words:
				p.words ??
				tokenizeTranslationText(p.text)
					.filter((t) => t.isWord)
					.map((t) => t.text),
			runs: p.inlineStyleRuns ?? [],
			/** @param {Run[]} runs Plages normalisées. @returns {void} */
			write: (runs: Run[]) => {
				(source ? clip.parts[i] : tr.parts[p.id]).inlineStyleRuns = runs;
			}
		}));
	}
	if (clip instanceof SubtitleClip || clip instanceof PredefinedSubtitleClip) {
		if (source)
			return [
				{
					id: '',
					words:
						clip instanceof PredefinedSubtitleClip && !/\s/.test(clip.getText())
							? [clip.text]
							: clip.text.split(/\s+/).filter(Boolean),
					runs: clip.arabicInlineStyleRuns,
					/** @param {Run[]} runs Plages normalisées. @returns {void} */
					write: (runs: Run[]) => {
						clip.arabicInlineStyleRuns = runs;
					}
				}
			];
		const tr = clip.translations[layer];
		if (tr instanceof Translation)
			return [
				{
					id: '',
					words: tokenizeTranslationText(tr.text)
						.filter((t) => t.isWord)
						.map((t) => t.text),
					runs: tr.inlineStyleRuns ?? [],
					/** @param {Run[]} runs Plages normalisées. @returns {void} */
					write: (runs: Run[]) => {
						tr.inlineStyleRuns = runs;
					}
				}
			];
	}
	return [];
}

/**
 * @param {Project} project Projet ouvert. @param {Clip} clip Occurrence.
 * @param {string} layer Calque. @param {string} part Portion du texte.
 * @param {boolean} verse Numéro indépendant des indices des mots.
 * @returns {object | undefined} Plage modifiable et nombre d’unités.
 */
function wordTarget(project: Project, clip: Clip, layer: string, part: string, verse: boolean) {
	if (verse && clip instanceof ClipWithTranslation) {
		const run = clip.verseNumberStyles[layer]?.[part];
		return {
			count: 1,
			runs: run ? [run] : [],
			/** @param {Run[]} runs Style du numéro. @returns {void} */
			write: (runs: Run[]) => {
				if (runs.length) {
					clip.verseNumberStyles[layer] ??= {};
					clip.verseNumberStyles[layer][part] = runs[0];
				} else if (clip.verseNumberStyles[layer]) delete clip.verseNumberStyles[layer][part];
			}
		};
	}
	const target = wordParts(project, clip, layer).find((p) => p.id === part);
	return target && { ...target, count: target.words.length };
}

/** @param {Project} project Document. @param {string} key Identifiant natif. @returns {Flags|undefined} Style courant après les éventuelles annulations. */
export function readWord(project: Project, key: string): Flags | undefined {
	const [id, layer, part, index, verse] = JSON.parse(key);
	const clip = project.content.timeline.getSubtitleTrack().getClipById(id);
	const target = clip && wordTarget(project, clip, layer, part, verse);
	if (target && index >= 0 && index < target.count)
		return getInlineStyleFlagsForWordIndex(target.runs, index);
}

/** @param {Project} project Document. @param {string[]} keys Mots parcourus.
 * @param {Partial<Flags>} patch Propriétés modifiées. @param {'merge'|'toggle'|'replace'} mode Modification directe, bascule ou remplacement.
 * @returns {void} Une seule entrée d’historique pour tous les mots du geste. */
export function paintWords(
	project: Project,
	keys: string[],
	patch: Partial<Flags>,
	mode: 'merge' | WordState['brushMode'] = 'merge'
): void {
	const groups = new Map<string, Set<number>>();
	for (const key of keys) {
		const [id, layer, part, index, verse] = JSON.parse(key);
		const group = JSON.stringify([id, layer, part, verse]);
		if (!groups.has(group)) groups.set(group, new Set());
		groups.get(group)!.add(index);
	}
	getProjectSession(project).history.track('style words', () => {
		for (const [key, indices] of groups) {
			const [id, layer, part, verse] = JSON.parse(key);
			const clip = project.content.timeline.getSubtitleTrack().getClipById(id);
			if (!clip || wordsLocked(project, layer)) continue;
			const target = wordTarget(project, clip, layer, part, verse);
			if (!target) continue;
			const runs = Array.from({ length: target.count }, (_, i) => {
				let flags = getInlineStyleFlagsForWordIndex(target.runs, i);
				if (indices.has(i)) {
					flags =
						mode === 'merge'
							? { ...flags, ...patch, appearance: { ...flags.appearance, ...patch.appearance } }
							: toggleInlineStyleFlags(
									mode === 'replace' ? EMPTY_INLINE_STYLE_FLAGS : flags,
									patch
								);
					if (flags.appearance) {
						flags.appearance = Object.fromEntries(
							Object.entries(flags.appearance).filter(([, v]) => v !== undefined)
						);
						if (!Object.keys(flags.appearance).length) delete flags.appearance;
					}
				}
				return { ...flags, startWordIndex: i, endWordIndex: i };
			});
			target.write(normalizeTranslationInlineStyleRuns(runs, target.count));
		}
	});
}

/** @param {Project} project Document. @param {string[]} keys Mots touchés.
 * @param {boolean} additive Modificateur de sélection. @returns {void} Applique le geste commun aux deux vues. */
export function wordGesture(project: Project, keys: string[], additive = false): void {
	const state = wordEditor(project);
	if (state.tool === 'select') {
		const deselect = keys.length === 1 && state.selected.includes(keys[0]);
		const selected = new Set(additive || deselect ? state.selected : []);
		for (const key of keys)
			if (selected.has(key)) selected.delete(key);
			else selected.add(key);
		state.selected = [...selected];
	} else if (state.tool === 'brush') paintWords(project, keys, state.brush, state.brushMode);
	else paintWords(project, keys, {}, 'replace');
}

/** @param {Project} project Document courant. @returns {void} Efface les styles manuels en préservant les pistes verrouillées et les correspondances. */
export function resetWords(project: Project): void {
	const track = project.content.timeline.getSubtitleTrack();
	if (track.locked) return;
	const sourceLocked = wordsLocked(project, 'arabic');
	getProjectSession(project).history.track('reset word styles', () => {
		for (const clip of track.clips) {
			if (!(clip instanceof ClipWithTranslation)) continue;
			for (const layer of Object.keys(clip.verseNumberStyles))
				if (!wordsLocked(project, layer)) delete clip.verseNumberStyles[layer];
			for (const [id, tr] of Object.entries(clip.translations)) {
				if (
					!wordsLocked(project, id) &&
					(tr instanceof SpeechTranslation || tr instanceof Translation)
				)
					tr.clearInlineStyles();
			}
			if (sourceLocked) continue;
			if (clip instanceof SpeechClip) {
				for (const part of clip.parts)
					if (part.inlineStyleRuns?.length) delete part.inlineStyleRuns;
			} else if (clip.arabicInlineStyleRuns?.length) clip.clearArabicInlineStyles();
		}
	});
}
