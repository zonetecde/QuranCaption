import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { timeToPixels, pixelsToTime } from '$lib/editor/timeline/timelineGeometry';
import type { CustomClip, CustomImageClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { CustomTextClip } from '$lib/classes';
import type { Category, StyleName } from '$lib/classes/styles';
import { globalState } from '$lib/runes/globalState.svelte';
import {
	getTimedOverlayRanges,
	syncTimedOverlayLegacyRange,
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
	alwaysShowStyleId: StyleName;
	startStyleId: StyleName;
	endStyleId: StyleName;
	rangesStyleId?: StyleName;
	rangeIndex?: number;
	source?: CustomClip;
};

/**
 * Adaptateur timeline pour les overlays globaux (Surah/Reciter).
 * Cette classe expose la même surface utile que les custom clips:
 * start/end, width, always-show, setStartTime, setEndTime...
 */
export class GlobalTimedOverlayTimelineClip {
	readonly id: string;
	readonly label: string;
	readonly type: string;
	readonly canRemove: boolean;

	private readonly target: string;
	private readonly alwaysShowStyleId: StyleName;
	private readonly startStyleId: StyleName;
	private readonly endStyleId: StyleName;
	private readonly rangesStyleId?: StyleName;
	private readonly rangeIndex: number;
	private readonly source?: CustomClip;

	constructor(config: GlobalTimedOverlayConfig) {
		const rangeSuffix = (config.rangeIndex ?? 0) > 0 ? `-${config.rangeIndex}` : '';
		this.id = config.source
			? `custom-${config.source.id}-${config.rangeIndex ?? 0}`
			: `${config.id}${rangeSuffix}`;
		this.label = config.label;
		this.type = config.source?.type ?? 'Global Timed Overlay';
		this.canRemove = Boolean(config.source);
		this.target = config.target ?? 'global';
		this.alwaysShowStyleId = config.alwaysShowStyleId;
		this.startStyleId = config.startStyleId;
		this.endStyleId = config.endStyleId;
		this.rangesStyleId = config.rangesStyleId;
		this.rangeIndex = config.rangeIndex ?? 0;
		this.source = config.source;
	}

	/**
	 * Retourne la catégorie personnalisée portée par cet adaptateur.
	 * @returns {Category | undefined} Catégorie de l'élément, si elle existe.
	 */
	get category(): Category | undefined {
		return this.source?.category;
	}

	/**
	 * Retourne l'identifiant du clip source pour les actions de suppression.
	 * @returns {number | null} Identifiant du clip source ou `null` pour un overlay global.
	 */
	getSourceClipId(): number | null {
		return this.source?.id ?? null;
	}

	/**
	 * Résout les plages de l'overlay représenté.
	 * @returns {TimedOverlayRange[]} Plages temporelles normalisées.
	 */
	private getRanges(): TimedOverlayRange[] {
		if (this.source) return this.source.getTimedOverlayRanges(false);

		const styles = globalState.getVideoStyle.getStylesOfTarget(this.target);
		return getTimedOverlayRanges(
			this.rangesStyleId ? styles.findStyle(this.rangesStyleId)?.value : undefined,
			styles.findStyle(this.startStyleId)?.value,
			styles.findStyle(this.endStyleId)?.value,
			false
		);
	}

	/**
	 * Enregistre les plages et maintient le premier intervalle legacy pour les anciens usages.
	 * @param {TimedOverlayRange[]} ranges Plages à enregistrer.
	 * @returns {void}
	 */
	private setRanges(ranges: TimedOverlayRange[]): void {
		ProjectHistoryManager.begin('set timed overlay range');
		try {
			const firstRange = ranges[0];
			if (this.source) {
				const rangeStyle = this.source.category?.getStyle('time-ranges');
				if (rangeStyle) rangeStyle.value = ranges;
				syncTimedOverlayLegacyRange(this.source.category?.styles ?? [], firstRange);
				if (this.rangeIndex === 0 && firstRange) {
					this.source.startTime = firstRange.startTime;
					this.source.endTime = firstRange.endTime;
					this.source.duration = firstRange.endTime - firstRange.startTime;
				}
				globalState.updateVideoPreviewUI();
				return;
			}

			const styles = globalState.getVideoStyle.getStylesOfTarget(this.target);
			const rangeStyle = this.rangesStyleId ? styles.findStyle(this.rangesStyleId) : undefined;
			if (rangeStyle) rangeStyle.value = ranges;
			const timingStyles = styles.categories.find((category) =>
				category.styles.some(
					(style) => style.id === this.startStyleId || style.id === this.rangesStyleId
				)
			)?.styles;
			syncTimedOverlayLegacyRange(timingStyles ?? [], firstRange);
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
		if (this.source) return this.source.getAlwaysShow();
		return Boolean(
			globalState.getVideoStyle.getStylesOfTarget(this.target).findStyle(this.alwaysShowStyleId)
				?.value
		);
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

	setStyle(styleId: StyleName, value: string | number | boolean) {
		if (styleId === 'always-show') {
			ProjectHistoryManager.track('set timed overlay visibility', () => {
				if (this.source) {
					this.source.setStyle(styleId, value);
					return;
				}
				const style = globalState.getVideoStyle
					.getStylesOfTarget(this.target)
					.findStyle(this.alwaysShowStyleId);
				if (style) style.value = value as boolean;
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
		if (this.source) return getTimelineCustomClipLabel(this.source);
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
		(clip) => (clip.getAlwaysShow() ? 0 : clip.startTime),
		(clip) => (clip.getAlwaysShow() ? Number.POSITIVE_INFINITY : clip.endTime)
	);
}

const GLOBAL_SURAH_NAME_TIMELINE_CONFIG: GlobalTimedOverlayConfig = {
	id: 'global-surah-name',
	get label() {
		return get(LL).editor.styleName['surah-name']();
	},
	alwaysShowStyleId: 'surah-name-always-show',
	startStyleId: 'surah-name-time-appearance',
	endStyleId: 'surah-name-time-disappearance',
	rangesStyleId: 'surah-name-time-ranges'
};

const GLOBAL_RECITER_NAME_TIMELINE_CONFIG: GlobalTimedOverlayConfig = {
	id: 'global-reciter-name',
	get label() {
		return get(LL).editor.styleName['reciter-name']();
	},
	alwaysShowStyleId: 'reciter-name-always-show',
	startStyleId: 'reciter-name-time-appearance',
	endStyleId: 'reciter-name-time-disappearance',
	rangesStyleId: 'reciter-name-time-ranges'
};

const GLOBAL_AYAH_CONTAINER_TIMELINE_CONFIG: GlobalTimedOverlayConfig = {
	id: 'global-ayah-container',
	get label() {
		return get(LL).editor.styleName['ayah-container']();
	},
	alwaysShowStyleId: 'always-show',
	startStyleId: 'time-appearance',
	endStyleId: 'time-disappearance',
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
	const ranges = config.source
		? config.source.getTimedOverlayRanges(false)
		: getTimedOverlayRanges(
				config.rangesStyleId ? styles.findStyle(config.rangesStyleId)?.value : undefined,
				styles.findStyle(config.startStyleId)?.value,
				styles.findStyle(config.endStyleId)?.value,
				false
			);

	return ranges.map(
		(_range, rangeIndex) => new GlobalTimedOverlayTimelineClip({ ...config, rangeIndex })
	);
}

/**
 * Crée les adaptateurs timeline des apparitions multiples d'un clip personnalisé.
 * @param {CustomClip} clip Clip personnalisé source.
 * @returns {TimelineCustomClipLike[]} Clips à afficher dans la timeline.
 */
function createCustomTimelineClips(clip: CustomClip): TimelineCustomClipLike[] {
	const ranges = clip.getTimedOverlayRanges(false);
	if (clip.getAlwaysShow() || ranges.length <= 1) return [clip];

	return ranges.map(
		(_range, rangeIndex) =>
			new GlobalTimedOverlayTimelineClip({
				id: `custom-${clip.id}`,
				label: '',
				target: 'global',
				alwaysShowStyleId: 'always-show',
				startStyleId: 'time-appearance',
				endStyleId: 'time-disappearance',
				rangesStyleId: 'time-ranges',
				rangeIndex,
				source: clip
			})
	);
}

/**
 * Retourne la liste de clips à afficher dans la lane "custom clips":
 * - clips custom reels
 * - overlays globaux temporisés (seulement si always-show=false)
 * @param {Track} track Piste des calques ou des textes libres.
 * @returns {TimelineCustomClipLike[]} Calques de cette piste.
 */
export function getTimelineCustomClips(
	track: import('$lib/classes').Track = globalState.getCustomClipTrack
): TimelineCustomClipLike[] {
	// Base: les clips custom reels existants (text/image).
	const clips: TimelineCustomClipLike[] = ((track?.clips || []) as CustomClip[]).flatMap(
		createCustomTimelineClips
	);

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
		Boolean(globalState.getStyle('global', 'ayah-container-image')?.value) &&
		globalState.getStyle('global', 'always-show')?.value !== true
	) {
		clips.push(...createTimedOverlayTimelineClips(GLOBAL_AYAH_CONTAINER_TIMELINE_CONFIG));
	}

	for (const stylesData of globalState.getVideoStyle.styles) {
		if (stylesData.target === 'global' || (speech && /-(quran|citation)$/.test(stylesData.target)))
			continue;
		if (stylesData.findStyle('background-enable')?.value !== true) continue;
		if (stylesData.findStyle('always-show')?.value === true) continue;

		clips.push(
			...createTimedOverlayTimelineClips({
				id: `${stylesData.target}-background-container`,
				label: get(LL).editor.backgroundFor({
					name: stylesData.target === 'arabic' ? get(LL).editor.arabic() : stylesData.target
				}),
				target: stylesData.target,
				alwaysShowStyleId: 'always-show',
				startStyleId: 'time-appearance',
				endStyleId: 'time-disappearance',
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

	for (const clip of getTimelineCustomClips()) {
		if (String(clip.id) === currentClipId || clip.getAlwaysShow()) continue;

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

	if (clip.type === 'Custom Image') {
		return (clip as CustomImageClip).getFilePath().split('\\').pop() || get(LL).common.none();
	}

	return get(LL).common.none();
}
