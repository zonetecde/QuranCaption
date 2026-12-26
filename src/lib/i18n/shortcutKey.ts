import { get } from 'svelte/store';
import LL from './i18n-svelte';
import { desktopShortcuts } from '$lib/platform/capabilities';
import { macShortcuts, normalizeKey, shortcutContext } from '$lib/services/shortcuts/shortcutKeys';
import { touchTimeline, transitionLabels } from './touchTimeline';
import type { TranslationFunctions } from './i18n-types';

import type search from './en/common/featureSearch';

/** @param {TranslationFunctions} t Langue active. @returns {FeatureLabels} Libellés de recherche. */
export function featureSearchLabels(t: TranslationFunctions): FeatureLabels {
	return (t.common as unknown as { featureSearch: FeatureLabels }).featureSearch;
}
type FeatureLabels = Record<keyof typeof search.featureSearch, () => string>;

type Text = Exclude<keyof TranslationFunctions['settings']['shortcutUI'], 'help'>;

/** @param {string} id Libellé de l'éditeur de raccourcis. @returns {string} Texte localisé. */
export function shortcutText(id: string): string {
	const labels = get(LL).settings.shortcutUI;
	return labels[id as Text]();
}

/** @param {string} id Groupe du catalogue. @returns {string} Nom localisé. */
export function categoryLabel(id: string): string {
	const t = get(LL);
	switch (id) {
		case 'EDITOR':
			return t.batch.project();
		case 'MONTAGE':
			return t.editor.videoEditor();
		case 'TRANSLATIONS':
			return t.editor.translations();
		case 'EDITING':
			return shortcutText('editing');
		case 'BATCH':
			return t.batch.batch();
		default:
			return (t.settings.shortcutCat as Record<string, () => string>)[id]();
	}
}

/** @param {string} id Commande. @returns {string} Contexte de déclenchement dans la langue active. */
export function contextLabel(id: string): string {
	const t = get(LL);
	const video = t.editor.videoEditor();
	const subtitles = categoryLabel('SUBTITLES_EDITOR');
	const style = t.style.styleEditor();
	const timeline = [video, subtitles, style, t.editor.export()].join(' / ');
	const recitation = subtitles + ' · ' + t.home.recitation();
	const speech = subtitles + ' · ' + t.home.speech();
	if (id === 'SETTINGS' || id === 'FIND_FEATURE') return shortcutText('mainWindow');
	if (id === 'REMOVE_LAST_SUBTITLE') return recitation + ' · ' + style;
	if (id === 'FRAME_BACKWARD' || id === 'FRAME_FORWARD' || id === 'FRAME_BY_FRAME_SCROLL')
		return timeline + ' · ' + shortcutText('paused');
	if (id === 'SKIP_BACK' || id === 'SKIP_FORWARD')
		return (
			[video, style, t.editor.export(), t.editor.fullscreenMode()].join(' / ') +
			' · ' +
			t.editor.playbackControls()
		);
	switch (shortcutContext(id)) {
		case 'project':
			return shortcutText('allTabs');
		case 'previewSelection':
			return categoryLabel('VIDEO_PREVIEW') + ' · ' + shortcutText('previewSelection');
		case 'preview':
			return categoryLabel('VIDEO_PREVIEW') + ' · ' + shortcutText('allTabs');
		case 'navigation':
			return [video, style, t.editor.export()].join(' / ');
		case 'subtitles':
			return id === 'MARK_SUBTITLE_START'
				? subtitles + ' (' + t.home.recitation() + ')'
				: subtitles;
		case 'recitation':
			return recitation;
		case 'quranTimeline':
			return timeline + ' · ' + t.home.recitation();
		case 'wheel':
			return categoryLabel('TIMELINE') + ' · ' + timeline;
		case 'video':
			return video;
		case 'videoSelection':
			return video + ' · ' + shortcutText('selection');
		case 'transition':
			return video + ' · ' + get(transitionLabels).title();
		case 'searchPanel':
			return t.home.searchProject();
		case 'fullscreen':
			return t.editor.fullscreenMode();
		case 'batch':
			return shortcutText('batchReview');
		case 'style':
			return style;
		case 'preset':
			return style + ' · ' + t.style.savePreset();
		case 'bin':
			return video + ' · ' + t.editor.assets();
		case 'track':
			return categoryLabel('TIMELINE') + ' · ' + shortcutText('trackFocus');
		case 'speech':
			return speech;
		case 'speechEdit':
			return speech + ' · ' + t.editor.editingTranscript();
		case 'translationFocus':
			return t.editor.translations();
		case 'speechTranslation':
			return t.editor.translations() + ' · ' + t.home.speech();
		case 'wbw':
			return speech + ' · ' + t.editor.wordByWordEdit();
		case 'selection':
			return categoryLabel('TIMELINE') + ' · ' + shortcutText('selection');
		case 'drag':
			return shortcutText('drag');
		default:
			return timeline;
	}
}

const timelineLabels = {
	CENTER_PLAYHEAD: 'centerPlayhead',
	FOCUS_PREVIOUS_SUBTITLE: 'previousSubtitle',
	FOCUS_NEXT_SUBTITLE: 'nextSubtitle',
	NEXT_SUBTITLE: 'nextSubtitle',
	PREVIOUS_SUBTITLE: 'previousSubtitle',
	DUPLICATE: 'duplicate',
	PREVIOUS_POINT: 'previousPoint',
	NEXT_POINT: 'nextPoint',
	SNAP: 'snap',
	LINK: 'link',
	MARKER: 'marker',
	RENAME_TRACK: 'rename',
	REMOVE_TRACK: 'deleteTrack',
	HIDE_TRACK: 'hide',
	SPLIT_SUBTITLE: 'splitByWords',
	SPLIT_SUBTITLE_AT_CURSOR: 'exactSplit',
	SPLIT_SUBTITLE_EXACT: 'splitKeepText',
	WBW_STAMP: 'stampWord'
} as const;

const editorLabels = {
	CLOSE_SEARCH: 'closeSearch',
	EXIT_FULLSCREEN: 'exitFullscreen',
	SKIP_BACK: 'skipBackwardThreeSeconds',
	SKIP_FORWARD: 'skipForwardThreeSeconds',
	TOGGLE_GRID: 'showAlignmentGrid',
	INSERT_ASSET: 'addToTimeline',
	SPLIT_SELECTION: 'splitAtCursor',
	TRACK_UP: 'moveTrackUp',
	TRACK_DOWN: 'moveTrackDown',
	SAVE_TRANSCRIPT: 'saveTranscriptShortcut',
	TRANSCRIPT_NEW_LINE: 'newLineShortcut',
	REMOVE_TRANSCRIPT: 'removeSubtitleContext',
	TRANSCRIPT_PLAY_PAUSE: 'playPauseShortcut',
	TRANSCRIPT_BACKWARD: 'seekBackwardShortcut',
	TRANSCRIPT_FORWARD: 'seekForwardShortcut',
	TRANSCRIPT_SPEED: 'temporarySpeedShortcut'
} as const;

/** @param {string} id Commande. @returns {string} Intitulé partagé avec les commandes de l'application. */
export function actionLabel(id: string): string {
	const t = get(LL);
	if (id in timelineLabels)
		return get(touchTimeline)[timelineLabels[id as keyof typeof timelineLabels]]();
	if (id in editorLabels)
		return (t.editor as unknown as Record<string, () => string>)[
			editorLabels[id as keyof typeof editorLabels]
		]();
	switch (id) {
		case 'TOGGLE_VERSE_RULER':
			return t.export.versesColumn();
		case 'TOGGLE_WORD_TIMINGS':
			return t.settings.resources.wbw();
		case 'PIN_MERGE_CONTROLS':
			return t.editor.visualMerge();
		case 'FIND_FEATURE':
			return featureSearchLabels(t).title();
		case 'SEARCH':
			return t.home.searchProject();
		case 'SETTINGS':
			return t.settings.settings();
		case 'COPY':
			return t.common.copy();
		case 'CUT':
			return t.common.cut();
		case 'PASTE':
			return t.common.paste();
		case 'DELETE_SELECTION':
			return t.common.delete() + ' · ' + shortcutText('selection');
		case 'ADD_TRANSITION':
			return get(transitionLabels).add();
		case 'SELECT_ALL_SUBTITLES':
			return t.common.selectAll() + ' · ' + t.editor.subtitles();
		case 'SAVE_STYLE_PRESET':
			return t.style.savePreset();
		case 'PREVIOUS_PROJECT':
			return t.batch.reviewPreviousProject();
		case 'NEXT_PROJECT':
			return t.batch.reviewNextProject();
		case 'WBW_NEXT':
			return t.settings.shortcutAction.SELECT_NEXT_WORD();
		case 'WBW_PREVIOUS':
			return t.settings.shortcutAction.SELECT_PREVIOUS_WORD();
		case 'SET_LAST_SUBTITLE_END_TRANSFER':
			return (
				t.settings.shortcutAction.SET_LAST_SUBTITLE_END() +
				' · ' +
				get(touchTimeline).transferWords()
			);
		case 'SET_LAST_SUBTITLE_START_TRANSFER':
			return (
				t.settings.shortcutAction.SET_LAST_SUBTITLE_START() +
				' · ' +
				get(touchTimeline).transferWords()
			);
		case 'PREVIOUS_VERSE':
		case 'NEXT_VERSE':
		case 'UNDO':
		case 'REDO':
		case 'INSERT_BLESSING':
		case 'EXIT_SUBTITLE_EDITING':
		case 'CANCEL_DRAG':
		case 'CLEAR_TRANSITION':
		case 'INCREASE_SPEED':
			return shortcutText(id);
		default:
			return (t.settings.shortcutAction as Record<string, () => string>)[id]();
	}
}

/** @param {string} id Commande. @returns {string} Aide disponible pour cette commande. */
export function actionDescription(id: string): string {
	if (id === 'FIND_FEATURE') return featureSearchLabels(get(LL)).help();
	const settings = get(LL).settings;
	const descriptions = settings.shortcutActionDesc as Record<string, () => string>;
	const help = settings.shortcutUI.help as Record<string, () => string>;
	if (id.startsWith('NUDGE_')) return help.NUDGE();
	switch (id) {
		case 'ADD_SUBTITLE':
			return (
				descriptions.ADD_SUBTITLE() +
				' · ' +
				get(LL).editor.wordByWordEdit() +
				' — ' +
				help.WBW_STAMP()
			);
		case 'EDIT_LAST_SUBTITLE':
			return descriptions.EDIT_LAST_SUBTITLE() + ' · ' + shortcutText('hold');
		case 'SET_LAST_SUBTITLE_START_TRANSFER':
		case 'SET_LAST_SUBTITLE_END_TRANSFER':
			return (
				descriptions[id.replace('_TRANSFER', '')]() + ' · ' + get(touchTimeline).transferWords()
			);
		case 'TRANSCRIPT_BACKWARD':
			return descriptions.MOVE_BACKWARD();
		case 'TRANSCRIPT_FORWARD':
			return descriptions.MOVE_FORWARD();
		case 'TRANSCRIPT_PLAY_PAUSE':
			return descriptions.PLAY_PAUSE();
		case 'TRANSCRIPT_SPEED':
			return help.INCREASE_SPEED();
		case 'WBW_PREVIOUS':
			return descriptions.SELECT_PREVIOUS_WORD();
		case 'WBW_NEXT':
			return descriptions.SELECT_NEXT_WORD();
		default:
			return help[id]?.() || descriptions[id]?.() || '';
	}
}

/** @param {string | undefined} key Touche enregistrée. @returns {string} Combinaison localisée. */
export function formatKey(key: string | undefined): string {
	if (!desktopShortcuts || !key || key === 'disabled') return '';
	const t = get(LL).settings;
	const keys: Record<string, string> = {
		ctrl: macShortcuts ? '⌘' : t.ctrl(),
		physicalctrl: '⌃',
		meta: import.meta.env.TAURI_ENV_PLATFORM === 'windows' ? 'Win' : 'Super',
		alt: macShortcuts ? '⌥' : 'Alt',
		shift: macShortcuts ? '⇧' : shortcutText('shift'),
		arrowleft: '←',
		arrowright: '→',
		arrowup: '↑',
		arrowdown: '↓',
		pageup: '⇞',
		pagedown: '⇟',
		escape: macShortcuts ? '⎋' : t.esc(),
		enter: macShortcuts ? '↩' : t.enter(),
		backspace: macShortcuts ? '⌫' : t.backspace(),
		delete: macShortcuts ? '⌦' : shortcutText('deleteKey'),
		tab: '⇥',
		home: '↖',
		end: '↘',
		space: t.space(),
		wheel: t.scroll(),
		plus: '+'
	};
	const parts = normalizeKey(key).split('+');
	if (macShortcuts && parts.includes('ctrl')) {
		parts.splice(parts.indexOf('ctrl'), 1);
		parts.splice(-1, 0, 'ctrl');
	}
	return parts.map((part) => keys[part] ?? part.toUpperCase()).join(macShortcuts ? '' : '+');
}

/** @param {string | string[]} [keys] Affectations ou geste de menu. @returns {string} Raccourcis visibles. */
export function shortcutLabel(keys?: string | string[]): string {
	if (!desktopShortcuts || !keys) return '';
	return typeof keys === 'string' ? keys : keys.map(formatKey).filter(Boolean).join(' / ');
}

/** @param {string} title Texte du bouton. @param {string[]} [keys] Affectations courantes. @returns {string} Infobulle sans séparateur superflu. */
export function shortcutTitle(title: string, keys?: string[]): string {
	const label = shortcutLabel(keys);
	return label ? title + ' (' + label + ')' : title;
}
