import type { SpeechTrack } from '../timeline/tracks/SpeechTrack.svelte';
import type { ProjectKind } from './Project';
import { SerializableBase } from '../serialization/SerializableBase';

import type { Timeline } from '../timeline/Timeline.svelte';
import { TrackType } from '../enums';
import { Utilities } from '$lib/core/Utilities';
import { Duration } from '../timeline/Duration';
import { VerseRange, type VideoVerseSelection } from '../quran/VerseRange.svelte';
import { Status } from './Status';
import type { SubtitleClip } from '../timeline/clips/Clip.svelte';
import type { ExportState } from './ProjectEditorState.svelte';
import type { AssetTrack, SubtitleTrack } from '../timeline/tracks';
import { Quran } from '../quran/Quran';
import { formatVideoName } from '$lib/constants/export';

type VideoFileSelection = VideoVerseSelection &
	Pick<ExportState, 'customFileName'> &
	Partial<Pick<ExportState, 'meaningRanges' | 'selectedMeaningRangeIds' | 'meaningAdjustments'>>;

export class ProjectDetail extends SerializableBase {
	static NAME_MAX_LENGTH: number = 150;
	static RECITER_MAX_LENGTH: number = 35;
	static SPEAKER_MAX_LENGTH = 50;
	readonly kind: ProjectKind;
	audioLanguage = $state('ar');

	/** @returns {string} Nom de l'intervenant, partagé avec le classement par personne de la bibliothèque. */
	get speaker(): string {
		return this.reciter;
	}
	/** @param {string} value Nom affiché. @returns {void} */
	set speaker(value: string) {
		this.reciter = value;
	}

	/** @returns {number} Avancement de la transcription sur la piste de sous-titres. */
	get transcriptionProgress(): number {
		return this.percentageCaptioned;
	}
	/** @param {number} value Pourcentage à restaurer. @returns {void} */
	set transcriptionProgress(value: number) {
		this.percentageCaptioned = value;
	}

	id: number;

	name: string;
	reciter: string;
	reciterCalligraphy = $state<number | null>(null);
	starred = $state(false);
	createdAt: Date;
	updatedAt: Date;
	batchId: number | null;
	batchOrder: number | null;

	verseRange: VerseRange;
	duration: Duration;
	percentageCaptioned: number;
	status: Status;

	// L'identité de l'édition distingue les révisions d'un même auteur.
	translations: Record<string, { label: string; percentage: number }>;

	/**
	 * Crée une nouvelle instance de ProjectDetail
	 * @param name Nom du projet
	 * @param reciter Nom du réciteur
	 * @param createdAt Date de création éventuelle
	 * @param updatedAt Date de modification éventuelle
	 * @param batchId Identifiant éventuel du batch parent
	 * @param batchOrder Position éventuelle dans le batch parent
	 * @param {ProjectKind} kind Nature du projet
	 */
	constructor(
		name: string,
		reciter: string,
		createdAt?: Date,
		updatedAt?: Date,
		batchId: number | null = null,
		batchOrder: number | null = null,
		kind: ProjectKind = 'recitation'
	) {
		super();

		this.kind = kind;
		this.id = Utilities.randomId();

		this.name = $state(name);
		this.reciter = $state(reciter || (kind === 'speech' ? 'Unknown speaker' : 'not set'));
		this.createdAt = $state(createdAt || new Date());
		this.updatedAt = $state(updatedAt || new Date());
		this.batchId = $state(batchId);
		this.batchOrder = $state(batchOrder);

		this.percentageCaptioned = $state(0);
		this.status = $state(Status.NOT_SET);
		this.duration = new Duration(0);
		this.verseRange = new VerseRange();
		this.translations = $state({});
	}

	/**
	 * Met à jour la date de dernière modification du projet
	 */
	public updateTimestamp(): void {
		this.updatedAt = new Date();
	}

	/**
	 * Met à jour le pourcentage de sous-titres captionnés par rapport
	 * à la durée totale de la vidéo du projet.
	 * @param {Timeline} timeline Montage propriétaire du résumé.
	 * @returns {void}
	 */
	public updateVideoDetailAttributes(timeline: Timeline): void {
		this.updateVideoDetailAttributesForTracks(
			timeline.getMediaTrack(TrackType.Audio),
			timeline.getSubtitleTrack()
		);
	}

	/**
	 * Met à jour les détails média depuis une piste audio explicite.
	 * @param {AssetTrack} audioTrack Piste du projet traité en arrière-plan.
	 * @returns {void}
	 */
	public updateMediaDetailAttributes(audioTrack: AssetTrack): void {
		this.duration = new Duration(audioTrack.getDuration().ms || 0);
		this.percentageCaptioned = 0;
	}

	/**
	 * Met à jour les détails vidéo depuis les pistes explicites d'un projet.
	 * @param {AssetTrack} audioTrack Piste audio du projet.
	 * @param {SubtitleTrack | SpeechTrack} subtitleTrack Piste de sous-titres du projet.
	 * @returns {void}
	 */
	public updateVideoDetailAttributesForTracks(
		audioTrack: AssetTrack,
		subtitleTrack: SubtitleTrack | SpeechTrack
	): void {
		const totalDuration = audioTrack.getDuration().ms || 0;
		const captionedDuration = subtitleTrack.getDuration().ms || 0;
		let percentage = totalDuration > 0 ? (captionedDuration / totalDuration) * 100 : 0;
		if (percentage >= 97) percentage = 100;
		this.duration = new Duration(totalDuration);
		this.percentageCaptioned = Math.floor(percentage);
		if (this.kind !== 'speech') this.updateVerseRange(subtitleTrack, captionedDuration);
	}

	/** @param {SubtitleTrack | SpeechTrack} subtitleTrack Piste corrigée.
	 * @param {number} [end] Fin du dernier sous-titre.
	 * @returns {void} Actualise les références sans modifier la durée du montage. */
	updateVerseRange(
		subtitleTrack: SubtitleTrack | SpeechTrack,
		end = subtitleTrack.getDuration().ms
	): void {
		this.verseRange = VerseRange.getVerseRangeFromClips(
			subtitleTrack.clips.filter((clip) => clip.type === 'Subtitle') as SubtitleClip[],
			0,
			end
		);
	}

	/**
	 * Retourne la sourate couvrant le plus de versets dans le projet.
	 * @returns {number | null} Numéro de la sourate principale, ou `null` sans verset.
	 */
	getProminentSurah(): number | null {
		if (this.verseRange.parts.length === 0) return null;

		return this.verseRange.parts.reduce((prominentPart, part) => {
			const prominentVerseCount = prominentPart.verseEnd - prominentPart.verseStart + 1;
			const verseCount = part.verseEnd - part.verseStart + 1;
			if (verseCount !== prominentVerseCount) {
				return verseCount > prominentVerseCount ? part : prominentPart;
			}
			return part.surah < prominentPart.surah ? part : prominentPart;
		}).surah;
	}

	matchSearchQuery(searchQuery: string): boolean {
		const normalizedProjectInfo = `${this.name} ${this.reciter} ${this.verseRange.toString()}`;
		return this.normalize(normalizedProjectInfo).includes(this.normalize(searchQuery));
	}

	normalize(str: string) {
		return str.trim().toLowerCase().replaceAll(/\s+/g, ' ').replaceAll('-', '').replaceAll("'", '');
	}

	/**
	 * Génère, en fonction des paramètres d'export actuels, le nom du fichier d'export.
	 * @param {VideoFileSelection} exportState Paramètres d'export à utiliser.
	 * @param {SubtitleClip[]} subtitleClips Sous-titres du projet à utiliser pour calculer la plage.
	 * @param {string} [fileNameFormat] Modèle fixé à la soumission du lot.
	 */
	generateExportFileName(
		exportState: VideoFileSelection,
		subtitleClips: SubtitleClip[],
		fileNameFormat = ''
	): string {
		let name = exportState.customFileName.trim();
		if (!name && this.kind === 'speech' && exportState.exportRangeMode === 'meaning') {
			// En sélection multiple, chaque fichier reprend le titre de sa propre plage.
			const { selectedMeaningRangeIds: ids, videoStartTime, videoEndTime } = exportState;
			const excerpt = exportState.meaningRanges?.find((r) => {
				const range = exportState.meaningAdjustments?.[r.id] ?? r;
				return (
					range.startTime === videoStartTime &&
					range.endTime === videoEndTime &&
					ids?.includes(r.id)
				);
			});
			if (excerpt && 'title' in excerpt) name = excerpt.title.trim();
		}
		const customFileName = name.replace(/(?:\.(?:mp4|mov|webm))+$/i, '');
		if (customFileName) {
			const sanitized = customFileName.replace(/[/\\:*?"<>|]/g, '_');
			return sanitized;
		}

		if (this.kind === 'speech')
			return formatVideoName(fileNameFormat, {
				project_name: this.name,
				speaker: this.speaker === 'Unknown speaker' ? '' : this.speaker.trim()
			});
		const verseRange = VerseRange.forVideo(subtitleClips, exportState);
		const surahNumbers = [...new Set(verseRange.parts.map((part) => part.surah))];
		const values = {
			project_name: this.name,
			reciter: this.reciter,
			verse_range: verseRange.toStringForExportFile(),
			surah: surahNumbers
				.map((surahNumber) => Quran.getSurahsNames()[surahNumber - 1]?.transliteration)
				.filter(Boolean)
				.join(', '),
			surah_number: surahNumbers.join(', ')
		};
		return formatVideoName(fileNameFormat, values);
	}

	static override fromJSON<T extends SerializableBase>(
		this: ThisParameterType<typeof SerializableBase.fromJSON>,
		data: Record<string, unknown>
	): T {
		const detail = super.fromJSON.call(this, data) as T;
		if (detail instanceof ProjectDetail) {
			detail.reciter = detail.reciter || 'not set';
			detail.batchId = detail.batchId ?? null;
			detail.batchOrder = detail.batchOrder ?? null;
		}
		return detail;
	}
}

// Enregistre les classes enfants pour la désérialisation automatique
SerializableBase.registerChildClass(ProjectDetail, 'duration', Duration);
SerializableBase.registerChildClass(ProjectDetail, 'status', Status);
SerializableBase.registerChildClass(ProjectDetail, 'verseRange', VerseRange);
