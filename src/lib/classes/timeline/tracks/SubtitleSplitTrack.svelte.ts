import { refreshSegmentationContextFromTrack } from '$lib/services/segmentation/context';
import { WordTiming } from '$lib/core/WordTiming';
import { wordIndexInVerse } from '$lib/core/quran';
import { canSplit, overlaps, splitClip } from '$lib/core/tracks';
import { getProjectSession, projectChanged, projectOf } from '$lib/editor/session/projectSession';
import { retimeSubtitleStyles } from '$lib/editor/timeline/timelineStyles';
import {
	type Clip,
	type ReviewIssueCategory,
	acceptReviewIssue,
	ClipWithTranslation,
	PredefinedSubtitleClip,
	SubtitleClip
} from '../clips/Clip.svelte.js';
import type { Verse } from '../../quran/Quran.js';
import { projectTask, toolTask } from '$lib/services/providers/projectTask';
import type { Project } from '../../project/Project.js';
import { ProjectTranslation } from '../../translations/ProjectTranslation.svelte.js';
import { VerseTranslation } from '../../translations/Translation.svelte.js';
import { SubtitleVisualMergeTrack } from './SubtitleVisualMergeTrack.svelte.js';
import {
	SubtitleContentFactory,
	type SubtitleContentProperties
} from './subtitles/SubtitleContentFactory.js';
import { SubtitleSplitService } from './subtitles/SubtitleSplitService.js';

type SubtitleSplitOptions = {
	forceExactCursor?: boolean;
	duplicateText?: boolean;
};

/** Piste capable d'éditer, créer et découper les sous-titres. */
export abstract class SubtitleSplitTrack extends SubtitleVisualMergeTrack<SubtitleClip> {
	/** @param {Clip} clip Segment candidat. @returns {boolean} Appartenance au modèle de récitation. */
	protected isSegment(clip: Clip): clip is SubtitleClip {
		return clip instanceof SubtitleClip;
	}

	/**
	 * Isole les téléchargements et lie la commande à la révision de départ.
	 * @param {string} label Libellé de la commande.
	 * @param {Project} project Destinataire de la commande, y compris dans un lot.
	 * @param {boolean} gesture Déplacement de mots pendant le glissement en cours.
	 * @param {boolean} background Traitement avec réservation des sous-titres.
	 * @returns {object} Résolveur de texte et validation synchrone.
	 */
	prepareEdit(label: string, project: Project, gesture = false, background = false) {
		const { history } = getProjectSession(project);
		const clips = project.content.timeline.getRecitationTrack().clips;
		const checkpoint = background ? toolTask(project) : projectTask(project, false, gesture);
		/** @returns {boolean} La piste appartient toujours à la session capturée. */
		const isCurrent = () =>
			!this.isLocked() &&
			checkpoint() &&
			this.clips === clips &&
			Object.is(project.content.timeline.getRecitationTrack(), this);
		const source = project.content.projectTranslation;
		const prepared = source.prepareClipTranslations();
		return {
			isCurrent,
			/**
			 * @param {Verse} verse Verset à traduire.
			 * @param {number} first Premier mot inclus.
			 * @param {number} last Dernier mot inclus.
			 * @param {number} surah Sourate source.
			 * @returns {Promise<SubtitleContentProperties>} Texte préparé hors historique.
			 */
			resolveProperties: (verse: Verse, first: number, last: number, surah: number) =>
				this.getSubtitlesProperties(verse, first, last, surah, prepared),
			/**
			 * @param {() => void} commit Mutations préparées.
			 * @param {Set<string>} [appliedVerses] Versets des seuls segments intégralement préparés.
			 * @returns {boolean} Révision toujours valide et commande appliquée.
			 */
			apply: (commit: () => void, appliedVerses?: Set<string>): boolean => {
				if (!isCurrent()) return false;
				history.track(label, () => {
					for (const [edition, verses] of Object.entries(prepared.versesTranslations)) {
						for (const [verse, text] of Object.entries(verses)) {
							if (appliedVerses && !appliedVerses.has(verse)) continue;
							source.versesTranslations[edition] ??= {};
							source.versesTranslations[edition][verse] = text;
							const notes = prepared.verseNotes[edition]?.[verse];
							if (notes) {
								source.verseNotes[edition] ??= {};
								source.verseNotes[edition][verse] = notes;
							}
						}
					}
					commit();
				});
				return true;
			}
		};
	}

	/**
	 * Modifie un sous-titre existant ou transforme un clip spécial en sous-titre Quran.
	 * @param {SubtitleClip | PredefinedSubtitleClip | ClipWithTranslation | null} subtitle Clip à modifier.
	 * @param {Verse} verse Nouveau verset du sous-titre.
	 * @param {number} firstWordIndex Index du premier mot.
	 * @param {number} lastWordIndex Index du dernier mot.
	 * @param {number} surah Numéro de la sourate.
	 * @param {ReviewIssueCategory} [issue] Motif explicitement confirmé en révision guidée.
	 * @returns {Promise<boolean>} Modification appliquée au projet d’origine.
	 */
	async editSubtitle(
		subtitle: SubtitleClip | PredefinedSubtitleClip | ClipWithTranslation | null,
		verse: Verse,
		firstWordIndex: number,
		lastWordIndex: number,
		surah: number,
		issue?: ReviewIssueCategory
	): Promise<boolean> {
		const project = projectOf(this);
		if (!project || !subtitle) return false;
		const index = this.clips.indexOf(subtitle);
		if (index < 0) return false;
		const edit = this.prepareEdit('edit subtitle', project);
		if (!edit.isCurrent()) return false;
		if (
			subtitle instanceof SubtitleClip &&
			subtitle.surah === surah &&
			subtitle.verse === verse.id &&
			subtitle.startWordIndex === firstWordIndex &&
			subtitle.endWordIndex === lastWordIndex
		) {
			if (issue) return edit.apply(() => acceptReviewIssue(subtitle, issue));
			if (!subtitle.needsReview || subtitle.hasBeenVerified) return true;
			return edit.apply(() => {
				subtitle.needsReview = false;
			});
		}
		const next = await SubtitleContentFactory.createClip(
			{
				startTime: subtitle.startTime,
				endTime: subtitle.endTime,
				surah,
				verse,
				firstWordIndex,
				lastWordIndex
			},
			edit.resolveProperties
		);
		if (this.clips[index] !== subtitle) return false;
		return edit.apply(() => {
			// Une édition ordinaire lève le doute sur le texte. En révision, seul le motif choisi est accepté.
			const confidence = !subtitle.hasBeenVerified && subtitle.needsReview;
			const coverage = !subtitle.hasBeenVerified && subtitle.needsCoverageReview;
			const long = !subtitle.hasBeenVerified && subtitle.needsLongReview;
			const timing = subtitle.needsWbwTimestampReview;
			if (subtitle instanceof SubtitleClip) {
				for (const key of Object.values(subtitle.visualMerges)) this.clearVisualGroup(key);
				SubtitleContentFactory.retainWords(next, subtitle);
				// Le texte SRT suit le même créneau même si aucun mot arabe n'est commun.
				for (const { name, source } of project.content.projectTranslation
					.addedTranslationEditions) {
					const cue = subtitle.translations[name];
					if (
						source !== 'srt-import' ||
						next.translations[name]?.status !== 'to translate' ||
						!(cue instanceof VerseTranslation) ||
						!cue.text
					)
						continue;
					const copy = cue.clone() as VerseTranslation;
					copy.clearWbwRanges();
					copy.status = 'to review';
					next.translations[name] = copy;
				}
				const metadata = subtitle.alignmentMetadata;
				if (
					metadata &&
					subtitle.surah === surah &&
					subtitle.verse === verse.id &&
					firstWordIndex >= subtitle.startWordIndex &&
					lastWordIndex <= subtitle.endWordIndex
				) {
					const trimmed = WordTiming.buildAlignmentMetadata(
						metadata,
						verse,
						surah,
						verse.id,
						firstWordIndex,
						lastWordIndex,
						0,
						metadata.timeFrom,
						metadata.timeTo,
						true,
						subtitle
					);
					if (trimmed.words.length === lastWordIndex - firstWordIndex + 1) {
						next.alignmentMetadata = trimmed;
						next.wbwTimestampsManuallyEdited = subtitle.wbwTimestampsManuallyEdited;
					}
				}
				SubtitleContentFactory.applyContent(subtitle, next);
			} else {
				next.id = subtitle.id;
				next.audioClipId = subtitle.audioClipId;
				this.clips[index] = next;
				projectChanged(project, 'clips');
			}
			const result = subtitle instanceof SubtitleClip ? subtitle : next;
			if (next.alignmentMetadata) {
				SubtitleSplitService.markAsManualEdit(result);
				result.alignmentMetadata = next.alignmentMetadata;
				result.wbwTimestampsManuallyEdited = next.wbwTimestampsManuallyEdited;
				refreshSegmentationContextFromTrack(true, project);
			} else {
				result.markAsManualEdit();
				result.madd = next.madd;
			}
			result.needsCoverageReview = coverage;
			result.needsLongReview = long;
			result.needsWbwTimestampReview = timing;
			if (issue) {
				result.needsReview = confidence;
				acceptReviewIssue(result, issue);
			}
			project.detail.updateVerseRange(project.content.timeline.getRecitationTrack());
			if (
				!result.wbwTimestampsManuallyEdited &&
				project.content.segmentationContext?.source &&
				project.content.segmentationContext.includeWbwTimestamps
			)
				result.needsWbwTimestampReview = true;
		});
	}

	/**
	 * Scinde un sous-titre à la position du curseur en conservant ses métadonnées.
	 * @param {number} clipId Identifiant du clip à scinder.
	 * @param {number} splitTime Position de coupe en ms.
	 * @param {SubtitleSplitOptions} options Options qui contrôlent la scission.
	 * @returns {Promise<boolean>} `true` lorsque le sous-titre a été scindé.
	 */
	async splitSubtitle(
		clipId: number,
		splitTime: number,
		options: SubtitleSplitOptions = {}
	): Promise<boolean> {
		const clipIndex = this.clips.findIndex((clip) => clip.id === clipId);
		if (clipIndex === -1) return false;
		const clip = this.clips[clipIndex];
		if (!(clip instanceof SubtitleClip || clip instanceof PredefinedSubtitleClip)) return false;
		const project = projectOf(this);
		if (!project) return false;
		const edit = this.prepareEdit('split subtitle', project);
		if (!edit.isCurrent()) return false;
		if (!Number.isFinite(splitTime)) return false;
		if (splitTime <= clip.startTime || splitTime >= clip.endTime) {
			return false;
		}
		/** @param {() => void} commit Coupe préparée. @returns {boolean} Coupe appliquée. */
		const apply = (commit: () => void): boolean =>
			this.clips[clipIndex] === clip &&
			edit.apply(() => {
				if (clip instanceof SubtitleClip)
					for (const key of Object.values(clip.visualMerges)) this.clearVisualGroup(key);
				commit();
				refreshSegmentationContextFromTrack(true, project);
			});
		const candidate =
			clip instanceof SubtitleClip && !options.forceExactCursor && !options.duplicateText
				? WordTiming.getNearestWordBoundarySplitCandidate(clip, splitTime)
				: null;
		const at = candidate?.splitTimeMs ?? splitTime;
		if (!canSplit(clip, splitTime) || !canSplit(clip, at)) {
			return false;
		}
		if (clip instanceof SubtitleClip && !options.duplicateText) {
			const index =
				candidate?.leftEndWordIndex ?? WordTiming.getExactCursorSplitWordIndex(clip, at);
			if (index !== null && index < clip.endWordIndex) {
				const metadata = clip.alignmentMetadata;
				let gap = null;
				if (candidate && metadata) {
					const { words, timeFrom } = metadata;
					const i = words.findIndex(
						(w) => wordIndexInVerse(w.location, clip.surah, clip.verse) === index
					);
					const next = words[i + 1];
					if (
						i >= 0 &&
						next &&
						wordIndexInVerse(next.location, clip.surah, clip.verse) === index + 1
					)
						gap = WordTiming.splitGap(clip, splitTime, timeFrom, words[i].end, next.start);
				}
				const parts = await SubtitleSplitService.prepareWordBoundary({
					clip,
					splitTimeMs: gap?.startTime ?? at,
					rightStartMs: gap?.endTime,
					leftEndWordIndex: index,
					resolveProperties: edit.resolveProperties
				});
				return (
					!!parts &&
					apply(() => SubtitleSplitService.applyWordBoundary(this.clips, clip, parts, true))
				);
			}
		}
		return apply(() => {
			const originalEndTime = clip.endTime;
			const newClip = SubtitleSplitService.cloneRightClip(clip, splitTime, originalEndTime);
			newClip.audioClipId = clip.audioClipId;
			SubtitleSplitService.inheritTranslations(clip.translations, [newClip, clip]);
			clip.markAsManualEdit();
			newClip.markAsManualEdit();
			splitClip(this.clips, clipIndex, newClip);
			retimeSubtitleStyles(clip, 0, newClip);
		});
	}

	/**
	 * @param {number} startTime Début marqué.
	 * @param {number} endTime Fin proposée.
	 * @returns {Clip[]} Sous-titres recouverts, hors bornes simplement adjacentes.
	 */
	getSubtitleOverlaps(startTime: number, endTime: number): Clip[] {
		const range = { startTime, endTime };
		return this.clips.filter((item) => overlaps(item, range));
	}

	/**
	 * Remplace uniquement la plage du nouveau sous-titre dans la transaction d'ajout.
	 * @param {Clip} clip Sous-titre préparé.
	 * @returns {void}
	 */
	protected insertSubtitleClip(clip: Clip): void {
		const covered = this.getSubtitleOverlaps(clip.startTime, clip.endTime);
		for (const item of covered) {
			if (!(item instanceof SubtitleClip || item instanceof PredefinedSubtitleClip)) continue;
			if (item instanceof SubtitleClip) item.clearVisualMerge();
			const before = item.startTime < clip.startTime;
			const after = item.endTime > clip.endTime;
			if (!before && !after) {
				this.removeClip(item.id);
				continue;
			}
			let right;
			if (before && after) {
				right = SubtitleSplitService.cloneRightClip(item, item.startTime, item.endTime);
				right.audioClipId = item.audioClipId;
				right.linkId = item.linkId;
				right.setStartTime(clip.endTime);
				this.clips.splice(this.clips.indexOf(item) + 1, 0, right);
			}
			if (before) item.setEndTime(clip.startTime);
			else item.setStartTime(clip.endTime);
			retimeSubtitleStyles(item, 0, right);
		}
		const next = this.clips.findIndex((item) => item.startTime > clip.startTime);
		this.clips.splice(next < 0 ? this.clips.length : next, 0, clip);
		if (covered.length) this.normalizeVisualMerges();
		const project = projectOf(this);
		if (project) {
			project.detail.updateVideoDetailAttributes(project.content.timeline);
			if (covered.length) projectChanged(project, 'clips');
		}
	}

	/**
	 * Ajoute un sous-titre construit depuis une plage de verset.
	 * @param {Verse} verse Verset source du texte et des traductions.
	 * @param {number} firstWordIndex Index du premier mot inclus.
	 * @param {number} lastWordIndex Index du dernier mot inclus.
	 * @param {number} surah Numéro de la sourate du verset.
	 * @param {number} endTime Fin choisie au curseur en millisecondes.
	 * @param {number} [requestedStart] Début explicitement marqué en millisecondes.
	 * @param {() => void} [onAdded] Applique les changements associés dans la transaction d’ajout.
	 * @returns {Promise<boolean>} `true` lorsque le sous-titre a été ajouté.
	 */
	async addSubtitle(
		verse: Verse,
		firstWordIndex: number,
		lastWordIndex: number,
		surah: number,
		endTime: number,
		requestedStart?: number,
		onAdded?: () => void
	): Promise<boolean> {
		const project = projectOf(this);
		const startTime = this.getSubtitleInsertionStart(endTime, requestedStart);
		if (!project || startTime === null) return false;
		const edit = this.prepareEdit('add subtitle', project);
		if (!edit.isCurrent()) return false;
		const clip = await SubtitleContentFactory.createClip(
			{ startTime, endTime, surah, verse, firstWordIndex, lastWordIndex },
			edit.resolveProperties
		);
		return edit.apply(() => {
			project.content.timeline.bindNewSubtitles([clip]);
			this.insertSubtitleClip(clip);
			onAdded?.();
		});
	}

	/**
	 * Extrait les propriétés dérivées d'une plage de mots.
	 * @param {Verse} verse Verset à analyser.
	 * @param {number} firstWordIndex Premier mot de la plage.
	 * @param {number} lastWordIndex Dernier mot de la plage.
	 * @param {number} surah Numéro de la sourate.
	 * @param {ProjectTranslation | null} projectTranslation Traductions du projet à interroger.
	 * @returns {Promise<SubtitleContentProperties>} Propriétés calculées du sous-titre.
	 */
	async getSubtitlesProperties(
		verse: Verse,
		firstWordIndex: number,
		lastWordIndex: number,
		surah: number,
		projectTranslation: ProjectTranslation | null = null
	): Promise<SubtitleContentProperties> {
		return SubtitleContentFactory.getProperties(
			verse,
			firstWordIndex,
			lastWordIndex,
			surah,
			projectTranslation
		);
	}
}
