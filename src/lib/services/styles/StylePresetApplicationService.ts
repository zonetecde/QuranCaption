import { needsCalligraphy } from '$lib/classes/quran/calligraphy';
import { installResource } from '$lib/services/translations/translationCatalog.svelte';
import { applyCameraPreset, cameraTargets } from '$lib/services/styles/OverlayLayerService';
import { legacyEditionCandidates } from '$lib/classes/translations/Edition';
import { normalizeTimedOverlayRanges } from './TimedOverlayRanges';
import { editionInfo, presetProduct } from '$lib/classes/styles/VideoStylePresetSerializer';
import type { PresetGroup, StyleName } from '$lib/classes/styles/types';
import { getRiwayahForFontFamily, isNonHafsRiwayah } from '../quran/RiwayahProvider';
import { SpeechTrack } from '$lib/classes/timeline/tracks/SpeechTrack.svelte';
import { readStyles } from '$lib/classes/styles/styleDocument';
import { importImageClips } from './imageClips';
import type { Project } from '$lib/classes/project/Project';
import { AssetTrack, CustomTextTrack, type Track } from '$lib/classes/timeline/tracks';
import { TrackType } from '$lib/classes/enums';
import { editorSignal, projectOf, getProjectSession } from '$lib/editor/session/projectSession';
import type { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import type { StylesData, VideoStyleFileData } from '$lib/classes/styles';
import { importCustomStyleClips } from './ProjectStyleContentService';
import { applyLayerOrder, getOverlayLayerOrder, layerFlags } from './OverlayLayerService';

type ApplyStylePresetOptions = {
	projectContent: ProjectContent;
	projectId?: number;
	data: VideoStyleFileData;
	translationAssignments?: Record<string, string>;
};

/**
 * Retourne les cibles de traduction disponibles dans un preset.
 * @param {VideoStyleFileData} data Données de preset existantes.
 * @returns {string[]} Identifiants de traductions disponibles.
 */
export function getPresetTranslationTargets(data: VideoStyleFileData): string[] {
	return data.translations.map((t) => t.name);
}

/** @param {ProjectContent} content Destination. @param {VideoStyleFileData} data Preset.
 * @returns {Record<string,string>} Affectations uniques par priorité globale, chaîne vide pour conserver le style. */
export function autoMatch(
	content: ProjectContent,
	data: VideoStyleFileData
): Record<string, string> {
	const tracks = content.projectTranslation.addedTranslationEditions.map(editionInfo);
	const available = [...data.translations];
	const map: Record<string, string> = Object.fromEntries(tracks.map((t) => [t.name, '']));
	for (const key of ['name', 'language', 'rtl'] as const) {
		for (const track of tracks) {
			if (map[track.name] || (key === 'language' && !track.language)) continue;
			const i = available.findIndex((source) => source[key] === track[key]);
			if (i >= 0) map[track.name] = available.splice(i, 1)[0].name;
		}
	}
	if (!data.groups.includes('translations') || !tracks.length) return map;

	// Une édition exacte peut désigner un style masqué, au détriment du seul style visible.
	const rows = data.videoStyle.styles as { target: string; values: Record<string, unknown> }[];
	const enabled = data.translations.filter((source) =>
		rows.some((row) => row.target === source.name && row.values['show-subtitles'] !== false)
	);
	const editable = tracks.filter(({ name }) => {
		const flags = layerFlags(content, name);
		return !flags.hidden && !flags.locked;
	});
	if (!enabled.length || editable.some((t) => enabled.some((s) => s.name === map[t.name])))
		return map;

	// Ne changer qu’une affectation, en privilégiant l’équivalent V4 de l’édition V3.
	for (const key of ['edition', 'language', 'rtl', 'any'] as const) {
		for (const track of editable) {
			const source = enabled.find((s) => {
				if (key === 'edition') return legacyEditionCandidates[s.name]?.includes(track.name);
				if (key === 'language') return track.language && s.language === track.language;
				return key === 'any' || s.rtl === track.rtl;
			});
			if (!source) continue;
			const previous = tracks.find((t) => map[t.name] === source.name);
			if (previous) map[previous.name] = map[track.name];
			map[track.name] = source.name;
			return map;
		}
	}
	return map;
}

/** @param {string} target Cible. @param {string} category Catégorie du catalogue.
 * @param {string} id Propriété, dont les animations déclarées dans la catégorie de position.
 * @returns {PresetGroup} Groupe éditable. */
export function presetGroup(target: string, category: string, id: string): PresetGroup {
	if (id === 'animation-11') return 'words';
	if (id.startsWith('animation-')) return 'animations';
	if (target === 'global')
		return category === 'general'
			? 'layout'
			: ['overlay', 'video-frame'].includes(category)
				? 'effects'
				: 'elements';
	if (category === 'animation') return 'animations';
	if (category === 'word-by-word-highlight') return 'words';
	if (category === 'positioning') return 'layout';
	if (!['general', 'text'].includes(category)) return 'effects';
	return /^arabic(?:-quran|-citation)?$/.test(target) ? 'source' : 'translations';
}

/** @param {Record<string,unknown>} raw Élément temporel. @param {number} from Durée source. @param {number} to Durée cible.
 * @returns {number[]} Intervalle limité au montage, ou durée source sur un montage vide. */
export function presetInterval(raw: Record<string, unknown>, from: number, to: number) {
	const end = to || from || Number(raw.endTime);
	if (raw.timing === 'entire') return [0, end];
	const factor = raw.timing === 'relative' && from ? end / from : 1;
	return [
		Math.min(end, Number(raw.startTime) * factor),
		Math.min(end, Number(raw.endTime) * factor)
	];
}

/**
 * @param {ProjectContent} content Montage courant.
 * @param {VideoStyleFileData} data Sélection du preset.
 * @param {number} [projectId] Identité explicite pour une copie de prévisualisation.
 * @returns {Array} Une seule correspondance par élément, y compris les originaux locaux.
 */
export function presetElements(
	content: ProjectContent,
	data: VideoStyleFileData,
	projectId = projectOf(content)?.detail.id
) {
	const source = data.sourceProjectId !== undefined && data.sourceProjectId === projectId;
	type Match = { track: Track; clip: Track['clips'][number] };
	const ids = new Map<string, Match>(),
		origins = new Map<string, Match>();
	for (const track of content.timeline.tracks) {
		if (![TrackType.Video, TrackType.CustomClip].includes(track.type)) continue;
		const kind = track.type === TrackType.Video ? 1 : 0;
		for (const clip of track.clips) {
			const item = { track, clip };
			if (source) ids.set(kind + ':' + clip.id, item);
			if (clip.presetOrigin && !origins.has(clip.presetOrigin))
				origins.set(clip.presetOrigin, item);
		}
	}
	return [data.customClips, data.imageClips ?? []].map((rows, index) =>
		rows.map((raw) => {
			const key = index + ':' + raw.id;
			const presetOrigin = data.product + ':' + data.key + ':' + key;
			const match = ids.get(key) ?? origins.get(presetOrigin);
			return { raw, presetOrigin, match };
		})
	);
}

/** @param {ProjectContent} content Document. @param {VideoStyleFileData} data Preset.
 * @param {number} [projectId] Projet dont provient la copie.
 * @returns {Record<string,unknown>[][]} Éléments absents après ajustement des intervalles existants. */
function additions(content: ProjectContent, data: VideoStyleFileData, projectId?: number) {
	const duration = content.timeline.getLongestTrackDuration().ms;
	const elements = presetElements(content, data, projectId);
	// Comparer les intervalles transformés, sans réserver les anciennes positions des clips déplacés.
	const moving = new Set<number>();
	const changes = elements.map((rows, index) =>
		rows.map((item) => {
			const { raw, match } = item;
			if (Number(raw.endTime) < Number(raw.startTime)) throw new TypeError('Invalid text interval');
			const [startTime, endTime] = presetInterval(raw, data.duration, duration);
			if (match && endTime > startTime) {
				const { track, clip } = match;
				if (
					!track.isLocked() &&
					!layerFlags(content, index ? 'track:' + track.id : 'custom:' + clip.id).locked &&
					(clip.startTime !== startTime || clip.endTime !== endTime)
				)
					moving.add(clip.id);
			}
			return { ...item, startTime, endTime };
		})
	);
	return changes.map((rows, index) =>
		rows.flatMap(({ raw, presetOrigin, match, startTime, endTime }) => {
			if (endTime <= startTime && duration > 0) return [];
			if (!match) return [{ ...raw, startTime, endTime, presetOrigin }];
			const { clip, track } = match;
			if (!moving.delete(clip.id)) return [];
			const overlaps = (c: typeof clip) =>
				c.id !== clip.id && !moving.has(c.id) && startTime < c.endTime && endTime > c.startTime;
			let destination = track;
			if (track.clips.some(overlaps)) {
				destination =
					content.timeline.tracks.find(
						(t) =>
							t.type === track.type &&
							!t.footnoteEdition &&
							!t.freeSubtitle &&
							!t.isLocked() &&
							(!index ||
								(t.name === track.name &&
									t.hidden === track.hidden &&
									!t.transitions.length &&
									t.clips.every((c) =>
										c.presetOrigin?.startsWith(data.product + ':' + data.key + ':')
									))) &&
							!t.clips.some(overlaps)
					) ?? (index ? new AssetTrack(TrackType.Video) : new CustomTextTrack());
				if (!content.timeline.tracks.includes(destination)) {
					destination.name = track.name;
					destination.hidden = track.hidden;
					content.timeline.addTrack(destination);
				}
				track.clips = track.clips.filter((c) => c !== clip);
				destination.clips.push(clip);
			}
			clip.startTime = startTime;
			clip.endTime = endTime;
			clip.duration = endTime - startTime;
			destination.clips.sort((a, b) => a.startTime - b.startTime);
			return [];
		})
	);
}

/** @param {unknown} font Police proposée. @param {unknown} reading Lecture du projet. @returns {boolean} Compatibilité de la lecture. */
export function incompatible(font: unknown, reading: unknown): boolean {
	const required = getRiwayahForFontFamily(font);
	return required ? required !== reading : isNonHafsRiwayah(reading);
}

/**
 * Applique un preset de manière déterministe à un projet explicite.
 * @param {ApplyStylePresetOptions} options Projet, styles et affectations à appliquer.
 * @returns {void} Publication synchrone des styles et des clips.
 */
export function applyStylePresetToProject(options: ApplyStylePresetOptions): void {
	const content = options.projectContent;
	const existing = getOverlayLayerOrder(content);
	const data = options.data;
	const speech = content.timeline.tracks.some((t) => t instanceof SpeechTrack);
	if (data.product !== presetProduct(speech ? 'speech' : 'recitation'))
		throw new TypeError('Invalid preset product');
	const projectTranslations = content.projectTranslation.addedTranslationEditions;
	const assignments = { ...autoMatch(content, data), ...options.translationAssignments };
	const rows = data.videoStyle.styles as { target: string; values: Record<string, unknown> }[];
	for (const [destination, origin] of Object.entries({
		global: 'global',
		arabic: 'arabic',
		...assignments
	})) {
		const edition = projectTranslations.find((e) => e.name === destination);
		if (!origin || (!['global', 'arabic'].includes(destination) && !edition)) continue;
		for (const suffix of speech && destination !== 'global' ? ['', '-quran', '-citation'] : ['']) {
			const row = rows.find((r) => r.target === origin + suffix);
			if (!row) continue;
			const values = { ...row.values };
			// Sans style de destination, initialiser le sens à partir de la traduction.
			if (edition) values['text-direction'] = edition.direction === 'rtl';
			if (destination === 'global') {
				for (const [id, ranges] of Object.entries(values)) {
					if (!id.endsWith('-time-ranges') || !Array.isArray(ranges)) continue;
					const to = content.timeline.getLongestTrackDuration().ms;
					values[id] = normalizeTimedOverlayRanges(
						ranges.map((range) => {
							const [startTime, endTime] = presetInterval(range, data.duration, to);
							return { startTime, endTime };
						})
					);
				}
			}
			const [copied] = readStyles(
				{ styles: [{ ...row, values, target: destination + suffix }] },
				true
			);
			replaceTargetStyles(content, destination + suffix, copied, data.groups, row.values);
		}
	}
	const [texts, images] = additions(content, data, options.projectId);
	importCustomStyleClips(content, texts);
	importImageClips(content, images);
	if (data.groups.includes('screen') && data.screenEffects) {
		const order = getOverlayLayerOrder(content);
		for (const [id, fx] of Object.entries(data.screenEffects)) {
			if (content.layerFlags[id]?.locked) continue;
			if (!content.screenEffects[id]) order.push(id);
			content.screenEffects[id] = JSON.parse(JSON.stringify(fx));
		}
		content.overlayLayerOrder = order;
	}
	if (!data.groups.includes('layers') && !(data.groups.includes('animations') && data.camera))
		return;
	const textIds = new Map<string, string[]>(),
		imageIds = new Map<string, string[]>();
	const [custom, pictures] = presetElements(content, data, options.projectId);
	for (const { raw, match } of custom)
		if (match) textIds.set('custom:' + raw.id, ['custom:' + match.clip.id]);
	if (data.groups.includes('animations') && data.camera) {
		const targets = new Map([...textIds].map(([key, ids]) => [key, ids[0]]));
		for (const [destination, origin] of Object.entries(assignments)) {
			if (
				origin &&
				projectTranslations.some((e) => e.name === destination) &&
				(!targets.has(origin) || options.translationAssignments?.[destination] === origin)
			)
				targets.set(origin, destination);
		}
		applyCameraPreset(content, cameraTargets(data.camera, targets));
	}
	if (!data.groups.includes('layers')) return;
	for (const { raw, match } of pictures)
		if (match) {
			const key = 'track:' + raw.trackId;
			imageIds.set(key, [...(imageIds.get(key) ?? []), 'track:' + match.track.id]);
		}
	const presetOrder = Array.isArray(options.data.overlayLayerOrder)
		? options.data.overlayLayerOrder.flatMap((id) => {
				if (typeof id !== 'string') return [];
				if (/^(custom|track):/.test(id)) return textIds.get(id) ?? imageIds.get(id) ?? [];
				const targets = projectTranslations
					.filter((edition) => assignments[edition.name] === id)
					.map((edition) => edition.name);
				return data.translations.some((e) => e.name === id) ||
					projectTranslations.some((e) => e.name === id)
					? targets
					: [id];
			})
		: [];
	// Seuls les calques communs et modifiables échangent leurs emplacements.
	const live = new Set(getOverlayLayerOrder(content));
	const old = new Set(existing);
	const ordered = [...new Set(presetOrder)].filter(
		(id) => live.has(id) && (!old.has(id) || !layerFlags(content, id).locked)
	);
	const anchors = ordered.filter((id) => old.has(id));
	const members = new Set(anchors);
	let index = 0;
	const result = existing.map((id) => (members.has(id) ? anchors[index++] : id));
	// Insérer les nouveaux textes et images au voisinage de leur ancre dans le preset.
	let at = anchors.length ? result.indexOf(anchors[0]) : result.length;
	for (const id of ordered) {
		if (old.has(id)) at = result.indexOf(id) + 1;
		else result.splice(at++, 0, id);
	}
	applyLayerOrder(content, getOverlayLayerOrder(content, result));
}

/**
 * Remplace ou ajoute les styles d'une cible sans modifier le format persistant.
 * @param {ProjectContent} content Document cible.
 * @param {string} target Cible à remplacer.
 * @param {StylesData} styles Nouvelles valeurs.
 * @param {PresetGroup[]} groups Groupes inclus. @param {Record<string,unknown>} values Valeurs présentes.
 * @returns {void}
 */
function replaceTargetStyles(
	content: ProjectContent,
	target: string,
	styles: StylesData,
	groups: PresetGroup[],
	values: Record<string, unknown>
): void {
	const { videoStyle } = content;
	if (layerFlags(content, target.replace(/-(quran|citation)$/, '')).locked) return;
	const index = videoStyle.styles.findIndex((candidate) => candidate.target === target);
	if (index === -1) videoStyle.styles.push(styles);
	else {
		// Les identifiants de clips ne sont valides que dans le projet de destination.
		const previous = videoStyle.styles[index];
		const reading = previous.findStyle('riwayah')?.value;
		// Ne pas mettre en cache la police importée avant le remplacement des valeurs incompatibles.
		const font = values['font-family'];
		const keepFont =
			incompatible(font, reading) ||
			(content.timeline.tracks.some((t) => t instanceof SpeechTrack) &&
				target !== 'arabic-quran' &&
				/^QPC/.test(String(font)));
		const replaced = new Set<StyleName>();
		for (const category of styles.categories) {
			category.styles = category.styles.map((style) => {
				const id = style.id;
				const locked =
					target === 'global' &&
					layerFlags(content, id === 'overlay-custom-css' ? 'overlay-svg' : category.id).locked;
				if (id === 'video-dimension' && groups.includes('layout')) return style;
				// readStyles fournit déjà la valeur du catalogue si le preset omet la propriété.
				const keep =
					locked ||
					id === 'reciter-name' ||
					id === 'riwayah' ||
					id === 'text-direction' ||
					(keepFont && id === 'font-family') ||
					(id === 'mushaf-style' && isNonHafsRiwayah(reading)) ||
					!groups.includes(presetGroup(target, category.id, id));
				if (!keep) replaced.add(id as StyleName);
				return keep ? (previous.findStyle(id as StyleName) ?? style) : style;
			});
		}
		// Seuls les réglages exclus du preset gardent leurs personnalisations par clip.
		for (const field of ['overrides', 'overrideKeyframes', 'quickPresets'] as const) {
			for (const [clip, props] of Object.entries(previous[field])) {
				const kept = Object.fromEntries(
					Object.entries(props).filter(([id]) => {
						if (field === 'quickPresets') return !groups.includes(presetGroup(target, id, ''));
						if (id === 'font-family' && previous.overrides[Number(clip)]?.riwayah) return true;
						return !replaced.has(id as StyleName);
					})
				);
				if (Object.keys(kept).length) styles[field][Number(clip)] = kept;
			}
		}
		videoStyle.styles[index] = styles;
	}
}

// Disponible uniquement pendant la commande synchrone, après résolution des ressources.
export const importingPreset = new WeakMap<
	Project,
	Pick<ApplyStylePresetOptions, 'data' | 'translationAssignments'>
>();

/**
 * Load the catalogue before opening one history transaction, including the local preset choice.
 * @param {Project} project Owning document.
 * @param {VideoStyleFileData} data Preset contents.
 * @param {{presetId: number | null, translationAssignments: Record<string, string>}} [editor] Choices made by the active editor. Omitted for batch jobs.
 * @returns {Promise<boolean>} Whether this document was still current and updated.
 */
export async function importStylePreset(
	project: Project,
	data: VideoStyleFileData,
	editor?: {
		presetId: number | null;
		translationAssignments: Record<string, string>;
		signal?: AbortSignal;
	},
	batchAssignments?: Record<string, string>
): Promise<boolean> {
	const signal = editorSignal(project);
	if (editor && (!signal || editor.signal?.aborted)) return false;
	if (data.product !== presetProduct(project.kind)) throw new TypeError('Invalid preset product');
	const calligraphy = needsCalligraphy(
		data.videoStyle.styles as { values: Record<string, unknown> }[]
	);
	if (data.resources?.length || calligraphy) {
		const current = getProjectSession(project).history.checkpoint();
		if (calligraphy) await installResource('calligraphy');
		const { projectResources } = await import('./presetFiles');
		data = await projectResources(data, editor?.signal);
		if (!current() || (editor && (!signal || signal.aborted || editor.signal?.aborted)))
			return false;
	}
	const { content } = project;
	const { history } = getProjectSession(project);
	const translationAssignments = editor?.translationAssignments ?? batchAssignments;
	if (history.command)
		importingPreset.set(project, {
			data,
			translationAssignments: translationAssignments && { ...translationAssignments }
		});
	try {
		history.track('import styles', () => {
			applyStylePresetToProject({
				projectContent: content,
				data,
				translationAssignments
			});
			if (editor)
				history.assign(
					project.projectEditorState.stylesEditor,
					'activeLocalPresetId',
					editor.presetId
				);
		});
	} finally {
		importingPreset.delete(project);
	}
	return true;
}
