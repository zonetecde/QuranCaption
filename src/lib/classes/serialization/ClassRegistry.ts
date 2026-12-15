import { SpeechClip } from '../timeline/clips/SpeechClip.svelte';
import { SpeechTrack } from '../timeline/tracks/SpeechTrack.svelte';
import { SerializableBase } from './SerializableBase';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { Batch } from '$lib/classes/project/Batch';
import { Category, Style, StylesData, VideoStyle } from '$lib/classes/styles';
import { VerseRange } from '$lib/classes/quran/VerseRange.svelte';
import {
	Clip,
	SubtitleClip,
	PredefinedSubtitleClip,
	AssetClip,
	ClipWithTranslation,
	CustomTextClip,
	CustomImageClip,
	CustomClip
} from '../timeline/clips/Clip.svelte';
import { AssetTrack, CustomTextTrack, SubtitleTrack, Track } from '../timeline/tracks';
import { Timeline } from '../timeline/Timeline.svelte';
import { ProjectContent } from '../project/ProjectContent.svelte';
import { Project } from '../project/Project';
import { ProjectDetail } from '../project/ProjectDetail.svelte';
import {
	ProjectEditorState,
	ExportState,
	StylesEditorState,
	SubtitlesEditorState,
	TimelineState,
	TranslationsEditorState,
	VideoPreviewState
} from '../project/ProjectEditorState.svelte';
import {
	Translation,
	SpeechTranslation,
	VerseTranslation,
	PredefinedSubtitleTranslation
} from '../translations/Translation.svelte';
import { ProjectTranslation } from '../translations/ProjectTranslation.svelte';
import { Duration } from '../timeline/Duration';
import { Status } from '../project/Status';
import Exportation from '../export/Exportation.svelte';
import Settings from '../settings/Settings.svelte';

/**
 * Enregistre automatiquement toutes les classes sérialisables pour permettre
 * la désérialisation automatique basée sur le nom de classe
 */
export function initializeClassRegistry() {
	// Classes de base
	SerializableBase.registerClass('VerseRange', VerseRange);
	SerializableBase.registerClass('Duration', Duration);
	SerializableBase.registerClass('Status', Status);
	SerializableBase.registerClass('Settings', Settings);

	// Classes de style
	SerializableBase.registerClass('VideoStyle', VideoStyle);
	SerializableBase.registerClass('Category', Category);
	SerializableBase.registerClass('Style', Style);
	SerializableBase.registerClass('StylesData', StylesData);

	// Classes de clips
	SerializableBase.registerClass('Clip', Clip);
	SerializableBase.registerClass('ClipWithTranslation', ClipWithTranslation);
	SerializableBase.registerClass('PredefinedSubtitleClip', PredefinedSubtitleClip);
	SerializableBase.registerClass('AssetClip', AssetClip);
	SerializableBase.registerClass('AssetTrack', AssetTrack);
	SerializableBase.registerClass('SubtitleTrack', SubtitleTrack);
	SerializableBase.registerClass('CustomTextTrack', CustomTextTrack);
	SerializableBase.registerClass('SpeechTrack', SpeechTrack);
	SerializableBase.registerClass('SpeechClip', SpeechClip);
	SerializableBase.registerClass('SubtitleClip', SubtitleClip);
	SerializableBase.registerClass('CustomClip', CustomClip);
	SerializableBase.registerClass('CustomTextClip', CustomTextClip);
	SerializableBase.registerClass('CustomImageClip', CustomImageClip);
	SerializableBase.registerClass('Asset', Asset);

	// Classes de projet
	SerializableBase.registerClass('Track', Track);
	SerializableBase.registerClass('Timeline', Timeline);
	SerializableBase.registerClass('ProjectContent', ProjectContent);
	SerializableBase.registerClass('Project', Project);
	SerializableBase.registerClass('ProjectDetail', ProjectDetail);
	SerializableBase.registerClass('Batch', Batch);
	// Classes d'état
	SerializableBase.registerClass('VideoPreviewState', VideoPreviewState);
	SerializableBase.registerClass('ProjectEditorState', ProjectEditorState);
	SerializableBase.registerClass('SubtitlesEditorState', SubtitlesEditorState);
	SerializableBase.registerClass('TimelineState', TimelineState);
	SerializableBase.registerClass('StylesEditorState', StylesEditorState);
	SerializableBase.registerClass('ExportState', ExportState);
	// Classes de traduction
	SerializableBase.registerClass('ProjectTranslation', ProjectTranslation);
	SerializableBase.registerClass('Translation', Translation);
	SerializableBase.registerClass('SpeechTranslation', SpeechTranslation);
	SerializableBase.registerClass('VerseTranslation', VerseTranslation);
	SerializableBase.registerClass('PredefinedSubtitleTranslation', PredefinedSubtitleTranslation);
	SerializableBase.registerClass('TranslationsEditorState', TranslationsEditorState);

	// Classe d'exportation
	SerializableBase.registerClass('Exportation', Exportation);
}
