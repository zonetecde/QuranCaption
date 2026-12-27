import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
import type { TimeRange } from './exportRanges';

/** @param {readonly unknown[]} clips Sous-titres de la piste principale.
 * @param {TimeRange[]} intervals Plages réellement exportées.
 * @returns {string[]} Passages dans l'ordre vidéo, sans chemins ni données de compte. */
export function youtubePassages(clips: readonly unknown[], intervals: TimeRange[]): string[] {
	const verses = new Map<string, string[]>();
	const speech: string[] = [];
	for (const clip of clips) {
		if (!(clip instanceof SubtitleClip || clip instanceof SpeechClip)) continue;
		if (!intervals.some(({ start, end }) => clip.endTime > start && clip.startTime < end)) continue;
		const text = clip.text.trim();
		if (clip instanceof SpeechClip) {
			if (text) speech.push(text);
			continue;
		}
		const ref = clip.surah + ':' + clip.verse;
		if (!verses.has(ref)) verses.set(ref, []);
		if (text) verses.get(ref)!.push(text);
	}
	// Conserver toutes les références même pour une très longue récitation.
	if (verses.size) {
		const lines = Array.from(verses, ([ref, parts]) => [ref, ...parts].join(' '));
		return JSON.stringify(lines).length <= 32000 ? lines : [...verses.keys()];
	}
	if (speech.join(' ').length <= 32000) return speech;
	const step = Math.ceil(speech.length / 60);
	return speech.filter((_, i) => i % step === 0).map((text) => text.slice(0, 500));
}

/** @param {unknown} raw Proposition reçue du service communautaire.
 * @returns {{title:string,description:string}} Champs complets validés ensemble avant insertion. */
export function youtubeDraft(raw: unknown): { title: string; description: string } {
	const data = raw as { title?: unknown; description?: unknown };
	const title = typeof data?.title === 'string' ? data.title.trim() : '';
	const description = typeof data?.description === 'string' ? data.description.trim() : '';
	if (
		!title ||
		title.length > 100 ||
		/[<>\r\n]/.test(title) ||
		!description ||
		description.length > 1500 ||
		/[<>]/.test(description)
	)
		throw new Error(
			'Expected title (1-100, one line) and description (1-1500), without angle brackets.'
		);
	return { title, description };
}
