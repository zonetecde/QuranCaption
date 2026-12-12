import {
	type Clip,
	isClipPendingVerification,
	ClipWithTranslation,
	PredefinedSubtitleClip,
	SilenceClip,
	SubtitleClip,
	canonicalizePredefinedSubtitleType,
	type VisualMergeMode
} from '../Clip.svelte.js';
import { globalState } from '$lib/runes/main.svelte.js';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
import {
	type TimedSubtitle,
	SubtitleVisualMergeService,
	type VisualMergeGroup,
	type VisualMergeSelection
} from './subtitles/SubtitleVisualMergeService.js';
import { Track } from './Track.svelte.js';
import LL from '$lib/i18n/i18n-svelte';
import toast from 'svelte-5-french-toast';
import { get } from 'svelte/store';
import { cancelWbwRealign } from '$lib/services/autoSegmentation/auto-realign.svelte';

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
	 * @param {boolean} makeNextClipStartAtThisClipStartTime Indique si le clip suivant doit reprendre son start.
	 * @returns {void}
	 */
	override removeClip(id: number, makeNextClipStartAtThisClipStartTime: boolean = false): void {
		ProjectHistoryManager.begin('remove subtitle clip');
		try {
			const clipToRemove = this.clips.find((clip) => clip.id === id);
			if (clipToRemove && this.isSegment(clipToRemove) && clipToRemove.visualMergeGroupId) {
				this.unmergeVisualGroup(clipToRemove.visualMergeGroupId, false);
			}

			super.removeClip(id, makeNextClipStartAtThisClipStartTime);
			if (clipToRemove && globalState.currentProject) {
				const editorState = globalState.getSubtitlesEditorState;
				if (editorState.editSubtitle?.id === id) {
					editorState.editSubtitle = null;
					editorState.pendingSplitEditNextId = null;
				} else if (editorState.pendingSplitEditNextId === id) {
					editorState.pendingSplitEditNextId = null;
				}
			}
		} finally {
			ProjectHistoryManager.commit();
		}
	}

	/**
	 * Verifie si une selection peut etre mergee visuellement.
	 * @param {Clip[]} selection Selection courante.
	 * @returns {VisualMergeSelection | null} Les clips tries si la selection est eligible, sinon `null`.
	 */
	getVisualMergeSelection(selection: Clip[]): VisualMergeSelection<T> | null {
		if (!selection.every(this.isSegment)) return null;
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
		ProjectHistoryManager.begin('apply visual merge');
		try {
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
				this.unmergeVisualGroup(groupId, false);
			}

			const groupId = `visual-merge-${Date.now()}-${mergeSelection.clips[0].id}`;
			for (const clip of mergeSelection.clips) {
				clip.setVisualMerge(groupId, mode);
			}

			if (globalState.currentProject) {
				const selectedSubtitleIds = new Set(
					globalState.getStylesState.selectedSubtitles.map((subtitle) => subtitle.id)
				);
				if (mergeSelection.clips.some((clip) => selectedSubtitleIds.has(clip.id))) {
					globalState.getStylesState.selectedSubtitles =
						globalState.getStylesState.normalizeSubtitleSelection(
							globalState.getStylesState.selectedSubtitles
						);
				}
			}

			globalState.updateVideoPreviewUI();
			return true;
		} finally {
			ProjectHistoryManager.commit();
		}
	}

	/**
	 * Applique le mode de fusion aux groupes de sous-titres admissibles sur la piste.
	 * @param {VisualMergeMode} mode Mode de fusion à appliquer.
	 * @param {boolean} crossVerses Autorise la fusion entre versets consécutifs.
	 * @returns {void}
	 */
	applyVisualMergeToAll(mode: VisualMergeMode, crossVerses: boolean): void {
		ProjectHistoryManager.track('merge all subtitles', () => {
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
	 * @param {boolean} updatePreview Indique s'il faut rafraichir la preview ensuite.
	 * @returns {void}
	 */
	unmergeVisualGroup(groupId: string, updatePreview: boolean = true): void {
		ProjectHistoryManager.begin('unmerge visual group');
		try {
			this.clearVisualGroup(groupId);

			if (updatePreview) {
				globalState.updateVideoPreviewUI();
			}
		} finally {
			ProjectHistoryManager.commit();
		}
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

		const leftIndex = mergeGroup.clips.findIndex((clip) => clip.id === leftClip.id);
		if (leftIndex === -1 || mergeGroup.clips[leftIndex + 1]?.id !== rightClip.id) return false;

		const mode = leftClip.visualMergeMode;
		const leftSide = mergeGroup.clips.slice(0, leftIndex + 1);
		const rightSide = mergeGroup.clips.slice(leftIndex + 1);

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

		globalState.updateVideoPreviewUI();
		return true;
	}

	/**
	 * Modifie un sous-titre existant pour le transformer en un sous-titre pré-défini (Silence, Istiadhah, Basmala).
	 * @param {SubtitleClip | PredefinedSubtitleClip | SilenceClip} subtitle Le sous-titre à modifier.
	 * @param {'Silence' | 'Basmala' | "Isti'adha" | 'Amin' | 'Takbir' | 'Tahmeed' | 'Tasleem' | 'Sadaqa'} presetChoice Le type de sous-titre pré-défini à appliquer.
	 * @returns {void}
	 */
	editSubtitleToSpecial(
		subtitle: T | PredefinedSubtitleClip | SilenceClip,
		presetChoice:
			| 'Silence'
			| 'Basmala'
			| "Isti'adha"
			| 'Amin'
			| 'Takbir'
			| 'Tahmeed'
			| 'Tasleem'
			| 'Sadaqa'
	) {
		let newSubtitleClip: SilenceClip | PredefinedSubtitleClip | undefined = undefined;

		if (this.isSegment(subtitle) && subtitle.visualMergeGroupId) {
			this.unmergeVisualGroup(subtitle.visualMergeGroupId, false);
		}

		if (presetChoice === 'Silence') {
			newSubtitleClip = new SilenceClip(subtitle.startTime, subtitle.endTime);
		} else if (presetChoice === 'Basmala') {
			newSubtitleClip = new PredefinedSubtitleClip(subtitle.startTime, subtitle.endTime, 'Basmala');
		} else {
			newSubtitleClip = new PredefinedSubtitleClip(
				subtitle.startTime,
				subtitle.endTime,
				canonicalizePredefinedSubtitleType(presetChoice)
			);
		}

		// Modiife le clip existant ou le remplace par le nouveau clip pré-défini
		if (newSubtitleClip) {
			if (
				newSubtitleClip instanceof ClipWithTranslation &&
				subtitle instanceof ClipWithTranslation
			) {
				newSubtitleClip.associatedImagePath = subtitle.associatedImagePath;
			}

			const clipIndex = this.clips.findIndex((clip) => clip.id === subtitle.id);
			if (clipIndex !== -1) {
				this.clips[clipIndex] = newSubtitleClip;
			}
		}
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
	 * Déplace une borne et recale le voisin dans la même transaction, timings WBW inclus.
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
		const project = globalState.currentProject;
		if (!project || !project.content.timeline.tracks.includes(this) || !this.clips.includes(clip))
			return false;
		if (!Number.isFinite(time) || time < 0) return false;
		const start = edge === 'start';
		const duration = start ? clip.endTime - time : time - clip.startTime;
		if (source === 'drag' ? duration < 100 : duration <= 50) return false;

		const neighbor = start ? this.getClipBefore(clip.id) : this.getClipAfter(clip.id);
		const adjacent = start ? time - 1 : time + 1;
		if (neighbor) {
			const remaining = start ? adjacent - neighbor.startTime : neighbor.endTime - adjacent;
			// Au curseur, le voisin s'allonge normalement, même si sa durée initiale est courte.
			if (source === 'drag' && remaining < 100) return false;
			if (remaining < neighbor.duration && remaining <= 50) return false;
		}
		const moveClip = time !== (start ? clip.startTime : clip.endTime);
		const moveNeighbor = neighbor && adjacent !== (start ? neighbor.endTime : neighbor.startTime);
		if (!moveClip && !moveNeighbor) return false;

		return ProjectHistoryManager.track('move subtitle boundary', () => {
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
			if (source === 'cursor') project.detail.updateVideoDetailAttributes(project.content.timeline);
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
	 * Ajoute un clip de silence à la piste.
	 * @param {number} beforeClipOfId Si spécifié, ajoute le silence avant le clip avec cet ID.
	 * @returns {boolean} `true` si le silence a été ajouté, sinon `false`.
	 */
	addSilence(beforeClipOfId: number = -1): boolean {
		ProjectHistoryManager.begin('add silence');
		try {
			if (beforeClipOfId === -1) {
				const startTime = this.getDuration().ms + 1;
				const endTime =
					globalState.currentProject?.projectEditorState.timeline.cursorPosition || -1;

				if (endTime < startTime) {
					toast.error(get(LL).editor.endTimeMustBeGreater());
					return false;
				}

				this.clips.push(new SilenceClip(startTime, endTime));

				return true;
			} else {
				// Trouve le clip avant lequel ajouter le silence
				for (let i = 0; i < this.clips.length; i++) {
					const element = this.clips[i];

					if (element.id === beforeClipOfId) {
						const previousClip = i > 0 ? this.clips[i - 1] : null;

						if (previousClip) {
							const startTime = previousClip.endTime + 1;
							const endTime = startTime + 500; // Durée de 500ms par défaut

							// Vérifie si le clip actuel fera moins de 100ms
							if (element.endTime - (endTime + 1) < 100) {
								toast.error(get(LL).editor.cannotAddSilenceTooShort());
								return false;
							}

							// Insert le clip silence avant le clip spécifié
							this.clips.splice(i, 0, new SilenceClip(startTime, endTime));

							// Change le startTime du clip spécifié pour éviter les chevauchements
							element.setStartTime(endTime + 1);
							return true;
						} else {
							// Ajoute le silence au début de la piste
							const startTime = 0;
							const endTime = 500; // Durée de 500ms par défaut
							if (element.endTime - (endTime + 1) < 100) {
								toast.error(get(LL).editor.cannotAddSilenceTooShort());
								return false;
							}
							this.clips.unshift(new SilenceClip(startTime, endTime));
							// Change le startTime du clip spécifié pour éviter les chevauchements
							element.setStartTime(endTime + 1);
							return true;
						}
					}
				}
			}

			return false;
		} finally {
			ProjectHistoryManager.commit();
		}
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
	 * @param {boolean} anyType Autorise tout type de clip lorsqu'il vaut `true`.
	 * @returns {T | PredefinedSubtitleClip | Clip | null} Clip visible ou `null`.
	 */
	getCurrentSubtitleToDisplay(anyType: boolean = false): T | PredefinedSubtitleClip | null | Clip {
		const cursorPos = globalState.getTimelineState.cursorPosition;
		const clip = this.getCurrentClip(cursorPos);

		if (clip && (anyType || this.isSegment(clip) || clip instanceof PredefinedSubtitleClip)) {
			return clip;
		}

		return null;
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
	shiftAllClips(offsetMs: number, fromMs: number = 0): boolean {
		ProjectHistoryManager.begin('shift subtitles');
		try {
			if (!Number.isFinite(offsetMs) || !Number.isFinite(fromMs)) {
				toast.error(get(LL).editor.cannotShiftInvalidTiming());
				return false;
			}

			if (this.clips.length === 0) return true;

			const cutoffMs = Math.max(0, fromMs);
			const targets = this.clips.filter((clip) => clip.startTime >= cutoffMs);
			if (targets.length === 0) {
				toast(get(LL).editor.noSubtitlesToShift(), { icon: 'ℹ️' });
				return true;
			}

			// Vérification : est-ce que le décalage rendrait un temps négatif ?
			for (const clip of targets) {
				if (clip.startTime + offsetMs < 0) {
					toast.error(get(LL).editor.cannotShiftBeforeZero());
					return false;
				}
			}

			// Vérification : décalage arrière qui chevaucherait la zone non-décalée.
			// On autorise ce cas si le clip bloquant juste avant la coupure peut être
			// raccourci, ou supprimé s'il s'agit d'un silence.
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
					if (lastNonShiftedClip instanceof SilenceClip) {
						this.clips.splice(this.clips.indexOf(lastNonShiftedClip), 1);
					} else {
						const newBlockingEndTime = firstShiftedStart - 1;
						const newBlockingDuration = newBlockingEndTime - lastNonShiftedClip.startTime;

						if (newBlockingDuration < 100) {
							toast.error(get(LL).editor.cannotShiftBackward());
							return false;
						}

						lastNonShiftedClip.setEndTime(newBlockingEndTime);
					}
				}
			}

			// Applique le décalage. Les clips ciblés bougent tous ensemble, donc
			// les chevauchements internes ne changent pas. clip.startTime/endTime
			// sont des $state, donc réactifs.
			for (const clip of targets) {
				clip.startTime += offsetMs;
				clip.endTime += offsetMs;
				if (this.isSegment(clip) && clip.alignmentMetadata) {
					clip.alignmentMetadata.timeFrom = clip.startTime / 1000;
					clip.alignmentMetadata.timeTo = clip.endTime / 1000;
				}
			}

			return true;
		} finally {
			ProjectHistoryManager.commit();
		}
	}
}
