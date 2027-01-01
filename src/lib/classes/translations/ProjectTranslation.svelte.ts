import { writable } from '$lib/editor/session/taskLocks';
import {
	translationCatalog,
	editionText
} from '$lib/services/translations/translationCatalog.svelte';
import { alignTranslationNotes } from '$lib/services/translations/translationNotes';
import type { EditionNotes } from '$lib/services/translations/footnotes';
import { getSpeechTrack } from '$lib/editor/subtitles/speech';
import { isTimedSubtitle, SpeechClip } from '../timeline/clips/SpeechClip.svelte';
import {
	isCompleteQuranOnlySubtitle,
	type SpeechPart,
	type QuranPart,
	referenceKey,
	speechSeparator
} from '$lib/core/speechParts';

import { Edition } from './Edition';
import type { Project } from '../project/Project';
import {
	canonicalizePredefinedSubtitleType,
	ClipWithTranslation,
	PredefinedSubtitleClip,
	SubtitleClip
} from '../timeline/clips/Clip.svelte';
import { SerializableBase } from '../serialization/SerializableBase';
import {
	getTranslationTrimUnits,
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
import { getProjectSession } from '$lib/editor/session/projectSession';
import type { StylesData } from '../styles/StylesData.svelte';

/**
 * @param {Edition} edition Source de la piste.
 * @param {string | undefined} text Texte de référence, éventuellement absent lors d'un collage.
 * @param {boolean} full Verset entier.
 * @returns {VerseTranslation} Les fragments personnels attendent une sélection explicite.
 */
export function initialVerse(edition: Edition, text: string | undefined, full: boolean) {
	if (text === undefined || (!text && edition.personal)) {
		const manual = new VerseTranslation('', 'to translate');
		manual.isBruteForce = true;

		return manual;
	}
	if (edition.personal && !full) {
		return new VerseTranslation('', 'to review');
	}
	return new VerseTranslation(text, full ? 'completed by default' : 'to review');
}

export class ProjectTranslation extends SerializableBase {
	#source?: ProjectTranslation;
	#chapters = new WeakMap<
		typeof fetchSurah,
		Map<string, Map<number, Awaited<ReturnType<typeof fetchSurah>>[number]>>
	>();

	verseNotes = $state<Record<string, EditionNotes>>({});
	dismissedNotes = $state<Record<string, Record<number, string[]>>>({});

	/** @param {object|undefined} link Lien supprimé volontairement. @returns {void} Mémorise le choix pour cette occurrence seulement. */
	dismissNote(link?: { edition: string; source: number; original: string }) {
		if (!link) return;
		this.dismissedNotes[link.edition] ??= {};
		const bySource = this.dismissedNotes[link.edition];
		bySource[link.source] = [...(bySource[link.source] ?? []), link.original];
	}
	/**
	 * @param {Project} project Projet propriétaire.
	 * @param {ReadonlyMap<object,ReadonlyMap<PropertyKey,unknown>>} changes Écritures de la commande.
	 * @returns {void} Suit le résultat final du découpage, propagation comprise.
	 */
	alignNotes(project: Project, changes: ReadonlyMap<object, ReadonlyMap<PropertyKey, unknown>>) {
		const history = getProjectSession(project).history;
		const notes = history.identity(this.verseNotes);
		const replaced = [...changes.keys()].some((target) => history.identity(target) === notes);
		if (!replaced && !Object.keys(this.verseNotes).length) return;
		const track = project.content.timeline.getRecitationTrack();
		for (const [target, fields] of changes) {
			if (
				replaced ||
				history.identity(target) === history.identity(track.clips) ||
				(target === track && fields.has('clips')) ||
				(target instanceof VerseTranslation &&
					(fields.has('manuallyEdited') ||
						fields.has('status') ||
						(fields.has('text') &&
							((!String(fields.get('text')).trim() && !!target.text.trim()) ||
								String(fields.get('text'))
									.match(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g)
									?.join() !== target.text.match(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g)?.join())))) ||
				(target instanceof SubtitleClip &&
					[
						'startTime',
						'endTime',
						'translations',
						'startWordIndex',
						'endWordIndex',
						'verse',
						'surah'
					].some((k) => fields.has(k)))
			) {
				alignTranslationNotes(project, changes);
				return;
			}
		}
	}

	/**
	 * Actualise les compteurs après modification de la piste et signale les portions de discours à relire.
	 * @param {Project} project Projet concerné.
	 * @param {ReadonlyMap<object,ReadonlyMap<PropertyKey,unknown>>} changes Valeurs avant édition.
	 * @returns {void}
	 */
	reviewSubtitleChanges(
		project: Project,
		changes: ReadonlyMap<object, ReadonlyMap<PropertyKey, unknown>>
	): void {
		if (!this.addedTranslationEditions.length) return;
		const track = project.content.timeline.getSubtitleTrack();
		const { history } = getProjectSession(project);
		const clips = history.identity(track.clips);
		const affected = new Set<Edition>();
		let recount = false;
		for (const [clip, fields] of changes) {
			// La coupe, la fusion et le transfert remplacent des traductions déjà initialisées.
			if (
				history.identity(clip) === clips ||
				(clip === track && fields.has('clips')) ||
				(clip instanceof ClipWithTranslation && fields.has('translations'))
			)
				recount = true;
			const old = fields.get('parts');
			if (!(clip instanceof SpeechClip) || !Array.isArray(old)) continue;
			/** @param {SpeechPart[]} parts Portions ordonnées. @returns {string} Identités et contenu hors mise en forme. */
			const source = (parts: SpeechPart[]) =>
				JSON.stringify(
					parts.flatMap((p) => {
						const value =
							p.type === 'quran' ? referenceKey(p.reference) : p.text.trim().replace(/\s+/gu, ' ');
						return value ? [[p.id, p.type, value]] : [];
					})
				);
			if (source(old) === source(clip.parts)) continue;
			for (const edition of this.addedTranslationEditions) {
				const tr = clip.translations[edition.name];
				if (!tr) continue;
				// Un statut restauré par Annuler reste valable, mais le nombre de segments a pu changer.
				if (!changes.get(tr)?.has('status')) {
					if (!tr.isStatusComplete() && tr.status !== 'ai translated') continue;
					tr.status = 'to review';
				}
				affected.add(edition);
			}
		}
		for (const edition of recount ? this.addedTranslationEditions : affected)
			this.updateProjectPercentage(project, edition);
	}

	private TEXT_NO_TRANSLATION_AVAILABLE = 'No translation found';

	// Liste des traductions ajoutées au projet
	addedTranslationEditions: Edition[];

	// Contient les traductions originales du Coran utilisées dans le projet
	versesTranslations: {
		[key: string]: { [key: string]: string }; // Clé: édition, Valeur: { clé du verset: texte de la traduction }
	};

	constructor() {
		super();
		this.addedTranslationEditions = $state([]);
		this.versesTranslations = $state({});
	}

	/** @param {Project} project Document courant. @returns {string[]} Références distinctes dans l'ordre de lecture. */
	projectRefs(project: Project) {
		const refs = new Set<string>();
		for (const clip of project.content.timeline.getSubtitleTrack().clips) {
			if (clip instanceof SubtitleClip) refs.add(clip.getVerseKey());
			else if (clip instanceof SpeechClip)
				for (const part of clip.parts)
					if (part.type === 'quran') refs.add(part.reference.surah + ':' + part.reference.verse);
		}
		return [...refs];
	}
	getVerseTranslation(edition: Edition, verseKey: string): string {
		return (
			this.versesTranslations[edition.name]?.[verseKey] ||
			(edition.personal ? '' : this.TEXT_NO_TRANSLATION_AVAILABLE)
		);
	}

	/**
	 * Récupère la traduction d'un verset spécifique dans une édition donnée
	 * @param surah Le numéro de la sourate
	 * @param verse Le numéro du verset
	 * @param edition L'édition de traduction à utiliser
	 * @param {typeof fetchSurah} provider Adaptateur de téléchargement.
	 * @param {RequestOptions} options Progression et validité de la demande.
	 * @param {EditionNotes} [notes] Annotations du verset à intégrer dans la même commande.
	 * @returns La traduction ou 'No translation found' si non trouvée
	 */
	async downloadVerseTranslation(
		edition: Edition,
		surah: number,
		verse: number,
		provider = fetchSurah,
		options: RequestOptions = {},
		notes?: EditionNotes
	): Promise<string> {
		checkRequest(options);
		if (edition.personal === 'blank' || edition.personal === 'project')
			return this.versesTranslations[edition.name]?.[surah + ':' + verse] ?? '';
		let cache = this.#chapters.get(provider);
		if (!cache) this.#chapters.set(provider, (cache = new Map()));
		const key = JSON.stringify([
			edition.key,
			edition.name,
			edition.version,
			edition.includeNotes,
			surah
		]);
		let chapter = cache.get(key);
		if (!chapter) {
			const verses = await request(provider, { edition, surah }, options);
			chapter = new Map(verses.map((row) => [row.verse, row]));
			if (chapter.size) cache.set(key, chapter);
		}
		const row = chapter.get(verse);
		if (notes && row?.notes?.length) notes[surah + ':' + verse] = row.notes;
		return row?.text || this.TEXT_NO_TRANSLATION_AVAILABLE;
	}

	/**
	 * Récupère les textes requis par une édition pour un projet explicitement fourni.
	 * @param {Project} project Projet dont les pistes doivent être inspectées.
	 * @param {Edition} edition Édition à télécharger.
	 * @param {typeof fetchSurah} provider Source des versets.
	 * @param {RequestOptions} options Progression et annulation de la tâche.
	 * @param {EditionNotes} [notes] Notes demandées pour le projet.
	 * @returns {Promise<Record<string, string>>} Textes indexés par verset ou type prédéfini.
	 */
	async getAllProjectSubtitlesTranslationsForProject(
		project: Project,
		edition: Edition,
		provider = fetchSurah,
		options: RequestOptions = {},
		notes?: EditionNotes
	): Promise<Record<string, string>> {
		if (provider === fetchSurah && edition.provider) {
			const source = await editionText(edition);
			// Les nouvelles sélections doivent créditer la révision effectivement téléchargée.
			const current = translationCatalog.getEdition(edition.key);
			if (current && current.version === source.version && edition.version !== source.version)
				Object.assign(edition, current, { includeNotes: edition.includeNotes });
			checkRequest(options);
		}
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
				task,
				notes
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
	 * @param {StylesData} [initialStyle] Style déjà préparé pour une nouvelle édition précise.
	 * @returns {Promise<Edition[]>} Éditions effectivement ajoutées.
	 */
	async addEditions(
		project: Project,
		editions: Edition[],
		texts: Record<string, Record<string, string>>,
		replaceExisting = false,
		headless = false,
		signal?: AbortSignal,
		notes?: Record<string, EditionNotes>,
		initialStyle?: StylesData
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
			if (timeline.translations[edition.name]?.locked) return [];
			if (!replaceExisting && this.addedTranslationEditions.some((e) => e.name === edition.name))
				continue;
			if (!isCurrent()) return [];
			prepared.push({
				edition,
				styles:
					initialStyle?.target === edition.name &&
					!project.content.videoStyle.doesTargetStyleExist(edition.name)
						? initialStyle
						: await project.content.videoStyle.prepareStylesForEdition(edition)
			});
		}
		if (
			!isCurrent() ||
			timeline.getSubtitleTrack().locked ||
			signal?.aborted ||
			prepared.some(({ edition }) => timeline.translations[edition.name]?.locked)
		)
			return [];
		return getProjectSession(project).history.track(
			initialStyle ? 'community AI' : 'add translations',
			() => {
				for (const { edition, styles } of prepared) {
					if (styles) project.content.videoStyle.styles.push(styles);
					this.applyEdition(project, edition, texts[edition.name]);
					if (edition.includeNotes)
						this.verseNotes[edition.name] =
							notes?.[edition.name] ?? this.verseNotes[edition.name] ?? {};
					else delete this.verseNotes[edition.name];
				}
				return prepared.map(({ edition }) => edition);
			}
		);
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
		const alreadyAdded = this.addedTranslationEditions.find((item) => item.name === edition.name);
		// Seul un libellé issu du catalogue doit suivre le nouveau titre de l'édition.
		const refreshLabel =
			alreadyAdded &&
			project.detail.translations[edition.name]?.label ===
				(alreadyAdded.title || alreadyAdded.author);
		if (alreadyAdded) {
			Object.assign(alreadyAdded, {
				...edition,
				showInTranslationsEditor: alreadyAdded.showInTranslationsEditor
			});
		} else {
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
				downloadedTranslations[verseKey] ||
				(edition.personal ? '' : this.TEXT_NO_TRANSLATION_AVAILABLE);

			if (!this.versesTranslations[edition.name]) {
				this.versesTranslations[edition.name] = {};
			}

			this.versesTranslations[edition.name][verseKey] = translationText;

			// Ajoute la traduction à l'objet de traduction du clip
			subtitle.translations[edition.name] = initialVerse(
				edition,
				translationText,
				subtitle.isFullVerse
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

		this.updateProjectPercentage(
			project,
			edition,
			refreshLabel ? edition.title || edition.author : undefined
		);
	}

	/**
	 * @param {Project} project Projet contenant les traductions.
	 * @param {Edition} edition Édition à résumer.
	 * @returns {number} Pourcentage des traductions terminées sur la piste courante.
	 */
	projectPercentage(project: Project, edition: Edition): number {
		let total = 0;
		let completed = 0;
		for (const clip of project.content.timeline.getSubtitleTrack().clips) {
			if (!(clip instanceof ClipWithTranslation)) continue;
			const translation = clip.translations[edition.name];
			if (!(translation instanceof VerseTranslation || translation instanceof SpeechTranslation))
				continue;
			total++;
			if (
				(translation.isStatusComplete() || translation.status === 'ai translated') &&
				(!(translation instanceof SpeechTranslation) ||
					(clip instanceof SpeechClip && this.hasSpeechTranslation(edition, clip, translation)))
			)
				completed++;
		}
		return Math.floor(total > 0 ? (completed / total) * 100 : 0);
	}

	/**
	 * @param {Project} project Projet contenant les traductions.
	 * @param {Edition} edition Édition à résumer.
	 * @param {string} [label] Nouveau libellé explicite. Un recomptage conserve celui du projet.
	 * @returns {void} Actualise le libellé et la progression dans la fiche du projet.
	 */
	updateProjectPercentage(project: Project, edition: Edition, label?: string): void {
		const percentage = this.projectPercentage(project, edition);
		const current = project.detail.translations[edition.name];
		label ??= current?.label ?? (edition.title || edition.author);
		if (current?.label === label && current?.percentage === percentage) return;
		project.detail.translations[edition.name] = { label, percentage };
	}

	getPredefinedSubtitleTranslation(edition: Edition, type: string): PredefinedSubtitleTranslation {
		if (edition.personal || edition.source === 'srt-import') {
			const manual = new PredefinedSubtitleTranslation('');
			manual.status = 'to translate';
			return manual;
		}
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
	getLanguageKey(language: string): string {
		return `language-${language
			.normalize('NFKD')
			.replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
			.toLowerCase()
			.replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
			.replace(/^-|-$/g, '')}`;
	}

	/**
	 * Crée une traduction libre initiale pour un texte de sous-titre.
	 * @param {readonly SpeechPart[]} sourceText Portions du sous-titre.
	 * @param {Edition} [edition] Langue et édition des passages coraniques.
	 * @param {SpeechTranslation} [previous] Saisies indépendantes de l'édition remplacée.
	 * @returns {SpeechTranslation} Traduction structurée prête à être éditée.
	 */
	createTranslationForText(
		sourceText: readonly SpeechPart[],
		edition?: Edition,
		previous?: SpeechTranslation
	): SpeechTranslation {
		const result = new SpeechTranslation(
			sourceText,
			isCompleteQuranOnlySubtitle(sourceText) ? 'completed by default' : 'to translate'
		);
		if (
			edition?.quranEdition?.personal === 'blank' ||
			edition?.quranEdition?.personal === 'project'
		) {
			for (const part of sourceText)
				if (
					part.type === 'quran' &&
					!this.versesTranslations[edition.name]?.[
						part.reference.surah + ':' + part.reference.verse
					]
				) {
					result.status = 'to translate';
					result.quranPart(part.id).selection = {
						startUnitIndex: 0,
						endUnitIndex: 0,
						isBruteForce: true,
						manualText: ''
					};
				}
		}
		if (previous instanceof SpeechTranslation)
			for (const [id, part] of Object.entries(previous.parts))
				if (part.type !== 'quran' || part.selection?.isBruteForce) result.parts[id] = part;
		return result;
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
				this.createTranslationForText(sourceText, language)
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
		reset = false,
		staged?: { texts: Record<string, string>; commit: (() => void)[] }
	): Promise<Edition | null> {
		if (project.content.projectTranslation !== this || project.kind !== 'speech') return null;
		const { timeline } = project.content;
		const key = this.getLanguageKey(language);
		if (!/\p{L}/u.test(language) || language in Object.prototype) return null;
		const existing = this.addedTranslationEditions.find((entry) => entry.name === key);
		quranEdition = { ...quranEdition, includeNotes: false };
		if (existing && (!reset || timeline.translations[existing.name]?.locked)) return existing;
		if (timeline.getSubtitleTrack().locked) return null;
		const { history } = getProjectSession(project);
		const valid = projectTask(project);
		if (quranEdition.provider) {
			const source = await editionText(quranEdition);
			const current = translationCatalog.getEdition(quranEdition.key);
			if (current?.version === source.version) quranEdition = { ...current, includeNotes: false };
			checkRequest(options);
			if (!valid()) return null;
		}
		const name = key;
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
		const downloaded: Record<string, string> = staged?.texts ?? {};
		if (reset && quranEdition.personal === 'project')
			Object.assign(downloaded, this.versesTranslations[name]);
		for (const part of clips.flatMap((clip) => clip.parts)) {
			if (part.type !== 'quran') continue;
			const reference = part.reference;
			if (staged || downloaded[reference.surah + ':' + reference.verse]) continue;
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
		if (
			!valid() ||
			timeline.getSubtitleTrack().locked ||
			timeline.translations[name]?.locked ||
			this.addedTranslationEditions.find((e) => e.name === name) !== existing
		)
			return null;
		/** @returns {void} Publication synchrone des ressources préparées. */
		const commit = () => {
			this.versesTranslations[name] = { ...this.versesTranslations[name], ...downloaded };
			for (const subtitle of clips) {
				const previous = subtitle.translations[name];
				subtitle.translations[name] = this.createTranslationForText(
					subtitle.parts,
					edition,
					previous
				);
			}
			if (!existing) this.addedTranslationEditions.push({ ...edition });
			else existing.quranEdition = { ...quranEdition };
			project.content.videoStyle.styles.push(...styles);
			this.updateProjectPercentage(project, edition);
		};
		if (staged) {
			staged.commit.push(commit);
			return edition;
		}
		history.track(reset ? 'reset translation language' : 'add translation language', commit);
		return this.getEditionFromName(name);
	}

	/**
	 * @param {Project} project Montage de discours.
	 * @param {Edition[]} editions Une édition par langue.
	 * @param {Record<string,Record<string,string>>} texts Références personnelles.
	 * @param {AbortSignal} signal Fermeture du catalogue.
	 * @returns {Promise<Edition[]>} Langues ajoutées dans une seule commande.
	 */
	async addLanguages(
		project: Project,
		editions: Edition[],
		texts: Record<string, Record<string, string>>,
		signal: AbortSignal
	) {
		const valid = projectTask(project);
		const commit: (() => void)[] = [];
		const names = new Set<string>();
		for (const e of editions) {
			if (!valid() || signal.aborted || names.has(this.getLanguageKey(e.language))) return [];
			names.add(this.getLanguageKey(e.language));
			const added = await this.addLanguage(
				project,
				e.language,
				e,
				{ signal, isCurrent: valid },
				false,
				{ texts: texts[e.name] ?? {}, commit }
			);
			if (!added) return [];
		}
		if (
			!valid() ||
			signal.aborted ||
			commit.length !== editions.length ||
			this.addedTranslationEditions.some((e) => names.has(e.name)) ||
			project.content.timeline.getSubtitleTrack().locked ||
			editions.some(
				(e) => project.content.timeline.translations[this.getLanguageKey(e.language)]?.locked
			)
		)
			return [];
		getProjectSession(project).history.track('add translation languages', () => {
			for (const apply of commit) apply();
		});
		return editions;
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
			if (!source || source.personal === 'blank' || source.personal === 'project') continue;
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
				const text = await this.downloadVerseTranslation(
					{ ...source, includeNotes: false },
					surah,
					verse,
					fetchSurah,
					options
				);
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
	 * @param {Edition} edition Langue cible.
	 * @param {SpeechClip} clip Discours source.
	 * @param {SpeechTranslation} translation Portions traduites.
	 * @returns {boolean} Chaque portion requise a un texte, officiel ou saisi.
	 */
	hasSpeechTranslation(
		edition: Edition,
		clip: SpeechClip,
		translation: SpeechTranslation
	): boolean {
		let filled = false;
		for (const part of clip.parts) {
			const text =
				part.type === 'quran'
					? this.resolveSpeechQuranText(edition.name, translation, part)
					: translation.textPart(part.id).text;
			if (text.trim()) filled = true;
			else if (part.type !== 'text' || part.text.trim()) return false;
		}
		return filled;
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
		if (!writable(project, edition.name)) return;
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
		// Une actualisation du catalogue ne doit jamais muter l’édition du projet avant validation.
		const selection = { ...edition };
		const notes: EditionNotes = {};
		const translations = await this.getAllProjectSubtitlesTranslationsForProject(
			project,
			selection,
			fetchSurah,
			{ isCurrent },
			notes
		);
		if (isCurrent())
			await this.addEditions(
				project,
				[selection],
				{ [selection.name]: translations },
				true,
				false,
				undefined,
				{ [selection.name]: notes }
			);
	}

	/**
	 * @param {Project} project Document cible.
	 * @param {Edition} edition Édition à supprimer.
	 * @returns {void}
	 */
	removeTranslation(project: Project, edition: Edition): void {
		if (!writable(project, edition.name)) return;
		const { timeline } = project.content;
		if (
			project.content.projectTranslation !== this ||
			timeline.getSubtitleTrack().locked ||
			timeline.translations[edition.name]?.locked
		)
			return;
		getProjectSession(project).history.track('remove translation', () => {
			delete this.verseNotes[edition.name];
			delete this.dismissedNotes[edition.name];
			delete timeline.translations[edition.name];
			project.content.overlayLayerOrder = project.content.overlayLayerOrder.filter(
				(id) => id !== edition.name
			);
			this.addedTranslationEditions = this.addedTranslationEditions.filter(
				(e) => e.name !== edition.name
			);

			// Supprime les traductions de l'édition dans tous les clips traduisibles.
			for (const subtitle of project.content.timeline.getSubtitleTrack().clips) {
				if (!(subtitle instanceof ClipWithTranslation)) continue;
				if (isTimedSubtitle(subtitle)) delete subtitle.visualMerges[edition.name];
				if (subtitle.translations[edition.name]) {
					delete subtitle.translations[edition.name];
				}
			}

			delete this.versesTranslations[edition.name];
			delete project.detail.translations[edition.name];
			if (project.kind === 'speech') {
				const targets = new Set([
					edition.name,
					edition.name + '-quran',
					edition.name + '-citation'
				]);
				project.content.videoStyle.styles = project.content.videoStyle.styles.filter(
					(s) => !targets.has(s.target)
				);
			}
		});
	}

	/**
	 * Adapte la copie aux éditions ajoutées ou retirées depuis la mise en presse-papiers.
	 * @param {ClipWithTranslation} clip Copie détachée avec ses nouvelles identités de portions.
	 * @param {ReadonlySet<string>} shared Éditions encore présentes avec la même clé.
	 * @returns {void} Les traductions communes conservent leurs corrections et leur calage.
	 */
	preparePastedTranslations(clip: ClipWithTranslation, shared: ReadonlySet<string>): void {
		for (const name of Object.keys(clip.translations)) {
			if (shared.has(name)) continue;
			delete clip.translations[name];
			delete clip.verseNumberStyles[name];
		}
		for (const edition of this.addedTranslationEditions) {
			const { name } = edition;
			if (clip.translations[name]) continue;
			if (clip instanceof SpeechClip)
				clip.translations[name] = this.createTranslationForText(clip.parts, edition);
			else if (clip instanceof PredefinedSubtitleClip)
				clip.translations[name] = this.getPredefinedSubtitleTranslation(
					edition,
					clip.predefinedSubtitleType
				);
			else if (clip instanceof SubtitleClip)
				clip.translations[name] = initialVerse(
					edition,
					this.versesTranslations[name]?.[clip.getVerseKey()],
					clip.isFullVerse
				);
		}
	}

	/**
	 * Réutilise les textes enregistrés (y compris les imports JSON hors ligne) et le cache du fournisseur.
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
				if (translationEdition.source === 'srt-import') {
					// Le fichier SRT traduit des plages de temps, sans texte de référence par verset.
					const manual = new VerseTranslation('', 'to translate');
					manual.isBruteForce = true;
					translations[translationEdition.name] = manual;
					continue;
				}
				const source = this.#source ?? this;
				if (translationEdition.includeNotes) this.verseNotes[translationEdition.name] ??= {};
				const stored = source.versesTranslations[translationEdition.name]?.[surah + ':' + verse];
				const translation =
					stored && stored !== this.TEXT_NO_TRANSLATION_AVAILABLE
						? stored
						: await source.downloadVerseTranslation(
								translationEdition,
								surah,
								verse,
								fetchSurah,
								{},
								this.verseNotes[translationEdition.name]
							);

				if (!this.versesTranslations[translationEdition.name]) {
					this.versesTranslations[translationEdition.name] = {};
				}

				// Ajoute la traduction à l'objet translations
				this.versesTranslations[translationEdition.name][surah + ':' + verse] = translation;

				translations[translationEdition.name] = initialVerse(
					translationEdition,
					translation,
					isFullVerse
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
			const notes = this.verseNotes[edition.name];
			if (notes) {
				target.verseNotes[edition.name] ??= {};
				Object.assign(target.verseNotes[edition.name], notes);
			}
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
