import { readFileSync, readdirSync } from 'node:fs';
import { posix as path } from 'node:path';
import ts from 'typescript';

const files = readdirSync('src', { recursive: true })
	.map((file) => path.join('src', file.replaceAll('\\', '/')))
	.filter((file) => /\.(ts|js|svelte)$/.test(file));
const sources = new Set(files);
const graph = new Map();
const runtime = new Map();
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
	if (!spec.startsWith('.') && !spec.startsWith('$lib/')) return;
	const target = spec.startsWith('$lib/')
		? spec.replace('$lib', 'src/lib')
		: path.join(path.dirname(file), spec);
	const base = target.split('?')[0].replace(/\.js$/, '');
	return [target, base, base + '.ts', base + '/index.ts', base + '.js'].find((name) =>
		sources.has(name)
	);
}

/**
 * Ne conserve que les arêtes statiques émises, sans import différé ni import de type.
 * @param {string} file Module appelant.
 * @param {string} scripts Source TypeScript des scripts.
 * @returns {string[]} Dépendances locales évaluées au chargement.
 */
function staticImports(file, scripts) {
	const source = ts.createSourceFile(
		file,
		scripts,
		ts.ScriptTarget.Latest,
		false,
		ts.ScriptKind.TS
	);
	const links = [];
	for (const node of source.statements) {
		if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
		if (!node.moduleSpecifier || node.isTypeOnly || node.importClause?.isTypeOnly) continue;
		const bindings = node.importClause?.namedBindings ?? node.exportClause;
		if (
			!node.importClause?.name &&
			bindings?.elements?.length &&
			bindings.elements.every((e) => e.isTypeOnly)
		)
			continue;
		const target = resolve(file, node.moduleSpecifier.text);
		if (target) links.push(target);
	}
	return links;
}

for (const file of files) {
	const text = readFileSync(file, 'utf8');
	const core = file.startsWith('src/lib/core/');
	if (file.endsWith('/definitions/customImage.ts') || /\bclass CustomImageClip\b/.test(text))
		failures.push(file + ' reintroduces an image model outside the media tracks');
	if (
		file.endsWith('/definitions/customText.ts') &&
		/id: '(always-show|time-ranges|time-appearance|time-disappearance)'/.test(text)
	)
		failures.push(file + ' duplicates clip timing in text styles');
	if (
		(file.endsWith('/styleRuntime.ts') || file.endsWith('/core/keyframes.ts')) &&
		text.includes('fade-duration')
	)
		failures.push(file + ' couples interpolation to subtitle fades');
	const render =
		file === 'src/lib/editor/timeline/transitionPlan.ts' ||
		file.startsWith('src/lib/render/') ||
		/styles\/(styleRuntime|StyleOverrideService)\.ts$/.test(file);
	if (/\bglobalState\b/.test(text)) globals++;
	firstTracks += text.match(/\bgetFirstTrack\(/g)?.length ?? 0;
	const command =
		/^src\/lib\/classes\/(timeline\/|translations\/|project\/ProjectContent\.|quran\/VerseRange\.)/.test(
			file
		) ||
		/^src\/lib\/services\/(segmentation\/|ai\/|speech\/(SpeechToTextService|ReferenceDetectionService)\.|subtitles\/(SubtitleCorrectionService|SubtitleRearrangementService|RecitationIntroService|HifzHelper)\.|media\/AudioNormalizationService\.|styles\/(OverlayLayerService|StyleMutationService)\.|providers\/projectTask\.)/.test(
			file
		) ||
		/^src\/lib\/editor\/(timeline|media|translations)\//.test(file);
	const isolated =
		(file.startsWith('src/lib/classes/') && !file.startsWith('src/lib/classes/settings/')) ||
		/^src\/lib\/services\/(subtitles\/SubtitleNavigation|export\/(prepareRender|subtitleContent|youtubeChapters))\.ts$/.test(
			file
		) ||
		/^src\/lib\/editor\/(selection|styles)\//.test(file);
	if ((core || render || command || isolated) && /\bglobalState\b/.test(text))
		failures.push(file + ' reads globalState');
	if ((command || render) && /\b(ProjectHistoryManager|projectEditorState)\b/.test(text))
		failures.push(file + ' depends on the active editor');
	if (core && /\b(window|document\.createElement|HTMLElement|localStorage|navigator)\b/.test(text))
		failures.push(file + ' requires a browser');
	if (
		(render || file.includes('/projectEditor/videoPreview/')) &&
		/\b(?:measureText|getClientRects|createRange|loadEditorPages|generateCSSForComposite|generateTailwind)\s*\(|document\.fonts\b|data-overlay-layer|subtitles-container|subtitles-backgrounds/.test(
			text
		)
	)
		failures.push(file + ' duplicates native text layout or video composition');
	const links = [];
	const scripts = file.endsWith('.svelte')
		? [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n')
		: text;
	for (const { fileName: spec } of ts.preProcessFile(scripts, true, true).importedFiles) {
		const target = resolve(file, spec);
		if (spec === '$lib/classes' || spec === '$lib/classes/index')
			failures.push(file + ' imports the model barrel');
		if (spec.startsWith('$lib/') && !target && !/\.(json|css|svg|png)(\?|$)/.test(spec))
			failures.push(file + ' unresolved import ' + spec);
		if (core && !target?.startsWith('src/lib/core/')) failures.push(file + ' imports ' + spec);
		if (render && target?.match(/^src\/(routes|lib\/(components|runes))\//))
			failures.push(file + ' imports ' + spec);
		if (
			render &&
			((target?.startsWith('src/lib/editor/') &&
				target !== 'src/lib/editor/timeline/transitionPlan.ts') ||
				spec.startsWith('@tauri-apps/'))
		)
			failures.push(file + ' imports ' + spec);
		if (
			(command || isolated) &&
			(target?.startsWith('src/lib/components/') || spec === 'svelte-5-french-toast')
		)
			failures.push(file + ' imports ' + spec);
		if (target) links.push(target);
	}
	graph.set(file, links);
	runtime.set(file, staticImports(file, scripts));
}

/**
 * @param {Map<string,string[]>} dependencies Graphe des imports.
 * @returns {number[]} Tailles des composantes cycliques.
 */
function components(dependencies) {
	const index = new Map(),
		low = new Map(),
		stack = [],
		active = new Set(),
		cycles = [];

	/**
	 * Cherche les composantes fortement connexes du graphe choisi.
	 * @param {string} file Module à explorer.
	 * @returns {void}
	 */
	function visit(file) {
		index.set(file, index.size);
		low.set(file, index.get(file));
		stack.push(file);
		active.add(file);
		for (const child of dependencies.get(file)) {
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
		if (group.length > 1 || dependencies.get(file).includes(file)) {
			cycles.push(group.length);
			// Un composant Svelte peut se référencer pour afficher ses propres enfants.
			if (
				group.some((name) => name.startsWith('src/lib/core/')) ||
				(dependencies === runtime && (group.length > 1 || !file.endsWith('.svelte')))
			)
				failures.push(group.join(' / '));
		}
	}
	for (const file of files) if (!index.has(file)) visit(file);
	return cycles;
}
// Le rendu ne doit pas réintroduire l'éditeur par un réexport de classes.
const codec = 'src/lib/editor/session/projectFile.ts';
const models = files.filter(
	(file) =>
		file.startsWith('src/lib/classes/') &&
		!file.startsWith('src/lib/classes/settings/') &&
		!file.startsWith('src/lib/classes/serialization/')
);
if (sources.has('src/lib/classes/index.ts'))
	failures.push('Use domain imports instead of src/lib/classes/index.ts');
for (const required of [
	codec,
	'src/lib/editor/timeline/transitionPlan.ts',
	'src/lib/runes/globalState.svelte.ts',
	'src/lib/classes/styles/index.ts',
	'src/lib/classes/timeline/tracks/index.ts',
	'src/lib/classes/serialization/ClassRegistry.ts'
]) {
	if (!sources.has(required)) failures.push('Missing architecture entry: ' + required);
}
const scene = new Map(
	files.filter((file) => file.startsWith('src/lib/render/')).map((file) => [file, [file]])
);
for (const roots of [scene, new Map([codec, ...models].map((file) => [file, [file]]))]) {
	for (const [file, chain] of roots) {
		for (const child of runtime.get(file) ?? []) {
			if (roots.has(child)) continue;
			const route = [...chain, child];
			roots.set(child, route);
			if (
				child === 'src/lib/classes/index.ts' ||
				child.startsWith('src/lib/components/') ||
				child.startsWith('src/lib/runes/') ||
				child.startsWith('src/routes/')
			)
				failures.push(route.join(' -> '));
		}
	}
}
if (!scene.size || !models.length) failures.push('Missing render or model sources');
console.log({
	files: files.length,
	renderModules: scene.size,
	globals,
	firstTracks,
	cycles: components(graph),
	staticCycles: components(runtime)
});
if (failures.length) throw new Error(failures.join('\n'));
