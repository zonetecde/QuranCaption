import { expect, it } from 'vitest';

import { initializeClassRegistry } from '$lib/classes/serialization/ClassRegistry';
import { SerializableBase } from '$lib/classes/serialization/SerializableBase';
it('restores persisted model names from the cold start registry alone', () => {
	initializeClassRegistry();
	const names = [
		'VerseRange',
		'Duration',
		'Status',
		'Settings',
		'VideoStyle',
		'Category',
		'Style',
		'StylesData',
		'Clip',
		'ClipWithTranslation',
		'PredefinedSubtitleClip',
		'AssetClip',
		'AssetTrack',
		'SubtitleTrack',
		'CustomTextTrack',
		'SpeechTrack',
		'SpeechClip',
		'SubtitleClip',
		'CustomClip',
		'CustomTextClip',
		'CustomImageClip',
		'Asset',
		'Track',
		'Timeline',
		'ProjectContent',
		'Project',
		'ProjectDetail',
		'Batch',
		'VideoPreviewState',
		'ProjectEditorState',
		'SubtitlesEditorState',
		'TimelineState',
		'StylesEditorState',
		'ExportState',
		'ProjectTranslation',
		'Translation',
		'SpeechTranslation',
		'VerseTranslation',
		'PredefinedSubtitleTranslation',
		'TranslationsEditorState',
		'Exportation'
	];
	for (const name of names) {
		const instance = SerializableBase.deserialize({
			__className: name,
			...(name === 'Batch' ? { version: 1 } : {})
		});
		expect(instance, name).toBeInstanceOf(SerializableBase);
		expect((instance as SerializableBase).constructor.name).toBe(name);
	}
	const track = SerializableBase.deserialize({ __className: 'Track', clips: [{}] }) as {
		clips: unknown[];
	};
	expect(track.clips[0]).toBeInstanceOf(SerializableBase);
	const style = SerializableBase.deserialize({
		__className: 'VideoStyle',
		styles: [{ categories: [{ styles: [{}] }] }]
	}) as { styles: { categories: { styles: unknown[] }[] }[] };
	expect(style.styles[0].categories[0].styles[0]).toBeInstanceOf(SerializableBase);
});
