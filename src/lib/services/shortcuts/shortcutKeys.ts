import { desktopShortcuts } from '$lib/platform/capabilities';
import type { ShortcutActionsMap } from '$lib/services/shortcuts/shortcutTypes';

export const macShortcuts = import.meta.env.TAURI_ENV_PLATFORM === 'macos';

// Le premier champ désigne le contexte. Les suivants sont les affectations par défaut.
const catalog = {
	EDITOR: {
		UNDO: ['project', 'ctrl+z'],
		REDO: ['project', 'ctrl+shift+z', 'ctrl+y'],
		SEARCH: ['project', 'ctrl+f'],
		CLOSE_SEARCH: ['searchPanel', 'escape'],
		NEXT_SUBTITLE: ['navigation', 'arrowup'],
		PREVIOUS_SUBTITLE: ['navigation', 'arrowdown'],
		SETTINGS: ['project']
	},
	VIDEO_PREVIEW: {
		TOGGLE_LAYERS: ['preview', 'shift+l'],
		LAYER_FRONT: ['preview'],
		LAYER_FORWARD: ['preview'],
		LAYER_BACKWARD: ['preview'],
		LAYER_BACK: ['preview'],
		LAYER_LOCK: ['preview'],
		LAYER_HIDE: ['preview'],
		LAYER_REVEAL: ['preview'],
		MOVE_FORWARD: ['preview', 'arrowright'],
		MOVE_BACKWARD: ['preview', 'arrowleft'],
		PLAY_PAUSE: ['preview', 'space'],
		INCREASE_SPEED: ['preview', 'pageup', 'pagedown'],
		TOGGLE_FULLSCREEN: ['preview', 'f11'],
		EXIT_FULLSCREEN: ['fullscreen', 'escape'],
		GO_TO_START: ['preview', 'i'],
		SKIP_BACK: ['preview'],
		SKIP_FORWARD: ['preview'],
		TOGGLE_GRID: ['style'],
		TOGGLE_PREVIEW_SNAP: ['preview', 'shift+s'],
		CLEAR_PREVIEW_SELECTION: ['previewSelection', 'escape'],
		NUDGE_LEFT: ['previewSelection', 'arrowleft'],
		NUDGE_RIGHT: ['previewSelection', 'arrowright'],
		NUDGE_UP: ['previewSelection', 'arrowup'],
		NUDGE_DOWN: ['previewSelection', 'arrowdown'],
		NUDGE_LEFT_10: ['previewSelection', 'shift+arrowleft'],
		NUDGE_RIGHT_10: ['previewSelection', 'shift+arrowright'],
		NUDGE_UP_10: ['previewSelection', 'shift+arrowup'],
		NUDGE_DOWN_10: ['previewSelection', 'shift+arrowdown']
	},
	MONTAGE: {
		COPY: ['selection', 'ctrl+c'],
		CUT: ['selection', 'ctrl+x'],
		PASTE: ['timeline', 'ctrl+v'],
		DELETE_SELECTION: ['selection', 'delete', 'backspace'],
		INSERT_ASSET: ['bin', 'enter'],
		CANCEL_DRAG: ['drag', 'escape'],
		ADD_TRANSITION: ['video', 'ctrl+t'],
		CLEAR_TRANSITION: ['transition', 'escape'],
		DUPLICATE: ['videoSelection', 'ctrl+d'],
		SPLIT_SELECTION: ['videoSelection', 'ctrl+k'],
		CLEAR_RANGE: ['video', 'ctrl+shift+x'],
		PREVIOUS_POINT: ['video', 'alt+arrowleft'],
		NEXT_POINT: ['video', 'alt+arrowright'],
		SNAP: ['video', 's'],
		LINK: ['videoSelection', 'u'],
		MARKER: ['video', 'm'],
		MARK_IN: ['video', 'i'],
		MARK_OUT: ['video', 'o'],
		RENAME_TRACK: ['track', 'f2'],
		REMOVE_TRACK: ['track', 'delete', 'backspace'],
		TRACK_UP: ['track', 'arrowup'],
		TRACK_DOWN: ['track', 'arrowdown'],
		HIDE_TRACK: ['track', 'h']
	},
	TIMELINE: {
		ZOOM: ['wheel', 'ctrl+wheel'],
		HORIZONTAL_SCROLL: ['wheel', 'ctrl+shift+wheel'],
		VERTICAL_SCROLL: ['wheel', 'wheel'],
		FRAME_BY_FRAME_SCROLL: ['wheel', 'alt+wheel'],
		CENTER_PLAYHEAD: ['timeline'],
		TOGGLE_VERSE_RULER: ['timeline'],
		TOGGLE_WORD_TIMINGS: ['timeline'],
		PIN_MERGE_CONTROLS: ['timeline'],
		FRAME_BACKWARD: ['timeline'],
		FRAME_FORWARD: ['timeline'],
		QUICK_MERGE_AT_CURSOR: ['timeline', 'y'],
		PREVIOUS_MARKED_SEGMENT: ['timeline'],
		NEXT_MARKED_SEGMENT: ['timeline']
	},
	SUBTITLES_EDITOR: {
		PREVIOUS_VERSE: ['recitation'],
		NEXT_VERSE: ['recitation'],
		SELECT_NEXT_WORD: ['recitation', 'arrowup'],
		SELECT_PREVIOUS_WORD: ['recitation', 'arrowdown'],
		RESET_START_CURSOR: ['recitation', 'r'],
		SELECT_ALL_WORDS: ['recitation', 'v'],
		SET_END_TO_LAST: ['recitation', 'c'],
		SET_END_TO_PREVIOUS: ['recitation', 'x'],
		ADD_SUBTITLE: ['recitation', 'enter'],
		REMOVE_LAST_SUBTITLE: ['subtitles', 'backspace'],
		EDIT_LAST_SUBTITLE: ['timeline', 'e'],
		EDIT_SUBTITLE_AT_CURSOR: ['timeline'],
		EDIT_TRANSLATION_AT_CURSOR: ['timeline'],
		EDIT_WBW_TIMESTAMP_AT_CURSOR: ['timeline'],
		EDIT_WBW_STYLE_AT_CURSOR: ['timeline'],
		MARK_SUBTITLE_START: ['subtitles', 's'],
		SET_LAST_SUBTITLE_END: ['timeline', 'm'],
		SET_LAST_SUBTITLE_START: ['timeline', 'n'],
		SET_LAST_SUBTITLE_END_TRANSFER: ['timeline', 'shift+m'],
		SET_LAST_SUBTITLE_START_TRANSFER: ['timeline', 'shift+n'],
		ADD_CUSTOM_TEXT_CLIP: ['recitation', 't'],
		SPLIT_SUBTITLE: ['timeline', 'd'],
		SPLIT_SUBTITLE_EXACT: ['timeline', 'ctrl+d'],
		REFETCH_WBW_TIMESTAMPS: ['quranTimeline', 'w'],
		REMOVE_SUBTITLE_AT_CURSOR: ['timeline', 'delete']
	},
	PREDEFINED_SUBTITLES: {
		ADD_BASMALA: ['recitation', 'b'],
		ADD_ISTIADHAH: ['recitation', 'a'],
		ADD_AMIN: ['recitation'],
		ADD_TAKBIR: ['recitation'],
		ADD_TAHMEED: ['recitation'],
		ADD_TASLEEM: ['recitation'],
		ADD_SADAQA: ['recitation']
	},
	QUICK: {
		CLOSE: ['quick', 'escape'],
		PREVIOUS: ['quick', 'arrowleft'],
		NEXT: ['quick', 'arrowright']
	},
	EDITING: {
		SELECT_ALL_SUBTITLES: ['style', 'ctrl+a'],
		TOGGLE_STYLE_LIBRARY: ['style'],
		TOGGLE_STYLE_INSPECTOR: ['style'],
		INSERT_BLESSING: ['speechTranslation', 'ctrl+s'],
		SAVE_STYLE_PRESET: ['preset', 'ctrl+enter'],
		EXIT_SUBTITLE_EDITING: ['subtitles', 'escape'],
		SAVE_TRANSCRIPT: ['speech', 'enter'],
		TRANSCRIPT_NEW_LINE: ['speech', 'shift+enter'],
		REMOVE_TRANSCRIPT: ['speechEdit', 's'],
		TRANSCRIPT_PLAY_PAUSE: ['speech', 'ctrl+space', 'shift+space'],
		TRANSCRIPT_BACKWARD: ['speech', 'ctrl+arrowleft', 'shift+arrowleft'],
		TRANSCRIPT_FORWARD: ['speech', 'ctrl+arrowright', 'shift+arrowright'],
		TRANSCRIPT_SPEED: ['speech', 'ctrl+pageup', 'shift+pageup', 'ctrl+pagedown', 'shift+pagedown'],
		WBW_PREVIOUS: ['wbw', 'arrowleft'],
		WBW_NEXT: ['wbw', 'arrowright'],
		WBW_STAMP: ['wbw', 'enter']
	},
	BATCH: { PREVIOUS_PROJECT: ['batch', 'alt+arrowleft'], NEXT_PROJECT: ['batch', 'alt+arrowright'] }
} as const;

type Catalog = typeof catalog;
type Bindings = {
	-readonly [C in keyof Catalog]: { -readonly [A in keyof Catalog[C]]: { keys: string[] } };
};
const shortcutCategories = Object.keys(catalog) as (keyof Catalog)[];
type Context = { [C in keyof Catalog]: Catalog[C][keyof Catalog[C]] }[keyof Catalog][0];
const contexts = new Map<string, Context>();
if (desktopShortcuts)
	for (const category of shortcutCategories)
		for (const [id, [context]] of Object.entries(catalog[category])) contexts.set(id, context);

/** @param {string} id Commande. @returns {string} Contexte de la commande. */
export function shortcutContext(id: string): Context {
	return contexts.get(id) ?? 'project';
}

/** @param {string} id Commande. @returns {boolean} Utilise la molette. */
export function isWheelAction(id: string): boolean {
	return shortcutContext(id) === 'wheel';
}

// Un mode représente des commandes pouvant recevoir le même événement avant arbitrage.
// L’éditeur rapide masque les commandes de fond, sauf le calage en mode horodatage.
const timelineModes = [
	'video',
	'style',
	'export',
	'recitation',
	'speech',
	'speechEdit',
	'speechWbw'
];
const speechModes = ['speech', 'speechEdit', 'speechWbw', 'quickSpeech', 'quickSpeechWbw'];
const quickModes = ['quickRecitation', 'quickSpeech'];
const timestampModes = ['quickRecitationWbw', 'quickSpeechWbw'];
const modes: Record<Context, string[]> = {
	project: timelineModes,
	searchPanel: [...timelineModes, 'transcriptInput'],
	preview: timelineModes,
	previewSelection: ['previewSelection'],
	fullscreen: timelineModes,
	batch: timelineModes,
	navigation: ['video', 'style', 'export'],
	timeline: timelineModes,
	selection: timelineModes,
	track: timelineModes,
	drag: timelineModes,
	video: ['video'],
	videoSelection: ['video'],
	transition: ['video'],
	bin: ['video'],
	style: ['style'],
	preset: ['presetModal'],
	wheel: ['wheel'],
	quranTimeline: ['video', 'style', 'export', 'recitation'],
	subtitles: ['recitation', 'speech', 'speechEdit', 'speechWbw', 'transcriptInput'],
	recitation: ['recitation', 'quickRecitation'],
	speech: [...speechModes, 'transcriptInput', 'quickInput'],
	speechEdit: ['speechEdit', 'quickSpeech'],
	speechTranslation: ['translationInput'],
	wbw: ['speechWbw', 'quickSpeechWbw'],
	quick: quickModes
};

/** @param {string} id Commande. @returns {string[]} Modes autorisés par les gardes propres à la commande. */
function activeModes(id: string): string[] {
	switch (id) {
		case 'REMOVE_LAST_SUBTITLE':
			return ['recitation', 'quickRecitation', 'style'];
		case 'MARK_SUBTITLE_START':
			return ['recitation', 'quickRecitation', 'speech'];
		case 'SELECT_NEXT_WORD':
		case 'SELECT_PREVIOUS_WORD':
		case 'ADD_SUBTITLE':
			return ['recitation', 'quickRecitation', 'quickRecitationWbw'];
		case 'SAVE_TRANSCRIPT':
			return ['speech', 'speechEdit', 'quickSpeech', 'transcriptInput', 'quickInput'];
		case 'TRANSCRIPT_NEW_LINE':
			return ['transcriptInput', 'quickInput'];
		case 'CLOSE':
			return [...quickModes, ...timestampModes, 'quickInput'];
		case 'FRAME_FORWARD':
		case 'FRAME_BACKWARD':
		case 'SET_LAST_SUBTITLE_START':
		case 'SET_LAST_SUBTITLE_END':
		case 'SET_LAST_SUBTITLE_START_TRANSFER':
		case 'SET_LAST_SUBTITLE_END_TRANSFER':
			return [...timelineModes, ...timestampModes];
		default:
			return modes[shortcutContext(id)];
	}
}

// Les commandes générales restent disponibles tant qu’aucun contexte plus précis ne les masque.
const priorities: Partial<Record<Context, number>> = {
	batch: 5,
	video: 10,
	style: 10,
	recitation: 10,
	subtitles: 10,
	speech: 10,
	speechEdit: 20,
	selection: 20,
	videoSelection: 20,
	transition: 25,
	wbw: 20,
	searchPanel: 30,
	previewSelection: 35,
	fullscreen: 40,
	bin: 40,
	track: 40,
	drag: 50
};

/** @param {string} id Commande enregistrée. @returns {number} Priorité commune au routage et aux paramètres. */
export function shortcutPriority(id: string): number {
	if (id === 'CLOSE') return 30;
	return priorities[shortcutContext(id)] ?? 0;
}

/** @param {string} a Première commande. @param {string} b Autre commande. @returns {boolean} Les deux peuvent recevoir le même événement. */
export function conflicts(a: string, b: string): boolean {
	if (shortcutPriority(a) !== shortcutPriority(b)) return false;
	// Le chutier et un en-tête ne peuvent pas avoir le focus simultanément.
	const contexts = [shortcutContext(a), shortcutContext(b)];
	if (contexts.includes('track') && contexts.includes('bin')) return false;
	const other = activeModes(b);
	return activeModes(a).some((mode) => other.includes(mode));
}

const modifiers = ['control', 'ctrl', 'meta', 'alt', 'shift'];
const aliases: Record<string, string> = {
	control: 'ctrl',
	cmd: 'ctrl',
	command: 'ctrl',
	option: 'alt',
	esc: 'escape',
	scroll: 'wheel',
	spacebar: 'space',
	del: 'delete'
};

/** @param {string} key Combinaison saisie ou ancien réglage. @returns {string} Forme canonique indépendante de l'ordre des modificateurs. */
export function normalizeKey(key: string): string {
	if (key === ' ') return 'space';
	if (key.endsWith('+ ')) key = key.slice(0, -1) + 'space';
	if (key === '+') return 'plus';
	if (!key || key === 'disabled') return '';
	const parts = key
		.toLowerCase()
		.replace(/\+\+$/, '+plus')
		.split('+')
		.map((part) => {
			const token = part.trim();
			return token === 'physicalctrl' ? 'control' : (aliases[token] ?? token);
		});
	const keys = parts.filter((token) => !modifiers.includes(token));
	if (keys.length > 1 || keys[0] === '') return '';
	const prefix = modifiers
		.filter((mod) => parts.includes(mod))
		.map((mod) => (mod === 'control' ? 'physicalctrl' : mod));
	return [...prefix, keys[0] ?? 'wheel'].join('+');
}

/** @param {KeyboardEvent | WheelEvent} event Événement natif. @returns {string} Combinaison exacte, vide pendant la composition et les modificateurs seuls. */
export function captureKey(event: KeyboardEvent | WheelEvent): string {
	if (!desktopShortcuts) return '';
	let key = 'wheel';
	if ('key' in event) {
		if (!event.key || event.isComposing || event.getModifierState?.('AltGraph')) return '';
		key = event.key.toLowerCase();
		if (
			['alt', 'altgraph', 'control', 'meta', 'shift', 'dead', 'process', 'unidentified'].includes(
				key
			)
		)
			return '';
		if (key === ' ') key = 'space';
		if (key === '+') key = 'plus';
	}
	const parts = [];
	if (macShortcuts && event.ctrlKey) parts.push('physicalctrl');
	if (macShortcuts ? event.metaKey : event.ctrlKey) parts.push('ctrl');
	if (!macShortcuts && event.metaKey) parts.push('meta');
	if (event.altKey) parts.push('alt');
	if (event.shiftKey) parts.push('shift');
	return [...parts, key].join('+');
}

/** @param {string[]} keys Affectations. @param {KeyboardEvent | WheelEvent} event Entrée reçue. @returns {boolean} Correspondance exacte. */
export function matchesKey(keys: string[], event: KeyboardEvent | WheelEvent): boolean {
	const key = captureKey(event);
	return !!key && keys.some((value) => normalizeKey(value) === key);
}

// Les boutons tactiles peuvent consulter une affectation vide sans charger les préférences clavier.
const emptyAction = Object.freeze({ keys: Object.freeze([]) });
const touchBindings = (desktopShortcuts
	? null
	: Object.freeze(
			Object.fromEntries(
				shortcutCategories.map((group) => [
					group,
					Object.freeze(
						Object.fromEntries(Object.keys(catalog[group]).map((id) => [id, emptyAction]))
					)
				])
			)
		)) as unknown as Bindings;

/** @param {unknown} [saved] Préférences précédentes. @returns {Bindings} Commandes connues avec affectations validées et valeurs par défaut indépendantes. */
export function restoreShortcuts(saved?: unknown): Bindings {
	if (!desktopShortcuts) return touchBindings;
	const data = saved as ShortcutActionsMap | undefined;
	const result: ShortcutActionsMap = {};
	for (const category of shortcutCategories) {
		const group: ShortcutActionsMap[string] = {};
		result[category] = group;
		for (const [id, [context, ...defaults]] of Object.entries(catalog[category])) {
			const keys = data?.[category]?.[id]?.keys;
			const bindings: string[] =
				Array.isArray(keys) && keys.every((key) => typeof key === 'string')
					? keys
							.map(normalizeKey)
							.filter((key) => key && key.endsWith('wheel') === (context === 'wheel'))
					: ([...defaults] as string[]);
			// Identifiant de départage interne, absent du JSON des préférences.
			group[id] = Object.defineProperty({ keys: [...new Set(bindings)] }, 'id', { value: id });
		}
	}
	return result as Bindings;
}
