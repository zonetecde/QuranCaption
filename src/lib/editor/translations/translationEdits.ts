import { editionLabel } from '$lib/i18n/languageOptions';
import { lockedTranslation } from '$lib/core/tracks';
import type { Edition } from '$lib/classes/translations/Edition';
import {
	VerseTranslation,
	getTranslationTrimUnitCount
} from '$lib/classes/translations/Translation.svelte';
import { SubtitleClip, type ClipWithTranslation } from '$lib/classes/timeline/clips/Clip.svelte';
import type { Project } from '$lib/classes/project/Project';
import type { Synchronous } from '$lib/core/History';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { getProjectSession } from '../session/projectSession';

/**
 * Retourne les clips Quran d'un projet explicite.
 * @param {Project} project Projet à inspecter.
 * @returns {SubtitleClip[]} Clips Quran dans l'ordre de la piste.
 */
export function getProjectSubtitleClips(project: Project): SubtitleClip[] {
	if (project.kind !== 'recitation') return [];
	return project.content.timeline
		.getRecitationTrack()
		.clips.filter((clip): clip is SubtitleClip => clip instanceof SubtitleClip);
}

/**
 * @param {Project} project Document propriétaire.
 * @param {readonly string[]} [editions] Pistes visées, y compris lors d'une opération groupée.
 * @returns {string} Consigne localisée ou chaîne vide si la modification est possible.
 */
export function translationLock(project: Project, editions?: readonly string[]): string {
	const { timeline, projectTranslation } = project.content;
	const source = timeline.getSubtitleTrack();
	const id = source.locked ? undefined : lockedTranslation(timeline.translations, editions);
	if (!source.locked && !id) return '';
	const labels = get(LL).editor;
	const edition = id
		? projectTranslation.addedTranslationEditions.find((e) => e.name === id)
		: undefined;
	const name = id
		? timeline.translations[id]?.name ||
			editionLabel(edition?.language, edition?.author || edition?.title) ||
			labels.translations()
		: source.name ||
			(project.kind === 'speech' ? labels.touchTimeline.source() : labels.touchTimeline.quran());
	return labels.touchTimeline.unlock() + ' · ' + name;
}

/**
 * @param {Project} project Document propriétaire.
 * @param {readonly string[]} [editions] Pistes modifiées.
 * @returns {void} Refuse une opération avant le chargement ou l'écriture.
 */
export function assertTranslationsUnlocked(project: Project, editions?: readonly string[]): void {
	const message = translationLock(project, editions);
	if (message) throw new Error(message);
}

/**
 * Écarte tout le lot si une cible appartient à une autre copie ou a quitté la piste.
 * @param {Project} project Projet qui a fourni les candidats.
 * @param {string} label Libellé de la commande.
 * @param {readonly string[]} editions Éditions qui reçoivent le résultat.
 * @param {SubtitleClip[]} targets Segments concernés par le résultat.
 * @param {() => T} apply Application synchrone après validation du résultat.
 * @returns {T} Bilan de la commande.
 */
export function editTranslations<T>(
	project: Project,
	label: string,
	editions: readonly string[],
	targets: SubtitleClip[],
	apply: Synchronous<T>
): T {
	const { history } = getProjectSession(project);
	const clips = new Set(getProjectSubtitleClips(project));
	if (targets.some((clip) => !clips.has(clip))) throw new Error('Stale subtitle selection');
	assertTranslationsUnlocked(project, editions);
	return history.track<T>(label, apply);
}

/**
 * Valide la traduction et propage sa limite dans la même transaction, même hors écran.
 * @param {Project} project Projet propriétaire.
 * @param {ClipWithTranslation} clip Passage validé.
 * @param {Edition} edition Édition modifiée.
 * @returns {void}
 */
export function reviewTranslation(
	project: Project,
	clip: ClipWithTranslation,
	edition: Edition
): void {
	const { timeline, projectTranslation } = project.content;
	if (timeline.getSubtitleTrack().locked || timeline.translations[edition.name]?.locked) return;
	const current = clip.translations[edition.name];
	current.updateStatus('reviewed', edition, project);
	// Les traductions SRT sont propres aux plages de temps qui ont été importées.
	if (edition.source === 'srt-import') return;
	if (!(clip instanceof SubtitleClip) || !(current instanceof VerseTranslation)) return;
	const clips = timeline.getRecitationTrack().clips;
	const index = clips.indexOf(clip);
	if (index < 0) return;
	let previous = clip;
	let from = current;
	for (let i = index + 1; i < clips.length; i++) {
		const next = clips[i];
		if (!(next instanceof SubtitleClip)) break;
		if (next.getVerseKey() !== clip.getVerseKey()) break;
		const target = next.translations[edition.name];
		if (
			!(target instanceof VerseTranslation) ||
			(target.isStatusComplete() && target.status !== 'automatically trimmed')
		)
			break;
		if (
			next.startWordIndex === previous.startWordIndex &&
			next.endWordIndex === previous.endWordIndex
		) {
			target.copySelectionFrom(from);
			target.updateStatus('reviewed', edition, project);
			previous = next;
			from = target;
			continue;
		}
		if (from.isBruteForce || previous.endWordIndex + 1 !== next.startWordIndex) break;
		const source = projectTranslation.versesTranslations[edition.name]?.[clip.getVerseKey()];
		if (!source) break;
		const last = getTranslationTrimUnitCount(source) - 1;
		// Une plage intégrale ne donne aucune frontière de découpage.
		const start =
			from.startWordIndex === 0 && from.endWordIndex === last ? 0 : from.endWordIndex + 1;
		if (start > last) break;
		const end = target.endWordIndex < start ? last : Math.min(last, target.endWordIndex);
		target.selectRange(source, start, end);
		target.manuallyEdited = false;
		target.updateStatus(
			next.isLastWordsOfVerse ? 'automatically trimmed' : 'to review',
			edition,
			project
		);
		break;
	}
}
