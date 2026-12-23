import { durationBetweenMs } from '$lib/core/time';
import { parseVerseKey, validQuranAlignment } from '$lib/core/quran';
import { Quran } from '$lib/classes/quran/Quran';
import type { Edition } from '$lib/classes/translations/Edition';
import type { ClipData, ProjectFile } from '$lib/core/document';
import { decodeProject, encodeProject } from '$lib/editor/session/projectFile';
import { readRecitation, readSpeech, type LegacyClip, type Verses } from './readers';

type Data = Record<string, unknown>;
type Property = { id: string; value: unknown; valueType: string; keyframes?: unknown[] };
type Category = { id: string; styles: Property[] };
type Row = { target: string; categories: Category[]; overrides?: Data; overrideKeyframes?: Data };
type Asset = {
	id: number;
	filePath: string;
	fileName: string;
	type: string;
	duration: { ms: number };
	sourceType?: string;
	metadata?: Data;
};
type Legacy = {
	detail: ProjectFile['detail'] & { translations: Record<string, number> };
	content: {
		timeline: {
			tracks: {
				type: string;
				clips: (LegacyClip & { category: Category })[];
				volumePercent?: number;
			}[];
		};
		assets: Asset[];
		overlayLayerOrder?: string[];
		projectTranslation: { addedTranslationEditions: Edition[]; versesTranslations: Verses };
		videoStyle: { styles: Row[] };
	};
	projectEditorState?: {
		export?: Data;
		subtitlesEditor?: {
			segmentationContext?: {
				alignedSegments: { type: string; refFrom: string; refTo: string; words: unknown[] }[];
			};
		};
	};
};
export type Installed = { edition: Edition; verses: Record<string, string> };
export const candidates: Record<string, string[]> = {
	'fra-muhammadhameedu': ['qc-fr-hamidullah', 'qc-fr-hamidullah-tanzil'],
	'qdc-translation-31': ['qc-fr-hamidullah', 'qc-fr-hamidullah-tanzil'],
	'eng-mustafakhattaba': ['qc-en-mustafakhattab'],
	'eng-saheehinternational': ['qc-en-saheehinternational'],
	'eng-saheehinternational-2': ['qc-en-saheehinternational'],
	'qdc-translation-20': ['qc-en-saheehinternational'],
	'spa-muhammadisagarc': ['enc-spanish_garcia']
};

/** @param {Edition} old Identité historique. @param {Record<string,string>} verses Sources du projet.
 * @param {Installed[]} installed Ressources locales. @returns {Edition} Correspondance unique ou édition propre au projet. */
export function resolveEdition(
	old: Edition,
	verses: Record<string, string>,
	installed: Installed[]
): Edition {
	const keys = Object.keys(verses);
	const matches = installed.filter(
		({ edition, verses: local }) =>
			candidates[old.name]?.includes(edition.key) &&
			keys.length &&
			keys.every((k) => verses[k] && verses[k] === local[k])
	);
	if (matches.length === 1)
		return {
			...matches[0].edition,
			includeNotes: false,
			showInTranslationsEditor: old.showInTranslationsEditor
		};
	const {
		name,
		author,
		language,
		direction,
		source,
		comments,
		version,
		title,
		showInTranslationsEditor
	} = old;
	return {
		name,
		key: name,
		author,
		language,
		direction,
		source,
		comments,
		title: title ?? author,
		version: version ?? '',
		showInTranslationsEditor,
		personal: 'project',
		includeNotes: false
	};
}

/** @param {Property[]} styles Propriétés sérialisées. @returns {object} Valeurs et courbes du document V4. */
function block(styles: Property[]) {
	const values: Data = {},
		curves: Data = {};
	for (const { id, value, valueType, keyframes } of styles) {
		if (!id) throw Error('Invalid style');
		if (id in Object.prototype || id === 'prototype') throw Error('Invalid style');
		const key = id.startsWith('custom-text-composite-') ? 'custom-text-composite' : id;
		if (key === 'reactive-font-size')
			values['fit-text-to-box'] = value !== false && value !== 'none';
		else values[key] = valueType === 'composite' ? block(Array.isArray(value) ? value : []) : value;
		if (keyframes?.length) curves[key] = keyframes;
	}
	return { values, curves };
}

/** @param {Data} source Objet historique. @param {string} keys Liste blanche de propriétés.
 * @returns {Data} Sous-ensemble sans état temporaire de l'ancien éditeur. */
function pick(source: Data, keys: string): Data {
	return Object.fromEntries(
		keys
			.split(' ')
			.filter((k) => Object.hasOwn(source, k))
			.map((k) => [k, source[k]])
	);
}

/** @param {string} raw Document historique. @returns {Legacy} Données sans constructeur ni clé réservée. */
export function parseLegacy(raw: string): Legacy {
	const old = JSON.parse(raw, (key, value) => {
		if (['__proto__', 'constructor', 'prototype'].includes(key)) throw Error('Invalid data key');
		return key === '__className' ? undefined : value;
	});
	if (
		old?.version ||
		!Number.isSafeInteger(old?.detail?.id) ||
		typeof old.detail.name !== 'string' ||
		!Array.isArray(old.content?.timeline?.tracks) ||
		!Array.isArray(old.content?.videoStyle?.styles)
	)
		throw Error('Invalid legacy project');
	return old;
}

/** @param {Legacy} old Projet privé consommé une seule fois.
 * @param {number} id Destination libre. @param {Installed[]} installed Éditions disponibles sans téléchargement.
 * @returns {Promise<object>} Document natif contrôlé et avertissements indépendants des statuts. */
export async function convertLegacy(old: Legacy, id: number, installed: Installed[] = []) {
	const { detail, content, projectEditorState } = old;
	const speech =
		content.videoStyle.styles.some((r) => r.target === 'arabic-citation') ||
		('speaker' in detail && !('reciter' in detail));
	const kind = speech ? 'speech' : 'recitation';
	if (!speech) await Quran.load();
	const issues = new Set<string>();
	const pt = content.projectTranslation;
	const sources: Verses = {};
	const names = new Map<string, string>();
	const summary: Data = {};
	const editions = pt.addedTranslationEditions.map((e) => {
		if (!e.name || e.name in Object.prototype || e.name === 'prototype')
			throw Error('Invalid edition');
		const verses = Object.fromEntries(
			Object.entries(pt.versesTranslations[e.name] ?? {}).filter(
				([k, v]) => parseVerseKey(k) && typeof v === 'string'
			)
		);
		let edition = resolveEdition(e, verses, speech ? [] : installed);
		if (speech && e.quranEdition)
			edition.quranEdition = resolveEdition(e.quranEdition, verses, installed);
		if (names.has(e.name)) throw Error('Duplicate edition');
		if (names.size && Object.hasOwn(sources, edition.name)) edition = resolveEdition(e, verses, []);
		names.set(e.name, edition.name);
		sources[edition.name] = verses;
		summary[edition.name] = { label: e.author, percentage: detail.translations?.[e.author] ?? 0 };
		return edition;
	});
	const targets = [...names.values()];
	const rows = content.videoStyle.styles.map(
		({ target, categories, overrides, overrideKeyframes }) => ({
			target: names.get(target) ?? target,
			...block(categories.flatMap((c) => c.styles)),
			overrides,
			overrideKeyframes
		})
	);
	const dimensions = rows.find((r) => r.target === 'global')?.values['video-dimension'] as {
		width: number;
		height: number;
	};
	const assets: Asset[] = content.assets.map(
		({ id, fileName, filePath, type, duration, sourceType, metadata }) => ({
			id,
			fileName,
			filePath,
			type,
			duration,
			sourceType,
			metadata: pick(metadata ?? {}, 'authorName authorUrl skipConstantBitrateWarning')
		})
	);
	const tracks: ProjectFile['content']['timeline']['tracks'] = [];
	const ids = new Set<number>();
	for (const track of content.timeline.tracks) {
		const clips: ClipData[] = [];
		const type = track.type === 'CustomText' ? 'CustomClip' : track.type;
		for (const original of track.clips) {
			if (original.type === 'Silence') continue;
			const clip = {
				...pick(
					original,
					'id type startTime endTime assetId sourceStartTime loopUntilAudioEnd animateImageZoom imageZoomEnd volumePercent showWaveform surah verse startWordIndex endWordIndex isFullVerse isLastWordsOfVerse wbwTranslation wbwTimestampsManuallyEdited alignmentMetadata hasBeenVerified needsLongReview needsWbwTimestampReview needsReview needsCoverageReview comeFromIA confidence predefinedSubtitleType text arabicInlineStyleRuns speaker'
				),
				duration: durationBetweenMs(original.startTime, original.endTime)
			} as LegacyClip;
			if (ids.has(clip.id)) throw Error('Duplicate clip');
			if (!Number.isSafeInteger(clip.id)) {
				const key = String(clip.id);
				let free = -1;
				while (ids.has(free)) free--;
				clip.id = free;
				for (const row of rows)
					for (const map of [row.overrides, row.overrideKeyframes]) {
						if (map && Object.hasOwn(map, key)) {
							map[free] = map[key];
							delete map[key];
						}
					}
			}
			ids.add(clip.id);
			if (type === 'Subtitle') {
				clip.translations = {};
				for (const [key, name] of names) {
					const tr = original.translations?.[key];
					if (tr && typeof tr === 'object') clip.translations[name] = tr;
					else issues.add(key + ' #' + clip.id);
				}
				if (original.visualMergeGroupId) {
					const mode = original.visualMergeMode;
					clip.visualMerges = Object.fromEntries(
						['arabic', ...targets]
							.filter(
								(t) => mode === 'both' || mode === (t === 'arabic' ? 'arabic' : 'translation')
							)
							.map((t) => [t, original.visualMergeGroupId])
					);
				}
				if (speech) {
					clips.push(readSpeech(clip, targets, sources, issues));
					continue;
				}
				await readRecitation(clip, sources, issues);
			} else if (clip.type === 'Custom Text') {
				clip.adjustments = {};
				clip.category = { id: original.category.id, ...block(original.category.styles) };
			} else if (clip.type === 'Custom Image') {
				const { values: v } = block(original.category.styles);
				const filePath = String(v.filepath);
				let assetId = clip.id;
				while (assets.some((a) => a.id === assetId)) assetId++;
				assets.push({
					id: assetId,
					filePath,
					fileName: filePath.split(/[\\/]/).pop()!,
					type: 'image',
					duration: { ms: 0 },
					metadata: {}
				});
				const zoom = Number(v.scale ?? 1) * 100;
				tracks.push({
					type: 'Video',
					id: tracks.length + 1,
					clips: [
						{
							...clip,
							type: 'Asset',
							assetId,
							adjustments: {
								naturalSize: true,
								zoomX: zoom,
								zoomY: zoom,
								x: (100 * Number(v['horizontal-position'] ?? 0)) / dimensions.width,
								y: (100 * Number(v['vertical-position'] ?? 0)) / dimensions.height,
								opacity: 100 * Number(v.opacity ?? 1)
							}
						}
					]
				});
				issues.add('#' + clip.id);
				continue;
			}
			clips.push(clip);
		}
		tracks.push({
			id: tracks.length + 1,
			type: type as 'Subtitle',
			clips,
			...(track.volumePercent !== undefined ? { volumePercent: track.volumePercent } : {})
		});
	}
	const context = projectEditorState?.subtitlesEditor?.segmentationContext;
	const valid = context?.alignedSegments?.every(
		(a) => a.type === 'Pre-defined Subtitle' || validQuranAlignment(a.refFrom, a.refTo, a.words)
	);
	if (context && !valid && !speech) issues.add('WBW');
	const file = {
		version: 4,
		kind,
		detail: {
			...pick(
				detail,
				'name createdAt updatedAt status duration reciter speaker audioLanguage percentageCaptioned transcriptionProgress verseRange starred'
			),
			id,
			translations: summary,
			batchId: null,
			batchOrder: null
		},
		content: {
			assets,
			timeline: { tracks, videoTrackId: tracks.filter((t) => t.type === 'Video').at(-1)?.id },
			videoStyle: { styles: rows },
			projectTranslation: { addedTranslationEditions: editions, versesTranslations: sources },
			segmentationContext: valid && !speech ? context : undefined,
			overlayLayerOrder: content.overlayLayerOrder?.map((k) => names.get(k) ?? k) ?? []
		},
		preferences: {
			export: pick(
				projectEditorState?.export ?? {},
				'fps videoStartTime videoEndTime exportWithoutBackground customFileName subtitleFormat exportOnlyRecitation skipRanges recitationCutMarginMs recitationMinimumSilenceMs'
			)
		}
	};
	const project = decodeProject(JSON.parse(JSON.stringify(file)));
	return {
		file: encodeProject(project),
		issues: [...issues],
		batch: detail.batchId != null,
		local: editions.filter((e) => (e.quranEdition ?? e).personal).map((e) => e.author)
	};
}
