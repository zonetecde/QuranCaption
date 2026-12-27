// Associations publiées par https://videos.qurancaption.com/v4/catalog.json.
// Les chemins viennent exclusivement de ce catalogue local, jamais du texte d'une réponse.
const tutorials = [
	['00-Quran-Caption-4', 'home getting-started'],
	['01-Set-up-Quran-Caption', 'download-and-installation settings'],
	['02-Projects-workspace', 'projects migration backup settings shortcuts troubleshooting'],
	['03-Your-first-Quran-video', 'getting-started home portrait'],
	['04-Manual-subtitles', 'subtitles'],
	['05-Cloud-segmentation', 'ai-segmentation ai'],
	['06-On-device-segmentation', 'ai-segmentation ai'],
	['07-Subtitle-timing', 'timing shortcuts'],
	['08-Word-timings', 'timing'],
	['09-Split-merge-verses', 'merging tools'],
	['10-Memorization-practice', 'tools'],
	['11-Quran-translations', 'translations'],
	['12-Trim-by-hand', 'trimming merging'],
	['13-Trim-with-AI', 'trimming ai tasks'],
	['14-Create-a-translation', 'custom-translations'],
	['15-Transcribe-a-lecture', 'speech transcription'],
	['16-Edit-speech-subtitles', 'transcription'],
	['17-Quran-quotes-in-speech', 'quotations'],
	['18-Translate-a-lecture', 'speech-translation ai tasks'],
	['19-Import-media', 'media'],
	['20-Multitrack-editing', 'timeline shortcuts'],
	['21-Clip-transitions', 'transitions'],
	['22-Overlays-keyframes', 'inspector'],
	['23-Mix-audio', 'audio'],
	['24-Design-subtitles', 'style composition presets style-reference'],
	['25-Word-by-word-effects', 'word-styles effects style-reference'],
	['26-Presets-screen-effects', 'animations presets effects style-reference'],
	['27-3D-scenes-camera', 'three-d environments camera style-reference'],
	['28-Edit-with-Dotty', 'dotty ai'],
	['29-Export-batch-projects', 'export tasks output monitor batch troubleshooting'],
	['30-Mobile-editing', 'mobile portrait'],
	['31-From-recitation-to-export', 'getting-started home'],
	['32-Link-translated-words', 'link-translated-words'],
	['33-AI-word-linking', 'ai-word-linking'],
	['34-Split-at-pauses', 'waqf-splits'],
	['35-Split-by-meaning', 'meaning-aware-splits'],
	['36-Visual-merge', 'visual-merge'],
	['37-Quran-readings', 'qiraat-timing'],
	['38-Import-SRT-translations', 'srt-translation'],
	['39-Quran-learning-videos', 'learning-layout'],
	['40-Word-style-brush', 'word-style-brush'],
	['41-Custom-CSS', 'custom-subtitle-css'],
	['42-Animation-presets', 'animation-presets'],
	['43-3D-camera-tracking', 'reading-camera'],
	['44-Landscape-parallax', 'video-parallax'],
	['45-Keyframe-easing', 'keyframe-easing'],
	['46-Screen-effects', 'screen-effect-layers'],
	['47-Taraweeh-excerpts', 'taraweeh-recitation'],
	['48-Change-recitation-speed', 'recitation-speed'],
	['49-Annotate-a-lecture', 'speech-annotations'],
	['50-Transparent-subtitles', 'transparent-subtitles'],
	['51-YouTube-chapters', 'youtube-chapters'],
	['52-Madd-Stretch', 'madd-stretch effects']
];

const guides = new Map<string, { url: string; media?: string }>();
const episodes: string[][] = [];
for (const [video, pages] of tutorials) {
	const episode = [video.slice(3).replaceAll('-', ' ')];
	episodes.push(episode);
	for (const page of pages.split(' ')) {
		const url = 'https://qurancaption.com/documentation' + (page === 'home' ? '' : '/' + page);
		const key = 'guide:' + page;
		const target = key + ':' + video.slice(0, 2);
		episode.push(target);
		guides.set(key, { url });
		guides.set(target, {
			url,
			media: 'https://videos.qurancaption.com/v4/' + video
		});
	}
}

export const guideRoutes = [...guides.keys()];
export const handbook = {
	usage:
		'For product guidance, give the steps and include one relevant guide in links. Copy an exact target from these tutorials for an article with inline video. If only the article fits, omit the final :NN. Omit guides for greetings, unrelated topics and edits. Do not invent extra navigation targets or put URLs in the answer.',
	tutorials: episodes
};

/** @param {{target: string}[]} links Liens proposés par Dotty.
 * @returns {{url: string; media?: string} | undefined} Une seule fiche, avec la vidéo si elle correspond.
 */
export function replyGuide(links: { target: string }[]) {
	let page;
	for (const { target } of links) {
		const guide = guides.get(target);
		if (guide?.media) return guide;
		page ??= guide;
	}
	return page;
}
