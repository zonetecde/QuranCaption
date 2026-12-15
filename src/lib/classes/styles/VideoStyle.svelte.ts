import { SerializableBase } from '../serialization/SerializableBase';
import { getProjectSession, projectOf } from '$lib/editor/session/projectSession';
import { projectTask } from '$lib/services/providers/projectTask';
import type { ProjectKind } from '../project/Project';
import type { Edition } from '../translations/Edition';
import type { ProjectContent } from '../project/ProjectContent.svelte';
import { getCustomCompositeStyles } from '$lib/services/styles/ProjectStyleContentService';
import type { Style } from './Style.svelte';
import { StylesData } from './StylesData.svelte';
import type { StyleCategoryName, StyleName, VideoStyleFileData } from './types';
import { VideoStyleFactory } from './VideoStyleFactory';
import { VideoStyleCustomClipService } from './VideoStyleCustomClipService';
import { VideoStyleMetadataService } from './VideoStyleMetadataService';
import { VideoStylePresetSerializer } from './VideoStylePresetSerializer';
import { VideoStyleSchemaService } from './VideoStyleSchemaService';

export class VideoStyle extends SerializableBase {
	styles: StylesData[] = $state([]);

	lastUpdated: Date = $state(new Date());

	/**
	 * Exclut du projet et des presets les identifiants retirés des catalogues.
	 * @returns {void}
	 */
	discardRemovedStyles(): void {
		const removed = new Set([
			'reactive-font-size',
			'reactive-y-position',
			'media-fill',
			'media-scale',
			'media-rotation',
			'media-position-x',
			'media-position-y',
			'video-and-audio-fade',
			'video-clip-transition',
			'video-clip-transition-duration'
		]);
		for (const target of this.styles) {
			for (const category of target.categories) {
				if (category.styles.some((style) => removed.has(style.id)))
					category.styles = category.styles.filter((style) => !removed.has(style.id));
			}
			for (const entries of [target.overrides, target.overrideKeyframes]) {
				for (const values of Object.values(entries)) {
					for (const id of Object.keys(values)) if (removed.has(id)) delete values[id as StyleName];
				}
			}
		}
	}

	/** Initialise une collection vide de styles vidéo. */
	constructor() {
		super();
	}

	/**
	 * Collecte les changements temporels nécessaires à l'aperçu et à l'export.
	 * @returns {number[]} Temps uniques triés en millisecondes.
	 */
	getAllKeyframeTimes(): number[] {
		const times = this.styles.flatMap((styles) => styles.getAllKeyframeTimes());
		return Array.from(new Set(times)).sort((a, b) => a - b);
	}

	/**
	 * Recharge la configuration visuelle de l'éditeur depuis les JSON statiques.
	 * @returns {Promise<void>}
	 */
	async hydrateStyleEditorUiMetadata(): Promise<void> {
		await VideoStyleMetadataService.hydrate(this.styles);
	}

	/**
	 * Retourne les styles par défaut d'un projet.
	 * @param {readonly Edition[]} editions Éditions du projet à initialiser.
	 * @param {ProjectKind} kind Nature du projet.
	 * @returns {Promise<VideoStyle>} Styles par défaut d'une vidéo.
	 */
	static async getDefaultVideoStyle(
		editions: readonly Edition[] = [],
		kind: ProjectKind = 'recitation'
	): Promise<VideoStyle> {
		const videoStyle = new VideoStyle();
		videoStyle.styles = await VideoStyleFactory.createDefaultCollections(kind);
		for (const edition of editions) await videoStyle.addStylesForEdition(edition);

		return videoStyle;
	}

	/**
	 * Obtient les styles d'une cible spécifique
	 * @param {'global' | 'arabic' | string} target La cible à interroger.
	 * @returns {StylesData} Styles de la cible.
	 */
	getStylesOfTarget(target: 'global' | 'arabic' | string): StylesData {
		const styles = this.styles.find((s) => s.target === target);
		return styles ? styles : new StylesData(target);
	}

	/**
	 * Update la valeur d'un style d'un custom text (depuis la track Custom Text)
	 * @param {StyleCategoryName} customTextId L'ID du texte custom.
	 * @param {StyleName} styleId L'ID du style à obtenir.
	 * @param {Style['value']} value La nouvelle valeur à appliquer.
	 * @returns {void}
	 */
	setCustomTextStyle(
		customTextId: StyleCategoryName,
		styleId: StyleName,
		value: Style['value']
	): void {
		const project = projectOf(this);
		if (!project) return;
		getProjectSession(project).history.track('set custom text style', () =>
			VideoStyleCustomClipService.setStyle(project, customTextId, styleId, value)
		);
	}

	/**
	 * Vérifie si une cible possède déjà sa collection de styles.
	 * @param {string} target Identifiant de la cible recherchée.
	 * @returns {boolean} `true` lorsque la cible existe.
	 */
	doesTargetStyleExist(target: string): boolean {
		return this.styles.find((style) => style.target === target) !== undefined;
	}

	/**
	 * Ajoute les styles par défaut nécessaires à une édition de traduction.
	 * @param {Pick<Edition, 'name' | 'direction'>} edition Identifiant et direction de l'édition.
	 * @returns {Promise<void>} Promesse résolue une fois les styles ajoutés ou déjà présents.
	 */
	async addStylesForEdition(edition: Pick<Edition, 'name' | 'direction'>) {
		const project = projectOf(this);
		const current = project && projectTask(project);
		const collections = this.doesTargetStyleExist('arabic-quran')
			? await this.prepareSpeechStylesForEdition(edition)
			: [await this.prepareStylesForEdition(edition)];
		if (current && !current()) return;
		for (const styles of collections)
			if (styles && !this.doesTargetStyleExist(styles.target)) this.styles.push(styles);
	}

	/** @returns {boolean} Orientation du projet. */
	isPortrait(): boolean {
		const dimensions = this.getStylesOfTarget('global').findStyle('video-dimension')?.value as
			| { width?: unknown; height?: unknown }
			| undefined;
		return (
			typeof dimensions?.width === 'number' &&
			typeof dimensions.height === 'number' &&
			dimensions.width < dimensions.height
		);
	}

	/**
	 * Charge les styles de traduction d'un discours sans publier de résultat intermédiaire.
	 * @param {Pick<Edition, 'name' | 'direction'>} edition Édition cible.
	 * @returns {Promise<StylesData[]>} Collections manquantes à valider ensemble.
	 */
	async prepareSpeechStylesForEdition(
		edition: Pick<Edition, 'name' | 'direction'>
	): Promise<StylesData[]> {
		const collections = await VideoStyleFactory.speechStyles(edition.name, this.isPortrait());
		if (edition.direction === 'rtl')
			for (const styles of collections) styles.setStyle('text-direction', true);
		return collections.filter((styles) => !this.doesTargetStyleExist(styles.target));
	}

	/**
	 * Charge les valeurs par défaut sans modifier le projet pendant le téléchargement.
	 * @param {Pick<Edition, 'name' | 'direction'>} edition Édition cible.
	 * @returns {Promise<StylesData | undefined>} Styles absents à ajouter lors de la validation.
	 */
	async prepareStylesForEdition(
		edition: Pick<Edition, 'name' | 'direction'>
	): Promise<StylesData | undefined> {
		if (this.doesTargetStyleExist(edition.name)) return;
		const styles = await VideoStyleFactory.createTranslationStyles(edition.name, this.isPortrait());
		if (edition.direction === 'rtl') styles.setStyle('text-direction', true);
		return styles;
	}

	/**
	 * Merge les styles manquants avec les JSON par défaut, sans écraser les valeurs existantes.
	 * Utile quand de nouveaux styles sont ajoutés dans une update.
	 * @param {ProjectContent | undefined} projectContent Contenu explicite pour les clips personnalisés.
	 * @returns {Promise<boolean>} `true` lorsque le schéma a été complété.
	 */
	async ensureStylesSchemaUpToDate(projectContent?: ProjectContent): Promise<boolean> {
		const project = projectOf(this);
		const content = projectContent ?? project?.content;
		const current = project && projectTask(project);
		const schema = await VideoStyleSchemaService.load(!!content);
		if (current && !current()) return false;
		return VideoStyleSchemaService.ensureUpToDate(schema, this.styles, content);
	}

	/**
	 * Ajoute un clip personnalisé au projet dans les styles globaux
	 * @param {'text' | 'image'} clipType Type du contenu personnalisé.
	 * @param {number} [startTime] Début facultatif du clip en millisecondes.
	 * @param {number} [endTime] Fin facultative du clip en millisecondes.
	 * @param {string} [initialText] Texte saisi avant la création du clip.
	 * @returns {Promise<void>} Promesse résolue lorsque le clip est ajouté.
	 */
	async addCustomClip(
		clipType: 'text' | 'image',
		startTime?: number,
		endTime?: number,
		initialText?: string
	): Promise<void> {
		const project = projectOf(this);
		if (project)
			await VideoStyleCustomClipService.add(project, clipType, startTime, endTime, initialText);
	}

	/**
	 * Recherche parmis tout les targets qu'on a s'il existe un override pour
	 * un clip donné
	 * @param {number} id L'ID du clip à vérifier.
	 * @param {boolean} includeGlobal Inclut les styles globaux dans la recherche.
	 * @returns {boolean} `true` lorsqu'au moins un override existe.
	 */
	hasAnyOverrideForClip(id: number, includeGlobal: boolean = false): boolean {
		for (const stylesData of this.styles) {
			if (!includeGlobal && stylesData.target === 'global') continue;
			if (stylesData.hasAnyOverrideForClip(id)) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Retourne les styles du style composite d'un custom text
	 * @param {string} customTextId L'id du customText.
	 * @param {ProjectContent | undefined} projectContent Projet explicite à parcourir.
	 * @returns {Style[]} Styles du composite, ou une liste vide.
	 */
	getCustomTextCompositeStyles(customTextId: string, projectContent?: ProjectContent): Style[] {
		const content = projectContent ?? projectOf(this)?.content;
		return content ? getCustomCompositeStyles(content, customTextId) : [];
	}

	/**
	 * Exporte les styles vers un fichier
	 * @param {Set<number>} includedExportClips Liste des contenus personnalisés à inclure.
	 * @param {ProjectContent | undefined} projectContent Projet explicite lors d'un export headless.
	 * @returns {VideoStyleFileData} Données exportées au format JSON.
	 */
	exportStylesData(
		includedExportClips: Set<number>,
		projectContent?: ProjectContent
	): VideoStyleFileData {
		return VideoStylePresetSerializer.serialize(
			this,
			includedExportClips,
			projectContent ?? projectOf(this)?.content
		);
	}

	/**
	 * Sérialise un preset de styles au format JSON historique.
	 * @param {Set<number>} includedExportClips Contenus personnalisés à inclure.
	 * @param {ProjectContent | undefined} projectContent Projet explicite lors d'un export headless.
	 * @returns {string} Preset JSON formaté.
	 */
	exportStyles(includedExportClips: Set<number>, projectContent?: ProjectContent): string {
		return JSON.stringify(this.exportStylesData(includedExportClips, projectContent), null, 2);
	}
}
