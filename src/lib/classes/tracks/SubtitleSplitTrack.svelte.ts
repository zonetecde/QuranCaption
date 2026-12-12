import { WordTiming } from '$lib/core/WordTiming';
import { canSplit, splitClip } from '$lib/core/tracks';
import { getProjectSession } from '$lib/editor/projectSession';
import {
	ClipWithTranslation,
	PredefinedSubtitleClip,
	SilenceClip,
	SubtitleClip
} from '../Clip.svelte.js';
import { globalState } from '$lib/runes/main.svelte.js';
import type { Verse } from '../Quran.js';
import toast from 'svelte-5-french-toast';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { scheduleWbwRealign } from '$lib/services/autoSegmentation/auto-realign.svelte';
import type { Project } from '../Project.js';
import { ProjectTranslation } from '../ProjectTranslation.svelte.js';
import { Track } from './Track.svelte.js';
import {
	SubtitleContentFactory,
	type SubtitleContentProperties
} from './subtitles/SubtitleContentFactory.js';
import { SubtitleSplitService } from './subtitles/SubtitleSplitService.js';

type SubtitleSplitOptions = {
	forceExactCursor?: boolean;
};

/** Piste capable d'éditer, créer et découper les sous-titres. */
export abstract class SubtitleSplitTrack extends Track {
	/**
	 * Dissocie un groupe dans la transaction de la piste, même hors éditeur.
	 * @param {string} groupId Identifiant du groupe.
	 * @returns {void}
	 */
	clearVisualGroup(groupId: string): void {
		for (const clip of this.clips) {
			if (clip instanceof SubtitleClip && clip.visualMergeGroupId === groupId) {
				clip.clearVisualMerge();
			}
		}
	}

	/**
	 * Isole les téléchargements et lie la commande à la révision de départ.
	 * @param {string} label Libellé de la commande.
	 * @param {Project} project Destinataire de la commande, y compris dans un lot.
	 * @param {boolean} gesture Déplacement de mots pendant le glissement en cours.
	 * @returns {object} Résolveur de texte et validation synchrone.
	 */
	prepareEdit(label: string, project: Project, gesture = false) {
		const { history } = getProjectSession(project);
		const clips = project.content.timeline.getRecitationTrack().clips;
		const checkpoint = history.checkpoint(gesture);
		const interactive = gesture || project === globalState.currentProject;
		/** @returns {boolean} La piste appartient toujours à la session capturée. */
		const isCurrent = () =>
			checkpoint() &&
			(!interactive || project === globalState.currentProject) &&
			this.clips === clips &&
			Object.is(project.content.timeline.getRecitationTrack(), this);
		const source = project.content.projectTranslation;
		const prepared = new ProjectTranslation();
		prepared.addedTranslationEditions = [...source.addedTranslationEditions];
		prepared.downloadVerseTranslation = source.downloadVerseTranslation.bind(prepared);
		prepared.getTranslations = source.getTranslations.bind(prepared);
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
	 * @param {SubtitleClip | PredefinedSubtitleClip | SilenceClip | ClipWithTranslation | null} subtitle Clip à modifier.
	 * @param {Verse} verse Nouveau verset du sous-titre.
	 * @param {number} firstWordIndex Index du premier mot.
	 * @param {number} lastWordIndex Index du dernier mot.
	 * @param {number} surah Numéro de la sourate.
	 * @returns {Promise<boolean>} Modification appliquée au projet d’origine.
	 */
	async editSubtitle(
		subtitle: SubtitleClip | PredefinedSubtitleClip | SilenceClip | ClipWithTranslation | null,
		verse: Verse,
		firstWordIndex: number,
		lastWordIndex: number,
		surah: number
	): Promise<boolean> {
		const project = globalState.currentProject;
		if (!project || !subtitle) return false;
		const index = this.clips.indexOf(subtitle);
		if (index < 0) return false;
		const edit = this.prepareEdit('edit subtitle', project);
		if (!edit.isCurrent()) return false;
		const next = await SubtitleContentFactory.createClip(
			{
				startTime: subtitle.startTime,
				endTime: subtitle.endTime,
				surah,
				verse,
				firstWordIndex,
				lastWordIndex,
				associatedImageSource: subtitle instanceof ClipWithTranslation ? subtitle : undefined
			},
			edit.resolveProperties
		);
		if (this.clips[index] !== subtitle) return false;
		return edit.apply(() => {
			if (subtitle instanceof SubtitleClip) {
				if (subtitle.visualMergeGroupId) this.clearVisualGroup(subtitle.visualMergeGroupId);
				SubtitleContentFactory.applyContent(subtitle, next);
			} else {
				this.clips[index] = next;
			}
			const result = subtitle instanceof SubtitleClip ? subtitle : next;
			result.markAsManualEdit();
			scheduleWbwRealign([result], { reason: 'text' });
		});
	}

	/**
	 * Scinde un sous-titre à la position du curseur en conservant ses métadonnées.
	 * @param {number} clipId Identifiant du clip à scinder.
	 * @param {SubtitleSplitOptions} options Options qui contrôlent la scission.
	 * @returns {Promise<boolean>} `true` lorsque le sous-titre a été scindé.
	 */
	async splitSubtitle(clipId: number, options: SubtitleSplitOptions = {}): Promise<boolean> {
		const clipIndex = this.clips.findIndex((clip) => clip.id === clipId);
		if (clipIndex === -1) return false;
		const clip = this.clips[clipIndex];
		if (
			!(
				clip instanceof SubtitleClip ||
				clip instanceof PredefinedSubtitleClip ||
				clip instanceof SilenceClip
			)
		) {
			return false;
		}
		const project = globalState.currentProject;
		if (!project) return false;
		const edit = this.prepareEdit('split subtitle', project);
		if (!edit.isCurrent()) return false;
		const splitTime = project.projectEditorState.timeline.cursorPosition;
		if (splitTime <= clip.startTime || splitTime >= clip.endTime) {
			toast.error(get(LL).editor.cursorMustBeInsideSubtitle());
			return false;
		}
		/** @param {() => void} commit Coupe préparée. @returns {boolean} Coupe appliquée. */
		const apply = (commit: () => void): boolean =>
			this.clips[clipIndex] === clip &&
			edit.apply(() => {
				if (clip instanceof SubtitleClip && clip.visualMergeGroupId)
					this.clearVisualGroup(clip.visualMergeGroupId);
				commit();
			});
		const candidate =
			clip instanceof SubtitleClip && !options.forceExactCursor
				? WordTiming.getNearestWordBoundarySplitCandidate(clip, splitTime)
				: null;
		const at = candidate?.splitTimeMs ?? splitTime;
		if (!canSplit(clip, splitTime) || !canSplit(clip, at)) {
			toast.error(get(LL).editor.clipsTooShort());
			return false;
		}
		if (clip instanceof SubtitleClip) {
			const index =
				candidate?.leftEndWordIndex ?? WordTiming.getExactCursorSplitWordIndex(clip, at);
			if (index !== null && index < clip.endWordIndex) {
				const parts = await SubtitleSplitService.prepareWordBoundary({
					clip,
					splitTimeMs: at,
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
			if (clip instanceof ClipWithTranslation && newClip instanceof ClipWithTranslation) {
				SubtitleSplitService.inheritTranslations(clip.translations, [newClip, clip]);
			}
			if (clip instanceof SubtitleClip || clip instanceof PredefinedSubtitleClip) {
				clip.markAsManualEdit();
			}
			if (newClip instanceof SubtitleClip || newClip instanceof PredefinedSubtitleClip) {
				newClip.markAsManualEdit();
			}
			splitClip(this.clips, clipIndex, newClip);
		});
	}

	/**
	 * Ajoute à la fin de la piste un sous-titre construit depuis une plage de verset.
	 * @param {Verse} verse Verset source du texte et des traductions.
	 * @param {number} firstWordIndex Index du premier mot inclus.
	 * @param {number} lastWordIndex Index du dernier mot inclus.
	 * @param {number} surah Numéro de la sourate du verset.
	 * @returns {Promise<boolean>} `true` lorsque le sous-titre a été ajouté.
	 */
	async addSubtitle(
		verse: Verse,
		firstWordIndex: number,
		lastWordIndex: number,
		surah: number
	): Promise<boolean> {
		const project = globalState.currentProject;
		if (!project) return false;
		const edit = this.prepareEdit('add subtitle', project);
		if (!edit.isCurrent()) return false;
		const startTime = this.getDuration().ms + 1;
		const endTime = project.projectEditorState.timeline.cursorPosition;
		if (endTime < startTime) {
			toast.error(get(LL).editor.endTimeMustBeGreater());
			return false;
		}
		const clip = await SubtitleContentFactory.createClip(
			{ startTime, endTime, surah, verse, firstWordIndex, lastWordIndex },
			edit.resolveProperties
		);
		return edit.apply(() => this.clips.push(clip));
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
