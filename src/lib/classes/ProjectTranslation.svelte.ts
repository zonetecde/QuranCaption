import { translationCatalog } from '$lib/services/translationCatalog.svelte';
import { getSpeechTrack } from '$lib/editor/speech';
import type { SpeechClip } from './SpeechClip.svelte';
import {
	isCompleteQuranOnlySubtitle,
	type SpeechPart,
	type QuranPart,
	speechSeparator
} from '$lib/core/speechParts';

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
	SpeechTranslation,
	VerseTranslation
} from './Translation.svelte';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { fetchSurah } from '$lib/services/providers/translations';
import { request, checkRequest, type RequestOptions } from '$lib/services/providers/request';
import { projectTask } from '$lib/services/providers/projectTask';
import { getProjectSession } from '$lib/editor/projectSession';
import type { StylesData } from './videoStyles/StylesData.svelte';

type TranslationEditionsResponse = Record<string, unknown>;
export class ProjectTranslation extends SerializableBase {
	#source?: ProjectTranslation;
	#chapters = new WeakMap<typeof fetchSurah, Map<string, Map<number, string>>>();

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
		if (Object.keys(translationCatalog.availableTranslations).length > 0) {
			return;
		}

		// Charge les traductions disponibles
		const object = (await (
			await fetch('/translations/editions.json')
		).json()) as TranslationEditionsResponse;

		translationCatalog.availableTranslations =
			object as typeof translationCatalog.availableTranslations;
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
		let cache = this.#chapters.get(provider);
		if (!cache) this.#chapters.set(provider, (cache = new Map()));
		const key = JSON.stringify([edition.key, edition.name, edition.comments, surah]);
		let chapter = cache.get(key);
		if (!chapter) {
			try {
				const verses = await request(provider, { edition, surah }, options);
				chapter = new Map(
					verses.map(({ verse, text }) => [verse, this.processTranslationText(text, edition)])
				);
				if (chapter.size) cache.set(key, chapter);
			} catch (error) {
				if (error instanceof Error && error.name === 'AbortError') throw error;
				console.error('Error loading surah translation:', error);
			}
		}
		return chapter?.get(verse) || this.TEXT_NO_TRANSLATION_AVAILABLE;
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
		const translationMetadata = translationCatalog.getTranslationMetadata(edition.language);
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
	 * Prépare chaque édition, puis applique la sélection en une seule annulation.
	 * @param {Project} project Document cible.
	 * @param {Edition[]} editions Éditions demandées.
	 * @param {Record<string, Record<string, string>>} texts Traductions par édition et verset.
	 * @param {boolean} replaceExisting Remplacer les éditions existantes.
	 * @param {boolean} headless Traitement indépendant de la vue.
	 * @returns {Promise<Edition[]>} Éditions effectivement ajoutées.
	 */
	async addEditions(
		project: Project,
		editions: Edition[],
		texts: Record<string, Record<string, string>>,
		replaceExisting = false,
		headless = false
	): Promise<Edition[]> {
		const { timeline } = project.content;
		if (
			project.kind !== 'recitation' ||
			project.content.projectTranslation !== this ||
			timeline.getSubtitleTrack().locked
		)
			return [];
		const isCurrent = projectTask(project, headless);
		const prepared: { edition: Edition; styles?: StylesData }[] = [];
		for (const edition of editions) {
			if (timeline.translations[edition.name]?.locked) continue;
			if (!replaceExisting && this.addedTranslationEditions.some((e) => e.name === edition.name))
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
		const added = await this.addEditions(
			project,
			[edition],
			{ [edition.name]: downloadedTranslations },
			options.replaceExisting,
			true
		);
		return added.length > 0;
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
			if (!(translation instanceof VerseTranslation || translation instanceof SpeechTranslation))
				continue;
			total++;
			if (translation.isStatusComplete() || translation.status === 'ai translated') completed++;
		}
		project.detail.translations[edition.author] = Math.floor(
			total > 0 ? (completed / total) * 100 : 0
		);
	}

	getPredefinedSubtitleTranslation(edition: Edition, type: string): PredefinedSubtitleTranslation {
		const lang = translationCatalog.getTranslationMetadata(edition.language);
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
	 * @param {readonly SpeechPart[]} sourceText Portions du sous-titre.
	 * @returns {SpeechTranslation} Traduction structurée prête à être éditée.
	 */
	createTranslationForText(sourceText: readonly SpeechPart[]): SpeechTranslation {
		return new SpeechTranslation(
			sourceText,
			isCompleteQuranOnlySubtitle(sourceText) ? 'completed by default' : 'to translate'
		);
	}

	/**
	 * Crée les traductions manquantes d'un nouveau sous-titre pour toutes les langues du projet.
	 * @param {readonly SpeechPart[]} sourceText Portions du nouveau sous-titre.
	 * @returns {{ [key: string]: SpeechTranslation }} Traductions indexées par langue.
	 */
	createTranslationsForSubtitleText(sourceText: readonly SpeechPart[]): {
		[key: string]: SpeechTranslation;
	} {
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
		const { timeline } = project.content;
		const existing = this.addedTranslationEditions.find((entry) => entry.language === language);
		if (existing && (!reset || timeline.translations[existing.name]?.locked)) return existing;
		if (timeline.getSubtitleTrack().locked) return null;
		const { history } = getProjectSession(project);
		const valid = projectTask(project);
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
				{ ...quranEdition }
			);
		const clips = getSpeechTrack(project).clips.filter(
			(clip): clip is SpeechClip => clip.type === 'Subtitle'
		);
		const downloaded: Record<string, string> = {};
		for (const part of clips.flatMap((clip) => clip.parts)) {
			if (part.type !== 'quran') continue;
			const reference = part.reference;
			if (downloaded[reference.surah + ':' + reference.verse]) continue;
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
				subtitle.translations[name] = this.createTranslationForText(subtitle.parts);
			if (!existing) this.addedTranslationEditions.push({ ...edition });
			project.content.videoStyle.styles.push(...styles);
			this.updateProjectPercentage(project, edition);
			return this.getEditionFromName(name);
		});
	}

	/**
	 * Charge les traductions des passages insérés après l'ajout d'une langue.
	 * Les textes officiels constituent un cache indépendant des choix de plage et du texte manuel.
	 * @param {Project} project Document propriétaire, y compris une copie destinée à l'export.
	 * @param {Edition[]} editions Langues nécessaires à l'opération.
	 * @param {RequestOptions} options Annulation ou remplacement de la session.
	 * @param {boolean} includeManual Charger aussi les passages dont le remplacement est demandé.
	 * @returns {Promise<void>} Résolution des éditions nécessaires.
	 */
	async prepareSpeechReferences(
		project: Project,
		editions: Edition[],
		options: RequestOptions = {},
		includeManual = false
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
		const history = getProjectSession(project).history;
		let missing = false;
		for (const edition of editions) {
			const source = edition.quranEdition;
			if (!source) continue;
			const references = new Map<string, { surah: number; verse: number }>();
			for (const clip of clips) {
				const translation = clip.translations[edition.name];
				if (!(translation instanceof SpeechTranslation)) continue;
				for (const anchor of clip.parts) {
					if (anchor.type !== 'quran') continue;
					const ref = anchor.reference;
					if (!includeManual && translation.quranPart(anchor.id).selection?.isBruteForce) continue;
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
	 * Résout les passages coraniques et citations d'une traduction pour son affichage final.
	 * @param {Edition} language Langue du projet.
	 * @param {SpeechClip} subtitle Sous-titre source.
	 * @param {SpeechTranslation} translation Traduction structurée.
	 * @param {boolean} wrapQuranReferences Encadre les passages Quran avec des accolades simples.
	 * @param {object} exportOptions Numéros et ornements du fichier de sous-titres.
	 * @returns {string} Texte destiné à la lecture ou à la sortie.
	 */
	resolveStructuredTranslationText(
		language: Edition,
		subtitle: SpeechClip,
		translation: SpeechTranslation,
		wrapQuranReferences = false,
		exportOptions?: { numbers: boolean; brackets: boolean }
	): string {
		let resolved = '';
		for (const part of subtitle.parts) {
			let text = part.type === 'quran' ? '' : translation.textPart(part.id).text;
			if (part.type === 'quran') {
				text = this.resolveSpeechQuranText(language.name, translation, part);
				if (exportOptions?.numbers)
					text = part.reference.surah + ':' + part.reference.verse + '. ' + text;
				if (exportOptions?.brackets) text = '\uFD3F' + text + '\uFD3E';
				else if (wrapQuranReferences) text = '{' + text + '}';
			}
			resolved += speechSeparator(resolved, text) + text;
		}
		return resolved;
	}

	/**
	 * Résout le passage choisi pour cette occurrence, commun à l'éditeur et aux sorties.
	 * @param {string} editionName Identifiant de la langue.
	 * @param {SpeechTranslation} translation Texte comportant l'ancre.
	 * @param {QuranPart} anchor Référence à résoudre.
	 * @returns {string} Extrait officiel ou saisie manuelle.
	 */
	resolveSpeechQuranText(
		editionName: string,
		translation: SpeechTranslation,
		anchor: QuranPart
	): string {
		const reference = anchor.reference;
		const original =
			this.versesTranslations[editionName]?.[reference.surah + ':' + reference.verse] ?? '';
		const settings = translation.getQuranSegment(
			anchor.id,
			Math.max(0, getTranslationTrimUnits(original).length - 1)
		);
		if (settings.isBruteForce) return settings.manualText;
		return sliceTranslationTrimUnits(original, settings.startUnitIndex, settings.endUnitIndex);
	}

	/**
	 * @param {Project} project Document cible.
	 * @param {Edition} edition Édition à recharger.
	 * @returns {Promise<void>} Fin de la réinitialisation.
	 */
	async resetTranslation(project: Project, edition: Edition): Promise<void> {
		const { timeline } = project.content;
		if (timeline.getSubtitleTrack().locked || timeline.translations[edition.name]?.locked) return;
		if (project.content.projectTranslation !== this) return;
		const isCurrent = projectTask(project);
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
		if (isCurrent())
			await this.addEditions(project, [edition], { [edition.name]: translations }, true);
	}

	/**
	 * @param {Project} project Document cible.
	 * @param {Edition} edition Édition à supprimer.
	 * @returns {void}
	 */
	removeTranslation(project: Project, edition: Edition): void {
		const { timeline } = project.content;
		if (
			project.content.projectTranslation !== this ||
			timeline.getSubtitleTrack().locked ||
			timeline.translations[edition.name]?.locked
		)
			return;
		getProjectSession(project).history.track('remove translation', () => {
			delete timeline.translations[edition.name];
			timeline.translationOrder = timeline.translationOrder.filter((id) => id !== edition.name);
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
	 * Réutilise les textes enregistrés (y compris les imports TXT hors ligne) et le cache du fournisseur.
	 * @returns {ProjectTranslation} Brouillon dont seules les traductions validées seront intégrées.
	 */
	prepareClipTranslations(): ProjectTranslation {
		const draft = new ProjectTranslation();
		draft.addedTranslationEditions = [...this.addedTranslationEditions];
		draft.#source = this;
		return draft;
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
				const source = this.#source ?? this;
				const stored = source.versesTranslations[translationEdition.name]?.[surah + ':' + verse];
				const translation =
					stored && stored !== this.TEXT_NO_TRANSLATION_AVAILABLE
						? stored
						: await source.downloadVerseTranslation(translationEdition, surah, verse);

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
