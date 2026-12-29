import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import type Settings from '$lib/classes/settings/Settings.svelte';
import { reportSettings } from './reportSettings';
import type { Project } from '$lib/classes/project/Project';
import { timelineStreams } from '$lib/classes/timeline/tracks/AssetTrack.svelte';
import { encodeProject } from '$lib/editor/session/projectFile';
import { readProjectFile } from '$lib/core/document';
import { VersionService } from './VersionService.svelte';
import { withSelectedFile } from '$lib/platform/files';
import { convertFileSrc } from '@tauri-apps/api/core';

export type FeedbackType = 'bug' | 'idea' | 'review';
export const platform =
	import.meta.env.TAURI_ENV_PLATFORM || globalThis.navigator?.platform || 'desktop';
const MiB = 1024 ** 2;

// Même règle que z.email() sur le serveur.
const emailPattern =
	/^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

/** @param {string} email Adresse saisie. @returns {boolean} Adresse acceptée par le formulaire. */
export function validEmail(email = '') {
	return email.trim().length <= 254 && emailPattern.test(email.trim());
}

/** @returns {Draft} Brouillon en mémoire, sans écriture sur disque. */
export function createDraft() {
	return {
		id: crypto.randomUUID(),
		values: {} as Record<string, string>,
		rating: 0,
		checked: false,
		files: [] as File[],
		busy: false,
		sent: false,
		field: '',
		retryAfter: 0,
		pending: null as null | {
			body: FormData;
			values: string;
			files: File[];
			owner: Project | null;
			homeProjectId?: number;
		},
		error: '' as
			| ''
			| 'limit'
			| 'prepare'
			| 'error'
			| 'conflict'
			| 'fileRejected'
			| 'projectRejected'
			| 'badReport'
			| 'rate'
			| 'storageFull'
			| 'serverError'
			| 'timedOut'
	};
}
export type Draft = ReturnType<typeof createDraft>;

/** @param {Project} project Projet actif. @returns {Blob} Copie V4 sans chemins locaux ni identifiants privés. */
export function reportProject(project: Project) {
	const file = encodeProject(project);
	for (const [i, asset] of file.content.assets.entries()) {
		const media = project.content.assets[i];
		asset.metadata = Array.isArray(media.metadata.timelineStreams)
			? {
					timelineStreams: timelineStreams(media).map(
						({ type, startMs, durationMs, sourceStartMs }) => ({
							type,
							startMs,
							durationMs,
							sourceStartMs: sourceStartMs ?? undefined
						})
					)
				}
			: {};
	}
	const json = JSON.stringify(file, (key, value) => {
		if (
			/password|authorization|accessToken|refreshToken|apiKey|secret|cookie|sourceUrl|exportFolder|^token$|^headers$/i.test(
				key
			)
		)
			return undefined;
		if (
			typeof value === 'string' &&
			(/path$|folder$|directory$/i.test(key) || /^(?:file|content|asset|https?):\/\//i.test(value))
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

/**
 * @param {Draft} draft Saisie actuelle.
 * @param {FeedbackType} type Formulaire.
 * @param {NonNullable<Draft['pending']>} pending Envoi dont la réponse est incertaine.
 * @returns {boolean} Les objets File sont immuables, même si deux fichiers ont le même nom et la même taille.
 */
function sameSubmission(draft: Draft, type: FeedbackType, pending: NonNullable<Draft['pending']>) {
	return (
		pending.values === JSON.stringify([type, draft.values, draft.rating]) &&
		pending.files.length === draft.files.length &&
		pending.files.every((file, i) => draft.files[i] === file)
	);
}

/** @param {FeedbackType} type Formulaire. @param {Draft} draft Saisie validée. @param {string} source Origine.
 * @param {Project|null} owner Projet à l'ouverture. @param {Function} current Contexte Toujours actif.
 * @param {Settings} [settings] Préférences actives requises pour les bugs.
 * @param {number} [homeProjectId] Dernier projet affiché dans le formulaire depuis l’accueil.
 * @returns {Promise<void>} Envoie seulement après validation et contrôle de l'identité. */
export async function deliver(
	type: FeedbackType,
	draft: Draft,
	source: string,
	owner: Project | null,
	current: () => Project | null,
	settings?: Settings,
	homeProjectId?: number
) {
	if (draft.busy || draft.sent) return;
	if (owner !== current() || (draft.pending && draft.pending.owner !== owner)) {
		draft.error = 'prepare';
		return;
	}
	draft.field = '';
	draft.retryAfter = 0;
	if (!validEmail(draft.values.email)) {
		draft.field = 'email';
		draft.error = 'badReport';
		return;
	}
	const previous = draft.pending;
	if (
		previous &&
		(previous.homeProjectId !== homeProjectId || !sameSubmission(draft, type, previous))
	) {
		draft.error = 'conflict';
		return;
	}
	const id = draft.id;
	draft.busy = true;
	draft.error = '';
	let prepared = false;
	try {
		if (!previous) {
			const version = await VersionService.getAppVersion();
			let project = owner;
			if (type === 'bug' && !owner && homeProjectId !== undefined) {
				const { ProjectService } = await import('$lib/services/project/ProjectService');
				project = await ProjectService.load(homeProjectId);
				if (project.detail.id !== homeProjectId) throw Error();
			}
			if (owner !== current()) throw Error();
			const values = JSON.stringify([type, draft.values, draft.rating]);
			const files = [...draft.files];
			const report = {
				...draft.values,
				type,
				id: draft.id,
				email: draft.values.email.trim(),
				source,
				platform,
				version,
				context: project ? 'project' : 'home',
				kind: project?.kind,
				rating: type === 'review' ? draft.rating : undefined
			};
			const body = new FormData();
			const meta = JSON.stringify(report);
			body.append('report', meta);
			if (type === 'bug') {
				if (!settings) throw Error();
				const diagnostics = reportSettings(settings);
				const attachment = project ? reportProject(project) : null;
				if (
					(attachment?.size ?? 0) > 32 * MiB ||
					draft.files.reduce(
						(n, f) => n + f.size,
						(attachment?.size ?? 0) + diagnostics.size + new Blob([meta]).size
					) >
						160 * MiB
				) {
					draft.error = 'limit';
					return;
				}
				if (attachment) body.append('project', attachment, 'project.json');
				body.append('attachment', diagnostics, 'qc-settings.json');
				for (const file of files) body.append('attachment', file);
			}
			if (owner !== current()) throw Error();
			draft.pending = { values, files, owner, homeProjectId, body };
		}
		const pending = draft.pending!;
		prepared = true;
		const response = await fetch('https://api.qurancaption.com/feedback', {
			method: 'POST',
			body: pending.body,
			credentials: 'omit',
			redirect: 'error',
			referrerPolicy: 'no-referrer',
			signal: AbortSignal.timeout(300000)
		});
		const data = await response.json().catch(() => null);
		if (draft.id !== id || owner !== current()) throw Error();
		if (!response.ok) {
			AnalyticsService.diagnose('feedback', 'response', undefined, { httpStatus: response.status });
			if ([400, 413, 415, 422, 429, 507].includes(response.status)) draft.pending = null;
			switch (response.status) {
				case 409:
					draft.error = 'conflict';
					break;
				case 413:
					draft.error = 'limit';
					break;
				case 429:
					draft.error = 'rate';
					draft.retryAfter = Math.max(
						0,
						Number(data?.retryAfter ?? response.headers.get('Retry-After')) || 0
					);
					break;
				case 507:
					draft.error = 'storageFull';
					break;
				case 408:
				case 504:
					draft.error = 'timedOut';
					break;
				case 400:
				case 415:
				case 422:
					draft.field = typeof data?.field === 'string' ? data.field : '';
					draft.error =
						data?.error === 'fileRejected' || data?.error === 'projectRejected'
							? data.error
							: 'badReport';
					break;
				default:
					draft.error = 'serverError';
			}
			return;
		}
		if (data?.id !== id) {
			draft.error = 'serverError';
			return;
		}
		if (!sameSubmission(draft, type, pending)) {
			draft.error = 'conflict';
			return;
		}
		draft.pending = null;
		draft.sent = true;
		draft.files = [];
		draft.values = {};
	} catch (e) {
		if (draft.id === id && owner === current())
			AnalyticsService.diagnose('feedback', prepared ? 'request' : 'prepare', e);
		if (draft.id === id)
			draft.error =
				!prepared || owner !== current()
					? 'prepare'
					: e instanceof Error && e.name === 'TimeoutError'
						? 'timedOut'
						: 'error';
	} finally {
		if (draft.id === id) draft.busy = false;
	}
}
