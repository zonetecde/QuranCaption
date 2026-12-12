import { readFileSync, readdirSync } from 'node:fs';
import { posix as path } from 'node:path';
import ts from 'typescript';

const files = readdirSync('src', { recursive: true })
	.map((file) => path.join('src', file.replaceAll('\\', '/')))
	.filter((file) => /\.(ts|js|svelte)$/.test(file));
const sources = new Set(files);
const graph = new Map();
const failures = [];
let globals = 0;
let firstTracks = 0;

/**
 * Résout les imports de SvelteKit et les extensions .js des sources TypeScript.
 * @param {string} file Module appelant.
 * @param {string} spec Chemin d'import.
 * @returns {string | undefined} Module local connu.
 */
function resolve(file, spec) {
	const target = spec.startsWith('$lib')
		? spec.replace('$lib', 'src/lib')
		: path.join(path.dirname(file), spec);
	const base = target.replace(/\.js$/, '');
	return [target, base + '.ts', base + '/index.ts', base + '.js'].find((name) => sources.has(name));
}

for (const file of files) {
	const text = readFileSync(file, 'utf8');
	const core = file.startsWith('src/lib/core/');
	const render =
		file.startsWith('src/lib/render/') ||
		/videoStyles\/(styleRuntime|StyleOverrideService)\.ts$/.test(file);
	if (/\bglobalState\b/.test(text)) globals++;
	firstTracks += text.match(/\bgetFirstTrack\(/g)?.length ?? 0;
	if ((core || render) && /\bglobalState\b/.test(text)) failures.push(file + ' reads globalState');
	if (core && /\b(window|document\.createElement|HTMLElement|localStorage|navigator)\b/.test(text))
		failures.push(file + ' requires a browser');
	const links = [];
	const scripts = file.endsWith('.svelte')
		? [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n')
		: text;
	for (const { fileName: spec } of ts.preProcessFile(scripts, true, true).importedFiles) {
		const target = resolve(file, spec);
		if (core && !target?.startsWith('src/lib/core/')) failures.push(file + ' imports ' + spec);
		if (render && target?.match(/^src\/(routes|lib\/(components|runes))\//))
			failures.push(file + ' imports ' + spec);
		if (target) links.push(target);
	}
	graph.set(file, links);
}

const index = new Map(),
	low = new Map(),
	stack = [],
	active = new Set(),
	cycles = [];

/**
 * Cherche les composantes fortement connexes, imports de types inclus.
 * @param {string} file Module à explorer.
 * @returns {void}
 */
function visit(file) {
	index.set(file, index.size);
	low.set(file, index.get(file));
	stack.push(file);
	active.add(file);
	for (const child of graph.get(file)) {
		if (!index.has(child)) {
			visit(child);
			low.set(file, Math.min(low.get(file), low.get(child)));
		} else if (active.has(child)) low.set(file, Math.min(low.get(file), index.get(child)));
	}
	if (low.get(file) !== index.get(file)) return;
	const group = [];
	do {
		const member = stack.pop();
		active.delete(member);
		group.push(member);
	} while (group.at(-1) !== file);
	if (group.length > 1) {
		cycles.push(group.length);
		if (group.some((name) => name.startsWith('src/lib/core/'))) failures.push(group.join(' / '));
	}
}
for (const file of files) if (!index.has(file)) visit(file);
console.log({ files: files.length, globals, firstTracks, cycles });
if (failures.length) throw new Error(failures.join('\n'));
