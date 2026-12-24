import { applyTask } from '$lib/editor/session/taskLocks';
import { assertTranslationsUnlocked } from '$lib/editor/translations/translationEdits';
import { toSeconds, durationBetween, timelineMs } from '$lib/core/time';
import { requestSpeech } from '../providers/speech';
import { toolTask } from '../providers/projectTask';
import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import { get } from 'svelte/store';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import type { Project } from '$lib/classes/project/Project';
import type editor from '$lib/i18n/en/editor';
import LL, { locale } from '$lib/i18n/i18n-svelte';
import type { AITranslationSettings } from '$lib/classes/settings/Settings.svelte';
import { resolveAIReasoning } from '../ai/AIReasoning';
import { getAiBatchEnd, getAiBatchLimits } from '../ai/AiBatchSettings';
import type { ManualAiSession } from '../ai/ManualAiSession.svelte';
import { MinimalQuranProvider } from '../quran/MinimalQuranProvider';
import {
	citationPart,
	quranPart,
	referenceKey,
	speechText,
	textPart,
	validReference,
	type SpeechPart
} from '$lib/core/speechParts';
import { getProjectSession } from '$lib/editor/session/projectSession';

export type ReferenceDetectionCopy = {
	[K in keyof typeof editor.referenceDetection]: () => string;
};
export type ReferenceDetectionOptions = {
	detectQuran: boolean;
	detectCitations: boolean;
	additionalPreferences: string;
};
type QuranRange = { surah: number; verse: number; startWord: number; endWord: number };
type DetectionWord = {
	id: number;
	clip: SpeechClip;
	part: SpeechPart;
	start: number;
	end: number;
	text: string;
	protected: boolean;
};
type Candidate = { id: number; from: number; to: number; reference: QuranRange; text: string };
export type ReferenceProposal = {
	id: number;
	kind: 'quran' | 'citation' | 'none';
	status: 'confirmed' | 'uncertain' | 'rejected';
	from: number;
	to: number;
	reference: QuranRange | null;
	reason: string;
	source: string;
	canonical: string;
};
export type ReferenceDetectionPlan = {
	project: Project;
	isCurrent: () => boolean;
	originalParts: Map<SpeechClip, SpeechPart[]>;
	words: DetectionWord[];
	proposals: ReferenceProposal[];
	skipped: number;
};

/**
 * Résout les textes de détection depuis la langue active.
 * @returns {ReferenceDetectionCopy} Libellés localisés.
 */
export function getReferenceDetectionCopy(): ReferenceDetectionCopy {
	return get(LL).editor.referenceDetection;
}

/**
 * Normalise uniquement la comparaison, sans réécrire le texte original.
 * @param {string} text Mot transcrit ou canonique.
 * @returns {string} Forme comparable sans signes de récitation ni variantes d'alif.
 */
function normalizeWord(text: string): string {
	return text
		.normalize('NFKD')
		.replace(/[\p{M}\u0640]/gu, '')
		.replace(/ٱ/g, 'ا')
		.replace(/ى/g, 'ي')
		.replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * Protège le projet contre les résultats périmés et les applications répétées.
 * @param {ReferenceDetectionPlan} plan Résultat lié au projet d'origine.
 * @returns {void}
 */
function assertCurrent(plan: ReferenceDetectionPlan): void {
	assertTranslationsUnlocked(plan.project);
	if (!plan.isCurrent()) throw new Error(getReferenceDetectionCopy().sourceChanged());
}

/**
 * Recherche des plages exactes normalisées sans présumer qu'elles sont citées comme Coran.
 * @param {DetectionWord[]} words Mots éditables et contexte protégé.
 * @param {Readonly<Record<string, readonly string[]>>} corpus Corpus indexé par verset.
 * @returns {Candidate[]} Candidats bornés à soumettre au verdict contextuel de l'IA.
 */
function findCandidates(
	words: DetectionWord[],
	corpus: Readonly<Record<string, readonly string[]>>
): Candidate[] {
	const index = new Map<string, { key: string; offset: number; words: string[] }[]>();
	for (const [key, original] of Object.entries(corpus)) {
		const normalized = original.map(normalizeWord);
		for (const [offset, word] of normalized.entries()) {
			if (!word) continue;
			const positions = index.get(word) ?? [];
			positions.push({ key, offset, words: normalized });
			index.set(word, positions);
		}
	}
	const normalized = words.map((word) => (word.protected ? '' : normalizeWord(word.text)));
	const matches: Candidate[] = [];
	for (let i = 0; i < words.length; i++) {
		for (const position of index.get(normalized[i]) ?? []) {
			let count = 0;
			while (
				i + count < words.length &&
				position.offset + count < position.words.length &&
				normalized[i + count] &&
				normalized[i + count] === position.words[position.offset + count]
			)
				count++;
			if (count < 3 && !(position.offset === 0 && count >= 2 && count === position.words.length))
				continue;
			const [surah, verse] = position.key.split(':').map(Number);
			matches.push({
				id: 0,
				from: words[i].id,
				to: words[i + count - 1].id,
				reference: {
					surah,
					verse,
					startWord: position.offset + 1,
					endWord: position.offset + count
				},
				text: corpus[position.key].slice(position.offset, position.offset + count).join(' ')
			});
		}
	}
	return matches
		.filter(
			(match) =>
				!matches.some(
					(other) =>
						other !== match &&
						other.reference.surah === match.reference.surah &&
						other.reference.verse === match.reference.verse &&
						other.from <= match.from &&
						other.to >= match.to &&
						other.to - other.from > match.to - match.from &&
						other.reference.startWord + match.from - other.from === match.reference.startWord
				)
		)
		.sort((a, b) => b.to - b.from - (a.to - a.from) || a.from - b.from);
}

/**
 * Analyse les citations sans modifier les sous-titres, avec recherche canonique et contexte autour des lots.
 * @param {Project} project Projet à analyser.
 * @param {AITranslationSettings} providerSettings Paramètres IA au lancement.
 * @param {ReferenceDetectionOptions} options Catégories et préférences éditoriales.
 * @param {AbortSignal} signal Annulation empêchant les requêtes suivantes.
 * @param {(progress: number) => void} onProgress Progression de zéro à un.
 * @param {ManualAiSession} [manual] Parcours copier-coller optionnel, sans fournisseur API.
 * @returns {Promise<ReferenceDetectionPlan>} Propositions vérifiées à prévisualiser.
 */
export async function detectProjectReferences(
	project: Project,
	providerSettings: AITranslationSettings,
	options: ReferenceDetectionOptions,
	signal: AbortSignal,
	onProgress: (progress: number) => void,
	manual?: ManualAiSession
): Promise<ReferenceDetectionPlan> {
	const copy = getReferenceDetectionCopy();
	assertTranslationsUnlocked(project);
	const settings = { ...providerSettings };
	if (!manual && !settings.openAiApiKey.trim()) throw new Error(copy.keyRequired());
	if (!options.detectQuran && !options.detectCitations) throw new Error(copy.chooseCategory());
	const plan: ReferenceDetectionPlan = {
		project,
		isCurrent: toolTask(project),
		originalParts: new Map(),
		words: [],
		proposals: [],
		skipped: 0
	};
	assertCurrent(plan);
	signal.throwIfAborted();
	onProgress(0);
	const clips = [...getSpeechTrack(project).clips].sort((a, b) => a.startTime - b.startTime);
	for (const clip of clips) {
		if (!(clip instanceof SpeechClip)) continue;
		const parts = clip.parts.map((part) => ({ ...part }));
		plan.originalParts.set(clip, parts);
		const protectedClip = Object.getPrototypeOf(clip) !== SpeechClip.prototype;
		let editable = false;
		for (const part of parts) {
			// Les références et les citations restent chacune une unité de contexte en lecture seule.
			if (part.type !== 'text') {
				const text = part.type === 'citation' ? part.text : referenceKey(part.reference);
				plan.words.push({
					id: plan.words.length + 1,
					clip,
					part,
					start: 0,
					end: text.length,
					text,
					protected: true
				});
				continue;
			}
			const locked =
				protectedClip ||
				!!part.inlineStyleRuns?.length ||
				Object.values(clip.translations).some(
					(translation) =>
						translation.parts[part.id].inlineStyleRuns?.length ||
						translation.parts[part.id].wbwRanges?.length
				);
			for (const match of part.text.matchAll(/\S+/gu)) {
				if (!locked) editable = true;
				plan.words.push({
					id: plan.words.length + 1,
					clip,
					part,
					text: match[0],
					start: match.index,
					end: match.index + match[0].length,
					protected: locked
				});
			}
		}
		if (!editable) plan.skipped++;
	}
	if (!plan.words.some((word) => !word.protected)) throw new Error(copy.noText());
	let corpus: Readonly<Record<string, readonly string[]>> = {};
	if (options.detectQuran) {
		try {
			corpus = await MinimalQuranProvider.getVerses();
		} catch {
			throw new Error(copy.corpusError());
		}
	}
	assertCurrent(plan);
	signal.throwIfAborted();
	const candidates = options.detectQuran ? findCandidates(plan.words, corpus) : [];
	const reasoning = resolveAIReasoning(
		settings.textAiApiEndpoint,
		settings.advancedTrimModel,
		settings.projectTranslationReasoningMode
	);
	const limits = getAiBatchLimits(settings);
	for (let offset = 0, end = 0; offset < plan.words.length; offset = end) {
		assertCurrent(plan);
		signal.throwIfAborted();
		onProgress(0.1 + (0.8 * offset) / plan.words.length);
		end = getAiBatchEnd(plan.words, offset, limits.words, limits.characters);
		const from = offset + 1;
		const to = end;
		const context = plan.words.slice(
			Math.max(0, offset - 150),
			Math.min(plan.words.length, end + 150)
		);
		if (!context.some((word) => word.id >= from && word.id <= to && !word.protected)) continue;
		const local = candidates
			.filter(
				(candidate) =>
					candidate.from >= from &&
					candidate.from <= to &&
					candidate.to <= context[context.length - 1].id
			)
			.slice(0, 48)
			.map((candidate, id) => ({ ...candidate, id }));
		const batch = {
			language: get(locale),
			preferences: options,
			editableFrom: from,
			editableTo: to,
			words: context.map((word) => ({ id: word.id, text: word.text, protected: word.protected })),
			candidates: local,
			pauses: context.slice(1).flatMap((before, index) => {
				const after = context[index];
				const start = after.clip.endTime;
				const end = before.clip.startTime;
				if (end - start <= 1) return [];
				return [
					{
						afterWord: after.id,
						beforeWord: before.id,
						duration: toSeconds(durationBetween(timelineMs(start), timelineMs(end)))
					}
				];
			})
		};
		/**
		 * Valide toutes les annotations du lot avant de les retenir.
		 * @param {unknown} response Réponse de l'IA.
		 * @returns {ReferenceProposal[]} Annotations vérifiées.
		 */
		function validate(response: unknown): ReferenceProposal[] {
			const proposals: ReferenceProposal[] = [];
			assertCurrent(plan);
			signal.throwIfAborted();
			const findings = (response as { findings?: unknown } | null)?.findings;
			if (!Array.isArray(findings) || findings.length > context.length + local.length)
				throw new Error(copy.invalidResponse());
			const verdicts = new Set<number>();
			for (const value of findings) {
				const item = value as Record<string, unknown> | null;
				if (
					!item ||
					!['quran', 'citation', 'none'].includes(String(item.kind)) ||
					!['confirmed', 'uncertain', 'rejected'].includes(String(item.status)) ||
					!Number.isInteger(item.from) ||
					!Number.isInteger(item.to) ||
					(item.from as number) < from ||
					(item.from as number) > to ||
					(item.to as number) < (item.from as number) ||
					(item.to as number) > context[context.length - 1].id ||
					typeof item.reason !== 'string'
				)
					throw new Error(copy.invalidResponse());
				const candidate = local.find((entry) => entry.id === item.candidateId);
				if (item.candidateId !== null) {
					if (
						!Number.isInteger(item.candidateId) ||
						!candidate ||
						(item.from as number) > candidate.to ||
						(item.to as number) < candidate.from ||
						verdicts.has(item.candidateId as number)
					)
						throw new Error(copy.invalidResponse());
					verdicts.add(item.candidateId as number);
				}
				const words = plan.words.slice((item.from as number) - 1, item.to as number);
				if (words.some((word) => word.protected)) throw new Error(copy.invalidResponse());
				const proposal: ReferenceProposal = {
					id: plan.proposals.length + proposals.length,
					kind: item.kind as ReferenceProposal['kind'],
					status: item.status as ReferenceProposal['status'],
					from: item.from as number,
					to: item.to as number,
					reference: item.kind === 'none' && candidate ? { ...candidate.reference } : null,
					reason: item.reason.slice(0, 2000),
					source: words.map((word) => word.text).join(' '),
					canonical: item.kind === 'none' && candidate ? candidate.text : ''
				};
				if (
					proposal.status === 'confirmed' &&
					(proposal.kind === 'none' ||
						(proposal.kind === 'quran' && !options.detectQuran) ||
						(proposal.kind === 'citation' && !options.detectCitations))
				)
					throw new Error(copy.invalidResponse());
				if (proposal.kind === 'quran') {
					const reference = item.reference as QuranRange | null;
					const canonical = reference && corpus[`${reference.surah}:${reference.verse}`];
					if (
						!reference ||
						!validReference(reference) ||
						reference.startWord === null ||
						!canonical ||
						reference.endWord > canonical.length ||
						reference.endWord - reference.startWord + 1 !== words.length ||
						words.some(
							(word, i) =>
								!normalizeWord(word.text) ||
								normalizeWord(word.text) !== normalizeWord(canonical[reference.startWord - 1 + i])
						)
					) {
						if (proposal.status === 'confirmed') proposal.status = 'uncertain';
						proposal.reason = `${copy.unverifiedQuran()} ${proposal.reason}`;
					} else {
						proposal.reference = { ...reference };
						proposal.canonical = canonical
							.slice(reference.startWord - 1, reference.endWord)
							.join(' ');
					}
				}
				proposals.push(proposal);
			}
			if (verdicts.size !== local.length) throw new Error(copy.invalidResponse());
			return proposals;
		}
		if (manual) {
			const response = await manual.requestNext('detect_subtitle_references', { batch }, validate);
			if (!response) break;
			plan.proposals.push(...response);
		} else {
			let response: unknown;
			try {
				response = await requestSpeech(
					'detect_subtitle_references',
					{
						request: {
							apiKey: settings.openAiApiKey,
							endpoint: settings.textAiApiEndpoint,
							model: settings.advancedTrimModel,
							reasoningEffort: reasoning.effort,
							thinkingEnabled: reasoning.thinkingEnabled,
							batch
						}
					},
					{ signal, isCurrent: plan.isCurrent }
				);
			} catch {
				assertCurrent(plan);
				signal.throwIfAborted();
				throw new Error(copy.requestError());
			}
			plan.proposals.push(...validate(response));
		}
	}
	const accepted: ReferenceProposal[] = [];
	for (const proposal of [...plan.proposals].sort(
		(a, b) => Number(b.kind === 'quran') - Number(a.kind === 'quran') || a.from - b.from
	)) {
		if (proposal.status !== 'confirmed') continue;
		if (accepted.some((other) => proposal.from <= other.to && proposal.to >= other.from)) {
			proposal.status = 'uncertain';
			proposal.reason = copy.overlappingProposal();
		} else accepted.push(proposal);
	}
	assertCurrent(plan);
	signal.throwIfAborted();
	if (!manual?.partial && !getSpeechTrack(project).completedAiSteps.references)
		applyTask(project, () =>
			getProjectSession(project).history.track(copy.title(), () => {
				getSpeechTrack(project).completedAiSteps.references = true;
			})
		);
	plan.isCurrent = toolTask(project);
	onProgress(1);
	return plan;
}

/**
 * Reconstruit uniquement les plages choisies, en conservant espaces, ponctuation et portions existantes.
 * @param {ReferenceDetectionPlan} plan Analyse originale.
 * @param {number[]} selectedIds Propositions confirmées sélectionnées.
 * @returns {{clip: SpeechClip; before: string; after: string; parts: SpeechPart[]}[]} Aperçus des sous-titres modifiés.
 */
export function previewReferenceAnnotations(
	plan: ReferenceDetectionPlan,
	selectedIds: number[]
): { clip: SpeechClip; before: string; after: string; parts: SpeechPart[] }[] {
	const selected = plan.proposals.filter((proposal) => selectedIds.includes(proposal.id));
	if (
		selectedIds.length !== selected.length ||
		selected.some((proposal) => proposal.status !== 'confirmed')
	)
		throw new Error(getReferenceDetectionCopy().invalidSelection());
	type Change = { start: number; end: number; part: SpeechPart };
	const changes = new Map<SpeechClip, Map<string, Change[]>>();
	for (const proposal of selected) {
		const words = plan.words.slice(proposal.from - 1, proposal.to);
		let used = 0;
		while (used < words.length) {
			const first = words[used];
			let end = used + 1;
			while (end < words.length && words[end].part === first.part) end++;
			const last = words[end - 1];
			if (first.part.type !== 'text' || first.protected)
				throw new Error(getReferenceDetectionCopy().invalidSelection());
			const source = first.part.text.slice(first.start, last.end);
			const ref = proposal.reference;
			const change: Change = {
				start: first.start,
				end: last.end,
				part: ref
					? quranPart({ ...ref, startWord: ref.startWord + used, endWord: ref.startWord + end - 1 })
					: citationPart(source)
			};
			if (ref) {
				// Une ponctuation voisine n'appartient pas au verset canonique.
				change.start += source.match(/^[^\p{L}\p{N}]*/u)?.[0].length ?? 0;
				change.end -= source.match(/[^\p{L}\p{N}\p{M}]*$/u)?.[0].length ?? 0;
			}
			const byPart = changes.get(first.clip) ?? new Map<string, Change[]>();
			const replacements = byPart.get(first.part.id) ?? [];
			if (replacements.some((other) => change.start < other.end && change.end > other.start))
				throw new Error(getReferenceDetectionCopy().invalidSelection());
			replacements.push(change);
			byPart.set(first.part.id, replacements);
			changes.set(first.clip, byPart);
			used = end;
		}
	}
	return [...changes].map(([clip, byPart]) => {
		const original = plan.originalParts.get(clip)!;
		const parts = original.flatMap((source): SpeechPart[] => {
			const replacements = byPart.get(source.id);
			if (source.type !== 'text' || !replacements) return [source];
			const slices: SpeechPart[] = [];
			let offset = 0;
			for (const change of replacements.sort((a, b) => a.start - b.start)) {
				if (offset < change.start) slices.push(textPart(source.text.slice(offset, change.start)));
				slices.push(change.part);
				offset = change.end;
			}
			if (offset < source.text.length) slices.push(textPart(source.text.slice(offset)));
			// Une conversion complète reprend l'identité de la portion. Lors d'une coupe,
			// la traduction existante reste attachée au premier texte libre, à relire.
			const kept =
				slices.find((part) => part.type === 'text' && part.text.trim()) ?? replacements[0].part;
			slices[slices.indexOf(kept)] = { ...kept, id: source.id };
			return slices;
		});
		return { clip, before: speechText(original), after: speechText(parts), parts };
	});
}

/**
 * Applique les annotations sélectionnées dans une seule action annulable sans retoucher les clips.
 * @param {Project} project Projet propriétaire.
 * @param {ReferenceDetectionPlan} plan Aperçu à appliquer.
 * @param {number[]} selectedIds Identifiants confirmés sélectionnés.
 * @returns {number} Nombre de sous-titres annotés.
 */
export function applyReferenceAnnotations(
	project: Project,
	plan: ReferenceDetectionPlan,
	selectedIds: number[]
): number {
	if (project !== plan.project) throw new Error(getReferenceDetectionCopy().sourceChanged());
	assertCurrent(plan);
	const changes = previewReferenceAnnotations(plan, selectedIds);
	if (!changes.length) return 0;
	applyTask(project, () =>
		getProjectSession(project).history.track(getReferenceDetectionCopy().title(), () => {
			for (const { clip, parts, after } of changes) {
				clip.setParts(parts);
				clip.hasBeenVerified = false;
				if (clip.alignmentMetadata)
					clip.alignmentMetadata = { ...clip.alignmentMetadata, matchedText: after };
			}
			project.detail.updateVideoDetailAttributes(project.content.timeline);
		})
	);
	return changes.length;
}
