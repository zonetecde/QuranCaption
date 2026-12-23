export enum TrackType {
	Video = 'Video',
	Audio = 'Audio',
	Subtitle = 'Subtitle',
	CustomClip = 'CustomClip',
	Unknown = 'Unknown'
}

export enum AssetType {
	Audio = 'audio',
	Video = 'video',
	Image = 'image',
	Unknown = 'unknown'
}

export enum SourceType {
	Local = 'local',
	YouTube = 'youtube',
	Mp3Quran = 'mp3quran',
	QuranFoundation = 'quranfoundation',
	QuranicUniversalAudio = 'quranic-universal-audio',
	Listen2Quran = 'listen2quran',
	Pexels = 'pexels',
	Pixabay = 'pixabay',
	Pinterest = 'pinterest'
}

export enum ProjectEditorTabs {
	VideoEditor = 'Video editor',
	SubtitlesEditor = 'Subtitles editor',
	Translations = 'Translations',
	Style = 'Style',
	Animations = 'Animations',
	Export = 'Export'
}

/** @param {ProjectEditorTabs | undefined} tab Visible tab. @returns {boolean} Whether the mounted editor shares the style workspace. */
export function isStyleWorkspace(tab: ProjectEditorTabs | undefined): boolean {
	return tab === ProjectEditorTabs.Style || tab === ProjectEditorTabs.Animations;
}
