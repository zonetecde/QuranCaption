import { expect, it, vi } from 'vitest';
import { Asset } from '$lib/classes/media/Asset.svelte';
import { AssetClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Project } from '$lib/classes/project/Project';
import { ProjectContent } from '$lib/classes/project/ProjectContent.svelte';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import { Timeline } from '$lib/classes/timeline/Timeline.svelte';
import { TrackType } from '$lib/classes/enums';
import { Quran, Verse, Word } from '$lib/classes/quran/Quran';
import { AssetTrack, SubtitleTrack } from '$lib/classes/timeline/tracks';
import { Mp3QuranService } from '$lib/services/quran/Mp3QuranService';
import { runNativeSegmentation } from '$lib/services/segmentation/run-native';

vi.mock('$lib/services/segmentation/audio-normalize.svelte', () => ({
	normalizeAudioForProject: vi.fn(async () => undefined)
}));

it('keeps introductory, internal and trailing gaps when applying reciter timings', async () => {
	const position = { polygon: '', x: '', y: '', page: '' };
	const timing = vi.spyOn(Mp3QuranService, 'getSurahTiming').mockResolvedValue([
		{ ...position, ayah: 1, start_time: 1200, end_time: 2100 },
		{ ...position, ayah: 2, start_time: 2180, end_time: 3000 }
	]);
	vi.spyOn(Quran, 'load').mockResolvedValue(undefined);
	vi.spyOn(Quran, 'getVerse').mockImplementation(
		async (_surah, verse) => new Verse(verse, [new Word('a', 'a', 'a')])
	);

	const asset = new Asset();
	asset.metadata = { nativeTiming: { provider: 'mp3quran', reciterId: 1, surahId: 1 } };
	const source = new AssetClip(500, 6000, asset.id);
	source.sourceStartTime = 250;
	const track = new AssetTrack(TrackType.Audio);
	track.clips.push(source);
	const subtitles = new SubtitleTrack();
	const project = new Project(
		new ProjectDetail('Recitation', 'Reader'),
		new ProjectContent(new Timeline([subtitles, track]), [asset])
	);

	try {
		await expect(runNativeSegmentation(project)).resolves.toMatchObject({
			status: 'completed',
			segmentsApplied: 2
		});
		expect(timing).toHaveBeenCalledWith(1, 1);
		expect(subtitles.clips).toHaveLength(2);
		expect(subtitles.clips.every((clip) => clip instanceof SubtitleClip)).toBe(true);
		expect(
			subtitles.clips.map(({ startTime, endTime, audioClipId }) => [
				startTime,
				endTime,
				audioClipId
			])
		).toEqual([
			[1450, 2350, source.id],
			[2430, 3250, source.id]
		]);
		for (const time of [800, 2400, 4000]) expect(subtitles.getCurrentClip(time)).toBeNull();
	} finally {
		vi.restoreAllMocks();
	}
});
