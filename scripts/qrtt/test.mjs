import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const windows = process.platform === 'win32';
const exe = windows ? 'qrtt_vad.exe' : 'qrtt_vad';
const ort = windows ? 'onnxruntime.dll' : 'libonnxruntime.dylib';
const resources = JSON.parse(readFileSync('src-tauri/src/segmentation/qrtt.json'));
mkdirSync('results', { recursive: true });
process.chdir('engine');
for (const { name, url, sha256, size } of resources) {
    if (/dll$|exe$/.test(name)) continue;
    execFileSync('curl', ['-fsSL', '--retry', '3', url, '-o', name]);
    const file = readFileSync(name);
    assert.equal(file.length, size);
    assert.equal(createHash('sha256').update(file).digest('hex'), sha256);
}
chmodSync(exe, 0o755);
process.env.ORT_DYLIB_PATH = resolve(ort);
process.env.ONNX_NUM_THREADS = '1';
for (const [id, url, verse] of [
    ['f', 'https://server8.mp3quran.net/afs/001.mp3', '1:7'],
    ['b', 'https://server7.mp3quran.net/basit/112.mp3', '112:4']
]) {
    execFileSync('curl', ['-fsSL', '--retry', '3', url, '-o', 'input.mp3']);
    const args = ['--audio', resolve('input.mp3'), '--export-dir', resolve(id), '--data-dir', process.cwd(),
        '--model', 'vad.onnx', '--zip-model', 'zip.onnx', '--tokens', 'tokens.txt', '--progress'];
    const start = Date.now();
    if (windows) execFileSync(resolve(exe), args);
    else execFileSync('/usr/bin/time', ['-l', resolve(exe), ...args], { stdio: 'inherit' });
    console.log(id, Date.now() - start, 'ms', createHash('sha256').update(readFileSync('input.mp3')).digest('hex'));
    const { segments } = JSON.parse(readFileSync(id + '/qurancaption_segments.json'));
    const words = segments.flatMap(s => s.words.map(w => [w.location, w.start, w.end]));
    assert(words.some(([ref]) => ref.startsWith(verse + ':')));
    assert(words.every(([, start, end]) => Number.isFinite(start) && end >= start));
    writeFileSync('../results/' + id + '.json', JSON.stringify({ words, bounds: segments.map(s => [s.time_from, s.time_to]) }));
}
