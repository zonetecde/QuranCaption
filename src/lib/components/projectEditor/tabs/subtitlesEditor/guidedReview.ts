import { globalState } from '$lib/runes/globalState.svelte';
import {
	PredefinedSubtitleClip,
	SubtitleClip,
	isClipPendingVerification
} from '$lib/classes/timeline/clips/Clip.svelte';

/** Liste les alertes dans l’ordre du montage.
 * @returns {Array<SubtitleClip|PredefinedSubtitleClip>} Extraits encore en attente.
 */
export function pendingReview() {
	return globalState.getRecitationTrack.clips
		.filter(
			(clip): clip is SubtitleClip | PredefinedSubtitleClip =>
				(clip instanceof SubtitleClip || clip instanceof PredefinedSubtitleClip) &&
				isClipPendingVerification(clip)
		)
		.sort((a, b) => a.startTime - b.startTime);
}

/** Ouvre le sélecteur sur le passage suivant ou libère le brouillon.
 * @param {number|null} [after] Position à dépasser, null pour quitter.
 * @returns {void} Déplace la lecture sans valider le clip.
 */
export function startReview(after: number | null = -1) {
	const editor = globalState.getSubtitlesEditorState;
	const video = globalState.getVideoPreviewState;
	const pending = pendingReview().filter((c) => c.id !== globalState.shared.guidedReviewId);
	const next =
		after === null ? undefined : (pending.find((c) => c.startTime > after) ?? pending[0]);
	editor.pendingSplitEditNextId = null;
	editor.editSubtitle = next ?? null;
	globalState.shared.guidedReviewId = next?.id ?? null;
	if (!next) {
		if (video.isPlaying) video.togglePlayPause();
		return;
	}
	globalState.getTimelineState.cursorPosition = next.startTime;
	globalState.getTimelineState.movePreviewTo = next.startTime;
	video.scrollTimelineToCursor();
}
