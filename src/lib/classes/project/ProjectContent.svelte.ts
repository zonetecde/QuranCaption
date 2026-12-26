import { environmentDefaults, type CameraMotion } from '$lib/core/cameraMotion';
import type { ScreenEffect } from '$lib/core/screenEffects';
import type { ProjectKind } from './Project';
import { SpeechTrack } from '../timeline/tracks/SpeechTrack.svelte';
import type { StoredSegmentationContext } from '$lib/services/segmentation/types';
import { Timeline } from '../timeline/Timeline.svelte.js';
import { Asset } from '../media/Asset.svelte.js';
import { AssetTrack, CustomTextTrack, SubtitleTrack } from '../timeline/tracks';
import { AssetType, SourceType, TrackType } from '../enums.js';
import { SerializableBase } from '../serialization/SerializableBase.js';
import { ProjectTranslation } from '../translations/ProjectTranslation.svelte';
import { VideoStyle } from '../styles';
import type { UnknownRecord } from '$lib/types/common';
import { editDocument } from '$lib/editor/session/projectSession';

export class ProjectContent extends SerializableBase {
	timeline: Timeline;
	assets: Asset[];
	projectTranslation: ProjectTranslation;

	// Contexte courant permettant de rejouer des réajustements depuis la segmentation.
	segmentationContext: StoredSegmentationContext = $state({
		audioId: null,
		source: null,
		effectiveMode: null,
		modelName: null,
		device: null,
		riwayah: null,
		includeWbwTimestamps: true,
		alignedSegments: []
	});

	// Style
	videoStyle: VideoStyle;
	environment = $state(environmentDefaults('staticScene'));
	cameraMotion = $state<CameraMotion[]>([]);
	screenEffects = $state<Record<string, ScreenEffect>>({});
	overlayLayerOrder: string[] = $state([]);
	layerFlags = $state<Record<string, { hidden?: boolean; locked?: boolean }>>({});

	/**
	 * Crée une instance de ProjectContent.
	 * @param timeline La timeline du projet, par défaut une nouvelle Timeline vide.
	 * @param assets La liste des assets du projet, par défaut un tableau vide.
	 */
	constructor(
		timeline: Timeline = new Timeline(),
		assets: Asset[] = [],
		projectTranslation: ProjectTranslation = new ProjectTranslation(),
		videoStyle: VideoStyle = new VideoStyle()
	) {
		super();

		this.timeline = $state(timeline);
		this.assets = $state(assets);
		this.projectTranslation = $state(projectTranslation);
		this.videoStyle = $state(videoStyle);
	}

	/**
	 * Retourne le contenu par défaut d'un projet, avec une timeline contenant
	 * une piste de sous-titres, une piste vidéo et une piste audio.
	 * @returns Le contenu par défaut d'un projet
	 */
	static async getDefaultProjectContent(kind: ProjectKind = 'recitation'): Promise<ProjectContent> {
		return new ProjectContent(
			new Timeline([
				new CustomTextTrack(),
				kind === 'speech' ? new SpeechTrack() : new SubtitleTrack(),
				new AssetTrack(TrackType.Video),
				new AssetTrack(TrackType.Audio)
			]),
			[],
			new ProjectTranslation(),
			await VideoStyle.getDefaultVideoStyle([], kind)
		);
	}

	addAsset(
		filePath: string | Asset,
		sourceUrl?: string,
		sourceType: SourceType = SourceType.Local,
		metadata: UnknownRecord = {}
	): Asset | undefined {
		return editDocument(this, 'add asset', () =>
			this.addAssetHeadless(filePath, sourceUrl, sourceType, metadata)
		);
	}

	/**
	 * Crée un asset sans historique ni effet d'interface.
	 * @param {string | Asset} filePath Chemin du média ou ressource déjà préparée.
	 * @param {string | undefined} sourceUrl URL d'origine éventuelle.
	 * @param {SourceType} sourceType Type de source.
	 * @param {UnknownRecord} metadata Métadonnées de l'asset.
	 * @returns {Asset | undefined} Asset ajouté, ou `undefined` si son format est inconnu.
	 */
	addAssetHeadless(
		filePath: string | Asset,
		sourceUrl?: string,
		sourceType: SourceType = SourceType.Local,
		metadata: UnknownRecord = {}
	): Asset | undefined {
		const asset =
			typeof filePath === 'string'
				? new Asset(filePath, sourceUrl, sourceType, metadata)
				: filePath;
		if (asset.type === AssetType.Unknown) {
			return undefined;
		}
		this.assets.unshift(asset);
		return asset;
	}

	/** @param {Asset} asset Média à retirer de ce projet. @returns {boolean} Média présent et retiré. */
	removeAsset(asset: Asset): boolean {
		return editDocument(this, 'remove asset', () => {
			const index = this.assets.indexOf(asset);
			if (index < 0 || !this.timeline.removeAssetFromTracks(asset)) return false;
			this.assets.splice(index, 1);
			return true;
		});
	}

	getAssetById(id: number) {
		return this.assets.find((x) => x.id === id)!;
	}
}

// Enregistre les classes enfants pour la désérialisation automatique
SerializableBase.registerChildClass(ProjectContent, 'timeline', Timeline);
SerializableBase.registerChildClass(ProjectContent, 'assets', Asset);
SerializableBase.registerChildClass(ProjectContent, 'projectTranslation', ProjectTranslation);
SerializableBase.registerChildClass(ProjectContent, 'videoStyle', VideoStyle);
