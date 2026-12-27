import type { ScreenEffect } from '$lib/core/screenEffects';
import { editScreen } from '$lib/editor/styles/screenEffects';
import { layerFlags } from '$lib/services/styles/OverlayLayerService';
import { environmentDefaults, type Environment, type CameraMotion } from '$lib/core/cameraMotion';
import { animationLabels } from '../../tabs/animations/animationLabels';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { timeToPixels, pixelsToTime } from '$lib/editor/timeline/timelineGeometry';
import { type CustomClip, CustomTextClip } from '$lib/classes/timeline/clips/Clip.svelte';
import type { StyleName } from '$lib/classes/styles';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	normalizeTimedOverlayRanges,
	updateTimedOverlayRange,
	type TimedOverlayRange
} from '$lib/services/styles/TimedOverlayRanges';
import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
import { getTimelineClipLayout } from '../../../../core/timelineClipLayout';

const CUSTOM_CLIP_SNAP_DISTANCE_PX = 8;

/**
 * Configuration minimale pour représenter un bloc global temporisé
 * comme un "clip" dans la timeline.
 */
type GlobalTimedOverlayConfig = {
	id: string;
	label: string;
	target?: string;
	alwaysShowStyleId?: StyleName;
	rangesStyleId?: StyleName;
	rangeIndex?: number;
	animation?: CameraMotion | ScreenEffect | Environment;
};

/**
 * Adaptateur timeline pour les overlays globaux (Surah/Reciter).
 * Cette classe expose la même surface utile que les custom clips:
 * start/end, width, always-show, setStartTime, setEndTime...
 */
export class GlobalTimedOverlayTimelineClip {
	readonly id: string;
	readonly label: string;
	readonly layerId: string;
	readonly type: string;

	private readonly target: string;
	private readonly alwaysShowStyleId?: StyleName;
	private readonly rangesStyleId?: StyleName;
	readonly rangeIndex: number;
	readonly animation?: CameraMotion | ScreenEffect | Environment;

	constructor(config: GlobalTimedOverlayConfig) {
		const rangeSuffix = (config.rangeIndex ?? 0) > 0 ? `-${config.rangeIndex}` : '';
		this.id = config.id + rangeSuffix;
		this.label = config.label;
		this.animation = config.animation;
		this.layerId = config.id;
		this.type = 'Global Timed Overlay';
		this.target = config.target ?? 'global';
		this.alwaysShowStyleId = config.alwaysShowStyleId;
		this.rangesStyleId = config.rangesStyleId;
		this.rangeIndex = config.rangeIndex ?? 0;
	}

	/**
	 * Résout les plages de l'overlay représenté.
	 * @returns {TimedOverlayRange[]} Plages temporelles normalisées.
	 */
	private getRanges(): TimedOverlayRange[] {
		if (this.animation) {
			const { start, end } = this.animation;
			return [
				{
					startTime: start,
					endTime: end ?? globalState.currentProject!.content.timeline.getLongestTrackDuration().ms
				},
				...('additionalRanges' in this.animation ? (this.animation.additionalRanges ?? []) : [])
			];
		}
		const styles = globalState.getVideoStyle.getStylesOfTarget(this.target);
		return normalizeTimedOverlayRanges(
			this.rangesStyleId ? styles.findStyle(this.rangesStyleId)?.value : undefined,
			false
		);
	}

	/**
	 * Enregistre les plages.
	 * @param {TimedOverlayRange[]} ranges Plages à enregistrer.
	 * @returns {void}
	 */
	private setRanges(ranges: TimedOverlayRange[]): void {
		ProjectHistoryManager.begin('set timed overlay range');
		try {
			if (this.animation) {
				if (this.locked) return;
				const [first, ...rest] = ranges;
				this.animation.start = first.startTime;
				this.animation.end = first.endTime;
				if (!('pilot' in this.animation)) this.animation.additionalRanges = rest;
				return;
			}
			const styles = globalState.getVideoStyle.getStylesOfTarget(this.target);
			const rangeStyle = this.rangesStyleId ? styles.findStyle(this.rangesStyleId) : undefined;
			if (rangeStyle) rangeStyle.value = ranges;
			globalState.updateVideoPreviewUI();
		} finally {
			ProjectHistoryManager.commit();
		}
	}

	get startTime(): number {
		return this.getRanges()[this.rangeIndex]?.startTime ?? 0;
	}

	get endTime(): number {
		return this.getRanges()[this.rangeIndex]?.endTime ?? 0;
	}

	get duration(): number {
		return this.endTime - this.startTime;
	}

	getAlwaysShow(): boolean {
		if (!this.alwaysShowStyleId) return false;
		const value = globalState.getVideoStyle
			.getStylesOfTarget(this.target)
			.findStyle(this.alwaysShowStyleId)?.value;
		return this.alwaysShowStyleId === 'background-timing'
			? value === 'always-visible'
			: value === true;
	}

	/** @returns {boolean} Verrou de l’animation ou du calque qu’elle cible. */
	get locked(): boolean {
		const content = globalState.currentProject?.content;
		const fx = this.animation;
		if (!fx || !content) return false;
		if ('target' in fx)
			return fx.locked || (fx.target === 'text' && !!layerFlags(content, fx.layer).locked);
		return !!content.layerFlags[this.layerId]?.locked;
	}

	/** @returns {void} Retire uniquement la plage visée, puis l’animation à sa dernière apparition. */
	removeAnimationRange(): void {
		const project = globalState.currentProject;
		const fx = this.animation;
		if (!project || !fx || this.locked) return;
		const { content } = project;
		const ranges = this.getRanges();
		if (!ranges.splice(this.rangeIndex, 1).length) return;
		if (ranges.length) return this.setRanges(ranges);
		if ('pilot' in fx) {
			ProjectHistoryManager.track('edit environment', () => {
				content.environment = { ...environmentDefaults('staticScene'), mode: 0 };
			});
			return;
		}
		if (!('target' in fx)) return editScreen(content, this.layerId);
		const stack = content.cameraMotion;
		const index = stack.indexOf(fx);
		if (index < 0) return;
		ProjectHistoryManager.track('edit camera', () => stack.splice(index, 1));
		const styles = project.projectEditorState.stylesEditor;
		if (styles.cameraIndex > index || styles.cameraIndex >= stack.length)
			styles.cameraIndex = Math.min(styles.cameraIndex - 1, stack.length - 1);
	}

	/** @param {number} startTime Nouvelle origine. @param {number} duration Longueur conservée en ms.
	 * @returns {void} Déplace les deux bornes ensemble même au-delà de la fin précédente. */
	moveAnimation(startTime: number, duration: number): void {
		const ranges = this.getRanges();
		ranges[this.rangeIndex] = { startTime, endTime: startTime + duration };
		this.setRanges(ranges);
	}
	setStartTime(newStartTime: number) {
		this.setRanges(
			updateTimedOverlayRange(this.getRanges(), this.rangeIndex, 'startTime', newStartTime)
		);
	}

	setEndTime(newEndTime: number) {
		this.setRanges(
			updateTimedOverlayRange(this.getRanges(), this.rangeIndex, 'endTime', newEndTime)
		);
	}

	/** @returns {void} Désactive le calque temporisé avec sa piste sans perdre ses réglages. */
	disableOverlay(): void {
		const styles = globalState.getVideoStyle.getStylesOfTarget(this.target);
		if (this.layerId === 'global-surah-name') styles.setStyle('show-surah-name', false);
		else if (this.layerId === 'global-reciter-name') styles.setStyle('show-reciter-name', false);
		else if (this.layerId === 'global-ayah-container')
			styles.setStyle('show-ayah-container', false);
		else if (this.alwaysShowStyleId === 'background-timing') {
			styles.setStyle('background-enable', false);
			styles.setStyle('border-enable', false);
		}
	}

	setStyle(styleId: StyleName, value: string | number | boolean) {
		const key = this.alwaysShowStyleId;
		if (key && styleId === 'always-show') {
			ProjectHistoryManager.track('set timed overlay visibility', () => {
				const style = globalState.getVideoStyle.getStylesOfTarget(this.target).findStyle(key);
				if (style)
					style.value =
						this.alwaysShowStyleId === 'background-timing'
							? value
								? 'always-visible'
								: 'custom-timing'
							: (value as boolean);
				globalState.updateVideoPreviewUI();
			});
		}
	}

	getWidth(): number {
		const timelineZoom = globalState.currentProject?.projectEditorState.timeline.zoom ?? 0;
		if (this.getAlwaysShow()) {
			// Meme comportement que les custom clips: occupe toute la duree projet.
			const longestTrackDuration =
				globalState.currentProject?.content.timeline.getLongestTrackDuration().toSeconds() ?? 0;
			return longestTrackDuration * timelineZoom;
		}
		return timeToPixels(this.duration, timelineZoom);
	}

	getDisplayLabel(): string {
		return this.label;
	}
}

export type TimelineCustomClipLike = CustomClip | GlobalTimedOverlayTimelineClip;

export type TimelineCustomClipLayout = {
	clips: Array<{ clip: TimelineCustomClipLike; laneIndex: number }>;
	laneCount: number;
};

/**
 * Répartit les clips de la piste custom dans le minimum de lanes nécessaires.
 * Les clips qui ne se chevauchent pas réutilisent la même lane, y compris les apparitions
 * successives d'un même contenu personnalisé.
 * @param {TimelineCustomClipLike[]} clips Clips à placer dans la piste custom.
 * @returns {TimelineCustomClipLayout} Clips positionnés et nombre de lanes utilisées.
 */
export function getTimelineCustomClipLayout(
	clips: TimelineCustomClipLike[]
): TimelineCustomClipLayout {
	return getTimelineClipLayout(
		clips,
		(clip) =>
			clip instanceof GlobalTimedOverlayTimelineClip && clip.getAlwaysShow() ? 0 : clip.startTime,
		(clip) =>
			clip instanceof GlobalTimedOverlayTimelineClip && clip.getAlwaysShow()
				? Number.POSITIVE_INFINITY
				: clip.endTime
	);
}

const GLOBAL_SURAH_NAME_TIMELINE_CONFIG: GlobalTimedOverlayConfig = {
	id: 'global-surah-name',
	get label() {
		return get(LL).editor.styleName['surah-name']();
	},
	alwaysShowStyleId: 'surah-name-always-show',
	rangesStyleId: 'surah-name-time-ranges'
};

const GLOBAL_RECITER_NAME_TIMELINE_CONFIG: GlobalTimedOverlayConfig = {
	id: 'global-reciter-name',
	get label() {
		return get(LL).editor.styleName['reciter-name']();
	},
	alwaysShowStyleId: 'reciter-name-always-show',
	rangesStyleId: 'reciter-name-time-ranges'
};

const GLOBAL_AYAH_CONTAINER_TIMELINE_CONFIG: GlobalTimedOverlayConfig = {
	id: 'global-ayah-container',
	get label() {
		return get(LL).editor.styleName['ayah-container']();
	},
	alwaysShowStyleId: 'always-show',
	rangesStyleId: 'ayah-container-time-ranges'
};

/**
 * Crée les adaptateurs timeline correspondant à toutes les plages d'un overlay.
 * @param {GlobalTimedOverlayConfig} config Configuration de l'overlay.
 * @returns {GlobalTimedOverlayTimelineClip[]} Adaptateurs ordonnés.
 */
function createTimedOverlayTimelineClips(
	config: GlobalTimedOverlayConfig
): GlobalTimedOverlayTimelineClip[] {
	const styles = globalState.getVideoStyle.getStylesOfTarget(config.target ?? 'global');
	const ranges = normalizeTimedOverlayRanges(
		config.rangesStyleId ? styles.findStyle(config.rangesStyleId)?.value : undefined,
		false
	);

	return ranges.map(
		(_range, rangeIndex) => new GlobalTimedOverlayTimelineClip({ ...config, rangeIndex })
	);
}

/** @returns {GlobalTimedOverlayTimelineClip[]} Plages autonomes de la piste Animations. */
export function getTimelineAnimationClips(): GlobalTimedOverlayTimelineClip[] {
	const content = globalState.currentProject?.content;
	if (!content) return [];
	const clips: GlobalTimedOverlayTimelineClip[] = [];
	const labels = get(animationLabels);
	/** @param {string} id Calque. @param {string} label Nom localisé.
	 * @param {CameraMotion | ScreenEffect | Environment} animation Source des plages.
	 * @returns {void} Ignore les réglages appliqués au projet entier. */
	function append(
		id: string,
		label: string,
		animation: CameraMotion | ScreenEffect | Environment
	): void {
		if (animation.end === null && !animation.start) return;
		const count = 'additionalRanges' in animation ? (animation.additionalRanges?.length ?? 0) : 0;
		for (let rangeIndex = 0; rangeIndex <= count; rangeIndex++)
			clips.push(new GlobalTimedOverlayTimelineClip({ id, label, animation, rangeIndex }));
	}
	for (const [index, camera] of (content.cameraMotion ?? []).entries())
		if (camera.enabled) append('camera:' + index, labels[camera.kind](), camera);
	for (const [id, effect] of Object.entries(content.screenEffects ?? {}))
		append(id, get(LL).style.screens[effect.kind](), effect);
	const env = content.environment;
	if (env && (env.kind !== 'staticScene' || env.mode === 2))
		append(
			'environment',
			env.kind === 'staticScene' ? labels.mediaParallax() : labels[env.kind](),
			env
		);
	return clips;
}

/**
 * Retourne la liste de clips à afficher dans la lane "custom clips":
 * - clips custom reels
 * - overlays globaux temporisés (seulement si always-show=false)
 * @param {Track} track Piste des calques ou des textes libres.
 * @returns {TimelineCustomClipLike[]} Calques de cette piste.
 */
export function getTimelineCustomClips(
	track: import('$lib/classes/timeline/tracks').Track = globalState.getCustomClipTrack
): TimelineCustomClipLike[] {
	const clips: TimelineCustomClipLike[] = [...((track?.clips ?? []) as CustomClip[])];
	if (track !== globalState.getCustomClipTrack) return clips;
	const speech = globalState.currentProject?.kind === 'speech';
	// Surah Name: présent dans la timeline seulement s'il est visible
	// et qu'il n'est pas en always-show.
	if (
		!speech &&
		globalState.getStyle('global', 'show-surah-name')?.value === true &&
		globalState.getStyle('global', 'surah-name-always-show')?.value !== true
	) {
		clips.push(...createTimedOverlayTimelineClips(GLOBAL_SURAH_NAME_TIMELINE_CONFIG));
	}

	// Reciter Name: même règle, avec garde-fou si reciter non défini.
	if (
		globalState.getStyle('global', 'show-reciter-name')?.value === true &&
		globalState.currentProject?.detail.reciter !== 'not set' &&
		(!speech || globalState.currentProject?.detail.speaker !== 'Unknown speaker') &&
		globalState.getStyle('global', 'reciter-name-always-show')?.value !== true
	) {
		clips.push(
			...createTimedOverlayTimelineClips(
				speech
					? { ...GLOBAL_RECITER_NAME_TIMELINE_CONFIG, label: get(LL).editor.speaker() }
					: GLOBAL_RECITER_NAME_TIMELINE_CONFIG
			)
		);
	}

	if (
		!speech &&
		globalState.getStyle('global', 'show-ayah-container')?.value === true &&
		Boolean(globalState.getStyle('global', 'ayah-container-image')?.value) &&
		globalState.getStyle('global', 'always-show')?.value !== true
	) {
		clips.push(...createTimedOverlayTimelineClips(GLOBAL_AYAH_CONTAINER_TIMELINE_CONFIG));
	}

	for (const stylesData of globalState.getVideoStyle.styles) {
		if (stylesData.target === 'global' || (speech && /-(quran|citation)$/.test(stylesData.target)))
			continue;
		if (
			!stylesData.findStyle('background-enable')?.value &&
			!stylesData.findStyle('border-enable')?.value
		)
			continue;
		if (stylesData.findStyle('background-timing')?.value !== 'custom-timing') continue;

		clips.push(
			...createTimedOverlayTimelineClips({
				id: `${stylesData.target}-background-container`,
				label: get(LL).editor.backgroundFor({
					name: stylesData.target === 'arabic' ? get(LL).editor.arabic() : stylesData.target
				}),
				target: stylesData.target,
				alwaysShowStyleId: 'background-timing',
				rangesStyleId: 'time-ranges'
			})
		);
	}

	return clips;
}

function getCustomClipSnapThresholdMs(): number {
	const zoom = Math.max(globalState.currentProject?.projectEditorState.timeline.zoom ?? 0, 0.0001);
	// Convertit une tolérance visuelle fixe (en px) en durée selon le zoom courant.
	return pixelsToTime(CUSTOM_CLIP_SNAP_DISTANCE_PX, zoom);
}

/**
 * Construit la liste des temps d'accroche disponibles pour un custom clip.
 * On snap sur:
 * - le début et la fin des autres custom clips
 * - les positions qui alignent la fin du clip déplacé avec le début d'un autre custom clip
 * - le début des sous-titres
 * @param {string} currentClipId Identifiant du clip en cours de déplacement.
 * @param {number} [clipDuration=0] Durée du clip pour accrocher sa fin aux débuts voisins.
 * @returns {number[]} Points d'accroche en millisecondes.
 */
function getTimelineCustomClipSnapPoints(currentClipId: string, clipDuration = 0): number[] {
	const points: number[] = [];

	for (const clip of [...getTimelineCustomClips(), ...getTimelineAnimationClips()]) {
		if (
			String(clip.id) === currentClipId ||
			(clip instanceof GlobalTimedOverlayTimelineClip && clip.getAlwaysShow())
		)
			continue;

		// On prend les deux bords des autres clips pour pouvoir aligner début ou fin.
		points.push(clip.startTime, clip.endTime);
		if (clipDuration > 0 && clip.startTime >= clipDuration) {
			// Position de départ qui aligne la fin du clip déplacé sur ce début.
			points.push(clip.startTime - clipDuration);
		}
	}

	for (const clip of globalState.getSubtitleTrack?.clips ?? []) {
		if (clip.type === 'Subtitle' || clip.type === 'Pre-defined Subtitle') {
			// Le besoin métier ici est d'aligner les custom clips sur le début des sous-titres.
			points.push(clip.startTime);
		}
	}

	return points;
}

/**
 * Retourne le temps le plus proche si un point d'accroche est suffisamment proche,
 * sinon retourne le temps d'origine sans modification.
 * @param {number} time Temps à accrocher.
 * @param {string} currentClipId Identifiant du clip en cours de déplacement.
 * @param {number} [clipDuration=0] Durée du clip déplacé.
 * @returns {number} Temps accroché ou temps d'origine.
 */
export function getSnappedTimelineCustomClipTime(
	time: number,
	currentClipId: string,
	clipDuration = 0
): number {
	const thresholdMs = getCustomClipSnapThresholdMs();
	let snappedTime = time;
	let closestDistance = thresholdMs + 1;

	for (const snapPoint of getTimelineCustomClipSnapPoints(currentClipId, clipDuration)) {
		const distance = Math.abs(snapPoint - time);
		// On garde uniquement le point le plus proche à l'intérieur de la zone de snap.
		if (distance <= thresholdMs && distance < closestDistance) {
			snappedTime = snapPoint;
			closestDistance = distance;
		}
	}

	return snappedTime;
}

/**
 * Retourne le libellé à afficher dans la barre de clip timeline.
 */
export function getTimelineCustomClipLabel(clip: TimelineCustomClipLike): string {
	if (clip instanceof GlobalTimedOverlayTimelineClip) {
		return clip.getDisplayLabel();
	}

	if (clip.type === 'Custom Text') {
		return (clip as CustomTextClip).getText();
	}

	return get(LL).common.none();
}
