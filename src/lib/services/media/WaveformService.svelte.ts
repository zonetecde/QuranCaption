import { invoke } from '@tauri-apps/api/core';

let _refreshVersion = $state(0);
const peaksCache: Map<string, number[]> = new Map();
const pending = new Map<string, { peaks: Promise<number[]>; cache: boolean }>();

export class WaveformService {
	/** Réutilise les pics de la timeline sans relancer le décodage.
	 * @param {string} path Chemin du média.
	 * @returns {number[] | undefined} Pics déjà disponibles. */
	static cachedPeaks(path: string) {
		return peaksCache.get(path);
	}

	static get refreshVersion() {
		return _refreshVersion;
	}

	/**
	 * Récupère les pics d'un fichier audio, soit depuis le cache, soit depuis le backend.
	 * @param {string} filePath Chemin du média.
	 * @param {boolean} [cache] Conserver les pics en mémoire après lecture.
	 * @returns {Promise<number[]>} Pics de la piste.
	 */
	static async getPeaks(filePath: string, cache = true): Promise<number[]> {
		void _refreshVersion;
		const cached = peaksCache.get(filePath);
		if (cached) return cached;

		const active = pending.get(filePath);
		if (active) {
			active.cache ||= cache;
			return active.peaks;
		}

		const request = { peaks: invoke<number[]>('get_audio_waveform', { filePath }), cache };
		pending.set(filePath, request);
		try {
			const peaks = await request.peaks;
			// Le fichier a pu être remplacé pendant l'extraction.
			if (request.cache && pending.get(filePath) === request) peaksCache.set(filePath, peaks);
			return peaks;
		} finally {
			if (pending.get(filePath) === request) pending.delete(filePath);
		}
	}

	/**
	 * Vide le cache pour un fichier spécifique
	 */
	static clearCache(filePath: string) {
		pending.delete(filePath);
		peaksCache.delete(filePath);
		_refreshVersion++;
	}

	/**
	 * Vide tout le cache
	 */
	static clearAllCache() {
		pending.clear();
		peaksCache.clear();
		_refreshVersion++;
	}
}
