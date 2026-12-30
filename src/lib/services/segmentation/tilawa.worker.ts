import * as ort from 'onnxruntime-web/wasm';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import {
	createEngine,
	createV6Verifier,
	loadReferenceIndex,
	MODEL_REGISTRY,
	ortBackend,
	type OrtModule
} from '@tilawa/core';
import { tilawaIndex, alignTilawa, tilawaSegments, type Anchor } from './tilawa-alignment';

const {
	tiers: [tier],
	verifier,
	gate
} = MODEL_REGISTRY;
let loaded: Awaited<ReturnType<typeof load>> | undefined;

/** @param {ArrayBuffer[]} files Modèles et référence validés par le téléchargement natif.
 * @returns {Promise<object>} Moteur réutilisé entre deux extraits rapprochés.
 */
async function load([stream, check, json]: ArrayBuffer[]) {
	ort.env.wasm.numThreads = 1;
	ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.href).href };
	const runtime = ort as unknown as OrtModule;
	const reference = loadReferenceIndex(JSON.parse(new TextDecoder().decode(json)));
	const backend = await ortBackend(runtime, new Uint8Array(stream), 'wasm');
	const verifierBackend = await ortBackend(runtime, new Uint8Array(check), 'wasm');
	const engine = createEngine({
		reference,
		recordEvidence: true,
		requireVerifier: true,
		model: {
			...tier,
			backend,
			verifier: createV6Verifier(verifier.manifest, verifierBackend),
			gate,
			shift10ms: tier.manifest.shift10ms
		}
	});
	return { engine, index: tilawaIndex(reference) };
}

/** @param {ArrayBuffer} wav Fichier mono PCM 16 bits produit par le mixeur natif.
 * @returns {Int16Array} Échantillons 16 kHz après les blocs de métadonnées WAV.
 */
function samples(wav: ArrayBuffer): Int16Array {
	const view = new DataView(wav);
	for (let i = 12; i + 8 <= wav.byteLength; ) {
		const size = view.getUint32(i + 4, true);
		if (view.getUint32(i) === 0x64617461) return new Int16Array(wav, i + 8, size / 2);
		i += 8 + size + (size % 2);
	}
	throw new Error('Tilawa WAV');
}

/** @param {MessageEvent} event Mix de la timeline ou extrait et mots attendus.
 * @returns {Promise<void>} Résultat transmis sans envoyer de données au réseau.
 */
self.onmessage = async ({
	data
}: MessageEvent<{ wav: ArrayBuffer; files: ArrayBuffer[]; words?: string[] }>) => {
	try {
		loaded ??= await load(data.files);
		const session = loaded.engine.startFreeRecitation();
		try {
			const pcm = samples(data.wav);
			const anchors: Anchor[] = [];
			session.subscribe((e) => {
				if (!data.words && e.type === 'position' && e.state === 'locked' && e.observed[0])
					anchors.push({ candidate: e.observed[0], time: e.timeMs / 1000 });
			});
			for (let i = 0; i < pcm.length; i += 16000) {
				await session.pushAudio(
					Float32Array.from(pcm.subarray(i, i + 16000), (x) => x / 32768),
					16000
				);
				if (!data.words) self.postMessage({ progress: (100 * i) / pcm.length });
			}
			await session.end();
			const words = alignTilawa(
				loaded.index,
				session.evidence(),
				anchors,
				pcm.length / 16000,
				(tier.manifest.shift10ms ?? 0) / 100,
				data.words
			);
			self.postMessage({ result: data.words ? { words } : { segments: tilawaSegments(words) } });
		} finally {
			session.dispose();
		}
	} catch (error) {
		self.postMessage({ error: String(error) });
	}
};
