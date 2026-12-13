import type { Interval } from './tracks';

type ClipOwner = { clips: readonly { id: number }[] };

export type TrackRangeQuery<C extends Interval> = {
	startMs: number;
	endMs: number;
	isBackgroundImageClip: (clip: C | undefined) => boolean;
	useVisualTiming: boolean;
	getVisualStartTime: (clipIndex: number) => number;
	getVisualEndTime: (clipIndex: number) => number;
};

const clipIndexCache = new WeakMap<ClipOwner, Map<number, number>>();

/** Centralise les recherches sans mutation dans les collections de clips. */
export class TrackClipQueries {
	/**
	 * Retourne l'index d'un clip par identifiant avec un cache faible non sérialisé.
	 * @param {ClipOwner} owner Objet qui possède la collection de clips.
	 * @param {number} clipId Identifiant recherché.
	 * @returns {number} Index du clip, ou `-1`.
	 */
	static getClipIndexById(owner: ClipOwner, clipId: number): number {
		let cache = clipIndexCache.get(owner);
		if (!cache) {
			cache = new Map();
			clipIndexCache.set(owner, cache);
		}
		const cachedIndex = cache.get(clipId);
		if (cachedIndex !== undefined && owner.clips[cachedIndex]?.id === clipId) return cachedIndex;
		const index = owner.clips.findIndex((clip) => clip.id === clipId);
		if (index === -1) cache.delete(clipId);
		else cache.set(clipId, index);
		return index;
	}

	/**
	 * À une coupe commune, la partie droite prime sur une piste triée.
	 * @param {readonly Interval[]} clips Clips de la piste.
	 * @param {number} timeMs Temps courant en millisecondes.
	 * @param {boolean} includeEnd Inclut la fin pour les médias et calques de l'éditeur.
	 * @returns {number} Index du clip actif, ou `-1`.
	 */
	static findClipIndexAtTime(
		clips: readonly Interval[],
		timeMs: number,
		includeEnd = true
	): number {
		if (!this.areSortedByStartTime(clips)) {
			return clips.findIndex(
				(clip) =>
					timeMs >= clip.startTime &&
					(timeMs < clip.endTime || (includeEnd && timeMs === clip.endTime))
			);
		}
		let low = 0;
		let high = clips.length - 1;
		let candidate = -1;
		while (low <= high) {
			const middle = Math.floor((low + high) / 2);
			if (clips[middle].startTime <= timeMs) {
				candidate = middle;
				low = middle + 1;
			} else {
				high = middle - 1;
			}
		}
		// La fin d'un clip imbriqué peut précéder celle du clip qui le contient.
		while (
			candidate >= 0 &&
			(timeMs > clips[candidate].endTime || (!includeEnd && timeMs === clips[candidate].endTime))
		)
			candidate--;
		return candidate;
	}

	/**
	 * Retourne les clips qui chevauchent une plage de timeline.
	 * @param {readonly Interval[]} clips Clips de la piste.
	 * @param {TrackRangeQuery<C>} query Règles temporelles de la recherche.
	 * @returns {Array<{ clip: C; clipIndex: number }>} Clips visibles avec leur index.
	 */
	static getClipsInRange<C extends Interval>(
		clips: readonly C[],
		query: TrackRangeQuery<C>
	): Array<{ clip: C; clipIndex: number }> {
		if (!Number.isFinite(query.startMs) || !Number.isFinite(query.endMs)) {
			return clips.map((clip, clipIndex) => ({ clip, clipIndex }));
		}
		const visual = query.useVisualTiming && this.areSortedByStartTime(clips);
		const visible: Array<{ clip: C; clipIndex: number }> = [];
		// Des débuts triés ne garantissent pas des fins triées, notamment en cas de superposition.
		for (const [clipIndex, clip] of clips.entries()) {
			if (
				query.isBackgroundImageClip(clip) ||
				((visual ? query.getVisualEndTime(clipIndex) : clip.endTime) >= query.startMs &&
					(visual ? query.getVisualStartTime(clipIndex) : clip.startTime) <= query.endMs)
			)
				visible.push({ clip, clipIndex });
		}
		return visible;
	}

	/**
	 * Indique si les clips sont triés par temps de début croissant.
	 * @param {readonly Interval[]} clips Clips à vérifier.
	 * @returns {boolean} `true` lorsque la recherche binaire est sûre.
	 */
	private static areSortedByStartTime(clips: readonly Interval[]): boolean {
		return clips.every(
			(clip, index) => index === 0 || clip.startTime >= clips[index - 1].startTime
		);
	}
}
