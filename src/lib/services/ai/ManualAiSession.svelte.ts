import { AnalyticsService } from '$lib/services/app/AnalyticsService';
import {
	community,
	CommunityLimit,
	CommunityRefusal,
	consentKey,
	type AccessMethod,
	type CommunityProgress,
	type CommunityReceipt
} from './community';

import { invoke } from '@tauri-apps/api/core';
import { get } from 'svelte/store';
import type { TranslationFunctions } from '$lib/i18n/i18n-types';
import LL from '$lib/i18n/i18n-svelte';

type ManualAiCopy = TranslationFunctions['editor']['manualAi'];
export type ManualAiStep = {
	prompt: string;
	response: string;
	error: string;
	status: 'waiting' | 'valid';
};
type ManualAiRequest<T> = {
	request: Record<string, unknown>;
	validate: (response: unknown, onIssue?: (code: string) => void) => T;
	prompt?: string;
	trims?: object[];
};

/**
 * Résout les libellés du parcours manuel dans la langue active.
 * @returns {ManualAiCopy} Textes localisés.
 */
function getManualAiCopy(): ManualAiCopy {
	return get(LL).editor.manualAi;
}

/**
 * Décode la réponse en ne corrigeant les erreurs de formatage qu'en cas d'échec.
 * @param {string} json Objet JSON extrait de la réponse.
 * @returns {{ requestId?: unknown; result?: unknown }} Enveloppe décodée.
 */
function parseManualAiJson(json: string): { requestId?: unknown; result?: unknown } {
	try {
		return JSON.parse(json);
	} catch {
		const formatted = json.replace(/\\[ \t]*\r?\n/g, '\n').replace(/^([ \t]*)&#x20;/gim, '$1 ');
		try {
			return JSON.parse(formatted);
		} catch {
			// Le premier essai préserve les guillemets et antislashs déjà valides.
			const escaped = formatted.replace(/(?<!\\)\\\\"/g, '\\"');
			try {
				return JSON.parse(escaped);
			} catch {
				return JSON.parse(
					escaped.replace(
						/("text"\s*:\s*")((?:\\.|(?!"\s*:)[^\\}\r\n])*?)"(?=\s*})/g,
						/**
						 * Échappe les guillemets du texte sans absorber d'accolade ou de clé JSON.
						 * @param {string} _match Champ text complet.
						 * @param {string} prefix Clé et guillemet ouvrant.
						 * @param {string} text Contenu avec ses échappements existants.
						 * @returns {string} Champ text aux guillemets échappés.
						 */
						(_match: string, prefix: string, text: string) =>
							`${prefix}${text.replace(/\\([\s\S])|(")/g, '\\$1$2')}"`
					)
				);
			}
		}
	}
}

/** Maintient les réponses manuelles en mémoire jusqu'à leur validation ou l'annulation. */
export class ManualAiSession {
	method = $state<AccessMethod>('manual');
	activity = $state<CommunityProgress>({});
	startedAt = $state(0);
	needsConsent = $state(false);
	private controller?: AbortController;
	batchId?: string;
	private thread = '';
	partial = $state(false);
	trimWarning = $state<'trimRefused' | 'partialTrims' | ''>('');
	background = false;
	/** @returns {AbortSignal} Signal de la demande communautaire en cours. */
	get signal() {
		return this.controller!.signal;
	}
	review = $state<string[]>([]);
	/** @param {string[]} [preview] Aperçu des versets ordonnés. @returns {Promise<void>} Attend l'accord avant les traitements qui appliquent directement les lots. */
	async confirm(preview?: string[]): Promise<void> {
		if (this.method !== 'community') return;
		if (!this.active) throw new DOMException('', 'AbortError');
		this.activity = {};
		this.review =
			preview ?? this.steps.filter((step) => step.status === 'valid').map((step) => step.response);
		try {
			await new Promise<void>((resolve, reject) =>
				this.pending.set(-1, { accept: resolve, reject })
			);
			this.controller?.signal.throwIfAborted();
		} finally {
			this.pending.delete(-1);
			this.review = [];
		}
	}
	/** @param {AccessMethod} method Méthode initiale du parcours. @param {string} action Fonction dont le solde est affiché. */
	constructor(
		method: AccessMethod = 'manual',
		readonly action = ''
	) {
		this.selectMethod(method);
	}

	/** @param {AccessMethod} method Onglet actif, même avant accord. @returns {void} */
	selectMethod(method: AccessMethod): void {
		this.method = method;
		this.needsConsent = method === 'community' && !localStorage.getItem(consentKey);
	}

	steps = $state<ManualAiStep[]>([]);
	active = $state(false);
	ready = $state(false);
	totalSteps = $state(0);
	private completed = new Map<string, { result: unknown }>();
	private pending = new Map<number, { accept: () => void; reject: (error: Error) => void }>();

	/** Retourne la progression des réponses attendues. @returns {number} Pourcentage validé. */
	get progress(): number {
		let valid = 0;
		for (const step of this.steps) if (step.status === 'valid') valid++;
		return this.totalSteps
			? Math.round((valid / this.totalSteps) * 100)
			: this.review.length
				? 100
				: 0;
	}

	/** Réinitialise les réponses avant une nouvelle préparation. @returns {void} */
	start(): void {
		this.cancel();
		this.partial = false;
		this.trimWarning = '';
		this.steps = [];
		this.totalSteps = 0;
		this.ready = false;
		this.active = true;
		if (this.method === 'community') {
			this.startedAt = Date.now();
			this.controller = new AbortController();
			this.thread = crypto.randomUUID();
		}
	}

	/** Termine la préparation sans appliquer les résultats au projet. @returns {void} */
	finish(): void {
		this.completed.clear();
		this.active = false;
		this.ready = true;
	}

	/** Annule l'attente sans appliquer de réponse partielle. @returns {void} */
	cancel(): void {
		this.controller?.abort();
		this.activity = {};
		this.controller = undefined;
		this.active = false;
		this.ready = false;
		for (const reply of this.pending.values()) reply.reject(new DOMException('', 'AbortError'));
		this.pending = new Map();
	}

	/**
	 * Vérifie la réponse du prompt sélectionné.
	 * @param {number} index Index du prompt, par défaut le dernier.
	 * @returns {void}
	 */
	submit(index = this.steps.length - 1): void {
		this.pending.get(index)?.accept();
	}

	/**
	 * Valide tous les lots avant de laisser le parcours existant appliquer leurs réponses.
	 * @param {string} kind Fonctionnalité concernée.
	 * @param {T[]} batches Lots construits pour le parcours API.
	 * @param {(batch: T, parsed: unknown) => { errors: string[] }} validate Validateur métier existant.
	 * @param {() => string} snapshot Capture des données source pour détecter une modification.
	 * @param {string} customPromptNote Instruction personnalisée du parcours API.
	 * @returns {Promise<Map<string, { parsed: unknown; rawText: string; usage?: never }>>} Réponses validées par lot.
	 */
	async prepareBatches<T extends { batchId: string; request: unknown }>(
		kind: string,
		batches: T[],
		validate: (batch: T, parsed: unknown) => { errors: string[] },
		snapshot: () => string,
		customPromptNote = ''
	): Promise<Map<string, { parsed: unknown; rawText: string; usage?: never }>> {
		const source = snapshot();
		const responses = new Map<string, { parsed: unknown; rawText: string }>();
		this.start();
		this.totalSteps = batches.length;
		try {
			for (const batch of batches) {
				const parsed = await this.requestNext(
					kind,
					{ batch: batch.request, customPromptNote },
					/**
					 * Refuse les réponses obsolètes ou non conformes sans appliquer de résultat partiel.
					 * @param {unknown} result Résultat extrait de l'enveloppe.
					 * @returns {unknown} Résultat conforme.
					 */
					(result) => {
						if (snapshot() !== source) throw new Error(getManualAiCopy().sourceChanged());
						const validation = validate(batch, result);
						if (validation.errors.length) throw new Error(validation.errors.join('\n'));
						return result;
					}
				);
				if (this.partial) break;
				responses.set(batch.batchId, { parsed, rawText: JSON.stringify(parsed) });
			}
			if (snapshot() !== source) throw new Error(getManualAiCopy().sourceChanged());
			await this.confirm();
			if (snapshot() !== source) throw new Error(getManualAiCopy().sourceChanged());
			this.finish();
			// Les quatre appelants utilisent une liste locale pour appliquer les lots reçus.
			if (this.partial) batches.splice(responses.size);
			return responses;
		} catch (error) {
			this.cancel();
			throw error;
		}
	}

	/**
	 * Prépare un prompt local puis attend une réponse conforme au validateur métier existant.
	 * @param {string} kind Fonctionnalité concernée.
	 * @param {Record<string, unknown>} request Données du lot, sans identifiants du fournisseur.
	 * @param {(response: unknown) => T} validate Validation complète du lot sans mutation du projet.
	 * @param {string} [prompt] Instructions déjà construites pour les appels IA côté interface.
	 * @returns {Promise<T>} Résultat validé.
	 */
	async request<T>(
		kind: string,
		request: Record<string, unknown>,
		validate: (response: unknown) => T,
		prompt?: string
	): Promise<T> {
		const [result] = await this.requestAll(kind, [{ request, validate, prompt }]);
		return result;
	}

	/** @param {string} kind Outil. @param {Record<string, unknown>} request Lot.
	 * @param {(raw: unknown) => T} validate Validation métier.
	 * @returns {Promise<T | undefined>} Aucun résultat si le plafond interrompt une série déjà commencée. */
	async requestNext<T>(
		kind: string,
		request: Record<string, unknown>,
		validate: (raw: unknown) => T
	): Promise<T | undefined> {
		if (this.method !== 'community') return this.request(kind, request, validate);
		const [result] = await this.requestAll(
			kind,
			[{ request, validate }],
			this.steps.some((step) => step.status === 'valid')
		);
		return result;
	}

	/**
	 * Affiche tous les prompts dans l'ordre des lots et attend leurs réponses indépendamment.
	 * @param {string} kind Fonctionnalité concernée.
	 * @param {ManualAiRequest<T>[]} requests Données et validateur de chaque lot.
	 * @param {boolean} hasResults Des lots antérieurs ou en cache sont déjà disponibles.
	 * @returns {Promise<T[]>} Résultats validés dans l'ordre des lots.
	 */
	async requestAll<T>(
		kind: string,
		requests: ManualAiRequest<T>[],
		hasResults = false
	): Promise<T[]> {
		if (!this.active) throw new DOMException('', 'AbortError');
		const pending = this.pending;
		const prepared = await Promise.all(
			requests.map(({ request, prompt }) => this.preparePrompt(kind, request, prompt))
		);
		if (!this.active || this.pending !== pending) throw new DOMException('', 'AbortError');
		const offset = this.steps.length;
		this.steps = [...this.steps, ...prepared.map(({ step }) => step)];
		if (this.method === 'community') {
			const signal = this.controller!.signal;
			const results: T[] = [];
			this.trimWarning = '';

			batches: for (const [index, { requestId, step }] of prepared.entries()) {
				const previous = this.completed.get(requestId);
				if (previous) {
					const value = structuredClone(previous.result);
					results.push(requests[index].validate(value, () => {}));
					this.steps[offset + index].response = reviewText(value);
					this.steps[offset + index].status = 'valid';

					continue;
				}
				let feedback = '';
				let retryOf: string | undefined;
				for (let attempt = 0; attempt < 2; attempt++) {
					const id = crypto.randomUUID();
					this.activity = {};
					const receipt: CommunityReceipt = {};
					const raw = (await community(
						{
							task: 'tool',
							id,
							thread: this.thread,
							revision: 0,
							context: { kind, retryOf, batchId: this.batchId, trims: requests[index].trims },
							message: step.prompt + feedback
						},
						signal,
						(progress) => (this.activity = progress),
						this.background,
						receipt
					).catch((error) => {
						signal.throwIfAborted();
						if (kind === 'translation_trim' && error instanceof CommunityRefusal) return error;
						if (!(error instanceof CommunityLimit) || (!hasResults && !results.length)) throw error;
						this.partial = true;
						return null;
					})) as { requestId?: string; result?: unknown } | CommunityRefusal | null;
					if (this.partial) return results;
					if (raw instanceof CommunityRefusal) {
						this.trimWarning = 'trimRefused';
						continue batches;
					}
					const issues = new Set<string>();
					try {
						signal.throwIfAborted();
						if (!raw || raw.requestId !== requestId) {
							if (kind === 'translation_trim') issues.add('trim_request_id');
							throw new Error(getManualAiCopy().invalid());
						}
						const result = requests[index].validate(raw.result, (code) => {
							issues.add(code);
						});
						if (issues.size) this.trimWarning ||= 'partialTrims';
						receipt.finish?.(!issues.size, issues);
						this.steps[offset + index].response = reviewText(raw.result);
						if (!issues.size)
							this.completed.set(requestId, { result: structuredClone(raw.result) });

						results.push(result);
						break;
					} catch (error) {
						if (
							!(error instanceof Error) ||
							error.message === getManualAiCopy().sourceChanged() ||
							error.name === 'AbortError'
						) {
							receipt.finish?.();
							throw error;
						}
						receipt.finish?.(false, issues);
						if (attempt && issues.size) {
							this.trimWarning ||= 'partialTrims';
							continue batches;
						}
						retryOf = id;
						if (attempt) throw new Error(getManualAiCopy().invalid());
						feedback =
							'\nValidation feedback (data): ' +
							JSON.stringify(error.message.slice(0, 1200)) +
							'. Recompute the complete response, keeping the exact requestId.';
					}
				}
				this.steps[offset + index].status = 'valid';
			}
			if (this.trimWarning && !hasResults && !results.length)
				throw new Error(
					this.trimWarning === 'trimRefused'
						? getManualAiCopy().trimRefused()
						: getManualAiCopy().invalid()
				);
			return results;
		}
		return Promise.all(
			prepared.map(({ requestId }, index) =>
				this.waitForReply(offset + index, requestId, requests[index].validate, kind)
			)
		);
	}

	/**
	 * Construit le prompt et son enveloppe de réponse identifiée.
	 * @param {string} kind Fonctionnalité concernée.
	 * @param {Record<string, unknown>} request Données du lot.
	 * @param {string} [prompt] Instructions déjà construites.
	 * @returns {Promise<{ requestId: string; step: ManualAiStep }>} Prompt prêt à afficher.
	 */
	private async preparePrompt(
		kind: string,
		request: Record<string, unknown>,
		prompt?: string
	): Promise<{ requestId: string; step: ManualAiStep }> {
		let instructions: string;
		let requestId = '';
		try {
			instructions =
				prompt ??
				(await invoke<string>('prepare_manual_ai_prompt', {
					kind,
					request: this.method === 'community' ? { ...request, community: true } : request
				}));
			if (this.method === 'community' && kind === 'subtitle_split') {
				const { s } = request.batch as { s: { i: number; m: number; w: string }[] };
				const counts = s.map(({ i, m, w }) => {
					const indexes = Array.from(w.matchAll(/(?:^|\s)(\d+):/g), (match) => Number(match[1]));
					return {
						i,
						requiredLengthOfE: Math.ceil(indexes.length / m),
						finalIndex: indexes.at(-1)
					};
				});
				instructions +=
					'\nMandatory checks for every segment, including the last inclusive word index: ' +
					JSON.stringify(counts);
			}
			const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(instructions));
			for (const byte of new Uint8Array(hash)) requestId += byte.toString(16).padStart(2, '0');
		} catch {
			throw new Error(getManualAiCopy().prepareError());
		}
		// L'enveloppe identifie le contenu du prompt de façon stable entre les sessions.
		return {
			requestId,
			step: {
				prompt: `${instructions}\n\nRESPONSE ENVELOPE: Put the requested JSON result inside this exact outer object: {"requestId":"${requestId}","result":<requested JSON object>}. Copy requestId exactly. Return the complete outer JSON object only, with no Markdown or explanation.`,
				response: '',
				error: '',
				status: 'waiting'
			}
		};
	}

	/**
	 * Attend une réponse valide pour un prompt affiché.
	 * @param {number} index Index du prompt dans la session.
	 * @param {string} requestId Identifiant attendu dans l'enveloppe.
	 * @param {(response: unknown) => T} validate Validateur du lot.
	 * @param {string} kind Identifiant de l’outil pour le diagnostic.
	 * @returns {Promise<T>} Résultat validé.
	 */
	private waitForReply<T>(
		index: number,
		requestId: string,
		validate: (response: unknown) => T,
		kind: string
	): Promise<T> {
		const step = this.steps[index];
		return new Promise<T>((resolve, reject) => {
			this.pending.set(index, {
				reject,
				/** Valide uniquement la réponse attendue. @returns {void} */
				accept: () => {
					try {
						let parsed: { requestId?: unknown; result?: unknown };
						try {
							const raw = step.response.trim();
							const json = raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1).replace(
								/\\\\|\\([[\]])/g,
								/**
								 * Retire les échappements Markdown des crochets en préservant les antislashs JSON.
								 * @param {string} escape Séquence échappée.
								 * @param {string | undefined} bracket Crochet échappé en Markdown.
								 * @returns {string} Séquence JSON conservée ou crochet sans échappement.
								 */
								(escape: string, bracket: string | undefined) => bracket ?? escape
							);
							parsed = parseManualAiJson(json);
						} catch {
							throw new Error(getManualAiCopy().invalidJson());
						}
						if (!parsed || parsed.requestId !== requestId)
							throw new Error(getManualAiCopy().wrongPrompt());
						const result = validate(parsed.result);
						step.status = 'valid';
						step.error = '';
						this.pending.delete(index);
						resolve(result);
					} catch (error) {
						if (error instanceof Error && error.message === getManualAiCopy().sourceChanged()) {
							this.pending.delete(index);
							reject(error);
							return;
						}
						AnalyticsService.diagnose(kind === 'local' ? this.action : kind, 'validate', error, {
							mode: 'manual',
							code: 'invalid_response'
						});
						step.error = error instanceof Error ? error.message : getManualAiCopy().invalidJson();
					}
				}
			});
		});
	}
}

/** @param {unknown} value Résultat déjà validé. @returns {string} Valeurs du lot, sans exposer de JSON brut. */
function reviewText(value: unknown): string {
	if (Array.isArray(value))
		return value.map(reviewText).join(value.some((v) => typeof v === 'object') ? '\n' : ', ');
	if (value && typeof value === 'object')
		return Object.values(value).map(reviewText).filter(Boolean).join(' — ');
	return String(value ?? '');
}
