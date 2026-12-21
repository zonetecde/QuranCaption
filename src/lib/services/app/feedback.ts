import type { Project } from '$lib/classes/project/Project';
import { encodeProject } from '$lib/editor/session/projectFile';
import { readProjectFile } from '$lib/core/document';
import { VersionService } from './VersionService.svelte';
import { withSelectedFile } from '$lib/platform/files';
import { convertFileSrc } from '@tauri-apps/api/core';

export type FeedbackType = 'bug' | 'idea' | 'review';
export const platform =
	import.meta.env.TAURI_ENV_PLATFORM || globalThis.navigator?.platform || 'desktop';
const MiB = 1024 ** 2;

/** @returns {Draft} Brouillon privé de cette ouverture des paramètres. */
export function createDraft() {
	return {
		id: crypto.randomUUID(),
		values: {} as Record<string, string>,
		rating: 0,
		files: [] as File[],
		busy: false,
		sent: false,
		error: '' as '' | 'limit' | 'prepare' | 'error'
	};
}
export type Draft = ReturnType<typeof createDraft>;

/** @param {Project} project Projet actif. @returns {Blob} Copie V4 sans chemins locaux ni identifiants privés. */
export function reportProject(project: Project) {
	const file = encodeProject(project);
	for (const asset of file.content.assets) asset.metadata = {};
	const json = JSON.stringify(file, (key, value) => {
		if (
			/password|authorization|accessToken|refreshToken|apiKey|secret|cookie|sourceUrl|exportFolder|^token$|^headers$/i.test(
				key
			)
		)
			return undefined;
		if (
			typeof value === 'string' &&
			(/path$|folder$|directory$/i.test(key) || /^(?:file|content|asset):\/\//i.test(value))
		)
			return value.split(/[\\/]/).pop()?.split(/[?#]/)[0] ?? '';
		return value;
	});
	readProjectFile(JSON.parse(json), [project.kind]);
	return new Blob([json], { type: 'application/json' });
}

/** @param {Draft} draft Sélection. @param {File[]} incoming Fichiers explicitement choisis. @returns {void} */
export function attach(draft: Draft, incoming: File[]) {
	const files = [...draft.files, ...incoming];
	if (
		files.length > 6 ||
		files.some((f) => !f.size || f.size > 96 * MiB) ||
		files.reduce((sum, f) => sum + f.size, 0) > 160 * MiB
	) {
		draft.error = 'limit';
		return;
	}
	draft.error = '';
	draft.files = files;
}
/** @param {Draft} draft Sélection. @param {string[]} paths Chemins natifs ou URI Android. @returns {Promise<void>} */
export async function attachPaths(draft: Draft, paths: string[]) {
	if (draft.busy || draft.sent) return;
	if (paths.length + draft.files.length > 6) {
		draft.error = 'limit';
		return;
	}
	draft.busy = true;
	try {
		for (const path of paths) {
			const file = await withSelectedFile(path, async (local) => {
				const response = await fetch(convertFileSrc(local));
				if (!response.ok) throw Error();
				if (Number(response.headers.get('content-length')) > 96 * MiB) {
					await response.body?.cancel();
					throw new RangeError();
				}
				return new File([await response.blob()], local.split(/[\\/]/).pop() || 'attachment');
			});
			attach(draft, [file]);
			if (draft.error) break;
		}
	} catch (e) {
		draft.error = e instanceof RangeError ? 'limit' : 'prepare';
	} finally {
		draft.busy = false;
	}
}

/** @param {FeedbackType} type Formulaire. @param {Draft} draft Saisie validée. @param {string} source Origine.
 * @param {Project|null} owner Projet à l'ouverture. @param {Function} current Contexte Toujours actif.
 * @returns {Promise<void>} Envoie seulement après validation et contrôle de l'identité. */
export async function deliver(
	type: FeedbackType,
	draft: Draft,
	source: string,
	owner: Project | null,
	current: () => Project | null
) {
	if (draft.busy || draft.sent) return;
	draft.busy = true;
	draft.error = '';
	let prepared = false;
	try {
		const version = await VersionService.getAppVersion();
		if (owner !== current()) throw Error();
		const report = {
			...draft.values,
			type,
			id: draft.id,
			email: draft.values.email.trim(),
			source,
			platform,
			version,
			context: owner ? 'project' : 'home',
			kind: owner?.kind,
			rating: type === 'review' ? draft.rating : undefined
		};
		const body = new FormData();
		const meta = JSON.stringify(report);
		body.append('report', meta);
		if (type === 'bug') {
			const project = owner ? reportProject(owner) : null;
			if (
				(project?.size ?? 0) > 32 * MiB ||
				draft.files.reduce((n, f) => n + f.size, (project?.size ?? 0) + new Blob([meta]).size) >
					160 * MiB
			) {
				draft.error = 'limit';
				return;
			}
			if (project) body.append('project', project, 'project.json');
			for (const file of draft.files) body.append('attachment', file);
		}
		if (owner !== current()) throw Error();
		prepared = true;
		const response = await fetch('https://api.qurancaption.com/feedback', {
			method: 'POST',
			body,
			credentials: 'omit',
			redirect: 'error',
			referrerPolicy: 'no-referrer',
			signal: AbortSignal.timeout(300000)
		});
		if (response.status === 413) {
			draft.error = 'limit';
			return;
		}
		if (!response.ok || (await response.json()).id !== draft.id) throw Error();
		draft.sent = true;
		draft.files = [];
		draft.values = {};
	} catch {
		draft.error = prepared ? 'error' : 'prepare';
	} finally {
		draft.busy = false;
	}
}
