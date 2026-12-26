import { validWordAppearance } from './wordAppearance';
import { validClipParameters, validTextFades } from './clipParameters';
import { durationBetweenMs, sourceMs } from './time';
import {
	getVerseCount,
	getVerseWordCount,
	parseVerseKey,
	validQuranAlignment,
	validInclusiveRange
} from './quran';
import { validReference, validSpeechPartId, type SpeechPart, type QuranPart } from './speechParts';
import { validateTracks, type Interval, type Track } from './tracks';
import {
	transitionCatalog,
	transitionCutTime,
	validTrackTransition,
	type TrackTransition
} from './transitions';

type Data = Record<string, unknown>;
type TrackPresentation = {
	name?: string;
	height?: number;
	locked?: boolean;
	hidden?: boolean;
	collapsed?: boolean;
};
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
		timeline: {
			tracks: (Track<ClipData> &
				TrackPresentation & { freeSubtitle?: boolean; transitions?: TrackTransition[] })[];
			analysisTrackId?: number | null;
			videoTrackId?: number | null;
			translations?: Record<string, TrackPresentation>;

			markers?: { time: number; name: string }[];
		};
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
				(run.glow == null || typeof run.glow === 'string') &&
				validWordAppearance(run.appearance)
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
			!validSpeechPartId(part.id) ||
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
			tr.type !== 'speech' ||
			!record(tr.parts) ||
			Object.keys(tr.parts).length !== parts.size ||
			(tr.manuallyEdited !== undefined && typeof tr.manuallyEdited !== 'boolean') ||
			Object.keys(tr).some(
				(key) => !['type', 'status', 'reviewReason', 'manuallyEdited', 'parts'].includes(key)
			)
		)
			throw new TypeError('Invalid speech translation');
		for (const [id, source] of parts) {
			const part = tr.parts[id];
			if (
				!record(part) ||
				part.type !== source.type ||
				'reference' in part ||
				(part.inlineStyleRuns !== undefined && !validStyles(part.inlineStyleRuns))
			)
				throw new TypeError('Invalid translated part');
			const { selection, wbwRanges } = part;
			if (part.type === 'quran') {
				if (
					'text' in part ||
					(selection !== undefined &&
						(!record(selection) ||
							'reference' in selection ||
							typeof selection.manualText !== 'string' ||
							typeof selection.isBruteForce !== 'boolean' ||
							!indexRange(selection, 'startUnitIndex', 'endUnitIndex')))
				)
					throw new TypeError('Invalid translated passage');
			} else if ('selection' in part || typeof part.text !== 'string')
				throw new TypeError('Invalid translated text');
			if (
				wbwRanges !== undefined &&
				(!Array.isArray(wbwRanges) ||
					wbwRanges.some(
						(range) =>
							!indexRange(range, 'startUnitIndex', 'endUnitIndex') ||
							!Number.isSafeInteger(range.arabicWordIndex) ||
							range.arabicWordIndex < 0
					))
			)
				throw new TypeError('Invalid speech word mapping');
		}
	}
}

/**
 * @param {unknown} value Segment du contexte ou métadonnées du clip.
 * @param {boolean} stored Temps en millisecondes du contexte ou en secondes du clip.
 * @returns {boolean} Minutages et références de récitation cohérents.
 */
function validAlignment(value: unknown, stored: boolean): boolean {
	if (!record(value)) return false;
	const start = stored ? value.startMs : value.timeFrom;
	const end = stored ? value.endMs : value.timeTo;
	return (
		Number.isFinite(start) &&
		Number.isFinite(end) &&
		Number(end) >= Number(start) &&
		validQuranAlignment(value.refFrom, value.refTo, value.words) &&
		validWordTimings(value.words)
	);
}

/** @param {unknown} words Mots alignés. @returns {boolean} Bornes temporelles cohérentes. */
function validWordTimings(words: unknown): boolean {
	return (
		Array.isArray(words) &&
		words.every(
			(w) =>
				record(w) &&
				Number.isFinite(w.start) &&
				Number.isFinite(w.end) &&
				Number(w.end) >= Number(w.start)
		)
	);
}

/**
 * Vérifie les réglages partagés par les pistes et les lignes dérivées.
 * @param {unknown} value État associé à la ligne.
 * @returns {boolean} Présentation valide.
 */
function validTrackPresentation(value: unknown): value is TrackPresentation {
	return (
		record(value) &&
		!Array.isArray(value) &&
		(value.name === undefined || typeof value.name === 'string') &&
		(value.height === undefined ||
			(typeof value.height === 'number' && Number.isFinite(value.height) && value.height >= 0)) &&
		['locked', 'hidden', 'collapsed'].every(
			(key) => value[key] === undefined || typeof value[key] === 'boolean'
		)
	);
}

/**
 * Contrôle le contrat commun avant toute hydratation ou écriture.
 * @param {unknown} value Fichier V4 décodé.
 * @param {string | readonly string[]} kinds Natures prises en charge par le consommateur.
 * @returns {ProjectFile} Données validées.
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
	const timeline = content.timeline;
	validateTracks(timeline.tracks);
	for (const [id, type] of [
		[timeline.analysisTrackId, 'Audio'],
		[timeline.videoTrackId, 'Video']
	] as const) {
		if (id != null && !timeline.tracks.some((track) => track.id === id && track.type === type))
			throw new TypeError('Invalid selected track');
	}
	if (
		timeline.markers !== undefined &&
		(!Array.isArray(timeline.markers) ||
			timeline.markers.some(
				(marker) =>
					!record(marker) ||
					typeof marker.time !== 'number' ||
					!Number.isFinite(marker.time) ||
					marker.time < 0 ||
					typeof marker.name !== 'string'
			))
	)
		throw new TypeError('Invalid timeline markers');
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
	const range = file.detail.verseRange;
	if (
		range != null &&
		(!record(range) ||
			!Array.isArray(range.parts) ||
			range.parts.some(
				(part) =>
					!record(part) ||
					!validInclusiveRange(part.verseStart, part.verseEnd, getVerseCount(part.surah), 1)
			))
	)
		throw new TypeError('Invalid verse range');
	for (const verses of Object.values(content.projectTranslation.versesTranslations)) {
		if (!record(verses) || Object.keys(verses).some((key) => !parseVerseKey(key)))
			throw new TypeError('Invalid translated verse');
	}
	const context = content.segmentationContext;
	if (
		kind === 'recitation' &&
		context != null &&
		(!record(context) ||
			!Array.isArray(context.alignedSegments) ||
			context.alignedSegments.some(
				(segment) => segment?.type !== 'Pre-defined Subtitle' && !validAlignment(segment, true)
			))
	)
		throw new TypeError('Invalid segmentation context');
	const editions = new Set<string>();
	for (const { name } of content.projectTranslation.addedTranslationEditions) {
		if (!name || typeof name !== 'string' || editions.has(name))
			throw new TypeError('Invalid edition');
		editions.add(name);
	}
	const { translations } = timeline;
	if (
		translations !== undefined &&
		(!record(translations) ||
			Array.isArray(translations) ||
			Object.entries(translations).some(
				([id, state]) => !editions.has(id) || !validTrackPresentation(state)
			))
	)
		throw new TypeError('Invalid translation track');
	const assets = new Set<number>();
	for (const { id, filePath } of content.assets) {
		if (!Number.isSafeInteger(id) || assets.has(id) || typeof filePath !== 'string')
			throw new TypeError('Invalid asset');
		assets.add(id);
	}
	const ids = new Set<number>();
	const partIds = new Set<string>();
	const audioIds = new Set(
		timeline.tracks
			.filter((track) => track.type === 'Audio')
			.flatMap((track) => track.clips.map((clip) => clip.id))
	);
	for (const track of timeline.tracks) {
		if (
			!validTrackPresentation(track) ||
			(track.freeSubtitle !== undefined &&
				(typeof track.freeSubtitle !== 'boolean' ||
					(track.freeSubtitle && track.type !== 'CustomClip')))
		)
			throw new TypeError('Invalid track presentation');
		if (track.transitions !== undefined) {
			if (!['Audio', 'Video'].includes(track.type) || !Array.isArray(track.transitions))
				throw new TypeError('Invalid track transitions');
			const clips = [...track.clips].sort((a, b) => a.startTime - b.startTime);
			const indexes = new Map(clips.map(({ id }, index) => [id, index]));
			const outgoingIds = new Set<number>();
			for (const transition of track.transitions) {
				if (!validTrackTransition(transition)) throw new TypeError('Invalid transition');
				const index = indexes.get(transition.outgoingId);
				if (
					index === undefined ||
					clips[index + 1]?.id !== transition.incomingId ||
					transitionCutTime(clips[index], clips[index + 1]) === undefined ||
					outgoingIds.has(transition.outgoingId) ||
					transitionCatalog[transition.effect].kind !== track.type.toLowerCase()
				)
					throw new TypeError('Invalid transition cut');
				outgoingIds.add(transition.outgoingId);
			}
		}
		if (kind === 'speech' && track.type === 'Subtitle' && 'completedAiSteps' in track) {
			const steps = track.completedAiSteps;
			if (
				!record(steps) ||
				['correction', 'rearrangement', 'references'].some((key) => typeof steps[key] !== 'boolean')
			)
				throw new TypeError('Invalid speech workflow state');
		}
		for (const clip of track.clips) {
			if (
				!Number.isSafeInteger(clip.id) ||
				ids.has(clip.id) ||
				!Number.isFinite(clip.startTime) ||
				!Number.isFinite(clip.endTime) ||
				clip.endTime < clip.startTime ||
				!Number.isFinite(clip.duration) ||
				Math.abs(clip.duration - durationBetweenMs(clip.startTime, clip.endTime)) > 0.001 ||
				typeof clip.type !== 'string' ||
				!clip.type
			)
				throw new TypeError('Invalid clip');
			ids.add(clip.id);
			if (
				clip.audioClipId != null &&
				(typeof clip.audioClipId !== 'number' ||
					!audioIds.has(clip.audioClipId) ||
					(track.type !== 'Subtitle' && !(track.freeSubtitle && clip.type === 'Custom Text')))
			)
				throw new TypeError('Invalid subtitle audio binding');
			if (
				clip.linkId != null &&
				(!Number.isSafeInteger(clip.linkId) || !['Audio', 'Video'].includes(track.type))
			)
				throw new TypeError('Invalid media link');
			if (
				clip.type === 'Asset' &&
				(!validClipParameters(clip.adjustments, clip.curves) ||
					(clip.volumePercent !== undefined &&
						(typeof clip.volumePercent !== 'number' ||
							!Number.isFinite(clip.volumePercent) ||
							clip.volumePercent < 0 ||
							clip.volumePercent > 200)))
			)
				throw new TypeError('Invalid clip parameters');
			if (kind === 'recitation' || kind === 'speech') {
				if (
					clip.wordLinks !== undefined &&
					(!Array.isArray(clip.wordLinks) ||
						clip.wordLinks.some((i) => !Number.isSafeInteger(i) || i < 1))
				)
					throw new TypeError('Invalid word links');
				if (
					clip.madd !== undefined &&
					(!record(clip.madd) ||
						typeof clip.madd.key !== 'string' ||
						!Array.isArray(clip.madd.intervals) ||
						clip.madd.intervals.some(
							(m) =>
								!record(m) ||
								(m.manual !== undefined && typeof m.manual !== 'boolean') ||
								!Number.isSafeInteger(m.word) ||
								Number(m.word) < 0 ||
								!Number.isSafeInteger(m.letter) ||
								Number(m.letter) < 1 ||
								!Number.isFinite(m.start) ||
								Number(m.start) < 0 ||
								!Number.isFinite(m.end) ||
								Number(m.end) <= Number(m.start)
						))
				)
					throw new TypeError('Invalid madd interval');
				if (
					kind === 'recitation' &&
					track.type === 'Subtitle' &&
					!['quran-verse', 'Pre-defined Subtitle'].includes(clip.type)
				)
					throw new TypeError('Invalid recitation clip');
				if (kind === 'speech' && track.type === 'Subtitle') {
					checkSpeechContent(clip, editions, partIds);
					const alignment = clip.alignmentMetadata;
					if (alignment != null && (!record(alignment) || !validWordTimings(alignment.words)))
						throw new TypeError('Invalid speech timing');
				}
				if (
					track.type === 'CustomClip' &&
					(clip.type !== 'Custom Text' || !validTextFades(clip.adjustments))
				)
					throw new TypeError('Invalid overlay');
			}
			if (
				clip.verseNumberStyles !== undefined &&
				(!record(clip.verseNumberStyles) ||
					Object.values(clip.verseNumberStyles).some(
						(parts) => !record(parts) || !validStyles(Object.values(parts))
					))
			)
				throw new TypeError('Invalid verse number styles');
			if (clip.arabicInlineStyleRuns !== undefined && !validStyles(clip.arabicInlineStyleRuns))
				throw new TypeError('Invalid word styles');
			if (
				clip.type !== 'speech-segment' &&
				clip.translations !== undefined &&
				(!record(clip.translations) ||
					Object.values(clip.translations).some(
						(t) =>
							!record(t) ||
							typeof t.text !== 'string' ||
							(t.inlineStyleRuns !== undefined && !validStyles(t.inlineStyleRuns)) ||
							(kind === 'recitation' &&
								('parts' in t ||
									(t.type === 'verse'
										? typeof t.isBruteForce !== 'boolean' ||
											!indexRange(t, 'startWordIndex', 'endWordIndex')
										: t.type !== 'other' && t.type !== 'predefined')))
					))
			)
				throw new TypeError('Invalid translation');
			if (track.type === 'Audio' || track.type === 'Video') {
				if (
					clip.type !== 'Asset' ||
					!assets.has(clip.assetId as number) ||
					(clip.sourceStartTime !== undefined &&
						(typeof clip.sourceStartTime !== 'number' || sourceMs(clip.sourceStartTime) < 0))
				)
					throw new TypeError('Invalid media reference');
			}
			if (
				clip.type === 'quran-verse' &&
				(!validInclusiveRange(
					clip.startWordIndex,
					clip.endWordIndex,
					getVerseWordCount(clip.surah, clip.verse),
					0
				) ||
					(clip.alignmentMetadata != null && !validAlignment(clip.alignmentMetadata, false)))
			)
				throw new TypeError('Invalid verse');
		}
	}
	return file;
}
