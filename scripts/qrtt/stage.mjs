// Prépare uniquement les fichiers téléchargeables. Les .so restent dans le module Play.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , artifacts, data, destination] = process.argv;
mkdirSync(destination, { recursive: false });
const manifest = {};

/**
 * Enregistre une ressource immuable avec son empreinte dans le manifeste embarqué.
 * @param {string} platform Plateforme cible ou données communes.
 * @param {string} name Nom local attendu par le moteur.
 * @returns {void}
 */
function stage(platform, name) {
    const dir = platform === 'shared' ? data : join(artifacts, 'qrtt-' + platform, 'package');
    const bytes = readFileSync(join(dir, name));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const asset = 'qrtt-' + sha256.slice(0, 16) + '-' + name;
    writeFileSync(join(destination, asset), bytes, { flag: 'wx' });
    (manifest[platform] ??= []).push({ name, asset, size: bytes.length, sha256 });
}

for (const name of ['QRTT-NOTICES.txt', 'tokens.txt', 'ordered_quran_phonemes.json', 'ref_norm_ph.txt',
    'ph_index.npy', 'vad.onnx', 'zip.onnx']) stage('shared', name);
for (const platform of ['win-x64', 'osx-x64', 'osx-arm64']) {
    stage(platform, platform === 'win-x64' ? 'qrtt_vad.exe' : 'qrtt_vad');
    stage(platform, platform === 'win-x64' ? 'onnxruntime.dll' : 'libonnxruntime.dylib');
}
writeFileSync('src-tauri/src/segmentation/qrtt.json', JSON.stringify(manifest, null, 2) + '\n');
