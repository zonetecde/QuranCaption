import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import { getAppVersion, getUpdateTarget, isAndroid } from '$lib/platform/capabilities';
import { get, writable } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import type { ProjectFile } from '$lib/core/document';

type Notice = { id: number; created: number; reason: string };
type Restriction = {
	error: string;
	expires?: number;
	message?: string;
	minimum?: string;
	versions?: string[];
};
const storageKey = 'qc.community.notices';
export const toolRestriction = writable<Restriction | undefined>();
export const incoming = writable<{ reason: string; expires?: number | null; limit?: boolean }[]>(
	[]
);
export const notices = writable<Notice[]>([]);

/** @returns {Notice[]} Les avis restent consultables après réouverture de l’application. */
export function storedNotices(): Notice[] {
	try {
		const list = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
		return Array.isArray(list)
			? list.filter(
					(n) =>
						Number.isSafeInteger(n?.id) &&
						typeof n.reason === 'string' &&
						Number.isFinite(n.created)
				)
			: [];
	} catch {
		return [];
	}
}

/** @returns {Promise<object>} Métadonnées natives communes au chat, aux lots et au cache. */
export async function communityContext() {
	const [version, target] = await Promise.all([
		getAppVersion().catch(() => undefined),
		getUpdateTarget().catch(() => null)
	]);
	return {
		version,
		os: target?.platform ?? (isAndroid ? 'android' : 'desktop'),
		noticeAfter: storedNotices().at(-1)?.id ?? 0
	};
}

/** Erreur de service traduite et distincte d’une réponse du modèle. */
export class CommunityDenied extends Error {
	/** @param {string} message Message traduit. @param {Restriction} [restriction] Motif et délai propres à cette demande. */
	constructor(
		message: string,
		readonly restriction?: Restriction
	) {
		super(message);
	}
}
/** Permet de proposer les lots précédents uniquement en cas de plafond atteint. */
export class CommunityLimit extends CommunityDenied {}
export class CommunityRefusal extends Error {}
export const usageRevision = writable(0);

/** @param {'chat'|'tool'} task Interface active. @param {Response} response Réponse HTTP. @param {boolean} [background] Erreur à afficher dans la tâche.
 * @returns {Promise<any>} Transmet uniquement les avis administratifs reçus et les erreurs connues. */
export async function communityResponse(
	task: 'chat' | 'tool',
	response: Response,
	background = false
) {
	const data = await response.json().catch(() => null);
	const copy = get(LL).editor.manualAi;
	if (Array.isArray(data?.notices) && data.notices.length) {
		const history = storedNotices();
		const fresh: Notice[] = data.notices.filter(
			(n: Notice) =>
				Number.isSafeInteger(n?.id) &&
				n.id > (history.at(-1)?.id ?? 0) &&
				Number.isFinite(n.created) &&
				typeof n.reason === 'string'
		);
		if (fresh.length) {
			const next = [...history, ...fresh];
			localStorage.setItem(storageKey, JSON.stringify(next));
			notices.set(next);
			incoming.update((queue) => [...queue, ...fresh]);
		}
	}
	if (!response.ok) {
		if (response.status === 422 && data?.error === 'refused')
			throw new CommunityRefusal(copy.trimRefused());
		const limited = response.status === 429;
		const messages: Record<string, string> = {
			provider: copy.providerLimit(),
			limit: copy.individualLimit(),
			maintenance: copy.maintenance(),
			suspended: data?.expires ? copy.suspended() : copy.banned(),
			disabled: copy.disabledFeature(),
			platform: copy.disabledPlatform(),
			update: copy.updateRequired(),
			capacity: copy.capacity(),
			deployment: copy.deployment(),
			concurrent: copy.concurrent(),
			quota: limited ? copy.rateLimit() : copy.quota()
		};
		let code = data?.error;
		if (
			limited &&
			(code === 'quota' || typeof code !== 'string' || !Object.hasOwn(messages, code))
		) {
			code = ['capacity', 'deployment', 'concurrent'].includes(data?.reason)
				? data.reason
				: 'quota';
		}
		if (typeof code === 'string' && Object.hasOwn(messages, code)) {
			const reason = typeof data?.message === 'string' ? data.message.slice(0, 600) : '';
			if (code === 'limit' && !background) {
				incoming.update((queue) =>
					queue.some((n) => n.limit) ? queue : [...queue, { reason: '', limit: true }]
				);
			} else if (code === 'suspended') {
				const expires = data.expires ?? null;
				incoming.update((queue) =>
					queue.some((n) => n.expires === expires && n.reason === reason)
						? queue
						: [...queue, { reason, expires }]
				);
			}
			const message = [messages[code], reason, limited ? '(HTTP 429)' : '']
				.filter(Boolean)
				.join(' ');
			let expires = Number.isFinite(data?.expires) ? data.expires : undefined;
			if (limited && !expires) {
				const retry = response.headers.get('Retry-After');
				if (retry) {
					const at = /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry);
					if (Number.isFinite(new Date(at).getTime())) expires = at;
				}
			}
			const restriction = {
				error: code,
				message,
				expires,
				minimum: data?.minimum,
				versions: data?.versions
			};
			if (task === 'tool') toolRestriction.set(restriction);
			// Un 429 sans motif ne suffit pas à conclure qu’un lot a atteint son plafond.
			if (
				code === 'limit' ||
				code === 'provider' ||
				(code === 'quota' && (!limited || data?.reason === 'installation'))
			)
				throw new CommunityLimit(message, restriction);
			throw new CommunityDenied(message, restriction);
		}
		throw new Error(
			data?.error === 'unavailable' || response.status >= 500
				? copy.unavailable()
				: response.status === 403
					? copy.access()
					: [410, 404].includes(response.status)
						? copy.expired()
						: copy.invalid()
		);
	}
	if (task === 'tool') toolRestriction.set(undefined);
	if (!data) throw new Error(copy.invalid());
	return data;
}

export type AccessMethod = 'personal' | 'manual' | 'community';
export const batchPositions = writable(new Map<string, number>());
export type CommunityReceipt = {
	finish?: (valid?: boolean, reasons?: ReadonlySet<string>) => void;
};
export type CommunityProgress = {
	position?: number;
	summary?: string;
	phase?: 'thinking' | 'writing';
};
export type CommunityRequest = {
	id: string;
	thread: string;
	revision: number;
	task: 'chat' | 'tool';
	message: string;
	context: Record<string, unknown>;
	project?: ProjectFile;
	images?: string[];
	routes?: string[];
	targets?: string[];
};
export const consentKey = 'qc.community.consent.1';

/** @returns {string} Identité et preuve aléatoire propres à cette installation. */
export function installation(): string {
	let auth = localStorage.getItem('qc.community.installation');
	if (!auth) {
		auth =
			crypto.randomUUID() +
			'.' +
			Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
				b.toString(16).padStart(2, '0')
			).join('');
		localStorage.setItem('qc.community.installation', auth);
	}
	return auth;
}

// Deux places ordinaires. Un lot ne doit pas empêcher le premier chat de joindre le serveur.
export const COMMUNITY_CONCURRENCY = 2;
const active = new Set<{ priority: number }>();
const waiting = new Map<() => void, { priority: number; rank: number }>();

/** @returns {void} Attribue les places libres en respectant l’âge et la priorité de chaque demande. */
function dispatchLocal() {
	for (const [start, { priority }] of [...waiting].sort((a, b) => a[1].rank - b[1].rank)) {
		if (active.size > COMMUNITY_CONCURRENCY) break;
		if (
			active.size === COMMUNITY_CONCURRENCY &&
			(priority !== 0 ||
				![...active].some((t) => t.priority === 2) ||
				[...active].some((t) => !t.priority))
		)
			continue;
		start();
	}
}

/** @param {number} priority Classe de priorité locale.
 * @param {AbortSignal} signal Annulation de cette demande.
 * @returns {Promise<() => void>} Libération de la place, y compris si un lot finit avant le chat. */
async function acquireSlot(priority: number, signal: AbortSignal): Promise<() => void> {
	signal.throwIfAborted();
	const slot = { priority };
	await new Promise<void>((resolve, reject) => {
		/** @returns {void} Retire uniquement la demande annulée. */
		function cancel() {
			waiting.delete(start);
			reject(signal.reason);
		}
		/** @returns {void} Réserve une place avant de réveiller la demande. */
		function start() {
			waiting.delete(start);
			signal.removeEventListener('abort', cancel);
			active.add(slot);
			resolve();
		}
		waiting.set(start, { priority, rank: Date.now() + priority * 20000 });
		signal.addEventListener('abort', cancel, { once: true });
		dispatchLocal();
	});
	return () => {
		active.delete(slot);
		dispatchLocal();
	};
}

/** @param {number} delay Délai en millisecondes.
 * @param {AbortSignal} signal Annulation de cette demande.
 * @returns {Promise<void>} Interrompt aussi l'attente entre deux requêtes. */
function waitForRetry(delay: number, signal: AbortSignal): Promise<void> {
	signal.throwIfAborted();
	return new Promise<void>((resolve) => {
		const timer = setTimeout(done, delay);
		/** @returns {void} Libère la minuterie dès l'annulation. */
		function done() {
			clearTimeout(timer);
			signal.removeEventListener('abort', done);
			resolve();
		}
		signal.addEventListener('abort', done, { once: true });
	});
}

/**
 * @param {Response} response Refus du serveur avant la prise en charge de la demande.
 * @param {number} attempt Nombre d'attentes précédentes.
 * @returns {Promise<number>} Délai en millisecondes, ou zéro pour un refus définitif.
 */
async function communityRetryDelay(response: Response, attempt: number): Promise<number> {
	const data = await response
		.clone()
		.json()
		.catch(() => null);
	if (
		data?.error !== 'quota' ||
		!['capacity', 'concurrent', 'deployment', 'installation'].includes(data.reason)
	)
		return 0;
	const retry = response.headers.get('Retry-After');
	const until =
		retry && /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry ?? '');
	const backoff = Math.min(1000 * 2 ** attempt, 10000) + Math.random() * 500;
	return Math.max(backoff, (until || 0) - Date.now(), (Number(data.expires) || 0) - Date.now());
}

/** @param {CommunityRequest} input Instantané lié au fil.
 * @param {AbortSignal} signal Annulation explicite.
 * @param {(progress: CommunityProgress) => void} [onPending] Demande reçue.
 * @param {boolean} [background] Erreurs affichées dans la tâche.
 * @param {CommunityReceipt} [receipt] Validation locale jointe au retrait du résultat.
 * @returns {Promise<unknown>} Résultat complet à vérifier par le consommateur.
 */
export async function community(
	input: CommunityRequest,
	signal: AbortSignal,
	onPending?: (progress: CommunityProgress) => void,
	background = false,
	receipt?: CommunityReceipt
): Promise<unknown> {
	const copy = get(LL).editor.manualAi;
	if (!localStorage.getItem(consentKey)) throw new Error(copy.access());
	const native = await communityContext();
	const body = JSON.stringify({
		...input,
		context: {
			...input.context,
			...native,
			version: native.version ?? input.context.version,
			resultOnly: true
		},
		version: 1,
		consent: true
	});
	if (
		/"(?:api[_-]?key|openAiApiKey|password|access_token|authorization|refresh_token|secret)"\s*:/i.test(
			body
		)
	)
		throw new Error(copy.invalid());
	const headers = { Authorization: 'Bearer ' + installation() };
	const url = 'https://api.qurancaption.com/community/' + input.id;
	/** @returns {void} Arrête uniquement la tâche possédée. */
	function stop() {
		void fetch(url, { method: 'DELETE', headers }).catch(() => {});
	}
	const batch = !!input.context.batchId;
	const operation =
		input.task === 'chat'
			? 'dotty'
			: typeof input.context.kind === 'string'
				? input.context.kind
				: 'community';
	const startedAt = Date.now();
	let step = 'request';
	let code: string | undefined;
	let httpStatus: number | undefined;
	const release = await acquireSlot(input.task === 'chat' ? 0 : batch ? 2 : 1, signal);
	signal.addEventListener('abort', stop, { once: true });
	try {
		let first = true;
		let retries = 0;
		const deadline = Date.now() + 240_000;
		let failures = 0;
		let pendingUntil: number | undefined;
		for (;;) {
			signal.throwIfAborted();
			step = first ? 'request' : 'wait';
			let response;
			try {
				response = await fetch(
					url,
					first
						? {
								method: 'POST',
								headers: { ...headers, 'Content-Type': 'application/json' },
								body,
								signal
							}
						: { headers, signal }
				);
				failures = 0;
			} catch {
				signal.throwIfAborted();
				if (++failures > 3) {
					code = 'network';
					throw new Error(copy.network());
				}
				await waitForRetry(1500, signal);
				continue;
			}
			// Seul un POST refusé peut attendre. Un lot déjà accepté reste en lecture seule.
			if (first && response.status === 429) {
				const delay = await communityRetryDelay(response, retries++);
				if (delay > 0 && Date.now() + delay <= deadline) {
					await waitForRetry(delay, signal);
					continue;
				}
			}
			httpStatus = response.status;
			code = response.ok ? 'invalid_response' : undefined;
			const data = await communityResponse(input.task, response, background);
			httpStatus = code = undefined;
			if (response.status === 202) {
				first = false;
				const { progress } = data;
				const position =
					Number.isSafeInteger(progress?.position) && progress.position > 0
						? Number(progress.position)
						: undefined;
				// L’API fixe la durée totale de la tâche. Un délai de secours couvre les anciens serveurs.
				pendingUntil ??=
					Date.now() +
					(Number.isSafeInteger(data.remainingMs) && data.remainingMs >= 0
						? Number(data.remainingMs)
						: 15 * 60_000);
				if (Date.now() >= pendingUntil) {
					stop();
					code = 'expired';
					throw new Error(copy.expired());
				}
				if (batch) {
					batchPositions.update((positions) => {
						if (position) positions.set(input.id, position);
						else positions.delete(input.id);
						return positions;
					});
				}
				signal.throwIfAborted();
				onPending?.({
					position,
					summary: typeof progress?.summary === 'string' ? progress.summary : undefined,
					phase: progress?.phase
				});
				await waitForRetry(position ? 1500 : 850, signal);
				continue;
			}

			step = 'response';
			code = 'invalid_response';
			if (
				data.version !== 1 ||
				data.id !== input.id ||
				data.thread !== input.thread ||
				data.revision !== input.revision ||
				data.projectId !== (input.project?.detail.id ?? null) ||
				data.result == null
			)
				throw new Error(copy.invalid());
			signal.throwIfAborted();
			if (receipt) {
				receipt.finish = (valid, reasons) => {
					delete receipt.finish;
					if (valid === undefined) return stop();
					if (!valid && !signal.aborted)
						for (const code of reasons?.size ? reasons : ['invalid_response'])
							AnalyticsService.diagnose(operation, 'validate', undefined, {
								mode: 'community',
								startedAt,
								code,
								attempt: input.context.retryOf ? 2 : 1
							});
					void fetch(url + '?validation=' + (valid ? 'valid' : 'invalid'), {
						method: 'DELETE',
						headers
					}).catch(() => {});
				};
			} else stop();
			return data.result;
		}
	} catch (error) {
		if (!signal.aborted)
			AnalyticsService.diagnose(operation, step, error, {
				mode: 'community',
				startedAt,
				code: error instanceof CommunityRefusal ? 'model_refused' : code,
				httpStatus,
				attempt: input.context.retryOf ? 2 : 1
			});
		throw error;
	} finally {
		signal.removeEventListener('abort', stop);
		if (batch)
			batchPositions.update((positions) => {
				positions.delete(input.id);
				return positions;
			});
		release();
		usageRevision.update((n) => n + 1);
	}
}
