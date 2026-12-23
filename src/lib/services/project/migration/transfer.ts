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
import { BatchService } from '$lib/services/batch/BatchService';
import { Utilities } from '$lib/core/Utilities';
import type { BatchProjectItem } from '$lib/classes/project/Batch';
import { ProjectService } from '../ProjectService';
import { candidates, convertLegacy, parseLegacy, type Installed } from './convert';

export type Source = {
	origin: 'Quran Caption 3' | 'Minbar Caption' | 'JSON / ZIP';
	path: string;
	name: string;
	root?: string;
	manifest?: object;
};
export type Result = {
	name: string;
	id?: number;
	status: 'done' | 'warning' | 'duplicate' | 'failed' | 'changed';
	issues?: string[];
	local?: string[];
	batch?: boolean;
	original?: number;
	group?: number;
	missing?: string[];
	error?: string;
};

/** @param {ReturnType<typeof parseLegacy>} old Document lu sans ses marqueurs de classes.
 * @returns {Promise<string>} Même empreinte pour la détection et le transfert. */
async function fingerprint(old: ReturnType<typeof parseLegacy>) {
	const bytes = await crypto.subtle.digest(
		'SHA-256',
		new TextEncoder().encode(JSON.stringify(old))
	);
	return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** @param {string} receipt Reçu de transfert. @returns {Promise<number | undefined>} Copie effectivement publiée. */
async function published(receipt: string) {
	const { id } = JSON.parse(await readTextFile(receipt));
	if (Number.isSafeInteger(id) && (await exists(await v4Path('projects', id + '.json'))))
		return id as number;
}

/** @param {boolean} [resumeOnly] Ignore les copies déjà transférées, même supprimées ensuite.
 * @returns {Promise<object>} Projets privés dont la révision actuelle reste à transférer. */
export async function discover(resumeOnly = false) {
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
	if (sources.length) {
		const folder = await v4Path('migration');
		const receipts = new Set((await readDir(folder).catch(() => [])).map((f) => f.name));
		if (resumeOnly && receipts.size) {
			const completed = new Set<string>();
			for (const file of receipts) {
				if (!file.endsWith('.json')) continue;
				try {
					const saved = JSON.parse(await readTextFile(await join(folder, file)));
					if (Number.isSafeInteger(saved.id)) completed.add(saved.origin + '/' + saved.filename);
				} catch {
					// Un reçu illisible ne suffit pas à masquer un projet.
				}
			}
			return { sources: sources.filter((s) => !completed.has(s.origin + '/' + s.name)), denied };
		}
		if (receipts.size) {
			for (let i = sources.length - 1; i >= 0; i--) {
				try {
					const old = parseLegacy(await readTextFile(sources[i].path));
					const name = old.detail.id + '-' + (await fingerprint(old)) + '.json';
					if (receipts.has(name) && (await published(await join(folder, name))))
						sources.splice(i, 1);
				} catch {
					// Un fichier illisible reste visible pour que le transfert puisse signaler l’erreur.
				}
			}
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
				/** @param {string} raw Document à isoler. @param {object} [manifest] Lot de cette sauvegarde. @returns {Promise<void>} Copie hors de la bibliothèque. */
				async function stage(raw: string, manifest?: object) {
					const target = await join(folder, crypto.randomUUID() + '.tmp');
					await atomicWrite(target, raw);
					sources.push({
						origin: 'JSON / ZIP',
						name: path.split(/[\\/]/).pop()!,
						path: target,
						manifest
					});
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
					const batches: { id: number }[] =
						data.version === 2 && Array.isArray(data.batches) ? data.batches : [];
					if (!Array.isArray(entries) || !entries.length) throw Error('JSON');
					for (const item of entries) {
						const matches = batches.filter((b) => b?.id === item?.detail?.batchId);
						await stage(JSON.stringify(item), matches.length === 1 ? matches[0] : undefined);
					}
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
 * @returns {Promise<string>} Chemin d’origine sur ordinateur, copie des médias privés sur Android. */
async function media(path: string, source: Source, id: number, copies: Map<string, string>) {
	const cached = copies.get(path);
	if (cached) return cached;
	const normalized = path.replaceAll('\\', '/');
	if (
		!/^(?:[a-z]:)?\//i.test(normalized) ||
		normalized.startsWith('//') ||
		normalized.split('/').includes('..') ||
		!(await exists(path).catch(() => false))
	)
		return '';
	if (!isAndroid) return path;
	const root = source.root ?? (await appDataDir());
	if (
		!normalized
			.toLowerCase()
			.startsWith(root.replaceAll('\\', '/').replace(/\/$/, '').toLowerCase() + '/')
	)
		return path;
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
	const copies = new Map<string, string>();
	let staged: string | undefined;
	let destination: string | undefined;
	try {
		const raw = await readTextFile(source.path);
		const old = parseLegacy(raw);
		name = old.detail.name;
		progress(name);
		const hash = await fingerprint(old);
		const folder = await ProjectService.ensureFolder('migration');
		const prefix = old.detail.id + '-';
		const receipt = await join(folder, prefix + hash + '.json');
		if (await exists(receipt)) {
			const previous = await published(receipt);
			if (previous !== undefined) {
				await ProjectService.load(previous);
				return { name, id: previous, status: 'duplicate' };
			}
		} else if (!newCopy && source.root) {
			// Deux applications ou deux fichiers peuvent partager un identifiant historique.
			for (const entry of await readDir(folder)) {
				if (!entry.name.startsWith(prefix) || !entry.name.endsWith('.json')) continue;
				const saved = JSON.parse(await readTextFile(await join(folder, entry.name)));
				if (
					saved.origin === source.origin &&
					saved.filename === source.name &&
					Number.isSafeInteger(saved.id) &&
					(await exists(await v4Path('projects', saved.id + '.json')))
				)
					return { name, status: 'changed' };
			}
		}
		const id = await ProjectService.freshId();
		const { file, issues, local, batch } = await convertLegacy(old, id, installed, async (path) => {
			const filePath = await media(path, source, id, copies);
			if (!filePath) return;
			return invoke<{ width: number; height: number }>('get_video_dimensions', { filePath }).catch(
				() => undefined
			);
		});
		const missing: string[] = [];
		for (const asset of file.content.assets) {
			const path = await media(asset.filePath, source, id, copies);
			asset.exists = !!path;
			if (path) asset.filePath = path;
			else missing.push(String(asset.fileName || asset.filePath));
		}
		const result: Result = {
			original: old.detail.id,
			group: Number.isSafeInteger(old.detail.batchId) ? Number(old.detail.batchId) : undefined,
			id,
			name,
			issues,
			local,
			batch,
			missing,
			status: issues.length || missing.length || batch || local.length ? 'warning' : 'done'
		};
		const staging = await ProjectService.ensureFolder('migration/staging');
		staged = await join(staging, id + '.json');
		destination = await v4Path('projects', id + '.json');
		await atomicWrite(staged, JSON.stringify(file));
		// Le reçu ne devient effectif qu'à l'apparition du fichier final par renommage.
		await atomicWrite(
			receipt,
			JSON.stringify({ ...result, origin: source.origin, filename: source.name, hash })
		);
		try {
			await ProjectService.publishMigration(id);
		} catch (error) {
			await remove(receipt).catch(() => {});
			throw error;
		}
		return result;
	} catch (error) {
		// Seuls les fichiers créés ici peuvent être retirés avant la publication.
		if (staged) await remove(staged).catch(() => {});
		if (!destination || !(await exists(destination).catch(() => true))) {
			for (const path of copies.values()) await remove(path).catch(() => {});
		}
		return { name, status: 'failed', error: String(error) };
	}
}

/** Recrée seulement les lots complets dont chaque membre vient de la même bibliothèque.
 * @param {Source[]} sources Bibliothèques historiques.
 * @param {Result[]} results Copies créées pendant cette opération. @returns {Promise<void>} Liens vérifiés. */
export async function restoreGroups(sources: Source[], results: Result[]) {
	const groups = new Map<string | object, Result[]>();
	for (const [index, result] of results.entries()) {
		const { root, origin, manifest } = sources[index];
		if (!result.batch || !result.group || !result.id) continue;
		const path =
			manifest ??
			(root && origin === 'Quran Caption 3'
				? await join(root, 'batches', result.group + '.json')
				: undefined);
		if (!path) continue;
		if (!groups.has(path)) groups.set(path, []);
		groups.get(path)!.push(result);
	}
	for (const [path, items] of groups) {
		try {
			if (typeof path === 'string' && !(await exists(path))) continue;
			const old = typeof path === 'string' ? JSON.parse(await readTextFile(path)) : path;
			const ids = new Map(items.map((item) => [item.original, item.id!]));
			if (
				old.id !== items[0].group ||
				old.version !== 1 ||
				ids.size !== items.length ||
				old.projects.length !== ids.size
			)
				continue;
			const projects = old.projects.map((p: BatchProjectItem) => ({
				projectId: ids.get(p.projectId),
				projectName: p.projectName,
				reciter: p.reciter,
				order: p.order,
				source: { kind: p.source.kind, value: p.source.value },
				media: {
					assetId: p.media?.assetId,
					mode: p.media?.mode,
					status: p.media?.status === 'completed' ? 'completed' : 'pending',
					progress: p.media?.status === 'completed' ? 100 : 0
				}
			}));
			if (
				projects.some(
					(p: BatchProjectItem) =>
						!p.projectId ||
						!Number.isSafeInteger(p.order) ||
						!p.source.value ||
						!['file', 'url'].includes(p.source.kind)
				) ||
				new Set(projects.map((p: BatchProjectItem) => p.projectId)).size !== ids.size
			)
				continue;
			const id = Utilities.randomId();
			const batch = {
				id,
				version: 1,
				name: old.name,
				createdAt: old.createdAt,
				updatedAt: old.updatedAt,
				projects,
				selectedProjectIds: old.selectedProjectIds?.map((key: number) => ids.get(key))
			};
			const { imported } = await BatchService.importBatchesBackup(
				[batch],
				new Map([...ids.values()].map((project) => [project, id]))
			);
			if (imported)
				for (const item of items) {
					item.batch = false;
					if (!item.issues?.length && !item.missing?.length && !item.local?.length)
						item.status = 'done';
				}
		} catch {
			continue;
		}
	}
	if (groups.size) await ProjectService.loadUserProjectsDetails();
}
