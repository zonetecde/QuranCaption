import { invoke } from '@tauri-apps/api/core';
import { emit } from '@tauri-apps/api/event';
import { invokeSegmentation } from './operation';
import type { SegmentationInput, SegmentationSegment } from './types';
import type { TilawaWord } from './tilawa-alignment';
import manifest from './tilawa.json';

type Result = { segments: (SegmentationSegment & { time_from: number; words: TilawaWord[] })[] };
type Excerpt = { words: string[]; startMs: number; endMs: number };
let cached: Worker | undefined;
let idle: ReturnType<typeof setTimeout>;

/** @param {ArrayBuffer | number[]} bytes Réponse binaire ou tableau du canal IPC de secours.
 * @returns {ArrayBuffer} Données transférables au worker.
 */
function buffer(bytes: ArrayBuffer | number[]): ArrayBuffer {
	return Array.isArray(bytes) ? Uint8Array.from(bytes).buffer : bytes;
}

/** @param {SegmentationInput['plan']} plan Mix du projet.
 * @param {AbortSignal} [signal] Annulation du mixage et de l’inférence.
 * @param {Excerpt} [excerpt] Bornes et références pour le minutage ciblé.
 * @returns {Promise<Result | {words:TilawaWord[]}>} Segments complets ou mots relatifs à l’extrait.
 */
export async function runTilawa<T extends Excerpt | undefined = undefined>(
	plan: SegmentationInput['plan'],
	signal?: AbortSignal,
	excerpt?: T
): Promise<T extends Excerpt ? { words: TilawaWord[] } : Result> {
	const wav = await invokeSegmentation<ArrayBuffer | number[]>('tilawa_audio', signal, {
		plan,
		excerpt: excerpt && [excerpt.startMs, excerpt.endMs]
	}).then(buffer);
	// Retirer le worker de la réserve pendant la requête pour isoler les tâches concurrentes.
	clearTimeout(idle);
	const worker = cached;
	cached = undefined;
	const files = worker
		? []
		: await Promise.all(
				manifest.map(({ name }) =>
					invoke<ArrayBuffer | number[]>('tilawa_resource', { name }).then(buffer)
				)
			);
	signal?.throwIfAborted();
	const active =
		worker ?? new Worker(new URL('./tilawa.worker.ts', import.meta.url), { type: 'module' });
	let keep = false;
	let cleanup: (() => void) | undefined;
	try {
		return await new Promise((resolve, reject) => {
			/** @returns {void} Arrête le calcul dans le bloc finally. */
			function cancel() {
				reject(signal?.reason);
			}
			signal?.addEventListener('abort', cancel, { once: true });
			cleanup = () => signal?.removeEventListener('abort', cancel);
			active.onerror = (e) => reject(new Error(e.message));
			active.onmessage = ({ data }) => {
				if (data.progress != null) {
					void emit('segmentation-status', { step: 'matching', progress: data.progress });
				} else if (data.error) reject(new Error(data.error));
				else {
					keep = true;
					resolve(data.result);
				}
			};
			active.postMessage({ wav, files, words: excerpt?.words }, [wav, ...files]);
		});
	} finally {
		cleanup?.();
		active.onmessage = active.onerror = null;
		if (keep && !cached) {
			cached = active;
			idle = setTimeout(() => {
				active.terminate();
				cached = undefined;
			}, 60000);
		} else active.terminate();
	}
}
