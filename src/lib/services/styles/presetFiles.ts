import { needsCalligraphy } from '$lib/classes/quran/calligraphy';
import { installResource } from '$lib/services/translations/translationCatalog.svelte';
import { cameraPreset } from '$lib/core/cameraMotion';
import { get } from 'svelte/store';
import { studioPresets } from '$lib/i18n/studioPresets';
import { exists, mkdir, readFile, writeFile, readDir, remove, rename } from '@tauri-apps/plugin-fs';
import { v4Path } from '$lib/platform/appData';
import type { VideoStyleFileData, DimensionValue } from '$lib/classes/styles/types';
import { validScreen } from '$lib/core/screenEffects';
import { presetGroups } from '$lib/classes/styles/types';
import type { StylesData } from '$lib/classes/styles/StylesData.svelte';
import { readStyles, readText } from '$lib/classes/styles/styleDocument';
import { validClipParameters, validTextFades } from '$lib/core/clipParameters';
import QPCFontProvider from './FontProvider';
import { unsupportedNativeCss } from '$lib/render/nativeCss';
import { presetGroup } from './StylePresetApplicationService';

type Data = Record<string, unknown>;
const asset = /^[a-f0-9]{64}\.(png|webp|jpg|ttf|otf)$/;
type Transfer<T> = { controller: AbortController; readers: number; task: Promise<T> };
const requests = new Map<string, Transfer<number>>();

/** @param {Map} pool Requêtes en cours.
 * @param {string} key Identifiant de ressource.
 * @param {AbortSignal} signal Annulation du lecteur.
 * @param {Function} start Chargement commun.
 * @returns {Promise<T>} Chaque lecteur se détache sans annuler les autres. */
export async function sharedTransfer<T>(
	pool: Map<string, Transfer<T>>,
	key: string,
	signal: AbortSignal | undefined,
	start: (active: AbortSignal) => Promise<T>
): Promise<T> {
	signal?.throwIfAborted();
	let entry = pool.get(key);
	if (!entry || entry.controller.signal.aborted) {
		const controller = new AbortController();
		const task = start(controller.signal).finally(() => {
			if (pool.get(key)?.controller === controller) pool.delete(key);
		});
		entry = { controller, task, readers: 0 };
		pool.set(key, entry);
	}
	const pending = entry;
	pending.readers++;
	let cancel: () => void;
	const cancelled = new Promise<never>((_, reject) => {
		cancel = () => reject(signal?.reason);
	});
	signal?.addEventListener('abort', cancel!, { once: true });
	try {
		return await Promise.race([pending.task, cancelled]);
	} finally {
		signal?.removeEventListener('abort', cancel!);
		if (!--pending.readers) pending.controller.abort();
	}
}

/** @param {VideoStyleFileData} data Preset. @returns {Data} Valeurs générales. */
export function globals(data: VideoStyleFileData): Data {
	return (data.videoStyle.styles as { target: string; values: Data }[]).find(
		(s) => s.target === 'global'
	)!.values;
}
/** @param {VideoStyleFileData} data Preset. @returns {DimensionValue} Format indissociable. */
export function resolution(data: VideoStyleFileData): DimensionValue {
	return globals(data)['video-dimension'] as DimensionValue;
}
/** @param {unknown} value Image choisie. @returns {boolean} Bannière personnelle. */
export function personal(value: unknown): boolean {
	return typeof value === 'string' && !!value && !/^banniere_\d+\.png$/.test(value);
}
/**
 * @param {string} field Champ du moteur natif.
 * @param {unknown} value Déclarations du style.
 * @param {StylesData} [target] Piste du sous-titre pour le positionnement et la police.
 * @param {Set<string>} [omitted] Propriétés retirées à la création. À l'import, refuser le contenu non conforme.
 * @returns {string} Déclarations autonomes que le moteur sait reproduire.
 */
function presetCss(
	field: string,
	value: unknown,
	target?: StylesData,
	omitted?: Set<string>
): string {
	if (typeof value !== 'string') throw Error('Invalid CSS');
	if (!value) return '';
	const css = value.replace(/\/\*[\s\S]*?\*\//g, '').trim();
	const entries = css
		.split(';')
		.map((s) => s.trim())
		.filter(Boolean);
	const sides = entries
		.filter((e) => /^padding-(left|right)\s*:/i.test(e))
		.slice(-2)
		.join(';');
	const kept = entries.filter((entry) => {
		const pair = /^([a-z-]+)\s*:\s*(.+)$/is.exec(entry);
		const name = pair?.[1] ?? 'CSS';
		const raw = pair?.[2].replace(/!\s*important$/i, '').trim() ?? '';
		// Les images et polices importées passent uniquement par les ressources vérifiées.
		const portable =
			name.toLowerCase() === 'font-family'
				? /^[\p{L}\p{M}\d _.,'"+-]+$/u.test(raw) && !/QCImported-/i.test(raw)
				: !/[^\w\s#%.,()+-]/.test(raw) && !/url\s*\(/i.test(raw);
		const declaration = /^padding-(left|right)$/i.test(name) ? sides : entry;
		if (pair && portable && !unsupportedNativeCss(field, declaration, target).length) return true;
		if (!omitted) throw Error('Unsafe preset CSS');
		omitted.add(name);
		return false;
	});
	return kept.length === entries.length ? css : kept.join('; ');
}

/** @param {unknown} node Bloc de valeurs, composite ou texte personnalisé.
 * @param {StylesData} [target] Piste concernée, sauf pour les décors et les textes libres.
 * @param {Set<string>} [omitted] Collecte les pertes uniquement à la création.
 * @returns {void} Contrôle aussi les courbes et le CSS des animations mot à mot. */
function checkPresetCss(node: unknown, target?: StylesData, omitted?: Set<string>): void {
	if (!node || typeof node !== 'object') return;
	const row = node as Data;
	for (const [key, value] of Object.entries(row)) {
		if (/^animation-\d+$/.test(key) && typeof value === 'string' && value) {
			const animation = JSON.parse(value);
			checkPresetCss(animation, target, omitted);
			if (omitted) row[key] = JSON.stringify(animation);
		} else if (/css/i.test(key) && value !== '') {
			const field = key === 'css' ? 'wbw-current-word-custom-css' : key;
			if (
				![
					'custom-css',
					'background-css',
					'overlay-custom-css',
					'wbw-current-word-custom-css'
				].includes(field)
			)
				throw Error('Invalid CSS field');
			if (Array.isArray(value)) {
				for (const frame of value) frame.value = presetCss(field, frame.value, target, omitted);
			} else row[key] = presetCss(field, value, target, omitted);
		} else if (value && typeof value === 'object') checkPresetCss(value, target, omitted);
	}
}

/**
 * Conserve le décor local intégré à la vidéo, hors du manifeste portable.
 * @param {VideoStyleFileData} data Copie du preset privé.
 * @param {Set<string>} [omitted] Propriétés ignorées lors de l'application.
 * @param {boolean} [validate] Vérifier aussi le manifeste à la migration.
 * @returns {VideoStyleFileData} Sélection avec son décor si le groupe est actif.
 */
export function pruneLocal(
	data: VideoStyleFileData,
	omitted = new Set<string>(),
	validate = false
) {
	const values = globals(data);
	const css = values['overlay-custom-css'];
	const image =
		typeof css === 'string' && css.length <= 256 * 1024
			? /(?:^|;)\s*(background-image\s*:\s*url\(\s*["']?data:image\/(?:png;base64,[a-z0-9+/]+=*["']?\s*\)\s*,\s*url\(\s*["']?data:image\/)?svg\+xml,[\w%.!~*+-]+["']?\s*\))\s*(?=;|$)/i.exec(
					css
				)
			: null;
	if (image && typeof css === 'string') values['overlay-custom-css'] = css.replace(image[1], '');
	prune(data, omitted);
	if (validate) validatePreset(data);
	if (image && 'overlay-custom-css' in values)
		values['overlay-custom-css'] = [values['overlay-custom-css'], image[1]]
			.filter(Boolean)
			.join('; ');
	return data;
}

/** @param {VideoStyleFileData} data Sélection indépendante.
 * @param {Set<string>} [omitted] Propriétés CSS écartées de la sélection.
 * @returns {VideoStyleFileData} Supprime les propriétés exclues avant de chercher les ressources. */
export function prune(data: VideoStyleFileData, omitted = new Set<string>()): VideoStyleFileData {
	const collections = readStyles(data.videoStyle, true);
	const rows = data.videoStyle.styles as {
		target: string;
		values: Data;
		curves?: Data;
		effects?: Data;
	}[];
	for (const [i, row] of rows.entries()) {
		for (const category of collections[i].categories) {
			for (const { id } of category.styles) {
				const keep = data.groups.includes(presetGroup(row.target, category.id, id));
				if (id === 'video-dimension') continue;
				if (!keep || id === 'reciter-name' || id === 'riwayah' || id === 'text-direction') {
					delete row.values[id];
					if (row.curves) delete row.curves[id];
					if (row.effects) delete row.effects[id];
				}
			}
		}
		checkPresetCss(row, row.target === 'global' ? undefined : collections[i], omitted);
	}
	checkPresetCss(data.customClips, undefined, omitted);
	if (!data.groups.includes('animations')) delete data.camera;
	else if (data.camera) data.camera = cameraPreset(data.camera);
	if (!data.groups.includes('screen')) delete data.screenEffects;
	const ids = new Set([
		...Object.keys(data.screenEffects ?? {}),
		...data.customClips.map((c) => 'custom:' + c.id),
		...(data.imageClips ?? []).map((c) => 'track:' + c.trackId)
	]);
	data.overlayLayerOrder = data.groups.includes('layers')
		? (data.overlayLayerOrder?.filter((id) => !/^(custom|track|screen):/.test(id) || ids.has(id)) ??
			[])
		: [];
	return data;
}

/** @param {Uint8Array} bytes Fichier local. @returns {Promise<string>} Empreinte stable. */
async function digest(bytes: Uint8Array): Promise<string> {
	return Array.from(
		new Uint8Array(await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes))),
		(n) => n.toString(16).padStart(2, '0')
	).join('');
}
/** @param {Uint8Array} bytes Fichier. @param {string} ext Format autorisé. @returns {Promise<void>} Décodage avant toute écriture. */
async function check(bytes: Uint8Array, ext: string): Promise<void> {
	const font = /^(otf|ttf)$/.test(ext);
	if (bytes.length > (font ? 12 : 8) * 1048576) throw Error('File too large');
	if (font) {
		if (
			new DataView(bytes.buffer, bytes.byteOffset).getUint32(0) !==
			(ext === 'ttf' ? 65536 : 0x4f54544f)
		)
			throw Error('Invalid font');
		await new FontFace('QCValidation', Uint8Array.from(bytes)).load();
	} else {
		const magic = Array.from(bytes.slice(0, 4)).join('.');
		if (
			!(ext === 'jpg'
				? magic.startsWith('255.216.255.')
				: ext === 'png'
					? magic === '137.80.78.71'
					: ext === 'webp' && magic === '82.73.70.70')
		)
			throw Error('Invalid image');
		const bitmap = await createImageBitmap(new Blob([Uint8Array.from(bytes)]));
		const { width, height } = bitmap;
		bitmap.close();
		if (width * height > 16777216 || Math.max(width, height) > 8192)
			throw Error('Invalid dimensions');
	}
}
/** @param {VideoStyleFileData} data Source. @returns {Array} Références de fichiers à substituer. */
function references(data: VideoStyleFileData): [Data, string][] {
	const refs: [Data, string][] = [];
	const pending: unknown[] = [data.videoStyle, data.customClips];
	for (const c of data.imageClips ?? []) refs.push([c, 'filePath']);
	while (pending.length) {
		const node = pending.pop();
		if (!node || typeof node !== 'object') continue;
		for (const [k, v] of Object.entries(node)) {
			if (
				(k === 'ayah-container-image' && personal(v)) ||
				(k.endsWith('font-family') && String(v).startsWith('QCImported-'))
			)
				refs.push([node as Data, k]);
			else if (v && typeof v === 'object') pending.push(v);
		}
	}
	return refs;
}

/** @param {VideoStyleFileData} source Contenu choisi. @param {boolean} [fallback] Remplacer les polices privées.
 * @returns {Promise<object>} Manifeste portable et fichiers dédupliqués. */
export async function packPreset(source: VideoStyleFileData, fallback = false) {
	const data = prune(JSON.parse(JSON.stringify(source)));
	delete data.sourceProjectId;
	const files = new Map<string, Uint8Array>();
	const names = new Map<string, string>();
	for (const [row, key] of references(data)) {
		const font = key.endsWith('font-family');
		if (font && fallback) {
			row[key] = 'Scheherazade New';
			continue;
		}
		const bundled =
			font &&
			source.resources.find(
				(name) => /\.(otf|ttf)$/.test(name) && row[key] === 'QCImported-0-' + name.slice(0, 64)
			);
		const path = bundled
			? await v4Path('preset-files', source.product, bundled)
			: font
				? (await QPCFontProvider.loadImportedFonts()).find((f) => f.family === row[key])?.path
				: String(row[key]);
		if (!path) throw Error(String(row[key]));
		const ext = path
			.split('.')
			.pop()!
			.toLowerCase()
			.replace(/^jpeg$/, 'jpg');
		if (font && !['ttf', 'otf'].includes(ext)) throw Error(get(studioPresets).fontFormat());
		if (names.has(path)) {
			row[key] = names.get(path);
			continue;
		}
		const bytes = await readFile(path);
		await check(bytes, ext);
		const hash = await digest(bytes);
		const name = hash + '.' + ext;
		files.set(name, bytes);
		row[key] = font ? 'QCImported-0-' + hash : name;
		names.set(path, String(row[key]));
	}
	data.resources = [...files.keys()];
	return { data, files };
}

/** @param {VideoStyleFileData} data Manifeste provenant du réseau ou d'un fichier. @returns {void} Refuse les chemins et les propriétés actives. */
export function validatePreset(data: VideoStyleFileData): void {
	if (
		!['minbar-caption-v4', 'quran-caption-v4'].includes(data.product) ||
		!Array.isArray(data.videoStyle.styles) ||
		!Array.isArray(data.imageClips) ||
		!Array.isArray(data.customClips) ||
		!Array.isArray(data.translations) ||
		data.sourceProjectId !== undefined ||
		!Array.isArray(data.resources)
	)
		throw Error('Invalid preset');
	const targets = new Set<string>();
	for (const row of data.videoStyle.styles) {
		if (
			typeof row.target !== 'string' ||
			!row.target ||
			targets.has(row.target) ||
			!row.values ||
			typeof row.values !== 'object'
		)
			throw Error('Invalid target');
		targets.add(row.target);
	}
	if (
		data.videoStyle.styles.length > 128 ||
		data.translations.length > 64 ||
		data.customClips.length > 128 ||
		data.imageClips.length > 128 ||
		data.translations.some(
			(t) =>
				!targets.has(t.name) ||
				['global', 'arabic', '__proto__', 'constructor', 'prototype'].includes(t.name) ||
				typeof t.label !== 'string' ||
				typeof t.language !== 'string' ||
				typeof t.rtl !== 'boolean'
		)
	)
		throw Error('Invalid tracks');
	const dim = resolution(data);
	if (
		![dim.width, dim.height].every((n) => Number.isInteger(n) && n > 0 && n <= 8192) ||
		!/^[\w-]{1,80}$/.test(data.key) ||
		!Number.isFinite(data.duration) ||
		data.duration < 0 ||
		Object.entries(data.screenEffects ?? {}).some(
			([id, fx]) => !/^screen:[\w-]{1,80}$/.test(id) || !validScreen(fx)
		) ||
		!data.groups.every((g) => presetGroups.includes(g)) ||
		!Array.isArray(data.translations) ||
		!Array.isArray(data.overlayLayerOrder) ||
		data.resources.length > 16 ||
		!data.resources.every((k) => asset.test(k))
	)
		throw Error('Invalid preset');
	const pending: unknown[] = [data];
	while (pending.length) {
		const item = pending.pop();
		if (!item || typeof item !== 'object') continue;
		for (const [k, v] of Object.entries(item)) {
			if (
				(k === 'reciter-name' && typeof v === 'string') ||
				k === 'riwayah' ||
				k === 'text-direction' ||
				k === 'overrides' ||
				k === 'overrideKeyframes'
			) {
				delete (item as Data)[k];
				continue;
			}
			if (
				/^(?:__className|__proto__|prototype|constructor|path|url|src)$/i.test(k) ||
				(typeof v === 'string' &&
					/(?:[a-z]+:\/|\\|(?:^|\/)\.\.\/|(?:javascript|data|blob):|<(?!number>|transliteration>|surah>|verse>|arabic>|name>|translation>|reciter>)\s*\/?[a-z]|url\s*\(|@import)/i.test(
						v
					))
			)
				throw Error('Unsafe preset');
			if (k === 'ayah-container-image' && typeof v !== 'string') throw Error('Invalid image');
			pending.push(v);
		}
	}
	const used = new Set<string>();
	for (const [row, k] of references(data)) {
		const v = String(row[k]);
		const file = k.endsWith('font-family')
			? data.resources.find((r) => /\.(otf|ttf)$/.test(r) && 'QCImported-0-' + r.slice(0, 64) === v)
			: data.resources.find((r) => r === v && /\.(png|jpg|webp)$/.test(v));
		if (!file) throw Error('Invalid asset');
		used.add(file);
	}
	if (used.size !== data.resources.length) throw Error('Invalid manifest');
	const collections = readStyles(data.videoStyle, true);
	for (const [i, row] of data.videoStyle.styles.entries()) {
		checkPresetCss(row, row.target === 'global' ? undefined : collections[i]);
	}
	checkPresetCss(data.customClips);
	const ids = [...data.customClips, ...data.imageClips].map((c) => c.id);
	if (new Set(ids).size !== ids.length) throw Error('Duplicate clip id');
	for (const c of [...data.customClips, ...(data.imageClips ?? [])]) {
		if (
			!Number.isSafeInteger(c.id) ||
			!Number.isFinite(c.startTime) ||
			!Number.isFinite(c.endTime) ||
			Number(c.startTime) < 0 ||
			Number(c.startTime) >= Number(c.endTime) ||
			!['original', 'relative', 'entire'].includes(String(c.timing))
		)
			throw Error('Invalid text interval');
		if (data.customClips.includes(c)) {
			if (c.type !== 'Custom Text') throw Error('Invalid text');
			if (!validTextFades(c.adjustments)) throw Error('Invalid fades');
			readText(c.category as Data, true);
		} else if (!Number.isSafeInteger(c.trackId) || !validClipParameters(c.adjustments, c.curves))
			throw Error('Invalid image');
	}
}

/**
 * @param {string} path Destination privée.
 * @param {Uint8Array} bytes Ressource vérifiée.
 * @returns {Promise<void>} Ne laisse jamais de fichier partiel à son emplacement final.
 */
async function storeBytes(path: string, bytes: Uint8Array) {
	const temp = path + '.' + crypto.randomUUID() + '.tmp';
	try {
		await writeFile(temp, bytes);
		await rename(temp, path);
	} catch (error) {
		await remove(temp).catch(() => {});
		throw error;
	}
}

/** @param {VideoStyleFileData} data Sélection matérialisée. @param {AbortSignal} [signal] Fermeture de la configuration.
 * @returns {Promise<VideoStyleFileData>} Copie autonome pour les projets, historiques et exports. */
export async function projectResources(data: VideoStyleFileData, signal?: AbortSignal) {
	if (!data.resources?.length) return data;
	const result: VideoStyleFileData = JSON.parse(JSON.stringify(data));
	for (const [row, key] of references(result)) {
		signal?.throwIfAborted();
		const font = key.endsWith('font-family');
		const name = result.resources.find(
			(n) =>
				asset.test(n) &&
				(font ? 'QCImported-0-' + n.slice(0, 64) === row[key] : String(row[key]).endsWith(n))
		);
		if (!name) throw Error('Missing resource');
		const path = await v4Path('preset-files', result.product, name);
		const bytes = await readFile(path);
		if (!name.startsWith(await digest(bytes))) throw Error('Invalid checksum');
		if (font) {
			const id = '0-' + name.slice(0, 64);
			await QPCFontProvider.restoreImportedFontFile(
				path,
				id + '__Preset.' + name.split('.')[1],
				'QCImported-' + id
			);
		} else {
			const destination = await v4Path('project-images', name);
			if (
				!(await exists(destination)) ||
				!name.startsWith(await digest(await readFile(destination)))
			) {
				await mkdir(await v4Path('project-images'), { recursive: true });
				await storeBytes(destination, bytes);
			}
			row[key] = destination;
		}
	}
	return result;
}

/** @param {Array} presets Bibliothèque persistée.
 * @returns {Promise<void>} Collecte uniquement dans les répertoires réservés aux presets. */
export async function cleanPresetCache(
	presets: { thumbnail?: string; data: VideoStyleFileData }[]
) {
	for (const parts of [
		['preset-thumbnails'],
		['preset-files', 'quran-caption-v4'],
		['preset-files', 'minbar-caption-v4']
	]) {
		const dir = await v4Path(...parts);
		if (!(await exists(dir))) continue;
		const names = new Set(
			presets.filter((p) => p.data.product === parts[1]).flatMap((p) => p.data.resources)
		);
		for (const file of await readDir(dir)) {
			if (
				!file.isFile ||
				names.has(file.name) ||
				!(
					asset.test(file.name) ||
					/^[\da-f-]{36}\.jpg$/.test(file.name) ||
					/\.[\da-f-]{36}\.tmp$/.test(file.name)
				)
			)
				continue;
			const path = await v4Path(...parts, file.name);
			if (!presets.some((p) => p.thumbnail === path)) await remove(path).catch(console.warn);
		}
	}
}

/** @param {VideoStyleFileData} data Manifeste. @param {Function} [load] Lecture d'un fichier absent. @param {AbortSignal} [signal] Annulation.
 * @returns {Promise<VideoStyleFileData>} Copie locale durable indépendante des caches du projet. */
export async function materialize(
	data: VideoStyleFileData,
	load?: (name: string, signal: AbortSignal) => Promise<Uint8Array>,
	signal?: AbortSignal
): Promise<VideoStyleFileData> {
	const result: VideoStyleFileData = JSON.parse(JSON.stringify(data));
	validatePreset(result);
	if (needsCalligraphy(result.videoStyle.styles as { values: Record<string, unknown> }[]))
		await installResource('calligraphy');
	const refs = references(result);
	let total = 0;
	for (const name of result.resources) {
		signal?.throwIfAborted();
		const path = await v4Path('preset-files', data.product, name);
		const ext = name.split('.')[1];
		total += await sharedTransfer(requests, path, signal, async (active) => {
			let bytes = (await exists(path)) ? await readFile(path) : undefined;
			if (!bytes || !name.startsWith(await digest(bytes))) {
				active.throwIfAborted();
				if (!load) throw Error('Missing resource');
				bytes = Uint8Array.from(await load(name, active));
				active.throwIfAborted();
				if (!name.startsWith(await digest(bytes))) throw Error('Invalid checksum');
				await check(bytes, ext);
				active.throwIfAborted();
				await mkdir(await v4Path('preset-files', data.product), { recursive: true });
				await storeBytes(path, bytes);
			}
			return bytes.length;
		});
		if (total > 32 * 1048576) throw Error('Preset too large');
		for (const [row, k] of refs) if (row[k] === name) row[k] = path;
	}
	signal?.throwIfAborted();
	return result;
}
