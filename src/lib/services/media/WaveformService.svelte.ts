import { invoke } from '@tauri-apps/api/core';

let _refreshVersion = $state(0);
const peaksCache: Map<string, number[]> = new Map();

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
		// On dépend du refreshVersion pour forcer le recalcul si besoin
		const _ = _refreshVersion;
		// Vérifie si les peaks sont déjà en cache
		if (peaksCache.has(filePath)) {
			return peaksCache.get(filePath)!;
		}

		// Sinon, appelle le backend
		const peaks = await invoke<number[]>('get_audio_waveform', {
			filePath: filePath
		});

		// Met en cache pour la prochaine fois
		if (cache) peaksCache.set(filePath, peaks);

		return peaks;
	}

	/**
	 * Vide le cache pour un fichier spécifique
	 */
	static clearCache(filePath: string) {
		peaksCache.delete(filePath);
		_refreshVersion++;
	}

	/**
	 * Vide tout le cache
	 */
	static clearAllCache() {
		peaksCache.clear();
		_refreshVersion++;
	}
}
