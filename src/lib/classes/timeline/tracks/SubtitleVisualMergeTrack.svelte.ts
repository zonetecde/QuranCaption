import { timelineMsToSeconds } from '$lib/core/time';
import { editDocument, projectOf } from '$lib/editor/session/projectSession';
import { retimeSubtitleStyles } from '$lib/editor/timeline/timelineStyles';
import {
	type Clip,
	isClipPendingVerification,
	PredefinedSubtitleClip,
	SubtitleClip,
	type PredefinedSubtitleType,
	type VisualMergeMode
} from '../clips/Clip.svelte.js';
import {
	type TimedSubtitle,
	SubtitleVisualMergeService,
	type VisualMergeGroup,
	type VisualMergeSelection
} from './subtitles/SubtitleVisualMergeService.js';
import { Track } from './Track.svelte.js';
import { cancelWbwRealign } from '$lib/services/segmentation/auto-realign.svelte';

export type {
	VisualMergeGroup,
	VisualMergeSelection
} from './subtitles/SubtitleVisualMergeService.js';

export abstract class SubtitleVisualMergeTrack<T extends TimedSubtitle> extends Track {
	/** @param {Clip} clip Segment candidat. @returns {boolean} Segment synchronisable de cette piste. */
	protected abstract isSegment(clip: Clip): clip is T;

	/**
	 * Indique si la timeline contient au moins un sous-titre avec des timestamps mot a mot.
	 * @returns {boolean} `true` si au moins un `SubtitleClip` porte des mots alignes.
	 */
	hasWordByWordTimestamps(): boolean {
		return this.clips.some(
			(clip) => this.isSegment(clip) && (clip.alignmentMetadata?.words.length ?? 0) > 0
		);
	}

	/**
	 * Supprime un clip de sous-titre et retire d'abord son merge visuel si necessaire.
	 * @param {number} id L'identifiant du clip a supprimer.
	 * @returns {void}
	 */
	override removeClip(id: number): void {
		if (this.locked) return;
		const index = this.clips.findIndex((clip) => clip.id === id);
		if (index < 0) return;
		editDocument(this, 'remove subtitle clip', () => {
			const clip = this.clips[index];
			if (this.isSegment(clip) && clip.visualMergeGroupId)
				this.clearVisualGroup(clip.visualMergeGroupId);
			for (const target of projectOf(this)?.content.videoStyle.styles ?? []) {
				delete target.overrides[id];
				delete target.quickPresets[id];
				delete target.overrideKeyframes[id];
			}
			this.clips.splice(index, 1);
		});
	}

	/**
	 * Verifie si une selection peut etre mergee visuellement.
	 * @param {Clip[]} selection Selection courante.
	 * @returns {VisualMergeSelection | null} Les clips tries si la selection est eligible, sinon `null`.
	 */
	getVisualMergeSelection(selection: Clip[]): VisualMergeSelection<T> | null {
		if (!selection.every(this.isSegment) || selection.some((clip) => !this.clips.includes(clip)))
			return null;
		return SubtitleVisualMergeService.getSelection(this.clips, selection);
	}

	/**
	 * Verifie si une selection consecutive suit une continuite logique de mots Quran.
	 * Les chevauchements sont autorises, mais aucun trou n'est accepte.
	 *
	 * @param {SubtitleClip[]} clips Clips Quran consecutifs tries par timeline.
	 * @returns {boolean} `true` si la chaine arabe est continue.
	 */
	canUseArabicVisualMerge(clips: Clip[]): boolean {
		if (!clips.every(this.isSegment)) return false;
		return (
			!clips.every((clip): clip is T & SubtitleClip => clip instanceof SubtitleClip) ||
			SubtitleVisualMergeService.canUseArabicMerge(clips)
		);
	}

	/**
	 * Retourne le groupe de merge visuel actif pour un clip donne.
	 * @param {number} clipId L'identifiant du clip courant.
	 * @returns {VisualMergeGroup | null} Le groupe valide ou `null`.
	 */
	getVisualMergeGroupForClipId(clipId: number): VisualMergeGroup<T> | null {
		return SubtitleVisualMergeService.getGroupForClipId(this.clips, clipId, this.isSegment);
	}

	/**
	 * Applique un merge visuel a une selection de sous-titres Quran consecutifs.
	 * @param {Clip[]} selection Selection a merger.
	 * @param {VisualMergeMode} mode Mode de merge a appliquer.
	 * @returns {boolean} `true` si le merge a ete applique.
	 */
	applyVisualMerge(selection: Clip[], mode: VisualMergeMode): boolean {
		return editDocument(this, 'apply visual merge', () => {
			const mergeSelection = this.getVisualMergeSelection(selection);
			if (!mergeSelection) return false;
			if (!this.canUseArabicVisualMerge(mergeSelection.clips)) {
				return false;
			}

			const touchedGroupIds = new Set(
				mergeSelection.clips
					.map((clip) => clip.visualMergeGroupId)
					.filter((groupId): groupId is string => !!groupId)
			);

			for (const groupId of touchedGroupIds) {
				this.clearVisualGroup(groupId);
			}

			const groupId = `visual-merge-${Date.now()}-${mergeSelection.clips[0].id}`;
			for (const clip of mergeSelection.clips) {
				clip.setVisualMerge(groupId, mode);
			}

			return true;
		});
	}

	/**
	 * Applique le mode de fusion aux groupes de sous-titres admissibles sur la piste.
	 * @param {VisualMergeMode} mode Mode de fusion à appliquer.
	 * @param {boolean} crossVerses Autorise la fusion entre versets consécutifs.
	 * @returns {void}
	 */
	applyVisualMergeToAll(mode: VisualMergeMode, crossVerses: boolean): void {
		editDocument(this, 'merge all subtitles', () => {
			let group: T[] = [];
			// Le marqueur de fin permet de traiter le dernier groupe dans la même boucle.
			for (const clip of [...this.clips, null]) {
				const previous = group.at(-1);
				if (
					clip &&
					this.isSegment(clip) &&
					(!previous ||
						((crossVerses ||
							!(clip instanceof SubtitleClip && previous instanceof SubtitleClip) ||
							(previous.surah === clip.surah && previous.verse === clip.verse)) &&
							SubtitleVisualMergeService.sharesBoundary(previous, clip) &&
							this.canUseArabicVisualMerge([previous, clip])))
				) {
					group.push(clip);
					continue;
				}

				if (group.length > 1) {
					this.applyVisualMerge(group, mode);
				} else if (previous?.visualMergeGroupId) {
					this.unmergeVisualGroup(previous.visualMergeGroupId);
				}
				group = clip && this.isSegment(clip) ? [clip] : [];
			}
		});
	}

	/**
	 * Retire le merge visuel de tout un groupe.
	 * @param {string} groupId Identifiant du groupe a casser.
	 * @returns {void}
	 */
	unmergeVisualGroup(groupId: string): void {
		return editDocument(this, 'unmerge visual group', () => {
			this.clearVisualGroup(groupId);
		});
	}

	/**
	 * Coupe un groupe de merge visuel entre deux sous-titres adjacents.
	 * @param {SubtitleClip} leftClip Clip à gauche de la coupure.
	 * @param {SubtitleClip} rightClip Clip à droite de la coupure.
	 * @returns {boolean} `true` si le groupe a été coupé.
	 */
	splitVisualMergeBetween(leftClip: Clip, rightClip: Clip): boolean {
		if (!this.isSegment(leftClip) || !this.isSegment(rightClip)) return false;
		if (
			!leftClip.visualMergeGroupId ||
			leftClip.visualMergeGroupId !== rightClip.visualMergeGroupId ||
			leftClip.visualMergeMode !== rightClip.visualMergeMode ||
			!leftClip.visualMergeMode
		) {
			return false;
		}

		const mergeGroup = this.getVisualMergeGroupForClipId(leftClip.id);
		if (!mergeGroup || mergeGroup.groupId !== leftClip.visualMergeGroupId) return false;

		const leftIndex = mergeGroup.clips.indexOf(leftClip);
		if (leftIndex === -1 || mergeGroup.clips[leftIndex + 1] !== rightClip) return false;

		const mode = leftClip.visualMergeMode;
		const leftSide = mergeGroup.clips.slice(0, leftIndex + 1);
		const rightSide = mergeGroup.clips.slice(leftIndex + 1);

		return editDocument(this, 'split visual group', () => {
			for (const clip of mergeGroup.clips) {
				clip.clearVisualMerge();
			}

			for (const side of [leftSide, rightSide]) {
				if (side.length <= 1) continue;
				const groupId = `visual-merge-${Date.now()}-${side[0].id}`;
				for (const clip of side) {
					clip.setVisualMerge(groupId, mode);
				}
			}

			return true;
		});
	}

	/**
	 * Remplace un sous-titre de récitation par une formule prédéfinie.
	 * @param {T | PredefinedSubtitleClip} subtitle Sous-titre à modifier.
	 * @param {Exclude<PredefinedSubtitleType, 'Other'>} presetChoice Formule à appliquer.
	 * @returns {void}
	 */
	editSubtitleToSpecial(
		subtitle: T | PredefinedSubtitleClip,
		presetChoice: Exclude<PredefinedSubtitleType, 'Other'>
	): void {
		const index = this.clips.indexOf(subtitle);
		const project = projectOf(this);
		if (this.locked || index < 0 || project?.kind === 'speech') return;
		editDocument(this, 'change subtitle type', () => {
			if (this.isSegment(subtitle) && subtitle.visualMergeGroupId)
				this.clearVisualGroup(subtitle.visualMergeGroupId);
			const next = new PredefinedSubtitleClip(
				subtitle.startTime,
				subtitle.endTime,
				presetChoice,
				'',
				false,
				null,
				project?.content.projectTranslation
			);
			next.id = subtitle.id;
			next.audioClipId = subtitle.audioClipId;
			this.clips[index] = next;
		});
	}
	/**
	 * Dissocie un groupe dans la transaction de la piste, même hors éditeur.
	 * @param {string} groupId Identifiant du groupe.
	 * @returns {void}
	 */
	clearVisualGroup(groupId: string): void {
		for (const clip of this.clips) {
			if (this.isSegment(clip) && clip.visualMergeGroupId === groupId) {
				clip.clearVisualMerge();
			}
		}
	}

	/**
	 * Déplace une borne et recale le voisin seulement s'ils partagent la frontière, timings WBW inclus.
	 * @param {Clip} clip Segment de cette piste.
	 * @param {'start' | 'end'} edge Borne déplacée.
	 * @param {number} time Position en millisecondes.
	 * @param {'cursor' | 'drag'} source Le glissement réserve 100 ms de chaque côté.
	 * @returns {boolean} Vrai si une borne a changé.
	 */
	resizeBoundary(
		clip: Clip,
		edge: 'start' | 'end',
		time: number,
		source: 'cursor' | 'drag'
	): boolean {
		const project = projectOf(this);
		if (
			this.locked ||
			!project ||
			!project.content.timeline.tracks.includes(this) ||
			!this.clips.includes(clip)
		)
			return false;
		if (!Number.isFinite(time) || time < 0) return false;
		const start = edge === 'start';
		const duration = start ? clip.endTime - time : time - clip.startTime;
		if (source === 'drag' ? duration < 100 : duration <= 50) return false;

		const neighbor = start ? this.getClipBefore(clip.id) : this.getClipAfter(clip.id);
		const previousGap = neighbor
			? start
				? clip.startTime - neighbor.endTime
				: neighbor.startTime - clip.endTime
			: Infinity;
		const shared = previousGap <= 1;
		const gap = shared ? Math.max(0, previousGap) : 0;
		const adjacent = start ? time - gap : time + gap;
		if (neighbor && !shared && (start ? time < neighbor.endTime : time > neighbor.startTime))
			return false;
		if (neighbor && shared) {
			const remaining = start ? adjacent - neighbor.startTime : neighbor.endTime - adjacent;
			// Au curseur, le voisin s'allonge normalement, même si sa durée initiale est courte.
			if (source === 'drag' && remaining < 100) return false;
			if (remaining < neighbor.duration && remaining <= 50) return false;
		}
		const moveClip = time !== (start ? clip.startTime : clip.endTime);
		const moveNeighbor =
			neighbor && shared && adjacent !== (start ? neighbor.endTime : neighbor.startTime);
		if (!moveClip && !moveNeighbor) return false;

		return editDocument(this, 'move subtitle boundary', () => {
			if (project.kind === 'recitation')
				cancelWbwRealign(
					[clip, neighbor].filter((item): item is SubtitleClip => item instanceof SubtitleClip)
				);
			if (moveClip) {
				if (start) clip.setStartTime(time);
				else clip.setEndTime(time);
			}
			if (moveNeighbor) {
				if (start) neighbor.setEndTime(adjacent);
				else neighbor.setStartTime(adjacent);
			}
			if (source === 'cursor') {
				if (moveClip) retimeSubtitleStyles(clip);
				if (moveNeighbor) retimeSubtitleStyles(neighbor);
				project.detail.updateVideoDetailAttributes(project.content.timeline);
			}
			return true;
		});
	}

	/**
	 * Retourne le premier sous-titre marqué strictement après le curseur.
	 * @param {number} cursorPosition Position courante du curseur en millisecondes.
	 * @returns {T | PredefinedSubtitleClip | null} Prochain sous-titre marqué.
	 */
	getNextMarkedClip(cursorPosition: number): T | PredefinedSubtitleClip | null {
		return (
			this.clips
				.filter(
					(clip): clip is T | PredefinedSubtitleClip =>
						(this.isSegment(clip) || clip instanceof PredefinedSubtitleClip) &&
						clip.startTime > cursorPosition &&
						isClipPendingVerification(clip)
				)
				.sort((first, second) => first.startTime - second.startTime)[0] ?? null
		);
	}

	/**
	 * Retourne le premier sous-titre marqué strictement avant le curseur.
	 * @param {number} cursorPosition Position courante du curseur en millisecondes.
	 * @returns {T | PredefinedSubtitleClip | null} Sous-titre marqué précédent.
	 */
	getPreviousMarkedClip(cursorPosition: number): T | PredefinedSubtitleClip | null {
		return (
			this.clips
				.filter(
					(clip): clip is T | PredefinedSubtitleClip =>
						(this.isSegment(clip) || clip instanceof PredefinedSubtitleClip) &&
						clip.startTime < cursorPosition &&
						isClipPendingVerification(clip)
				)
				.sort((first, second) => second.startTime - first.startTime)[0] ?? null
		);
	}

	/**
	 * Résout le début d'un sous-titre à créer au curseur, dans une plage libre.
	 * @param {number} endTime Fin demandée en millisecondes.
	 * @param {number} [requestedStart] Début explicitement marqué en millisecondes.
	 * @returns {number | null} Début légal dans le trou courant.
	 */
	getSubtitleInsertionStart(endTime: number, requestedStart?: number): number | null {
		if (this.locked || !Number.isFinite(endTime)) return null;
		let firstFree = 0;
		for (const clip of this.clips) {
			if (clip.startTime < endTime) firstFree = Math.max(firstFree, clip.endTime);
		}
		const start = requestedStart ?? firstFree + 1;
		return Number.isFinite(start) && start >= firstFree && endTime > start ? start : null;
	}

	/**
	 * Insère un sous-titre déjà préparé dans l'ordre des temps.
	 * @param {Clip} clip Sous-titre dont les bornes ont été validées.
	 * @returns {void}
	 */
	protected insertSubtitleClip(clip: Clip): void {
		const next = this.clips.findIndex((item) => item.startTime > clip.startTime);
		this.clips.splice(next < 0 ? this.clips.length : next, 0, clip);
	}

	/**
	 * Renvoie le clip de sous-titre avant l'index spécifié.
	 * @param {number} i L'index du clip pour lequel on veut trouver le clip de sous-titre précédent.
	 * @param {boolean} allowPredefined Autorise les sous-titres prédéfinis dans la recherche.
	 * @returns {T | null} Clip précédent, ou `null` s'il n'existe pas.
	 */
	getSubtitleBefore(i: number, allowPredefined: boolean = false): T | null {
		if (i <= 0) {
			return null;
		}

		do {
			i--;
		} while (
			i >= 0 &&
			!(
				this.isSegment(this.clips[i]) ||
				(allowPredefined && this.clips[i] instanceof PredefinedSubtitleClip)
			)
		);

		return this.clips[i] as T | null;
	}

	/**
	 * Renvoie le clip de sous-titre après l'index spécifié.
	 * @param {number} i L'index du clip pour lequel on veut trouver le clip de sous-titre suivant.
	 * @param {boolean} allowPredefined Autorise les sous-titres prédéfinis dans la recherche.
	 * @returns {T | null} Clip suivant, ou `null` s'il n'existe pas.
	 */
	getSubtitleAfter(i: number, allowPredefined: boolean = false): T | null {
		if (i < 0 || i >= this.clips.length - 1) {
			return null;
		}

		do {
			i++;
		} while (
			i < this.clips.length &&
			!(
				this.isSegment(this.clips[i]) ||
				(allowPredefined && this.clips[i] instanceof PredefinedSubtitleClip)
			)
		);

		return this.clips[i] as T | null;
	}

	/**
	 * Retourne le sous-titre à afficher à la position courante.
	 * @param {number} cursorPos Position en ms.
	 * @returns {T | PredefinedSubtitleClip | null} Sous-titre visible ou `null` dans un trou.
	 */
	getCurrentSubtitleToDisplay(cursorPos: number): T | PredefinedSubtitleClip | null {
		const clip = this.getCurrentClip(cursorPos);
		return clip && (this.isSegment(clip) || clip instanceof PredefinedSubtitleClip) ? clip : null;
	}

	/**
	 * Décale les sous-titres de la piste d'un certain temps. Si `fromMs` est
	 * fourni, seuls les clips dont `startTime >= fromMs` sont décalés ; les
	 * autres restent à leur position. Si `fromMs` vaut 0 (par défaut), tous
	 * les clips sont décalés (comportement historique).
	 * @param {number} offsetMs Le décalage en millisecondes (positif ou négatif).
	 * @param {number} fromMs Optionnel — point de coupure. Seuls les clips démarrant
	 *               à `fromMs` ou après sont décalés.
	 * @returns {boolean} `true` si le décalage a été appliqué, sinon `false` (ex: temps négatif,
	 *          chevauchement avec la zone non-décalée).
	 */
	shiftAllClips(
		offsetMs: number,
		fromMs: number = 0,
		onIssue?: (
			reason:
				| 'cannotShiftInvalidTiming'
				| 'noSubtitlesToShift'
				| 'cannotShiftBeforeZero'
				| 'cannotShiftBackward'
		) => void
	): boolean {
		return editDocument(this, 'shift subtitles', () => {
			if (!Number.isFinite(offsetMs) || !Number.isFinite(fromMs)) {
				onIssue?.('cannotShiftInvalidTiming');
				return false;
			}

			if (this.clips.length === 0) return true;

			const cutoffMs = Math.max(0, fromMs);
			const targets = this.clips.filter((clip) => clip.startTime >= cutoffMs);
			if (targets.length === 0) {
				onIssue?.('noSubtitlesToShift');
				return true;
			}

			// Vérification : est-ce que le décalage rendrait un temps négatif ?
			for (const clip of targets) {
				if (clip.startTime + offsetMs < 0) {
					onIssue?.('cannotShiftBeforeZero');
					return false;
				}
			}

			// Vérification : décalage arrière qui chevaucherait la zone non-décalée.
			// Le dernier sous-titre avant la coupure peut être raccourci s'il reste assez long.
			if (offsetMs < 0 && targets.length < this.clips.length) {
				let lastNonShiftedClip: Clip | null = null;
				let firstShiftedStart = Number.POSITIVE_INFINITY;

				for (const clip of this.clips) {
					if (clip.startTime >= cutoffMs) {
						firstShiftedStart = Math.min(firstShiftedStart, clip.startTime + offsetMs);
					} else {
						if (!lastNonShiftedClip || clip.endTime > lastNonShiftedClip.endTime) {
							lastNonShiftedClip = clip;
						}
					}
				}

				if (lastNonShiftedClip && firstShiftedStart <= lastNonShiftedClip.endTime) {
					const newBlockingEndTime = firstShiftedStart - 1;
					const newBlockingDuration = newBlockingEndTime - lastNonShiftedClip.startTime;
					if (newBlockingDuration < 100) {
						onIssue?.('cannotShiftBackward');
						return false;
					}
					lastNonShiftedClip.setEndTime(newBlockingEndTime);
					retimeSubtitleStyles(lastNonShiftedClip);
				}
			}

			// Applique le décalage. Les clips ciblés bougent tous ensemble, donc
			// les chevauchements internes ne changent pas. clip.startTime/endTime
			// sont des $state, donc réactifs.
			for (const clip of targets) {
				clip.startTime += offsetMs;
				clip.endTime += offsetMs;
				retimeSubtitleStyles(clip, offsetMs);
				if (this.isSegment(clip) && clip.alignmentMetadata) {
					clip.alignmentMetadata.timeFrom = timelineMsToSeconds(clip.startTime);
					clip.alignmentMetadata.timeTo = timelineMsToSeconds(clip.endTime);
				}
			}

			return true;
		});
	}
}
