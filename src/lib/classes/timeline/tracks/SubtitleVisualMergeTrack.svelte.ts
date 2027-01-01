import { timelineMsToSeconds } from '$lib/core/time';
import { editDocument, projectOf } from '$lib/editor/session/projectSession';
import { retimeSubtitleStyles } from '$lib/editor/timeline/timelineStyles';
import {
	type Clip,
	isClipPendingVerification,
	PredefinedSubtitleClip,
	SubtitleClip,
	type PredefinedSubtitleType
} from '../clips/Clip.svelte.js';
import {
	type TimedSubtitle,
	SubtitleVisualMergeService,
	type VisualMergeGroup,
	type VisualMergeSelection
} from './subtitles/SubtitleVisualMergeService.js';
import { Track, getClipIndexById } from './Track.svelte.js';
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

	/** @param {SubtitleClip | SpeechClip | PredefinedSubtitleClip} clip Source alignée.
	 * @param {number} index Position du mot de droite dans la barre temporelle.
	 * @returns {void} Bascule cette seule liaison visuelle dans l’historique de la piste. */
	toggleWordLink(clip: TimedSubtitle | PredefinedSubtitleClip, index: number): void {
		if (
			this.isLocked() ||
			!this.clips.includes(clip) ||
			!Number.isInteger(index) ||
			index < 1 ||
			index >= (clip.alignmentMetadata?.words.length ?? 0)
		)
			return;
		editDocument(this, 'toggle word link', () => {
			const links = clip.wordLinks ?? [];
			const next = links.includes(index) ? links.filter((i) => i !== index) : [...links, index];
			clip.wordLinks = next.length ? next : undefined;
		});
	}

	/**
	 * Supprime un clip de sous-titre et retire d'abord son merge visuel si necessaire.
	 * @param {number} id L'identifiant du clip a supprimer.
	 * @returns {void}
	 */
	override removeClip(id: number): void {
		if (this.isLocked()) return;
		const index = this.clips.findIndex((clip) => clip.id === id);
		if (index < 0) return;
		editDocument(this, 'remove subtitle clip', () => {
			const clip = this.clips[index];
			if (this.isSegment(clip))
				for (const key of Object.values(clip.visualMerges)) this.clearVisualGroup(key);
			this.removeClipStyles(id);
			this.clips.splice(index, 1);
		});
	}

	/** @param {number} id Sous-titre supprimé ou absorbé par une fusion.
	 * @returns {void} Retire ses réglages et ses repères dans la même commande. */
	removeClipStyles(id: number): void {
		for (const target of projectOf(this)?.content.videoStyle.styles ?? []) {
			delete target.overrides[id];
			delete target.quickPresets[id];
			delete target.overrideKeyframes[id];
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

	/** @param {number} clipId Segment actif. @param {string} target Calque.
	 * @returns {VisualMergeGroup<T>|null} Groupe contigu autour du segment. */
	getVisualMergeGroupForClipId(clipId: number, target = 'arabic'): VisualMergeGroup<T> | null {
		const index = getClipIndexById(this, clipId);
		const clip = this.clips[index];
		if (!clip || !this.isSegment(clip)) return null;
		const groupId = clip.visualMerges[target];
		if (!groupId) return null;
		let start = index,
			end = index;
		while (this.linked(start - 1, target)) start--;
		while (this.linked(end, target)) end++;
		if (start === end) return null;
		const clips = this.clips.slice(start, end + 1) as T[];
		const firstClip = clips[0],
			lastClip = clips[clips.length - 1];
		return {
			groupId,
			target,
			clips,
			firstClip,
			lastClip,
			startTime: firstClip.startTime,
			endTime: lastClip.endTime
		};
	}

	/** @param {number} index Position gauche. @param {string} target Calque.
	 * @returns {boolean} Liaison active sans intervalle vide. */
	linked(index: number, target: string): boolean {
		const a = this.clips[index],
			b = this.clips[index + 1];
		return (
			!!a &&
			!!b &&
			this.isSegment(a) &&
			this.isSegment(b) &&
			!!a.visualMerges[target] &&
			a.visualMerges[target] === b.visualMerges[target] &&
			SubtitleVisualMergeService.sharesBoundary(a, b) &&
			this.canUseArabicVisualMerge([a, b])
		);
	}

	/** Réattribue les identifiants séparés par un déplacement, dans la transaction de montage.
	 * @returns {void} Chaque groupe reste contigu sur sa propre piste.
	 */
	normalizeVisualMerges(): void {
		const seen = new Set<string>();
		const through = new Map<string, number>();
		for (const [index, clip] of this.clips.entries()) {
			if (!this.isSegment(clip)) continue;
			for (const [target, key] of Object.entries(clip.visualMerges)) {
				if ((through.get(target) ?? -1) >= index) continue;
				let end = index;
				while (this.linked(end, target)) end++;
				if (end === index) {
					delete clip.visualMerges[target];
					continue;
				}
				through.set(target, end);
				if (seen.has(key)) {
					const group = crypto.randomUUID();
					for (let i = index; i <= end; i++) (this.clips[i] as T).setVisualMerge(group, target);
				} else seen.add(key);
			}
		}
	}

	/** @param {string} target Calque ou ensemble des pistes.
	 * @returns {string[]} Cibles modifiables de la commande atomique. */
	private targets(target: string): string[] {
		const content = projectOf(this)?.content;
		const ids =
			target === '*'
				? [
						'arabic',
						...(content?.projectTranslation.addedTranslationEditions.map((e) => e.name) ?? [])
					]
				: [target];
		return ids.some(
			(id) => this.locked || (id !== 'arabic' && content?.timeline.translations[id]?.locked)
		)
			? []
			: ids;
	}

	/** @param {Clip[]} selection Segments. @param {string} target Calque ou toutes les pistes.
	 * @returns {boolean} Fusion valide, en conservant les jonctions extérieures. */
	applyVisualMerge(selection: Clip[], target: string): boolean {
		const range = this.getVisualMergeSelection(selection);
		if (!range || !this.canUseArabicVisualMerge(range.clips)) return false;
		const targets = this.targets(target).filter(
			(id) => !range.clips.every((clip, i) => !i || this.linked(range.startIndex + i - 1, id))
		);
		if (!targets.length) return false;
		return editDocument(this, 'apply visual merge', () => {
			for (const id of targets) {
				let start = range.startIndex,
					end = range.endIndex;
				while (this.linked(start - 1, id)) start--;
				while (this.linked(end, id)) end++;
				const group = crypto.randomUUID();
				for (const clip of this.clips.slice(start, end + 1) as T[]) clip.setVisualMerge(group, id);
			}
			return true;
		});
	}

	/** @param {string} target Calque. @param {boolean} crossVerses Inclure les versets voisins.
	 * @returns {void} Regroupe en un passage par piste. */
	applyVisualMergeToAll(target: string, crossVerses: boolean): void {
		editDocument(this, 'merge all subtitles', () => {
			for (const id of this.targets(target)) {
				let previous: T | undefined;
				for (const clip of this.clips) {
					if (!this.isSegment(clip)) {
						previous = undefined;
						continue;
					}
					delete clip.visualMerges[id];
					if (
						previous &&
						SubtitleVisualMergeService.sharesBoundary(previous, clip) &&
						(crossVerses ||
							!(previous instanceof SubtitleClip && clip instanceof SubtitleClip) ||
							(previous.surah === clip.surah && previous.verse === clip.verse)) &&
						this.canUseArabicVisualMerge([previous, clip])
					) {
						const group = previous.visualMerges[id] ?? crypto.randomUUID();
						previous.setVisualMerge(group, id);
						clip.setVisualMerge(group, id);
					}
					previous = clip;
				}
			}
		});
	}

	/** @param {string} groupId Groupe à dissocier. @param {string} target Calque.
	 * @returns {void} Dissocie la piste visée. */
	unmergeVisualGroup(groupId: string, target = 'arabic'): void {
		if (this.targets(target).length)
			editDocument(this, 'unmerge visual group', () => {
				for (const clip of this.clips)
					if (this.isSegment(clip) && clip.visualMerges[target] === groupId)
						delete clip.visualMerges[target];
			});
	}

	/** @param {Clip} left Clip gauche. @param {Clip} right Clip droit. @param {string} target Calque.
	 * @returns {boolean} Au moins une jonction a été séparée. */
	splitVisualMergeBetween(left: Clip, right: Clip, target = 'arabic'): boolean {
		const index = getClipIndexById(this, left.id);
		if (this.clips[index] !== left || this.clips[index + 1] !== right) return false;
		const ids = this.targets(target).filter((id) => this.linked(index, id));
		if (!ids.length) return false;
		return editDocument(this, 'split visual group', () => {
			for (const id of ids) {
				const group = this.getVisualMergeGroupForClipId(left.id, id)!;
				const n = group.clips.indexOf(left as T) + 1;
				for (const side of [group.clips.slice(0, n), group.clips.slice(n)]) {
					const key = crypto.randomUUID();
					for (const clip of side) {
						if (side.length === 1) delete clip.visualMerges[id];
						else clip.setVisualMerge(key, id);
					}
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
		if (this.isLocked() || index < 0 || project?.kind === 'speech') return;
		if (
			subtitle instanceof PredefinedSubtitleClip &&
			subtitle.predefinedSubtitleType === presetChoice
		) {
			if (subtitle.needsReview && !subtitle.hasBeenVerified)
				editDocument(this, 'confirm subtitle type', () => {
					subtitle.needsReview = false;
				});
			return;
		}
		editDocument(this, 'change subtitle type', () => {
			if (this.isSegment(subtitle))
				for (const key of Object.values(subtitle.visualMerges)) this.clearVisualGroup(key);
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
			if (this.isSegment(clip)) {
				for (const [id, key] of Object.entries(clip.visualMerges))
					if (key === groupId) delete clip.visualMerges[id];
			}
		}
	}

	/** @param {Clip} clip Segment à raccourcir. @param {'start' | 'end'} edge Borne à détacher.
	 * @returns {number | undefined} Position ouvrant au plus 200 ms de vide, sans couper plus du quart du clip. */
	gapTime(clip: Clip, edge: 'start' | 'end'): number | undefined {
		const start = edge === 'start';
		const neighbor = start ? this.getClipBefore(clip.id) : this.getClipAfter(clip.id);
		if (!neighbor) return;
		const gap = start ? clip.startTime - neighbor.endTime : neighbor.startTime - clip.endTime;
		const trim = Math.min(200 - gap, Math.floor(clip.duration / 4), clip.duration - 100);
		if (gap > 1 || gap + trim <= 1) return;
		return start ? clip.startTime + trim : clip.endTime - trim;
	}

	/**
	 * Déplace une borne et recale le voisin seulement s'ils partagent la frontière, timings WBW inclus.
	 * @param {Clip} clip Segment de cette piste.
	 * @param {'start' | 'end'} edge Borne déplacée.
	 * @param {number} time Position en millisecondes.
	 * @param {'cursor' | 'drag' | 'gap'} source Le mode gap raccourcit uniquement le clip ciblé.
	 * @returns {boolean} Vrai si une borne a changé.
	 */
	resizeBoundary(
		clip: Clip,
		edge: 'start' | 'end',
		time: number,
		source: 'cursor' | 'drag' | 'gap'
	): boolean {
		const project = projectOf(this);
		if (
			this.isLocked() ||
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
		if (source === 'gap' && time !== this.gapTime(clip, edge)) return false;
		const shared = source !== 'gap' && previousGap <= 1;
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
			if (source === 'gap' && neighbor)
				this.splitVisualMergeBetween(start ? neighbor : clip, start ? clip : neighbor, '*');
			if (project.kind === 'recitation')
				cancelWbwRealign(
					[clip, source === 'gap' ? null : neighbor].filter(
						(item): item is SubtitleClip => item instanceof SubtitleClip
					)
				);
			if (moveClip) {
				if (start) clip.setStartTime(time);
				else clip.setEndTime(time);
			}
			if (moveNeighbor) {
				if (start) neighbor.setEndTime(adjacent);
				else neighbor.setStartTime(adjacent);
			}
			if (source !== 'drag') {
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
	 * Résout le début d'un sous-titre à créer au curseur, en priorité au repère manuel.
	 * @param {number} endTime Fin demandée en millisecondes.
	 * @param {number} [requestedStart] Début explicitement marqué en millisecondes.
	 * @returns {number | null} Début valide de la plage.
	 */
	getSubtitleInsertionStart(endTime: number, requestedStart?: number): number | null {
		if (this.isLocked() || !Number.isFinite(endTime)) return null;
		const start = requestedStart ?? this.getDefaultSubtitleStart(endTime);
		return start >= 0 && start < endTime ? start : null;
	}

	/**
	 * Sans repère manuel, seule la fin d'un sous-titre déjà terminé peut servir de début.
	 * @param {number} endTime Position du curseur en millisecondes.
	 * @returns {number} Début proposé en millisecondes.
	 */
	getDefaultSubtitleStart(endTime: number): number {
		return this.clips.findLast((clip) => clip.endTime <= endTime)?.endTime ?? 0;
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
		if (this.isLocked()) return false;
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
