import { readCamera, readEnvironment, type CameraPreset } from '$lib/core/cameraMotion';
import type { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import type { Track } from '$lib/classes/timeline/tracks';
import { TrackType } from '$lib/classes/enums';
import { getCustomStyleClips } from './ProjectStyleContentService';
import { editDocument } from '$lib/editor/session/projectSession';

/** @param {ProjectContent} content Document. @param {Track} track Piste parente.
 * @param {number} id Identifiant du clip. @returns {boolean} Verrou effectif sur la timeline. */
export function isClipLocked(content: ProjectContent, track: Track, id: number): boolean {
	return (
		track.locked ||
		(track.type === TrackType.Subtitle && content.timeline.hasLockedTranslation()) ||
		(track.type === TrackType.CustomClip && !!content.layerFlags['custom:' + id]?.locked)
	);
}

type Flags = { hidden?: boolean; locked?: boolean };

/** @param {ProjectContent} content Document. @param {string[]} [savedOrder] Ordre personnalisé.
 * @returns {string[]} Du fond au premier plan. Un ajout rejoint son voisin naturel, même après un tri. */
export function getOverlayLayerOrder(
	content: ProjectContent,
	savedOrder: string[] = content.overlayLayerOrder
): string[] {
	const videos = content.timeline.tracks
		.filter((t) => t.type === TrackType.Video)
		.reverse()
		.map((t) => 'track:' + t.id);
	const defaults = [
		...videos,
		'overlay',
		'overlay-svg',
		'audio-visualizer',
		'ayah-container',
		'surah-name',
		'arabic',
		...content.projectTranslation.addedTranslationEditions.map((e) => e.name).reverse(),
		'reciter-name',
		'verse-number',
		...getCustomStyleClips(content).map((c) => 'custom:' + c.id),
		'video-frame',
		...Object.keys(content.screenEffects)
	];
	if (!savedOrder.length) return defaults;
	const available = new Set(defaults);
	const order = savedOrder.filter((id) => available.delete(id));
	if (!order.length) return defaults;
	// Insérer chaque série manquante sans échanger les éléments déjà ordonnés.
	for (let i = 0; i < defaults.length; ) {
		if (!available.has(defaults[i])) {
			i++;
			continue;
		}
		const first = i;
		while (i < defaults.length && available.has(defaults[i])) i++;
		const at =
			first === 0 || (first < videos.length && i < videos.length)
				? order.indexOf(defaults[i])
				: order.indexOf(defaults[first - 1]) + 1;
		order.splice(at, 0, ...defaults.slice(first, i));
	}
	return order;
}

/** @param {string} id Calque. @param {string[]} order Ordre résolu.
 * @returns {number} Profondeur relative au filtre de composition. */
export function getOverlayLayerZIndex(id: string, order: string[]): number {
	return order.indexOf(id) - order.indexOf('overlay');
}

/** @param {ProjectContent} content Document. @param {string} id Cible logique.
 * @returns {Flags} État partagé avec la timeline pour les pistes et les éditions. */
export function layerFlags(
	content: ProjectContent,
	id: string
): Flags & { inheritedLock?: boolean } {
	const { timeline } = content;
	const source = timeline.tracks.find((t) => t.type === TrackType.Subtitle);
	if (id === 'arabic') {
		if (source && !source.locked && timeline.hasLockedTranslation())
			return { hidden: source.hidden, locked: true, inheritedLock: true };
		return source ?? {};
	}
	if (id.startsWith('track:'))
		return timeline.tracks.find((t) => t.id === Number(id.slice(6))) ?? {};
	const flags = timeline.translations[id] ?? content.layerFlags[id] ?? {};
	if (
		source?.locked &&
		!flags.locked &&
		content.projectTranslation.addedTranslationEditions.some((e) => e.name === id)
	)
		return { ...flags, locked: true, inheritedLock: true };
	// Les éléments globaux temporisés partagent la première piste de décoration.
	const timed = id === 'surah-name' || id === 'reciter-name' || id === 'ayah-container';
	if (
		timed &&
		timeline.getCustomClipTrack()?.locked &&
		content.videoStyle
			.getStylesOfTarget('global')
			.findStyle(
				id === 'ayah-container'
					? 'always-show'
					: id === 'surah-name'
						? 'surah-name-always-show'
						: 'reciter-name-always-show'
			)?.value === false
	)
		return { ...flags, locked: true, inheritedLock: true };
	if (
		id.startsWith('custom:') &&
		timeline.tracks.some(
			(t) => t.type === TrackType.CustomClip && t.locked && t.getClipById(Number(id.slice(7)))
		)
	)
		return { ...flags, locked: true, inheritedLock: true };
	return flags;
}

/** @param {ProjectContent} content Document. @param {string} id Calque.
 * @param {'hidden'|'locked'} key État indépendant des styles. @returns {void} */
export function toggleLayer(content: ProjectContent, id: string, key: keyof Flags): void {
	const flags = layerFlags(content, id);
	if (key === 'locked' && flags.inheritedLock) return;
	editDocument(content, 'toggle layer ' + key, () => {
		if (id === 'arabic') content.timeline.getSubtitleTrack()[key] = !flags[key];
		else if (id.startsWith('track:')) flags[key] = !flags[key];
		else {
			const store = content.projectTranslation.addedTranslationEditions.some((e) => e.name === id)
				? content.timeline.translations
				: content.layerFlags;
			store[id] = { ...store[id], [key]: !flags[key] };
		}
	});
}

/** @param {ProjectContent} content Document. @param {string[]} order Ordre complet.
 * @returns {void} Projette les pistes vidéo dans leurs emplacements de montage, sans toucher aux clips. */
export function applyLayerOrder(content: ProjectContent, order: string[]): void {
	const tracks = content.timeline.tracks;
	const videos = tracks.filter((t) => t.type === TrackType.Video);
	const sorted = videos
		.slice()
		.sort((a, b) => order.indexOf('track:' + b.id) - order.indexOf('track:' + a.id));
	let index = 0;
	for (let i = 0; i < tracks.length; i++)
		if (tracks[i].type === TrackType.Video) tracks[i] = sorted[index++];
	content.overlayLayerOrder = order;
}

/** @param {ProjectContent} content Document. @param {string} id Calque déplacé.
 * @param {string} target Destination. @param {boolean} above Vers le premier plan.
 * @returns {void} Seul le calque déplacé change de place, même dans une liste filtrée. */
export function placeLayer(
	content: ProjectContent,
	id: string,
	target: string,
	above: boolean
): void {
	if (id === target || layerFlags(content, id).locked) return;
	const order = getOverlayLayerOrder(content);
	const from = order.indexOf(id);
	if (from < 0 || !order.includes(target)) return;
	order.splice(from, 1);
	const to = order.indexOf(target) + Number(above);
	if (from === to) return;
	order.splice(to, 0, id);
	editDocument(content, 'move layer', () => applyLayerOrder(content, order));
}

/** @param {ProjectContent} content Document. @param {string} id Calque.
 * @param {number} direction Pas ou extrémité. @param {string[]} [visibleIds] Filtre.
 * @returns {void} */
export function moveOverlayLayer(
	content: ProjectContent,
	id: string,
	direction: number,
	visibleIds?: string[]
): void {
	const visible = visibleIds && new Set(visibleIds);
	const order = getOverlayLayerOrder(content).filter((k) => !visible || visible.has(k));
	const from = order.indexOf(id);
	if (from < 0) return;
	placeLayer(
		content,
		id,
		order[Math.max(0, Math.min(order.length - 1, from + direction))],
		direction > 0
	);
}
/** @param {ProjectContent} content Projet de destination. @param {CameraPreset} preset Cibles demandées.
 * @returns {string[]} Pistes à réaffecter avant toute modification de la pile. */
export function cameraConflicts(content: ProjectContent, preset: CameraPreset): string[] {
	const order = getOverlayLayerOrder(content);
	const missing = new Set<string>();
	const pilot = preset.environment?.pilot;
	if (
		pilot !== undefined &&
		pilot !== 'arabic' &&
		!content.projectTranslation.addedTranslationEditions.some((e) => e.name === pilot)
	)
		missing.add(pilot);
	for (const m of preset.cameraMotion ?? []) {
		if (m.target === 'text' && (!order.includes(m.layer) || layerFlags(content, m.layer).locked))
			missing.add(m.layer);
	}
	return [...missing];
}

/** @param {CameraPreset} preset Réglages d'origine. @param {Map<string,string>} tracks Cibles choisies.
 * @returns {CameraPreset} Réaffectation commune aux mouvements et à la piste pilote. */
export function cameraTargets(preset: CameraPreset, tracks: Map<string, string>): CameraPreset {
	const env = preset.environment;
	return {
		...preset,
		environment: env && { ...env, pilot: tracks.get(env.pilot) ?? env.pilot },
		cameraMotion: preset.cameraMotion?.map((m) =>
			m.target === 'text' ? { ...m, layer: tracks.get(m.layer) ?? m.layer } : m
		)
	};
}

/** @param {ProjectContent} content Destination. @param {CameraPreset} preset Réglages portables.
 * @returns {CameraPreset} Résout les pistes et conserve les mouvements verrouillés. */
export function cameraPatch(content: ProjectContent, preset: CameraPreset): CameraPreset {
	if (cameraConflicts(content, preset).length) return {};
	const result: CameraPreset = {};
	if (preset.environment) result.environment = readEnvironment(preset.environment);
	if (preset.cameraMotion) {
		const existing = content.cameraMotion.filter(
			(m) =>
				preset.append || m.locked || (m.target === 'text' && layerFlags(content, m.layer).locked)
		);
		result.cameraMotion = [...existing, ...readCamera(preset.cameraMotion)];
	}
	return result;
}

/** @param {ProjectContent} content Destination. @param {CameraPreset} preset Réglages portables.
 * @returns {void} Réutilise la transaction de l’appelant. */
export function applyCameraPreset(content: ProjectContent, preset: CameraPreset): void {
	Object.assign(content, cameraPatch(content, preset));
}
