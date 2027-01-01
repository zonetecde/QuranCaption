import { durationBetweenMs, timelineMs } from './time';

export type Interval = { startTime: number; endTime: number };
export type TrackType = 'Video' | 'Audio' | 'Subtitle' | 'CustomClip';
export type Track<C = unknown> = { id: number; type: TrackType; clips: C[] };
export type TranslationSource<T> = Interval & { id: number; translations?: Record<string, T> };

/**
 * Vue liée aux segments de la piste source, sans deuxième copie des textes ni des temps.
 * @param {TranslationSource<T>[]} clips Segments dans l'ordre de montage.
 * @param {string[]} editions Identifiants dans l'ordre d'affichage.
 * @returns {Array} Pistes et références vers les segments traduits.
 */
export function translationTracks<T>(clips: TranslationSource<T>[], editions: string[]) {
	return editions.map((edition) => ({
		id: `translation:${edition}`,
		edition,
		clips: clips.flatMap((source) => {
			const translation = source.translations?.[edition];
			return translation ? [{ source, translation }] : [];
		})
	}));
}

/** @param {Record<string, { locked?: boolean }>} flags Verrous explicites des éditions.
 * @param {readonly string[]} [editions] Éditions ciblées, toutes pour une modification de la source.
 * @returns {string | undefined} Première édition verrouillée. */
export function lockedTranslation(
	flags: Record<string, { locked?: boolean }>,
	editions: readonly string[] = Object.keys(flags)
): string | undefined {
	return editions.find((id) => flags[id]?.locked);
}

type SelectableTrack = Exclude<TrackType, 'Subtitle'>;

/**
 * @param {readonly T[]} tracks Pistes du montage.
 * @returns {T} Source des segments et de leurs traductions.
 */
export function subtitleTrack<T extends { type: string }>(tracks: readonly T[]): T {
	const sources = tracks.filter((track) => track.type === 'Subtitle');
	if (sources.length !== 1) throw new RangeError('Expected one subtitle track');
	return sources[0];
}

/**
 * Une édition ne doit jamais changer de cible à la suite d'un réordonnancement.
 * @param {readonly T[]} tracks Pistes du montage.
 * @param {SelectableTrack} type Type de piste recherché.
 * @param {number} [id] Identifiant obligatoire si plusieurs pistes correspondent.
 * @returns {T} Piste à éditer.
 */
export function selectTrack<T extends { type: string; id: number }>(
	tracks: readonly T[],
	type: SelectableTrack,
	id?: number
): T {
	const matches = tracks.filter((t) => t.type === type && (id === undefined || t.id === id));
	if (!matches.length) throw new RangeError(`Track not found: ${type}`);
	if (matches.length > 1) throw new RangeError(`Ambiguous track: ${type}`);
	return matches[0];
}

/**
 * Vérifie les identifiants de piste et l'unicité de la récitation.
 * @param {readonly Track[]} tracks Pistes dans l'ordre d'affichage.
 * @returns {void} Lève une erreur si le montage est ambigu.
 */
export function validateTracks(
	tracks: readonly { id: number; type: string; clips: readonly unknown[] }[]
): void {
	const ids = new Set<number>();
	let recitation = false;
	for (const track of tracks) {
		if (
			!Number.isSafeInteger(track.id) ||
			ids.has(track.id) ||
			!Array.isArray(track.clips) ||
			!['Video', 'Audio', 'Subtitle', 'CustomClip'].includes(track.type)
		)
			throw new TypeError('Invalid track');
		if (track.type === 'Subtitle') {
			if (recitation) throw new TypeError('Duplicate subtitle track');
			recitation = true;
		}
		ids.add(track.id);
	}
}

/**
 * Vérifie une coupe en millisecondes avant de modifier le clip ou son groupe.
 * @param {Interval} clip Intervalle source.
 * @param {number} at Instant de coupe.
 * @param {number} minimum Durée minimale de chaque moitié.
 * @returns {boolean} Deux intervalles de durée suffisante peuvent être créés.
 */
export function canSplit(clip: Interval, at: number, minimum = 100): boolean {
	return (
		at >= clip.startTime &&
		at <= clip.endTime &&
		durationBetweenMs(clip.startTime, at) >= minimum &&
		durationBetweenMs(at, clip.endTime) >= minimum
	);
}

/**
 * Insère la moitié droite après la source sans perdre son identité ni ses références.
 * @param {T[]} clips Piste à modifier.
 * @param {number} index Position de la source.
 * @param {T} right Partie droite déjà préparée avec son propre identifiant.
 * @param {number} [leftEnd] Fin de la partie gauche avant une éventuelle pause.
 * @returns {void} Coupe appliquée dans la transaction appelante.
 */
export function splitClip<T extends Interval & { id: number; duration: number }>(
	clips: T[],
	index: number,
	right: T,
	leftEnd = right.startTime
): void {
	const left = clips[index];
	if (
		!left ||
		left.id === right.id ||
		leftEnd > right.startTime ||
		!canSplit(left, leftEnd) ||
		!canSplit(left, right.startTime) ||
		// Un ancien fichier peut contenir plus de décimales que la copie créée par l'éditeur.
		timelineMs(right.endTime) !== timelineMs(left.endTime)
	)
		throw new RangeError('Invalid split');
	left.endTime = leftEnd;
	left.duration = durationBetweenMs(left.startTime, left.endTime);
	clips.splice(index + 1, 0, right);
}

/**
 * Teste le recouvrement de deux intervalles semi-ouverts.
 * @param {Interval} left Premier intervalle.
 * @param {Interval} right Second intervalle.
 * @returns {boolean} Partage d'au moins une portion temporelle.
 */
export function overlaps(left: Interval, right: Interval): boolean {
	return left.startTime < right.endTime && right.startTime < left.endTime;
}
