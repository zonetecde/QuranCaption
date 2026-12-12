import { getSpeechTrack } from '$lib/editor/speech';
import type { SpeechClip } from './SpeechClip.svelte';
import {
	type StructuredTranslationAnchor,
	createStructuredTranslationSkeleton,
	getStructuredTranslationDraft,
	getUniqueQuranReferences,
	spaceStructuredTranslationMarkers,
	isCompleteQuranOnlySubtitle
} from '$lib/services/StructuredTranslationService';

import { globalState } from '$lib/runes/main.svelte';
import { Edition } from './Edition';
import type { Project } from './Project';
import {
	canonicalizePredefinedSubtitleType,
	ClipWithTranslation,
	PredefinedSubtitleClip,
	SubtitleClip
} from './Clip.svelte';
import { SerializableBase } from './misc/SerializableBase';
import {
	getTranslationTrimUnits,
	getTranslationTrimUnitCount,
	sliceTranslationTrimUnits,
	PredefinedSubtitleTranslation,
	VerseTranslation
} from './Translation.svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { fetchSurah } from '$lib/services/providers/translations';
import { request, checkRequest, type RequestOptions } from '$lib/services/providers/request';
import { projectTask } from '$lib/services/providers/projectTask';
import { getProjectSession } from '$lib/editor/projectSession';
import type { StylesData } from './videoStyles/StylesData.svelte';

type TranslationEditionsResponse = Record<string, unknown>;
export class ProjectTranslation extends SerializableBase {
	private TEXT_NO_TRANSLATION_AVAILABLE = 'No translation found';

	// Liste des traductions ajoutées au projet
	addedTranslationEditions: Edition[];

	// Contient les traductions originales du Coran utilisées dans le projet
	versesTranslations: {
		[key: string]: { [key: string]: string }; // Clé: édition, Valeur: { clé du verset: texte de la traduction }
	};

	/**
	 * Ajoute « fait » à la traduction Hamidullah de 44:37 et recale les sélections existantes.
	 * @param {Project} project Projet désérialisé avant son ouverture.
	 * @returns {void}
	 */
	correctHamidullah4437(project: Project): void {
		const edition = 'fra-muhammadhameedu';
		const verseKey = '44:37';
		const verses = this.versesTranslations[edition];
		const original = verses?.[verseKey];
		const typo = original?.indexOf('Nous les avons périr') ?? -1;
		if (!original || typo < 0) return;

		const insertionOffset = typo + 'Nous les avons '.length;
		const insertionIndex = getTranslationTrimUnitCount(original.slice(0, insertionOffset));
		for (const clip of project.content.timeline.getRecitationTrack().clips) {
			if (!(clip instanceof SubtitleClip) || clip.getVerseKey() !== verseKey) continue;
			const translation = clip.translations[edition];
			if (!(translation instanceof VerseTranslation)) continue;
			const { startWordIndex, endWordIndex } = translation;
			if (endWordIndex < insertionIndex) continue;

			// Si la sélection commence à « périr », elle doit aussi inclure « fait ».
			if (startWordIndex > insertionIndex) translation.startWordIndex++;
			translation.endWordIndex++;
			if (
				startWordIndex > insertionIndex ||
				translation.isBruteForce ||
				translation.text.trim() !==
					sliceTranslationTrimUnits(original, startWordIndex, endWordIndex)
			)
				continue;

			const localIndex = insertionIndex - startWordIndex;
			const offset = getTranslationTrimUnits(translation.text)[localIndex].startIndex;
			translation.text = `${translation.text.slice(0, offset)}fait ${translation.text.slice(offset)}`;
			for (const run of translation.inlineStyleRuns ?? []) {
				if (run.startWordIndex >= localIndex) run.startWordIndex++;
				if (run.endWordIndex >= localIndex) run.endWordIndex++;
			}
			for (const range of translation.wbwRanges ?? []) {
				if (range.startUnitIndex > localIndex) range.startUnitIndex++;
				if (range.endUnitIndex >= localIndex) range.endUnitIndex++;
			}
		}
		verses[verseKey] =
			`${original.slice(0, insertionOffset)}fait ${original.slice(insertionOffset)}`;
	}

	constructor() {
		super();
		this.addedTranslationEditions = $state([]);
		this.versesTranslations = $state({});
	}

	/**
	 * Charge dans la mémoire les traductions disponibles
	 */
	static async loadAvailableTranslations() {
		// Regarde si les traductions sont déjà chargées
		if (Object.keys(globalState.availableTranslations).length > 0) {
			return;
		}

		// Charge les traductions disponibles
		const object = (await (
			await fetch('/translations/editions.json')
		).json()) as TranslationEditionsResponse;

		globalState.availableTranslations = object as typeof globalState.availableTranslations;
	}

	getVerseTranslation(edition: Edition, verseKey: string): string {
		return this.versesTranslations[edition.name]?.[verseKey] || this.TEXT_NO_TRANSLATION_AVAILABLE;
	}

	/**
	 * Récupère la traduction d'un verset spécifique dans une édition donnée
	 * @param surah Le numéro de la sourate
	 * @param verse Le numéro du verset
	 * @param edition L'édition de traduction à utiliser
	 * @param {typeof fetchSurah} provider Adaptateur de téléchargement.
	 * @param {RequestOptions} options Progression et validité de la demande.
	 * @returns La traduction ou 'No translation found' si non trouvée
	 */
	async downloadVerseTranslation(
		edition: Edition,
		surah: number,
		verse: number,
		provider = fetchSurah,
		options: RequestOptions = {}
	): Promise<string> {
		checkRequest(options);
		// Regarde si la traduction est déjà dans le cache
		const cacheKey = `${edition.name}_${surah}_${verse}`;
		const cached = globalState.caches.get(cacheKey);
		if (cached) return cached;

		// Récupère l'édition de traduction par son nom
		if (!edition) return this.TEXT_NO_TRANSLATION_AVAILABLE;

		// Load les traductions de toute la sourate si pas déjà chargée
		await this.loadSurahTranslation(edition, surah, provider, options);

		// Construit l'URL de la traduction
		const cachedAfterLoad = globalState.caches.get(cacheKey);
		return cachedAfterLoad || this.TEXT_NO_TRANSLATION_AVAILABLE;
	}

	/**
	 * Load la traduction de tout les versets d'une sourate pour une édition donnée
	 */
	private async loadSurahTranslation(
		edition: Edition,
		surah: number,
		provider: typeof fetchSurah,
		options: RequestOptions
	): Promise<void> {
		// Check if we already have some verses from this surah cached
		const surahCacheKey = `${edition.name}_${surah}_loaded`;
		if (globalState.caches.has(surahCacheKey)) {
			return; // Already loaded
		}

		try {
			const verses = await request(provider, { edition, surah }, options);
			if (!verses.length) return;
			// Cache all verses from the surah
			for (const verseData of verses) {
				const cacheKey = `${edition.name}_${surah}_${verseData.verse}`;
				const processedText = this.processTranslationText(verseData.text, edition);
				globalState.caches.set(cacheKey, processedText);
			}

			// Mark this surah as loaded
			globalState.caches.set(surahCacheKey, 'loaded');
		} catch (error) {
			if (error instanceof Error && error.name === 'AbortError') throw error;
			console.error('Error loading surah translation:', error);
		}
	}

	/**
	 * Process the translation text to remove unwanted characters
	 */
	private processTranslationText(text: string, edition: Edition): string {
		let processed = text.replace(/\[\d+\]/g, '');

		if (edition.comments === 'Ponctuation') {
			processed = processed
				.replaceAll(' .', '.')
				.replaceAll(' ,', ',')
				.replaceAll(' ', ' ') // Remplace les espaces insécables par des espaces normaux
				.replaceAll(' ;', ';')
				.replaceAll(' ]', ']')
				.replaceAll('[ ', '[')
				.replaceAll(' )', ')')
				.replaceAll('( ', '(')
				//hyphem - pour pouvoir sélectionner le mot avant et après le tiret
				.replaceAll('—', '— ');
		}

		return processed.trim();
	}

	/**
	 * Récupère les textes requis par une édition pour un projet explicitement fourni.
	 * @param {Project} project Projet dont les pistes doivent être inspectées.
	 * @param {Edition} edition Édition à télécharger.
	 * @param {typeof fetchSurah} provider Source des versets.
	 * @param {RequestOptions} options Progression et annulation de la tâche.
	 * @returns {Promise<Record<string, string>>} Textes indexés par verset ou type prédéfini.
	 */
	async getAllProjectSubtitlesTranslationsForProject(
		project: Project,
		edition: Edition,
		provider = fetchSurah,
		options: RequestOptions = {}
	): Promise<Record<string, string>> {
		// Récupère toutes les traductions des sous-titres du projet pour une traduction donnée
		const translations: { [key: string]: string } = {};
		const translationMetadata = globalState.getTranslationMetadata(edition.language);
		const clips = project.content.timeline.getRecitationTrack().clips;

		const versesInProject = new Set<string>();

		for (const predefinedSubtitle of clips.filter(
			(clip): clip is PredefinedSubtitleClip => clip instanceof PredefinedSubtitleClip
		)) {
			// Ajoute les versets des sous-titres pré-définis
			const type = canonicalizePredefinedSubtitleType(predefinedSubtitle.predefinedSubtitleType);
			if (!translationMetadata) continue;
			if (type === 'Other') continue;

			if (type === 'Basmala') {
				translations['Basmala'] = translationMetadata.basmala;
			} else if (type === "Isti'adha") {
				translations["Isti'adha"] = translationMetadata.istiadhah;
			} else if (type === 'Amin') {
				translations['Amin'] = translationMetadata.amin;
			} else if (type === 'Takbir') {
				translations['Takbir'] = translationMetadata.takbir;
			} else if (type === 'Tahmeed') {
				translations['Tahmeed'] = translationMetadata.tahmeed;
			} else if (type === 'Tasleem') {
				translations['Tasleem'] = translationMetadata.tasleem;
			} else if (type === 'Sadaqa') {
				translations['Sadaqa'] = translationMetadata.sadaqa;
			}
		}

		for (const subtitle of clips.filter(
			(clip): clip is SubtitleClip => clip instanceof SubtitleClip
		)) {
			versesInProject.add(subtitle.getVerseKey());
		}

		// Télécharge les traductions pour chaque verset
		let completed = 0;
		const { onProgress, ...task } = options;
		for (const verseKey of versesInProject) {
			const [surah, verse] = verseKey.split(':').map(Number);
			const translationText = await this.downloadVerseTranslation(
				edition,
				surah,
				verse,
				provider,
				task
			);
			checkRequest(task);
			onProgress?.(Math.round((++completed * 100) / versesInProject.size));
			translations[verseKey] = translationText;
		}

		return translations;
	}

	/**
	 * Ajoute une traduction au projet
	 * @param {Edition} edition L'édition de traduction à ajouter.
	 * @param {Record<string, string>} downloadedTranslations Les traductions téléchargées pour cette édition.
	 * @returns {Promise<boolean>} `false` si le remplacement d'une traduction existante est refusé, sinon `true` après la modification du projet.
	 */
	async addTranslation(
		edition: Edition,
		downloadedTranslations: Record<string, string>
	): Promise<boolean> {
		return (
			(await this.addEditions([edition], { [edition.name]: downloadedTranslations })).length > 0
		);
	}

	/**
	 * Prépare chaque édition, puis applique la sélection en une seule annulation.
	 * @param {Edition[]} editions Éditions demandées.
	 * @param {Record<string, Record<string, string>>} texts Traductions par édition et verset.
	 * @param {boolean} confirmed Remplacement déjà confirmé.
	 * @returns {Promise<Edition[]>} Éditions effectivement ajoutées.
	 */
	async addEditions(
		editions: Edition[],
		texts: Record<string, Record<string, string>>,
		confirmed = false
	): Promise<Edition[]> {
		const project = globalState.currentProject;
		if (!project || project.content.projectTranslation !== this) return [];
		const isCurrent = projectTask(project);
		const prepared: { edition: Edition; styles?: StylesData }[] = [];
		for (const edition of editions) {
			if (
				!confirmed &&
				this.addedTranslationEditions.some((e) => e.name === edition.name) &&
				!(await ModalManager.confirmModal(
					get(LL).translations.translationAdded({ author: edition.author })
				))
			)
				continue;
			if (!isCurrent()) return [];
			prepared.push({
				edition,
				styles: await project.content.videoStyle.prepareStylesForEdition(edition)
			});
		}
		if (!isCurrent()) return [];
		return getProjectSession(project).history.track('add translations', () => {
			for (const { edition, styles } of prepared) {
				if (styles) project.content.videoStyle.styles.push(styles);
				this.applyEdition(project, edition, texts[edition.name]);
			}
			return prepared.map(({ edition }) => edition);
		});
	}

	/**
	 * Ajoute une édition à un projet explicite sans dépendre du projet ouvert.
	 * @param {Project} project Projet cible.
	 * @param {Edition} edition Édition à ajouter.
	 * @param {Record<string, string>} downloadedTranslations Textes téléchargés par verset.
	 * @param {{ replaceExisting?: boolean }} options Politique appliquée si l'édition existe déjà.
	 * @returns {Promise<boolean>} `true` si le projet a été modifié.
	 */
	async addTranslationToProject(
		project: Project,
		edition: Edition,
		downloadedTranslations: Record<string, string>,
		options: { replaceExisting?: boolean } = {}
	): Promise<boolean> {
		const alreadyAdded = this.addedTranslationEditions.some((item) => item.name === edition.name);
		if (alreadyAdded && !options.replaceExisting) return false;
		await project.content.videoStyle.addStylesForEdition(edition);
		this.applyEdition(project, edition, downloadedTranslations);
		return true;
	}

	/**
	 * Affecte les textes aux clips du projet cible.
	 * @param {Project} project Projet explicite.
	 * @param {Edition} edition Édition sélectionnée.
	 * @param {Record<string,string>} downloadedTranslations Textes indexés par verset.
	 * @returns {void}
	 */
	private applyEdition(
		project: Project,
		edition: Edition,
		downloadedTranslations: Record<string, string>
	): void {
		const alreadyAdded = this.addedTranslationEditions.some((item) => item.name === edition.name);
		if (!alreadyAdded) {
			this.addedTranslationEditions.push({ ...edition, showInTranslationsEditor: true });
		}
		const clips = project.content.timeline.getRecitationTrack().clips;

		// Pour chaque sous-titre du projet, ajoute la traduction correspondante
		for (const subtitle of clips.filter(
			(clip): clip is SubtitleClip => clip instanceof SubtitleClip
		)) {
			// Récupère la traduction à partir du dictionnaire de traductions téléchargées
			const verseKey = subtitle.getVerseKey();
			const translationText =
				downloadedTranslations[verseKey] || this.TEXT_NO_TRANSLATION_AVAILABLE;

			if (!this.versesTranslations[edition.name]) {
				this.versesTranslations[edition.name] = {};
			}

			this.versesTranslations[edition.name][verseKey] = translationText;

			// Ajoute la traduction à l'objet de traduction du clip
			subtitle.translations[edition.name] = new VerseTranslation(
				translationText,
				subtitle.isFullVerse ? 'completed by default' : 'to review'
			);
		}

		// Ajoute maintenant la traduction des sous-titre pré-définis
		for (const subtitle of clips.filter(
			(clip): clip is PredefinedSubtitleClip => clip instanceof PredefinedSubtitleClip
		)) {
			subtitle.translations[edition.name] = this.getPredefinedSubtitleTranslation(
				edition,
				subtitle.predefinedSubtitleType
			);
		}

		this.updateProjectPercentage(project, edition);
	}

	/**
	 * Recalcule le résumé de complétion d'une édition dans un projet explicite.
	 * @param {Project} project Projet contenant les traductions.
	 * @param {Edition} edition Édition à résumer.
	 * @returns {void}
	 */
	updateProjectPercentage(project: Project, edition: Edition): void {
		let total = 0;
		let completed = 0;
		for (const clip of project.content.timeline.getSubtitleTrack().clips) {
			if (!(clip instanceof ClipWithTranslation)) continue;
			const translation = clip.translations[edition.name];
			if (!(translation instanceof VerseTranslation)) continue;
			total++;
			if (translation.isStatusComplete() || translation.status === 'ai translated') completed++;
		}
		project.detail.translations[edition.author] = Math.floor(
			total > 0 ? (completed / total) * 100 : 0
		);
	}

	getPredefinedSubtitleTranslation(edition: Edition, type: string): PredefinedSubtitleTranslation {
		const lang = globalState.getTranslationMetadata(edition.language);
		if (!lang) {
			return new PredefinedSubtitleTranslation('');
		}
		const canonicalType = canonicalizePredefinedSubtitleType(type);

		switch (canonicalType) {
			case 'Basmala':
				return new PredefinedSubtitleTranslation(lang.basmala);
			case "Isti'adha":
				return new PredefinedSubtitleTranslation(lang.istiadhah);
			case 'Amin':
				return new PredefinedSubtitleTranslation(lang.amin);
			case 'Takbir':
				return new PredefinedSubtitleTranslation(lang.takbir);
			case 'Tahmeed':
				return new PredefinedSubtitleTranslation(lang.tahmeed);
			case 'Tasleem':
				return new PredefinedSubtitleTranslation(lang.tasleem);
			case 'Sadaqa':
				return new PredefinedSubtitleTranslation(lang.sadaqa);
			default:
				return new PredefinedSubtitleTranslation('');
		}
	}

	/**
	 * Construit la clé stable utilisée pour une langue du projet.
	 * @param {string} language Nom de la langue affichée.
	 * @returns {string} Clé compatible avec les traductions et les styles vidéo.
	 */
	private getLanguageKey(language: string): string {
		return `language-${language
			.normalize('NFKD')
			.replace(/\p{M}/gu, '')
			.toLowerCase()
			.replace(/[^\p{L}\p{N}]+/gu, '-')
			.replace(/^-|-$/g, '')}`;
	}

	/**
	 * Crée une traduction libre initiale pour un texte de sous-titre.
	 * @param {string} sourceText Texte arabe contenant éventuellement des ancres.
	 * @returns {VerseTranslation} Traduction structurée prête à être éditée.
	 */
	createTranslationForText(sourceText: string): VerseTranslation {
		const translation = new VerseTranslation(
			createStructuredTranslationSkeleton(sourceText),
			isCompleteQuranOnlySubtitle(sourceText) ? 'completed by default' : 'to translate'
		);
		translation.isStructuredTranslation = true;
		translation.isBruteForce = true;
		return translation;
	}

	/**
	 * Crée les traductions manquantes d'un nouveau sous-titre pour toutes les langues du projet.
	 * @param {string} sourceText Texte du nouveau sous-titre.
	 * @returns {{ [key: string]: VerseTranslation }} Traductions indexées par langue.
	 */
	createTranslationsForSubtitleText(sourceText: string): { [key: string]: VerseTranslation } {
		return Object.fromEntries(
			this.addedTranslationEditions.map((language) => [
				language.name,
				this.createTranslationForText(sourceText)
			])
		);
	}

	/**
	 * Charge les versets de la langue avant de toucher aux segments ou à leurs styles.
	 * @param {Project} project Projet de transcription.
	 * @param {string} language Nom de la langue.
	 * @param {Edition} quranEdition Édition choisie pour les citations.
	 * @param {RequestOptions} options Annulation et validité de l'éditeur.
	 * @param {boolean} reset Réinitialiser une langue déjà présente.
	 * @returns {Promise<Edition | null>} Langue installée ou résultat périmé.
	 */
	async addLanguage(
		project: Project,
		language: string,
		quranEdition: Edition,
		options: RequestOptions = {},
		reset = false
	): Promise<Edition | null> {
		if (project.content.projectTranslation !== this || project.kind !== 'speech') return null;
		const existing = this.addedTranslationEditions.find((entry) => entry.language === language);
		if (existing && !reset) return existing;
		const { history } = getProjectSession(project);
		const valid = history.checkpoint();
		const name = existing?.name ?? this.getLanguageKey(language);
		const edition =
			existing ??
			new Edition(
				name,
				name,
				language,
				language,
				quranEdition.direction,
				'project-language',
				'',
				'',
				'',
				true,
				quranEdition
			);
		const clips = getSpeechTrack(project).clips.filter(
			(clip): clip is SpeechClip => clip.type === 'Subtitle'
		);
		const downloaded: Record<string, string> = {};
		for (const reference of getUniqueQuranReferences(clips.map((clip) => clip.text))) {
			if (!valid()) return null;
			checkRequest(options);
			const { surah, verse } = reference;
			const translation = await this.downloadVerseTranslation(
				quranEdition,
				surah,
				verse,
				fetchSurah,
				options
			);
			if (translation && translation !== this.TEXT_NO_TRANSLATION_AVAILABLE)
				downloaded[surah + ':' + verse] = translation;
		}
		const styles = existing
			? []
			: await project.content.videoStyle.prepareSpeechStylesForEdition(edition);
		checkRequest(options);
		if (!valid()) return null;
		return history.track(reset ? 'reset translation language' : 'add translation language', () => {
			this.versesTranslations[name] = { ...this.versesTranslations[name], ...downloaded };
			for (const subtitle of clips)
				subtitle.translations[name] = this.createTranslationForText(subtitle.text);
			if (!existing) this.addedTranslationEditions.push(edition);
			project.content.videoStyle.styles.push(...styles);
			this.updateProjectPercentage(project, edition);
			return edition;
		});
	}

	/**
	 * Charge les traductions des passages insérés après l'ajout d'une langue.
	 * Les textes officiels constituent un cache indépendant des choix de plage et du texte manuel.
	 * @param {Project} project Document propriétaire, y compris une copie destinée à l'export.
	 * @param {Edition[]} editions Langues nécessaires à l'opération.
	 * @param {RequestOptions} options Annulation ou remplacement de la session.
	 * @returns {Promise<void>} Résolution terminée pour les références non remplacées manuellement.
	 */
	async prepareSpeechReferences(
		project: Project,
		editions: Edition[],
		options: RequestOptions = {}
	): Promise<void> {
		if (
			project.kind !== 'speech' ||
			project.content.projectTranslation !== this ||
			!editions.length
		)
			return;
		const clips = getSpeechTrack(project).clips.filter(
			(clip): clip is SpeechClip => clip.type === 'Subtitle'
		);
		const drafts = clips.map((clip) => ({
			clip,
			anchors: getStructuredTranslationDraft(clip.text, '').anchors
		}));
		const history = getProjectSession(project).history;
		let missing = false;
		for (const edition of editions) {
			const source = edition.quranEdition;
			if (!source) continue;
			const references = new Map<string, { surah: number; verse: number }>();
			for (const { clip, anchors } of drafts) {
				const translation = clip.translations[edition.name];
				if (!(translation instanceof VerseTranslation)) continue;
				for (const anchor of anchors) {
					const ref = anchor.quranReference;
					if (!ref || translation.getQuranSegment(anchor.id, anchor.sourceValue, 0).isBruteForce)
						continue;
					references.set(ref.surah + ':' + ref.verse, ref);
				}
			}
			for (const { surah, verse } of references.values()) {
				const key = surah + ':' + verse;
				if (this.versesTranslations[edition.name]?.[key]) continue;
				checkRequest(options);
				const text = await this.downloadVerseTranslation(source, surah, verse, fetchSurah, options);
				checkRequest(options);
				if (
					!this.addedTranslationEditions.includes(edition) ||
					edition.quranEdition !== source ||
					this.versesTranslations[edition.name]?.[key]
				)
					continue;
				if (!text || text === this.TEXT_NO_TRANSLATION_AVAILABLE) {
					missing = true;
					continue;
				}
				history.ignore(() => {
					this.versesTranslations[edition.name] ??= {};
					this.versesTranslations[edition.name][key] = text;
				});
			}
		}
		if (missing) throw new Error(get(LL).translations.quranTranslationMissing());
	}

	/**
	 * Résout les ancres Quran et citations d'une traduction pour son affichage final.
	 * @param {Edition} language Langue du projet.
	 * @param {SpeechClip} subtitle Sous-titre source.
	 * @param {VerseTranslation} translation Traduction structurée.
	 * @param {boolean} wrapQuranReferences Encadre les passages Quran avec des accolades simples.
	 * @param {object} exportOptions Numéros et ornements du fichier de sous-titres.
	 * @returns {string} Texte final sans doubles accolades visibles.
	 */
	resolveStructuredTranslationText(
		language: Edition,
		subtitle: SpeechClip,
		translation: VerseTranslation,
		wrapQuranReferences = false,
		exportOptions?: { numbers: boolean; brackets: boolean }
	): string {
		if (!translation.isStructuredTranslation) return translation.text;

		const draft = getStructuredTranslationDraft(
			subtitle.text,
			wrapQuranReferences ? spaceStructuredTranslationMarkers(translation.text) : translation.text
		);
		let resolved = '';

		for (let index = 0; index < draft.anchors.length; index++) {
			const anchor = draft.anchors[index];
			resolved += draft.freeTexts[index] ?? '';
			if (wrapQuranReferences && resolved && !/\s$/.test(resolved)) resolved += ' ';
			if (anchor.type === 'citation') {
				resolved += anchor.value;
				continue;
			}

			const text = this.resolveSpeechQuranText(language.name, translation, anchor);
			const ref = anchor.quranReference;
			const numbered =
				exportOptions?.numbers && ref ? ref.surah + ':' + ref.verse + '. ' + text : text;
			resolved += exportOptions?.brackets
				? '\uFD3F' + numbered + '\uFD3E'
				: wrapQuranReferences
					? '{' + text + '}'
					: numbered;
		}

		return resolved + (draft.freeTexts[draft.anchors.length] ?? '');
	}

	/**
	 * Résout le passage choisi pour cette occurrence, commun à l'éditeur et aux sorties.
	 * @param {string} editionName Identifiant de la langue.
	 * @param {VerseTranslation} translation Texte comportant l'ancre.
	 * @param {StructuredTranslationAnchor} anchor Référence à résoudre.
	 * @returns {string} Extrait officiel ou saisie manuelle.
	 */
	resolveSpeechQuranText(
		editionName: string,
		translation: VerseTranslation,
		anchor: StructuredTranslationAnchor
	): string {
		const reference = anchor.quranReference;
		if (!reference) return '';
		const original =
			this.versesTranslations[editionName]?.[reference.surah + ':' + reference.verse] ?? '';
		const settings = translation.getQuranSegment(
			anchor.id,
			anchor.sourceValue,
			Math.max(0, getTranslationTrimUnits(original).length - 1)
		);
		if (settings.isBruteForce) return settings.manualText;
		return sliceTranslationTrimUnits(original, settings.startUnitIndex, settings.endUnitIndex);
	}

	async resetTranslation(edition: Edition) {
		const project = globalState.currentProject;
		if (!project || project.content.projectTranslation !== this) return;
		const isCurrent = projectTask(project);
		const response = await ModalManager.confirmModal(
			get(LL).translations.translationResetConfirm({ author: edition.author })
		);
		if (!response || !isCurrent()) return;
		if (project.kind === 'speech') {
			if (edition.quranEdition)
				await this.addLanguage(
					project,
					edition.language,
					edition.quranEdition,
					{ isCurrent },
					true
				);
			return;
		}
		const translations = await this.getAllProjectSubtitlesTranslationsForProject(
			project,
			edition,
			fetchSurah,
			{ isCurrent }
		);
		if (isCurrent()) await this.addEditions([edition], { [edition.name]: translations }, true);
	}

	async removeTranslation(edition: Edition, force: boolean = false) {
		const project = globalState.currentProject;
		if (!project || project.content.projectTranslation !== this) return;
		const isCurrent = projectTask(project);
		if (
			!force &&
			!(await ModalManager.confirmModal(
				get(LL).translations.translationRemoveConfirm({ author: edition.author })
			))
		)
			return;
		if (!isCurrent()) return;
		getProjectSession(project).history.track('remove translation', () => {
			this.addedTranslationEditions = this.addedTranslationEditions.filter(
				(e) => e.name !== edition.name
			);

			// Supprime les traductions de l'édition dans tous les clips traduisibles.
			for (const subtitle of project.content.timeline.getSubtitleTrack().clips) {
				if (!(subtitle instanceof ClipWithTranslation)) continue;
				if (subtitle.translations[edition.name]) {
					delete subtitle.translations[edition.name];
				}
			}

			if (project.kind === 'speech') {
				delete this.versesTranslations[edition.name];
				delete project.detail.translations[edition.author];
				const targets = new Set([
					edition.name,
					edition.name + '-quran',
					edition.name + '-citation'
				]);
				project.content.videoStyle.styles = project.content.videoStyle.styles.filter(
					(s) => !targets.has(s.target)
				);
			} else this.updateProjectPercentage(project, edition);
		});
	}

	/**
	 * Lorsqu'on ajoute un sous-titre au projet après avoir ajouté une traduction,
	 * on doit récupérer les traductions pour ce verset de toutes les éditions ajoutées.
	 * @param surah Le numéro de la sourate
	 * @param verse Le numéro du verset
	 */
	async getTranslations(
		surah: number,
		verse: number,
		isFullVerse: boolean
	): Promise<{
		[key: string]: VerseTranslation;
	}> {
		const translations: { [key: string]: VerseTranslation } = {};
		if (this.addedTranslationEditions.length > 0) {
			for (const translationEdition of this.addedTranslationEditions) {
				const translation = await this.downloadVerseTranslation(translationEdition, surah, verse);

				if (!this.versesTranslations[translationEdition.name]) {
					this.versesTranslations[translationEdition.name] = {};
				}

				// Ajoute la traduction à l'objet translations
				this.versesTranslations[translationEdition.name][surah + ':' + verse] = translation;

				translations[translationEdition.name] = new VerseTranslation(
					translation,
					isFullVerse ? 'completed by default' : 'to review'
				);
			}
		}
		return translations;
	}

	/**
	 * Intègre les seuls textes préparés par la segmentation avec les clips correspondants.
	 * @param {Project} project Projet dont la révision vient d'être vérifiée.
	 * @returns {void}
	 */
	applyDownloadedVerses(project: Project): void {
		const target = project.content.projectTranslation;
		for (const edition of this.addedTranslationEditions) {
			const texts = this.versesTranslations[edition.name];
			if (texts) {
				target.versesTranslations[edition.name] ??= {};
				Object.assign(target.versesTranslations[edition.name], texts);
			}
			target.updateProjectPercentage(project, edition);
		}
	}

	/**
	 * Récupère une édition par son nom.
	 * @param name Le nom de l'édition
	 * @returns L'édition correspondante ou une erreur
	 */
	getEditionFromName(name: string): Edition {
		const edition = this.addedTranslationEditions.find((e) => e.name === name);
		if (!edition) {
			throw new Error(`Edition not found with name: ${name}`);
		}
		return edition;
	}
}
