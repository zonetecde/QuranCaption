import { invoke } from '@tauri-apps/api/core';

/**
 * Réserve l'arrêt avant de transmettre le montage et attend le nettoyage natif.
 * @param {string} command Commande de segmentation.
 * @param {AbortSignal} [signal] Annulation propre à cet appel.
 * @param {Record<string, unknown>} [args] Paramètres natifs.
 * @returns {Promise<T>} Réponse de la commande encore active.
 */
export async function invokeSegmentation<T>(
	command: string,
	signal?: AbortSignal,
	args?: Record<string, unknown>
): Promise<T> {
	if (!signal) return args ? invoke<T>(command, args) : invoke<T>(command);
	signal.throwIfAborted();
	const operationId = await invoke<number>('begin_segmentation_operation');
	let cleanup: Promise<void> | undefined;
	/** Libère la réservation une seule fois, même en cas d'échec IPC.
	 * @returns {void} L'attente se fait dans le bloc finally.
	 */
	function release() {
		cleanup ??= invoke<void>('cancel_segmentation_operation', { operationId }).catch((error) =>
			console.warn('Segmentation cleanup', error)
		);
	}
	signal.addEventListener('abort', release, { once: true });
	try {
		signal.throwIfAborted();
		const result = await invoke<T>(command, { ...args, operationId });
		signal.throwIfAborted();
		return result;
	} finally {
		signal.removeEventListener('abort', release);
		release();
		await cleanup;
	}
}
