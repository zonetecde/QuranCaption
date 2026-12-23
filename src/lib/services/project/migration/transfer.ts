import { invoke } from '@tauri-apps/api/core';
import { appDataDir, dataDir, join } from '@tauri-apps/api/path';
import { copyFile, exists, mkdir, readDir, readTextFile, remove } from '@tauri-apps/plugin-fs';
import { isAndroid } from '$lib/platform/capabilities';
import { v4Path } from '$lib/platform/appData';
import { atomicWrite } from '$lib/platform/atomicWrite';
import { withSelectedFile } from '$lib/platform/files';
import {
	library,
	translationCatalog,
	type Verse
} from '$lib/services/translations/translationCatalog.svelte';
import { ProjectService } from '../ProjectService';
import { candidates, convertLegacy, parseLegacy, type Installed } from './convert';

export type Source = {
	origin: 'Quran Caption 3' | 'Minbar Caption' | 'JSON / ZIP';
	path: string;
	name: string;
	root?: string;
};
export type Result = {
	name: string;
	id?: number;
	status: 'done' | 'warning' | 'duplicate' | 'failed' | 'changed';
	issues?: string[];
	local?: string[];
	batch?: boolean;
	missing?: string[];
	error?: string;
};

/** @returns {Promise<object>} Uniquement les deux dossiers historiques privés. */
export async function discover() {
	const sources: Source[] = [],
		denied: string[] = [];
	for (const origin of ['Quran Caption 3', 'Minbar Caption'] as const) {
		if (isAndroid && origin === 'Minbar Caption') continue;
		try {
			const root =
				origin === 'Minbar Caption'
					? await join(await dataDir(), 'com.minbarcaption')
					: await appDataDir();
			const path = await join(root, 'projects');
			if (!(await exists(path))) continue;
			for (const f of await readDir(path)) {
				if (f.isFile && !f.isSymlink && /^\d+\.json$/i.test(f.name))
					sources.push({ origin, root, name: f.name, path: await join(path, f.name) });
			}
		} catch {
			denied.push(origin);
		}
	}
	return { sources, denied };
}

/** @param {string[]} paths Sélection explicite, y compris les URI Android.
 * @param {Source[]} sources Destination des lectures. @returns {Promise<string[]>} Éléments illisibles. */
export async function selectLegacy(paths: string[], sources: Source[]) {
	const denied: string[] = [];
	const folder = await ProjectService.ensureFolder('migration/import');
	for (const path of paths) {
		try {
			await withSelectedFile(path, async (file) => {
				/** @param {string} raw Document à isoler. @returns {Promise<void>} Copie hors de la bibliothèque. */
				async function stage(raw: string) {
					const target = await join(folder, crypto.randomUUID() + '.tmp');
					await atomicWrite(target, raw);
					sources.push({ origin: 'JSON / ZIP', name: path.split(/[\\/]/).pop()!, path: target });
				}
				if (/\.zip(?:\s+\(\d+\))?$/i.test(file)) {
					const entries = await invoke<string[]>('legacy_projects', { source: file });
					if (!entries.length) throw Error('ZIP');
					for (const index of entries) {
						const [raw] = await invoke<string[]>('legacy_projects', {
							source: file,
							index: Number(index)
						});
						await stage(raw);
					}
				} else {
					const data = JSON.parse(await readTextFile(file));
					const entries = Array.isArray(data) ? data : data.version === 2 ? data.projects : [data];
					for (const item of entries) await stage(JSON.stringify(item));
				}
			});
		} catch {
			denied.push(path.split(/[\\/]/).pop()!);
		}
	}
	return denied;
}

/** @param {Source[]} sources Sélection abandonnée ou terminée. @returns {Promise<void>} Nettoyage des copies temporaires uniquement. */
export async function releaseSelection(sources: Source[]) {
	for (const source of sources)
		if (source.origin === 'JSON / ZIP') await remove(source.path).catch(() => {});
}

/** @returns {Promise<Installed[]>} Textes vérifiés sur disque, sans téléchargement ni mise à jour. */
export async function localEditions() {
	const installed: Installed[] = [];
	for (const id of new Set(Object.values(candidates).flat())) {
		const edition = translationCatalog.getEdition(id);
		if (!edition || !library.installed[id]?.item) continue;
		try {
			const { verses, version } = await invoke<{ verses: Verse[]; version: string }>(
				'resource_verses',
				{ id }
			);
			if (version === edition.version)
				installed.push({
					edition,
					verses: Object.fromEntries(verses.map((v) => [v.sura + ':' + v.aya, v.translation]))
				});
		} catch {
			continue;
		}
	}
	return installed;
}

/** @param {string} path Référence sauvegardée. @param {Source} source Origine du projet.
 * @param {number} id Identifiant destination. @param {Map<string,string>} copies Fichiers déjà copiés.
 * @returns {Promise<string>} Référence externe ou copie privée indépendante. */
async function media(path: string, source: Source, id: number, copies: Map<string, string>) {
	const cached = copies.get(path);
	if (cached) return cached;
	const normalized = path.replaceAll('\\', '/');
	if (
		!/^(?:[a-z]:)?\//i.test(normalized) ||
		normalized.startsWith('//') ||
		normalized.split('/').includes('..') ||
		!(await exists(path))
	)
		return '';
	const root = source.root?.replaceAll('\\', '/').replace(/\/$/, '');
	if (!root || !normalized.startsWith(root + '/')) return path;
	const file = normalized.split('/').pop()!;
	if (!/^[^:]+[.][a-z0-9]{2,6}$/i.test(file)) return '';
	const folder = await ProjectService.getAssetFolderForProject(id);
	if (!copies.size) await mkdir(folder, { recursive: true });
	const target = await join(folder, copies.size + '-' + file);
	await copyFile(path, target);
	copies.set(path, target);
	return target;
}

/** @param {Source} source Origine en lecture seule. @param {Installed[]} installed Éditions disponibles.
 * @param {(name:string)=>void} progress Nom du projet lu. @param {boolean} [newCopy] Nouvelle révision acceptée.
 * @returns {Promise<Result>} Résultat individuel, réutilisable après interruption. */
export async function transfer(
	source: Source,
	installed: Installed[],
	progress: (name: string) => void,
	newCopy = false
): Promise<Result> {
	let name = source.name;
	try {
		const raw = await readTextFile(source.path);
		const old = parseLegacy(raw);
		name = old.detail.name;
		progress(name);
		const bytes = await crypto.subtle.digest(
			'SHA-256',
			new TextEncoder().encode(JSON.stringify(old))
		);
		const hash = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
		const folder = await ProjectService.ensureFolder('migration');
		const prefix = old.detail.id + '-';
		const receipt = await join(folder, prefix + hash + '.json');
		if (await exists(receipt)) {
			const previous = JSON.parse(await readTextFile(receipt));
			if (
				Number.isSafeInteger(previous.id) &&
				(await exists(await v4Path('projects', previous.id + '.json')))
			) {
				await ProjectService.load(previous.id);
				return { ...previous, status: 'duplicate' };
			}
		} else if (
			!newCopy &&
			source.root &&
			(await readDir(folder)).some((f) => f.name.startsWith(prefix) && f.name.endsWith('.json'))
		)
			return { name, status: 'changed' };
		const id = await ProjectService.freshId();
		const { file, issues, local, batch } = await convertLegacy(old, id, installed);
		const missing: string[] = [];
		const copies = new Map<string, string>();
		for (const asset of file.content.assets) {
			const path = await media(asset.filePath, source, id, copies);
			asset.exists = !!path;
			if (path) asset.filePath = path;
			else missing.push(String(asset.fileName || asset.filePath));
		}
		const result: Result = {
			id,
			name,
			issues,
			local,
			batch,
			missing,
			status: issues.length || missing.length || batch || local.length ? 'warning' : 'done'
		};
		const staging = await ProjectService.ensureFolder('migration/staging');
		await atomicWrite(await join(staging, id + '.json'), JSON.stringify(file));
		// Le reçu ne devient effectif qu'à l'apparition du fichier final par renommage.
		await atomicWrite(
			receipt,
			JSON.stringify({ ...result, origin: source.origin, hash, original: old.detail.id })
		);
		await ProjectService.publishMigration(id);
		return result;
	} catch (error) {
		return { name, status: 'failed', error: String(error) };
	}
}
