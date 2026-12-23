import { derived } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import type subtitles from '$lib/i18n/en/editor/subtitles';
import { globalState } from '$lib/runes/globalState.svelte';
import { AssetClip, SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { Duration } from '$lib/classes/timeline/Duration';
import { getVerseWordCount } from '$lib/core/quran';
import { Quran } from '$lib/classes/quran/Quran';

type Labels = Record<
	Exclude<keyof typeof subtitles.captionDesk, 'createHint' | 'editHint' | 'overwriteMany'>,
	() => string
> & {
	overwriteMany: (args: { count: number }) => string;
	createHint: (args: { key: string }) => string;
	editHint: (args: { key: string }) => string;
};
export const desk = derived(
	LL,
	({ editor }) => (editor as unknown as { captionDesk: Labels }).captionDesk
);

/** @returns {boolean} Présence de repères intégrés sur la piste active. */
export function hasNativeTiming(): boolean {
	return (
		globalState.getAudioTrack?.clips.some((c) => {
			if (!(c instanceof AssetClip)) return false;
			const md = globalState.currentProject?.content.getAssetById(c.assetId)?.metadata;
			return !!(md?.nativeTiming || md?.mp3Quran);
		}) ?? false
	);
}

/**
 * @param {number} ms Position absolue.
 * @param {boolean} [showMs=true] Afficher les centièmes de seconde.
 * @returns {string} Horloge du montage.
 */
export function clock(ms: number, showMs = true): string {
	return new Duration(ms).getFormattedTime(false, showMs);
}

/** Replace la sélection sur la première plage non traitée. @returns {void} */
export function newSubtitle(): void {
	const editor = globalState.getSubtitlesEditorState;
	const last = globalState.getRecitationTrack.clips.at(-1);
	editor.editSubtitle = null;
	globalState.shared.guidedReviewId = null;
	editor.pendingSplitEditNextId = null;
	if (last instanceof SubtitleClip) {
		let { surah, verse } = last;
		let index = last.endWordIndex + 1;
		if (index >= getVerseWordCount(surah, verse)) {
			index = 0;
			if (verse < Quran.getVerseCount(surah)) verse++;
			else if (surah < 114) {
				surah++;
				verse = 1;
			}
		}
		editor.selectedSurah = surah;
		editor.selectedVerse = verse;
		editor.startWordIndex = editor.endWordIndex = index;
	}
	if (last) {
		const time = last.endTime;
		globalState.getTimelineState.cursorPosition = time;
		globalState.getTimelineState.movePreviewTo = time;
		editor.markedSubtitleStart = time;
		globalState.getVideoPreviewState.scrollTimelineToCursor();
	}
	editor.workflowChosen = true;
}
