import { get } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import type { ProjectFile } from '$lib/core/document';

export type AccessMethod = 'personal' | 'manual' | 'community';
export type CommunityProgress = { summary?: string; phase?: 'thinking' | 'writing' };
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

/** @param {CommunityRequest} input Instantané lié au fil.
 * @param {AbortSignal} signal Annulation explicite.
 * @param {(progress: CommunityProgress) => void} [onPending] Demande reçue.
 * @returns {Promise<unknown>} Résultat complet à vérifier par le consommateur.
 */
export async function community(
	input: CommunityRequest,
	signal: AbortSignal,
	onPending?: (progress: CommunityProgress) => void
): Promise<unknown> {
	const copy = get(LL).editor.manualAi;
	if (!localStorage.getItem(consentKey)) throw new Error(copy.access());
	const body = JSON.stringify({ ...input, version: 1, consent: true });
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
	signal.addEventListener('abort', stop, { once: true });
	try {
		let first = true;
		let failures = 0;
		for (let i = 0; i < 240; i++) {
			signal.throwIfAborted();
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
				if (++failures > 3) throw new Error(copy.network());
				await new Promise((resolve) => setTimeout(resolve, 1500));
				continue;
			}
			if (!response.ok)
				throw new Error(
					response.status === 403
						? copy.access()
						: response.status === 429
							? copy.quota()
							: [410, 404].includes(response.status)
								? copy.expired()
								: response.status >= 500
									? copy.unavailable()
									: copy.invalid()
				);
			if (response.status === 202) {
				first = false;
				const { progress } = await response.json();
				signal.throwIfAborted();
				onPending?.({
					summary: typeof progress?.summary === 'string' ? progress.summary : undefined,
					phase: progress?.phase
				});
				await new Promise((resolve) => setTimeout(resolve, 850));
				continue;
			}
			const data = await response.json();
			if (
				data.version !== 1 ||
				data.id !== input.id ||
				data.thread !== input.thread ||
				data.revision !== input.revision ||
				data.projectId !== (input.project?.detail.id ?? null) ||
				!data.usage?.length ||
				!data.usage.every(
					(call: { model: string; effort: string }) =>
						call.model === 'gpt-6-luna' && ['low', 'medium', 'high'].includes(call.effort)
				)
			)
				throw new Error(copy.invalid());
			signal.throwIfAborted();
			stop();
			return data.result;
		}
		throw new Error(copy.expired());
	} finally {
		signal.removeEventListener('abort', stop);
	}
}
