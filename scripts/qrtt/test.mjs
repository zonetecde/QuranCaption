import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const windows = process.platform === 'win32';
const exe = windows ? 'qrtt_vad.exe' : 'qrtt_vad';
const launcher = resolve('engine', windows ? 'launch.exe' : 'launch');
const resources = JSON.parse(readFileSync('src-tauri/src/segmentation/qrtt.json'));
mkdirSync('results', { recursive: true });
process.chdir('engine');
const platform = windows ? 'win-x64' : 'osx-' + process.arch;
const published = process.argv.includes('--published');
for (const { name, asset, sha256, size } of published ? resources[platform] : resources.shared) {
	const url =
		'https://github.com/zonetecde/QuranCaption/releases/download/quran-resources/' + asset;
	execFileSync('curl', ['-fsSL', '--retry', '3', url, '-o', name]);
	const file = readFileSync(name);
	assert.equal(file.length, size);
	assert.equal(createHash('sha256').update(file).digest('hex'), sha256);
}
if (process.argv.includes('--data-only')) process.exit(0);
chmodSync(exe, 0o700);
if (published && !windows) {
	for (const file of [exe, 'libonnxruntime.dylib'])
		execFileSync('codesign', ['--verify', '--strict', file]);
}
for (const [id, url, verse] of [
	['f', 'https://server8.mp3quran.net/afs/001.mp3', '1:7'],
	['b', 'https://server7.mp3quran.net/basit/112.mp3', '112:4'],
	['067', 'https://server8.mp3quran.net/afs/067.mp3', '67:30']
]) {
	if (published && id !== 'f') continue;
	execFileSync('curl', ['-fsSL', '--retry', '3', url, '-o', 'input.mp3']);
	const dir = published ? 'installed' : id;
	const args = [dir];
	const start = Date.now();
	if (windows) execFileSync(launcher, args);
	else execFileSync('/usr/bin/time', ['-l', launcher, ...args], { stdio: 'inherit' });
	console.log(
		id,
		Date.now() - start,
		'ms',
		createHash('sha256').update(readFileSync('input.mp3')).digest('hex')
	);
	if (!published && id === 'f') testWordAlignment(dir);
	if (!published) {
		const next = resolve(windows ? 'qrtt_letters.exe' : 'qrtt_letters');
		execFileSync(next, [
			'--audio', 'input.mp3', '--export-dir', dir + '-letters', '--data-dir', '.',
			'--model', 'vad.onnx', '--zip-model', 'zip.onnx', '--tokens', 'tokens.txt', '--threads', '1'
		], { env: { ...process.env, ORT_DYLIB_PATH: resolve(windows ? 'onnxruntime.dll' : 'libonnxruntime.dylib') } });
		const data = JSON.parse(readFileSync(dir + '-letters/qurancaption_segments.json'));
		const timed = data.segments.flatMap((s) => s.words);
		assert(timed.some((w) => w.location.startsWith(verse + ':') && w.letters?.length));
		assert(timed.every((w) => w.start >= 0 && w.end >= w.start &&
			w.letters.every(([i, a, b]) => i >= 0 && i < [...w.word].length && a <= b)));
	}
	const { segments } = JSON.parse(readFileSync(dir + '/qurancaption_segments.json'));
	const words = segments.flatMap((s) => s.words.map((w) => [w.location, w.start, w.end]));
	assert(words.some(([ref]) => ref.startsWith(verse + ':')));
	assert(words.every(([, start, end]) => Number.isFinite(start) && end >= start));
	writeFileSync(
		'../results/' + dir + '.json',
		JSON.stringify({ words, bounds: segments.map((s) => [s.time_from, s.time_to]) })
	);
}

/**
 * Vérifie sur une récitation réelle une phrase, une sélection partielle et le rejet d'un autre verset.
 * @param {string} directory Dossier des résultats de la segmentation complète.
 * @returns {void}
 */
function testWordAlignment(directory) {
	const { segments } = JSON.parse(readFileSync(directory + '/qurancaption_segments.json'));
	const verse = segments.find((segment) => segment.ref_from === '1:2:1');
	assert.equal(verse.words.length, 4);
	const other = segments.find((segment) => segment.ref_from === '1:7:1');
	const path = resolve('word-excerpt.wav');
	execFileSync('ffmpeg', [
		'-v',
		'error',
		'-y',
		'-ss',
		String(verse.time_from),
		'-i',
		'input.mp3',
		'-t',
		String(verse.time_to - verse.time_from),
		'-ac',
		'1',
		'-ar',
		'16000',
		path
	]);
	const target = verse.words.map((word) => word.location);
	const request = [target, target.slice(1, -1), other.words.map((word) => word.location)]
		.map((words) => JSON.stringify({ audio: path, words }))
		.join('\n');
	const engine = spawnSync(resolve(exe), ['--word-alignment', process.cwd()], {
		input: request + '\n',
		encoding: 'utf8',
		env: {
			...process.env,
			ORT_DYLIB_PATH: resolve(windows ? 'onnxruntime.dll' : 'libonnxruntime.dylib')
		}
	});
	assert.equal(engine.status, 0, engine.stderr);
	const [complete, partial, unrelated] = engine.stdout
		.trim()
		.split('\n')
		.map((line) => JSON.parse(line));
	assert.deepEqual(
		complete.words.map(({ location }) => location),
		target
	);
	assert.deepEqual(
		partial.words.map(({ location }) => location),
		target.slice(1, -1)
	);
	assert(unrelated.error);
	for (const [index, word] of complete.words.entries()) {
		assert(word.end > word.start);
		assert(Math.abs(word.start - verse.words[index].start) <= 0.25);
	}
	writeFileSync('../results/word-alignment.json', JSON.stringify({ complete, partial }));
}
