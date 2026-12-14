import { SerializableBase } from '../misc/SerializableBase';
import ModalManager from '$lib/components/modals/ModalManager';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { getProjectSession, projectOf, editorSignal } from '$lib/editor/projectSession';
import { projectTask } from '$lib/services/providers/projectTask';
import type { Project, ProjectKind } from '../Project';
import type { Edition } from '../Edition';
import type { ProjectContent } from '../ProjectContent.svelte';
import { getCustomCompositeStyles } from '$lib/services/ProjectStyleContentService';
import {
	applyStylePresetToProject,
	getPresetTranslationTargets
} from '$lib/services/StylePresetApplicationService';
import type { Style } from './Style.svelte';
import { StylesData } from './StylesData.svelte';
import type { StyleCategoryName, StyleName, VideoStyleFileData } from './types';
import { VideoStyleFactory } from './VideoStyleFactory';
import { VideoStyleCustomClipService } from './VideoStyleCustomClipService';
import { VideoStyleMetadataService } from './VideoStyleMetadataService';
import { VideoStyleNavigationService } from './VideoStyleNavigationService';
import { VideoStylePresetSerializer } from './VideoStylePresetSerializer';
import { VideoStylePresetFileService } from './VideoStylePresetFileService';
import { VideoStyleSchemaService } from './VideoStyleSchemaService';

export class VideoStyle extends SerializableBase {
	styles: StylesData[] = $state([]);

	lastUpdated: Date = $state(new Date());

	/**
	 * Exclut du projet et des presets les identifiants retirés du catalogue global.
	 * @returns {void}
	 */
	discardRemovedMediaStyles(): void {
		const global = this.styles.find(({ target }) => target === 'global');
		if (!global) return;
		const removed = new Set([
			'media-fill',
			'media-scale',
			'media-rotation',
			'media-position-x',
			'media-position-y',
			'video-and-audio-fade',
			'video-clip-transition',
			'video-clip-transition-duration'
		]);
		for (const category of global.categories) {
			if (category.id === 'general')
				category.styles = category.styles.filter((style) => !removed.has(style.id));
		}
		for (const entries of [global.overrides, global.overrideKeyframes]) {
			for (const values of Object.values(entries)) {
				for (const id of Object.keys(values)) if (removed.has(id)) delete values[id as StyleName];
			}
		}
	}

	/** Initialise une collection vide de styles vidéo. */
	constructor() {
		super();
	}

	/** @returns {Project | undefined} Éditeur de cette collection, jamais celui d'un autre projet. */
	private editorProject(): Project | undefined {
		const project = projectOf(this);
		return project && editorSignal(project) && project.content.videoStyle === this
			? project
			: undefined;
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

	/** @returns {boolean} Orientation des styles à créer. */
	private isPortrait(): boolean {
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

	/**
	 * Ouvre un fichier de styles, le valide puis l'applique au projet courant.
	 * @returns {Promise<void>} Promesse résolue après l'import ou son annulation.
	 */
	async importStylesFromFile() {
		const project = this.editorProject();
		if (!project) return;
		const current = projectTask(project);
		const preset = await VideoStylePresetFileService.select();
		if (preset && current()) await this.importStyles(preset);
	}

	/**
	 * Importe un preset dans le style courant, éventuellement pour un projet chargé hors interface.
	 * @param {VideoStyleFileData} json Données du preset.
	 * @param {Project | undefined} headless Projet chargé pour un lot sans éditeur.
	 * @param {number | null} [presetId] Identifiant du preset local à associer à la commande.
	 * @returns {Promise<boolean>} Vrai si le preset a été publié dans la session d'origine.
	 */
	async importStyles(
		json: VideoStyleFileData,
		headless?: Project,
		presetId: number | null = null
	): Promise<boolean> {
		const project = headless ?? this.editorProject();
		if (!project || project.content.videoStyle !== this) return false;
		const current = projectTask(project, !!headless);
		const { content } = project;
		const translationAssignments: Record<string, string> = {};
		if (!headless) {
			const availableTargets = getPresetTranslationTargets(json);
			for (const translation of content.projectTranslation.addedTranslationEditions) {
				if (availableTargets.includes(translation.name)) continue;
				for (const sourceTarget of availableTargets) {
					const confirm = await ModalManager.confirmModal(
						get(LL).translations.translationNoStyles({ name: translation.name }),
						true
					);
					if (!current()) return false;
					if (!confirm) continue;
					translationAssignments[translation.name] = sourceTarget;
					break;
				}
			}
		}

		const schema = await VideoStyleSchemaService.load();
		if (!current() || project.content.videoStyle !== this) return false;
		const { history } = getProjectSession(project);
		history.track('import styles', () => {
			applyStylePresetToProject({
				schema,
				projectContent: content,
				data: json,
				translationAssignments
			});
			if (!headless)
				history.assign(project.projectEditorState.stylesEditor, 'activeLocalPresetId', presetId);
		});
		return true;
	}

	/**
	 * Highlight dans le gestionnaire de style la catégorie en paramètre
	 * @param {string} target La cible à mettre en évidence.
	 * @param {StyleCategoryName} categoryName La catégorie à mettre en évidence.
	 * @returns {void}
	 */
	highlightCategory(target: string, categoryName: StyleCategoryName) {
		if (this.editorProject()) VideoStyleNavigationService.highlight(target, categoryName);
	}

	/**
	 * Demande confirmation puis restaure tous les styles par défaut.
	 * @returns {Promise<void>} Promesse résolue après la réinitialisation ou son annulation.
	 */
	async resetStyles() {
		const project = this.editorProject();
		if (!project) return;
		const current = projectTask(project);
		const confirmation = await ModalManager.confirmModal(
			get(LL).translations.resetAllStylesConfirm(),
			false
		);
		if (!confirmation || !current()) return;
		const styles = await VideoStyle.getDefaultVideoStyle(
			project.content.projectTranslation.addedTranslationEditions,
			project.kind
		);
		if (!current() || project.content.videoStyle !== this) return;
		const { history } = getProjectSession(project);
		history.track('reset styles', () => {
			project.content.videoStyle = styles;
			history.assign(project.projectEditorState.stylesEditor, 'activeLocalPresetId', null);
		});
	}
}
