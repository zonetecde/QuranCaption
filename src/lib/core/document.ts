import { referenceKey, validReference, type SpeechPart, type QuranPart } from './speechParts';
import { validateTracks, type Interval, type Track } from './tracks';

type Data = Record<string, unknown>;
export type ClipData = Interval &
	Data & {
		id: number;
		type: string;
		duration: number;
		translations?: Record<string, Data & { text?: string }>;
	};
export type ProjectDocument = {
	kind: string;
	detail: Data & { id: number; name: string };
	content: Data & {
		timeline: { tracks: Track<ClipData>[] };
		assets: (Data & { id: number; filePath: string })[];
		projectTranslation: { addedTranslationEditions: { name: string }[]; versesTranslations: Data };
		videoStyle: { styles: Data[] };
	};
};
export type ProjectFile = ProjectDocument & { version: 4; preferences: Data };

/**
 * @param {unknown} value Valeur à vérifier.
 * @returns {boolean} Objet JSON hors tableau.
 */
function record(value: unknown): value is Data {
	return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * @param {unknown} value Plage d'indices d'une portion.
 * @param {string} start Première clé.
 * @param {string} end Dernière clé.
 * @returns {boolean} Bornes locales valides.
 */
function indexRange(value: unknown, start: string, end: string): boolean {
	return (
		record(value) &&
		Number.isSafeInteger(value[start]) &&
		Number.isSafeInteger(value[end]) &&
		Number(value[start]) >= 0 &&
		Number(value[end]) >= Number(value[start])
	);
}

/** @param {unknown} runs Mises en forme locales. @returns {boolean} Liste de plages valides. */
function validStyles(runs: unknown): boolean {
	return (
		Array.isArray(runs) &&
		runs.every(
			(run) =>
				indexRange(run, 'startWordIndex', 'endWordIndex') &&
				typeof run.bold === 'boolean' &&
				typeof run.italic === 'boolean' &&
				typeof run.underline === 'boolean' &&
				(run.lineBreak === undefined || typeof run.lineBreak === 'boolean') &&
				(run.color == null || typeof run.color === 'string') &&
				(run.glow == null || typeof run.glow === 'string')
		)
	);
}

/**
 * Vérifie les liens avant l'hydratation, y compris les occurrences identiques et les plages locales.
 * @param {ClipData} clip Segment lu sur disque.
 * @param {ReadonlySet<string>} editions Langues déclarées dans le projet.
 * @param {Set<string>} ids Occurrences déjà rencontrées sur le montage.
 * @returns {void}
 */
function checkSpeechContent(clip: ClipData, editions: ReadonlySet<string>, ids: Set<string>): void {
	if (
		clip.type !== 'speech-segment' ||
		'text' in clip ||
		!record(clip.translations) ||
		!Array.isArray(clip.parts) ||
		!clip.parts.length
	)
		throw new TypeError('Invalid speech segment');
	const parts = new Map<string, SpeechPart>();
	for (const part of clip.parts) {
		if (
			!record(part) ||
			typeof part.id !== 'string' ||
			!/^[a-zA-Z0-9_-]+$/.test(part.id) ||
			part.id in Object.prototype ||
			part.id === 'prototype' ||
			ids.has(part.id) ||
			(part.inlineStyleRuns !== undefined && !validStyles(part.inlineStyleRuns)) ||
			(part.type === 'quran'
				? 'text' in part || !validReference((part as QuranPart).reference)
				: (part.type !== 'text' && part.type !== 'citation') ||
					typeof part.text !== 'string' ||
					'reference' in part)
		)
			throw new TypeError('Invalid speech part');
		parts.set(part.id, part as SpeechPart);
		ids.add(part.id);
	}
	for (const name of editions) {
		if (!Object.hasOwn(clip.translations, name)) throw new TypeError('Invalid speech translation');
	}
	for (const [name, tr] of Object.entries(clip.translations)) {
		if (
			!editions.has(name) ||
			!record(tr) ||
			tr.type !== 'verse' ||
			tr.isStructuredTranslation !== true ||
			'text' in tr ||
			!record(tr.partTexts) ||
			!record(tr.quranSegments) ||
			!record(tr.partStyles) ||
			!record(tr.partWbwRanges)
		)
			throw new TypeError('Invalid speech translation');
		for (const [id, value] of Object.entries(tr.partTexts)) {
			if (!parts.has(id) || parts.get(id)?.type === 'quran' || typeof value !== 'string')
				throw new TypeError('Invalid translated text');
		}
		for (const [id, value] of Object.entries(tr.quranSegments)) {
			const part = parts.get(id);
			if (
				part?.type !== 'quran' ||
				!record(value) ||
				value.reference !== referenceKey(part.reference) ||
				typeof value.manualText !== 'string' ||
				typeof value.isBruteForce !== 'boolean' ||
				!indexRange(value, 'startUnitIndex', 'endUnitIndex')
			)
				throw new TypeError('Invalid translated passage');
		}
		for (const [id, runs] of Object.entries(tr.partStyles))
			if (!parts.has(id) || !validStyles(runs)) throw new TypeError('Invalid speech styles');
		for (const [id, ranges] of Object.entries(tr.partWbwRanges))
			if (
				!parts.has(id) ||
				!Array.isArray(ranges) ||
				ranges.some(
					(range) =>
						!indexRange(range, 'startUnitIndex', 'endUnitIndex') ||
						!Number.isSafeInteger(range.arabicWordIndex) ||
						range.arabicWordIndex < 0
				)
			)
				throw new TypeError('Invalid speech word mapping');
	}
}

/**
 * Contrôle le contrat commun avant toute hydratation ou écriture.
 * @param {unknown} value Fichier V4 décodé.
 * @param {string | readonly string[]} kinds Natures prises en charge par le consommateur.
 * @returns {ProjectFile} Données validées sans copie.
 */
export function readProjectFile(value: unknown, kinds: string | readonly string[]): ProjectFile {
	const file = value as ProjectFile;
	const content = file?.content;
	const kind = file?.kind;
	if (
		file?.version !== 4 ||
		!kind ||
		(typeof kinds === 'string' ? kind !== kinds : !kinds.includes(kind)) ||
		!record(file.detail) ||
		!Number.isSafeInteger(file.detail.id) ||
		typeof file.detail.name !== 'string' ||
		!Array.isArray(content?.timeline?.tracks) ||
		!Array.isArray(content.assets) ||
		!Array.isArray(content.videoStyle?.styles) ||
		!Array.isArray(content.projectTranslation?.addedTranslationEditions) ||
		!record(content.projectTranslation.versesTranslations) ||
		!record(file.preferences)
	)
		throw new TypeError('Invalid V4 project');
	validateTracks(content.timeline.tracks);
	// Le résumé peut être désérialisé indépendamment du montage lors de l'indexation.
	for (const key of ['__className', '__proto__', 'constructor', 'prototype']) {
		if (Object.hasOwn(file.detail, key)) throw new TypeError('Invalid data key');
	}
	if (kind === 'recitation' || kind === 'speech') {
		for (const key of ['createdAt', 'updatedAt']) {
			const date = file.detail[key];
			if (
				date !== undefined &&
				(typeof date !== 'string' ||
					!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z?$/.test(date) ||
					!Number.isFinite(Date.parse(date)))
			)
				throw new TypeError('Invalid project date');
		}
		const types = new Set<string>(content.timeline.tracks.map((track) => track.type));
		if (['Audio', 'Video', 'Subtitle', 'CustomClip'].some((type) => !types.has(type)))
			throw new TypeError('Missing editor track');
		for (const key of [
			'timeline',
			'videoPreview',
			'subtitlesEditor',
			'translationsEditor',
			'stylesEditor',
			'export',
			'sections'
		]) {
			if (key in file.preferences && !record(file.preferences[key]))
				throw new TypeError('Invalid editor preferences');
		}
	}
	const editions = new Set<string>();
	for (const { name } of content.projectTranslation.addedTranslationEditions) {
		if (!name || typeof name !== 'string' || editions.has(name))
			throw new TypeError('Invalid edition');
		editions.add(name);
	}
	const assets = new Set<number>();
	for (const { id, filePath } of content.assets) {
		if (!Number.isSafeInteger(id) || assets.has(id) || typeof filePath !== 'string')
			throw new TypeError('Invalid asset');
		assets.add(id);
	}
	const ids = new Set<number>();
	const partIds = new Set<string>();
	for (const track of content.timeline.tracks) {
		for (const clip of track.clips) {
			if (
				!Number.isSafeInteger(clip.id) ||
				ids.has(clip.id) ||
				!Number.isFinite(clip.startTime) ||
				!Number.isFinite(clip.endTime) ||
				clip.endTime < clip.startTime ||
				!Number.isFinite(clip.duration) ||
				Math.abs(clip.duration - (clip.endTime - clip.startTime)) > 0.001 ||
				typeof clip.type !== 'string' ||
				!clip.type
			)
				throw new TypeError('Invalid clip');
			ids.add(clip.id);
			if (kind === 'recitation' || kind === 'speech') {
				if (
					kind === 'recitation' &&
					track.type === 'Subtitle' &&
					!['quran-verse', 'Silence', 'Pre-defined Subtitle'].includes(clip.type)
				)
					throw new TypeError('Invalid recitation clip');
				if (kind === 'speech' && track.type === 'Subtitle' && clip.type !== 'Silence') {
					checkSpeechContent(clip, editions, partIds);
					const alignment = clip.alignmentMetadata;
					if (
						alignment != null &&
						(!record(alignment) ||
							!Array.isArray(alignment.words) ||
							alignment.words.some(
								(w: unknown) =>
									!record(w) ||
									!Number.isFinite(w.start) ||
									!Number.isFinite(w.end) ||
									Number(w.end) < Number(w.start)
							))
					)
						throw new TypeError('Invalid speech timing');
				}
				if (track.type === 'CustomClip' && !['Custom Text', 'Custom Image'].includes(clip.type))
					throw new TypeError('Invalid overlay');
			}
			if (
				clip.type !== 'speech-segment' &&
				clip.translations !== undefined &&
				(!record(clip.translations) ||
					Object.values(clip.translations).some((t) => !record(t) || typeof t.text !== 'string'))
			)
				throw new TypeError('Invalid translation');
			if (track.type === 'Audio' || track.type === 'Video') {
				if (clip.type !== 'Asset' || !assets.has(clip.assetId as number))
					throw new TypeError('Invalid media reference');
			}
			if (
				clip.type === 'quran-verse' &&
				(!Number.isInteger(clip.surah) ||
					!Number.isInteger(clip.verse) ||
					!Number.isInteger(clip.startWordIndex) ||
					!Number.isInteger(clip.endWordIndex) ||
					Number(clip.surah) < 1 ||
					Number(clip.surah) > 114 ||
					Number(clip.verse) < 1 ||
					Number(clip.startWordIndex) < 0 ||
					Number(clip.startWordIndex) > Number(clip.endWordIndex))
			)
				throw new TypeError('Invalid verse');
		}
	}
	return file;
}
