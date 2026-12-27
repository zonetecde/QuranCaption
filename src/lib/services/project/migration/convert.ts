import { groups, newZone } from '$lib/classes/styles/overlayZones';
import { animationStack, type Animation } from '$lib/classes/styles/definitions/animations';
import { transitionCutTime, type TrackTransition } from '$lib/core/transitions';
import { previewSize } from '$lib/render/previewSize';
import { durationBetweenMs } from '$lib/core/time';
import { parseVerseKey, validQuranAlignment } from '$lib/core/quran';
import { Quran } from '$lib/classes/quran/Quran';
import { getTranslationTrimUnits } from '$lib/classes/translations/Translation.svelte';
import {
	legacyEditionCandidates as candidates,
	type Edition
} from '$lib/classes/translations/Edition';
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
				type: ProjectFile['content']['timeline']['tracks'][number]['type'] | 'CustomText';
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
export { candidates };

/**
 * Compare les unités indexées sans modifier les textes du projet.
 * @param {string} source Verset V3.
 * @param {string} local Verset installé.
 * @returns {boolean} Mêmes mots et ponctuation aux mêmes indices.
 */
function sameVerse(source: string, local: string): boolean {
	if (!source || !local) return false;
	if (source === local) return true;
	const old = getTranslationTrimUnits(source);
	const current = getTranslationTrimUnits(local);
	return (
		old.length > 0 &&
		old.length === current.length &&
		old.every((unit, i) => unit.text === current[i].text)
	);
}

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
			keys.every((k) => sameVerse(verses[k], local[k]))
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

/** @param {Data} values Réglages V3 effectifs. @param {Data} curves Images clés de cette portée.
 * @returns {Data} Zones V4 conservant la couleur et les arrêts du masque V3. */
function overlay(values: Data, curves: Data): Data {
	const mode = 'background-overlay-mode';
	const opacity = 'overlay-opacity';
	const coverage = 'background-overlay-fade-coverage';
	const softness = 'background-overlay-fade-softness';
	const intensity = 'background-overlay-fade-intensity';
	const curve = 'background-overlay-fade-curve';
	const id = String(values[mode] ?? 'uniform');
	const color = String(values['overlay-color'] ?? '#000000');
	const vertical = id === 'fade-top-bottom';
	const single = { 'overlay-zones': '' };
	// Un masque animé ou inversé conserve son interpolation native et ses images clés.
	if (
		(!vertical && id !== 'fade-left-right') ||
		values['background-overlay-fade-invert'] ||
		!/^#[0-9a-f]{6}$/i.test(color) ||
		values['overlay-custom-css'] ||
		Object.keys(curves).some((key) => key.includes('overlay-') && key !== 'overlay-blur')
	)
		return single;

	const width = Number(values[coverage] ?? 0.75) / 2;
	const soft = Number(values[softness] ?? 1);
	const alpha = Number(values[opacity] ?? 0.65);
	const base = alpha * (1 - Number(values[intensity] ?? 1));
	const end = vertical ? 1 - width * (1 - soft) : width;
	const shape = String(values[curve] ?? 'linear');
	const reversed = shape === 'ease-in' ? 'ease-out' : shape === 'ease-out' ? 'ease-in' : shape;
	// L'opacité centrale ne doit être appliquée qu'une fois, même si les deux bords sont actifs.
	const edges = groups[id].map((edge, index) => ({
		[mode]: edge,
		'overlay-color': color,
		[opacity]: base === 1 ? 0 : (alpha - base) / (1 - base),
		[intensity]: 1,
		[coverage]: end,
		[softness]: vertical ? (width * soft) / end : soft,
		[curve]: vertical === (index === 0) ? reversed : shape
	}));
	const extra = [{ ...newZone(edges[1][mode]), ...edges[1] }];
	if (base > 0) extra.push({ ...newZone('uniform'), 'overlay-color': color, [opacity]: base });
	return { ...edges[0], 'overlay-zones': JSON.stringify([{}, ...extra]) };
}

/** @param {Property[]} styles Propriétés sérialisées. @param {Data} [overrides] Réglages locaux.
 * @param {Data} [overrideKeyframes] Courbes locales. @returns {object} Valeurs et courbes du document V4. */
export function block(styles: Property[], overrides?: Data, overrideKeyframes?: Data) {
	const values: Data = {},
		curves: Data = {};
	for (const { id, value, valueType, keyframes } of styles) {
		if (!id) throw Error('Invalid style');
		if (id in Object.prototype || id === 'prototype') throw Error('Invalid style');
		const key = id.startsWith('custom-text-composite-') ? 'custom-text-composite' : id;
		if (key === 'reactive-font-size') continue;
		values[key] = valueType === 'composite' ? block(Array.isArray(value) ? value : []) : value;
		if (keyframes?.length) curves[key] = keyframes;
	}
	// V3 recalculait la taille à chaque image, même avec la valeur temporaire « none ».
	if (Number(values['max-height']) > 0) values['fit-text-to-box'] = true;
	if ('overlay-enable' in values || 'background-overlay-mode' in values || overrides) {
		const global = overlay(values, curves);
		for (const clip of new Set([
			...Object.keys(overrides ?? {}),
			...Object.keys(overrideKeyframes ?? {})
		])) {
			const local: Data = { ...(overrides?.[clip] as Data) };
			const keys = (overrideKeyframes?.[clip] ?? {}) as Data;
			if (
				!overrides ||
				![...Object.keys(local), ...Object.keys(keys)].some((k) => k.includes('overlay-'))
			)
				continue;
			const effective: Data = {
				'background-overlay-mode': 'uniform',
				'overlay-opacity': 0.65,
				'background-overlay-fade-coverage': 0.75,
				'background-overlay-fade-softness': 1,
				'background-overlay-fade-curve': 'linear',
				'background-overlay-fade-intensity': 1,
				...values,
				...local
			};
			const converted = overlay(effective, { ...curves, ...keys });
			for (const key of new Set([...Object.keys(global), ...Object.keys(converted)])) {
				const next = converted[key] ?? effective[key];
				if (next !== undefined && next !== (global[key] ?? values[key])) local[key] = next;
				else if (key in converted) delete local[key];
			}
			overrides[clip] = local;
		}
		Object.assign(values, global);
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

/**
 * Traduit les interrupteurs V3 en une composition synchronisée sur les mots.
 * @param {Data} s Réglages effectifs du sous-titre ou du clip.
 * @param {number} fade Fondu des mots en millisecondes.
 * @returns {Data} Animation native et état du panneau mot à mot.
 */
function wordEffects(s: Data, fade: number): Data {
	const items: Animation[] = [];
	const persist = !!s['wbw-persist-color'];
	const tail = !persist && fade > 0;
	if (s['wbw-show-current-word-only']) {
		items.push({ variant: 13 });
	} else {
		if (s['enable-wbw-highlight']) items.push({ variant: persist ? 1 : 0 });
		if (s['wbw-reveal-on-recitation'])
			items.push({ variant: 6, appearance: { verse: !!s['wbw-always-show-verse-number'] } });
		if (s['wbw-reveal-specific-word-style'])
			items.push({ variant: 11, appearance: { keep: !!s['wbw-keep-specific-word-style'] } });
		if (s['enable-wbw-underline'])
			items.push({
				variant: 2,
				appearance: { instant: true, thickness: Number(s['wbw-underline-thickness'] ?? 1) }
			});
		if (s['enable-wbw-glow'])
			items.push({
				variant: 7,
				appearance: {
					color: String(s['wbw-glow-color']),
					glowRadius: Number(s['wbw-glow-blur'] ?? 10),
					tint: false
				}
			});
		if (s['enable-wbw-background'] && s['wbw-bg-color'] !== '#00000000')
			items.push({
				variant: 8,
				appearance: {
					color: String(s['wbw-bg-color']),
					opacity: 100,
					paddingX: 0,
					paddingY: 0,
					radius: 0
				}
			});
	}
	if (s['enable-wbw-line-background'])
		items.push({
			variant: 9,
			appearance: {
				color: String(s['wbw-line-background-color']),
				thickness: Number(s['wbw-line-background-height'] ?? 1),
				offset: Number(s['wbw-line-background-position'] ?? 15),
				paddingX: Number(s['wbw-line-background-padding'] ?? 0)
			}
		});
	if (s['enable-wbw-current-word-opacity'])
		items.push({
			variant: 10,
			appearance: { opacity: 100 * Number(s['wbw-current-word-opacity'] ?? 1) }
		});
	if (s['wbw-current-word-custom-css'])
		items.push({ variant: 12, appearance: { css: String(s['wbw-current-word-custom-css']) } });
	for (const item of items) {
		item.sync = 'word';
		item.fadeIn = fade;
		item.fadeOut = [1, 6].includes(item.variant) || item.appearance?.keep ? 0 : fade;
		if (item.variant !== 13) item.appearance = { tail, keep: persist, ...item.appearance };
	}
	return {
		'wbw-enable': !!items.length,
		'animation-11': JSON.stringify(animationStack(items)) ?? ''
	};
}

/**
 * @param {Data} v Propriétés de l’image V3.
 * @param {{width:number,height:number}} dimensions Format du projet ou du préréglage.
 * @returns {object} Position et échelle dans le repère V4.
 */
export function imageAdjustments(v: Data, dimensions: { width: number; height: number }) {
	const zoom = Number(v.scale ?? 1) * 100;
	const [width, height] = previewSize(dimensions);
	return {
		naturalSize: true,
		zoomX: zoom,
		zoomY: zoom,
		x: (100 * Number(v['horizontal-position'] ?? 0)) / width,
		y: (100 * Number(v['vertical-position'] ?? 0)) / height,
		opacity: 100 * Number(v.opacity ?? 1)
	};
}

/** @param {Legacy} old Projet privé consommé une seule fois.
 * @param {number} id Destination libre. @param {Installed[]} installed Éditions disponibles sans téléchargement.
 * @param {Function} [measure] Dimensions réelles du média local avant cadrage.
 * @returns {Promise<object>} Document natif contrôlé et avertissements indépendants des statuts. */
export async function convertLegacy(
	old: Legacy,
	id: number,
	installed: Installed[] = [],
	measure?: (path: string) => Promise<{ width: number; height: number } | undefined>
) {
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
		({ target, categories, overrides, overrideKeyframes }) => {
			const local = target === 'global' ? { ...overrides } : undefined;
			return {
				target: names.get(target) ?? target,
				...block(
					categories.flatMap((c) => c.styles),
					local,
					overrideKeyframes
				),
				overrides: local ?? overrides,
				overrideKeyframes
			};
		}
	);
	const global = rows.find((r) => r.target === 'global')!;
	const fade = Math.min(3600000, Math.max(0, Number(global.values['fade-duration']) || 0));
	for (const { target, values, overrides } of rows) {
		// La V3 pouvait enregistrer le réglage LTR par défaut même pour une édition RTL.
		const name = speech ? target.replace(/-(quran|citation)$/, '') : target;
		if (editions.some((e) => e.name === name && e.direction === 'rtl'))
			values['text-direction'] = true;
		if (target !== 'arabic' && !targets.includes(target)) continue;
		// Le fondu V3 couvrait les deux bords du sous-titre, mais chaque mot utilisait la durée entière.
		if (fade) {
			const edge = JSON.stringify({ variant: 0, duration: fade / 2, easing: 'linear' });
			values['animation-0'] = edge;
			values['animation-1'] = edge;
		}
		Object.assign(values, wordEffects(values, fade));
		for (const local of Object.values(overrides ?? {}) as Data[]) {
			if (Object.keys(local).some((key) => key.includes('wbw-')))
				Object.assign(local, wordEffects({ ...values, ...local }, fade));
		}
		// En V3, le fond était un bloc vide de hauteur fixe. En mode automatique,
		// la V4 lui donnerait la hauteur du texte même lorsque cette hauteur valait zéro.
		if (values['max-height'] === 0 && (values['background-enable'] || values['border-enable']))
			values['fit-text-to-box'] = true;
	}
	const dimensions = global.values['video-dimension'] as {
		width: number;
		height: number;
	};
	const hidden: Record<string, { hidden: boolean }> = {};
	// Certaines sauvegardes contiennent encore du texte après retrait de l'édition.
	if (!speech)
		for (const track of content.timeline.tracks)
			if (track.type === 'Subtitle')
				for (const c of track.clips) {
					for (const [name, tr] of Object.entries(c.translations ?? {})) {
						if (
							names.has(name) ||
							!tr ||
							typeof tr !== 'object' ||
							typeof tr.text !== 'string' ||
							!tr.text
						)
							continue;
						if (
							!name ||
							name in Object.prototype ||
							name === 'prototype' ||
							Object.hasOwn(sources, name)
						)
							throw Error('Invalid edition');
						names.set(name, name);
						hidden[name] = { hidden: true };
						editions.push({
							name,
							key: name,
							author: name,
							title: name,
							language: '',
							direction: 'ltr',
							personal: 'project',
							source: '',
							comments: '',
							version: '',
							showInTranslationsEditor: false
						});
						sources[name] = Object.fromEntries(
							Object.entries(pt.versesTranslations[name] ?? {}).filter(
								([k, v]) => parseVerseKey(k) && typeof v === 'string'
							)
						);
						if (!rows.some((r) => r.target === name))
							rows.push({
								target: name,
								values: {},
								curves: {},
								overrides: undefined,
								overrideKeyframes: undefined
							});
						issues.add(name);
					}
				}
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
	const ratios = new Map<number, number>();
	for (const track of content.timeline.tracks) {
		const clips: ClipData[] = [];
		const type = track.type === 'CustomText' ? 'CustomClip' : track.type;
		for (const original of track.clips) {
			if (original.type === 'Silence') continue;
			const clip = {
				...pick(
					original,
					'id type startTime endTime assetId sourceStartTime loopUntilAudioEnd loopToClipEnd animateImageZoom imageZoomEnd volumePercent showWaveform surah verse startWordIndex endWordIndex isFullVerse isLastWordsOfVerse wbwTranslation wbwTimestampsManuallyEdited alignmentMetadata hasBeenVerified needsLongReview needsWbwTimestampReview needsReview needsCoverageReview comeFromIA confidence predefinedSubtitleType text arabicInlineStyleRuns speaker'
				),
				duration: durationBetweenMs(original.startTime, original.endTime)
			} as LegacyClip;
			if (ids.has(clip.id)) throw Error('Duplicate clip');
			if (!Number.isInteger(clip.id)) throw Error('Invalid clip');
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
					else if (!hidden[name]) issues.add(key + ' #' + clip.id);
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
			} else if (type === 'Video' && clip.type === 'Asset') {
				const style = { ...global.values, ...(global.overrides?.[clip.id] as Data) };
				const zoom = Math.max(100, Math.min(300, Number(style['media-scale'] ?? 100)));
				const x = Math.max(-100, Math.min(100, Number(style['media-position-x'] ?? 0))),
					y = Math.max(-100, Math.min(100, Number(style['media-position-y'] ?? 0)));
				const rotation = Number(style['media-rotation'] ?? 0);
				const fill = !!style['media-fill'];
				let width = zoom,
					height = zoom;
				// Sans rotation, object-position déplaçait aussi le média dans son cadre V3.
				if (!rotation && (x || y)) {
					const asset = assets.find((a) => a.id === clip.assetId);
					if (asset && measure && !ratios.has(asset.id)) {
						const size = await measure(asset.filePath);
						ratios.set(
							asset.id,
							size && size.width > 0 && size.height > 0 ? size.width / size.height : 0
						);
					}
					const ratio = asset && ratios.get(asset.id);
					if (ratio && dimensions?.width && dimensions.height) {
						const relative = (ratio * dimensions.height) / dimensions.width;
						const fit = fill ? Math.max : Math.min;
						width *= fit(1, relative);
						height *= fit(1, 1 / relative);
					} else issues.add('#' + clip.id);
				}
				clip.adjustments = {
					fill,
					zoomX: zoom,
					zoomY: zoom,
					rotation,
					x: ((100 - width) * x) / 200,
					y: ((100 - height) * y) / 200
				};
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
				tracks.push({
					type: 'Video',
					id: tracks.length + 1,
					clips: [
						{
							...clip,
							type: 'Asset',
							assetId,
							adjustments: imageAdjustments(v, dimensions)
						}
					]
				});
				issues.add('#' + clip.id);
				continue;
			}
			clips.push(clip);
		}
		const transitions: TrackTransition[] = [];
		const duration = Number(global.values['video-clip-transition-duration']);
		const effect = global.values['video-clip-transition'];
		if (
			type === 'Video' &&
			duration > 0 &&
			(effect === 'crossfade' || effect === 'fade-through-black')
		) {
			for (let i = 1; i < clips.length; i++) {
				const a = clips[i - 1],
					b = clips[i];
				if (transitionCutTime(a, b) !== undefined)
					transitions.push({
						outgoingId: a.id,
						incomingId: b.id,
						duration,
						alignment: 'center',
						effect: effect === 'crossfade' ? 'cross-dissolve' : 'dip-to-color',
						settings: {},
						curve: [1 / 3, 2 / 3]
					});
			}
		}
		tracks.push({
			id: tracks.length + 1,
			type,
			transitions: transitions.length ? transitions : undefined,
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
			timeline: {
				tracks,
				translations: hidden,
				videoTrackId: tracks.filter((t) => t.type === 'Video').at(-1)?.id
			},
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
