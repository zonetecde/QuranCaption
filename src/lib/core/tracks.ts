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

/**
 * Le moteur actuel ne lit que la première piste de chaque type.
 * @param {readonly object[]} tracks Pistes ordonnées.
 * @returns {void} Lève une erreur avant tout rendu incomplet.
 */
export function assertRenderableTracks(
	tracks: readonly { type: string; clips: readonly unknown[] }[]
): void {
	const seen = new Set<string>();
	for (const { type, clips } of tracks) {
		if (seen.has(type) && clips.length)
			throw new RangeError(`Unsupported additional track: ${type}`);
		seen.add(type);
	}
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
			if (recitation) throw new TypeError('Duplicate recitation track');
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
	return at - clip.startTime >= minimum && clip.endTime - at >= minimum;
}

/**
 * Insère la moitié droite après la source sans perdre son identité ni ses références.
 * @param {T[]} clips Piste à modifier.
 * @param {number} index Position de la source.
 * @param {T} right Partie droite déjà préparée avec son propre identifiant.
 * @returns {void} Coupe appliquée dans la transaction appelante.
 */
export function splitClip<T extends Interval & { id: number; duration: number }>(
	clips: T[],
	index: number,
	right: T
): void {
	const left = clips[index];
	if (
		!left ||
		left.id === right.id ||
		!canSplit(left, right.startTime) ||
		right.endTime !== left.endTime
	)
		throw new RangeError('Invalid split');
	left.endTime = right.startTime;
	left.duration = left.endTime - left.startTime;
	clips.splice(index + 1, 0, right);
}
