import { desktopShortcuts } from '$lib/platform/capabilities';
import type { ShortcutActionsMap } from '$lib/types/settings-shortcuts';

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
		MOVE_FORWARD: ['preview', 'arrowright'],
		MOVE_BACKWARD: ['preview', 'arrowleft'],
		PLAY_PAUSE: ['preview', 'space'],
		INCREASE_SPEED: ['preview', 'pageup', 'pagedown'],
		TOGGLE_FULLSCREEN: ['preview', 'f11'],
		EXIT_FULLSCREEN: ['fullscreen', 'escape'],
		GO_TO_START: ['preview', 'i'],
		SKIP_BACK: ['preview'],
		SKIP_FORWARD: ['preview'],
		TOGGLE_GRID: ['style']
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
const contexts = new Map<string, string>();
if (desktopShortcuts)
	for (const category of shortcutCategories)
		for (const [id, [context]] of Object.entries(catalog[category])) contexts.set(id, context);

/** @param {string} id Commande. @returns {string} Contexte de la commande. */
export function shortcutContext(id: string): string {
	return contexts.get(id) ?? 'project';
}

/** @param {string} id Commande. @returns {boolean} Utilise la molette. */
export function isWheelAction(id: string): boolean {
	return shortcutContext(id) === 'wheel';
}

// Les contextes de focus exclusif ont priorité sur les commandes de fond.
const overlap: Record<string, string[]> = {
	project: [
		'preview',
		'timeline',
		'navigation',
		'video',
		'selection',
		'videoSelection',
		'subtitles',
		'recitation',
		'speech',
		'style',
		'batch',
		'quranTimeline'
	],
	preview: [
		'timeline',
		'navigation',
		'subtitles',
		'recitation',
		'speech',
		'style',
		'batch',
		'quranTimeline'
	],
	timeline: ['navigation', 'subtitles', 'recitation', 'speech', 'style', 'batch', 'quranTimeline'],
	quranTimeline: ['navigation', 'subtitles', 'recitation', 'style', 'batch'],
	subtitles: ['recitation', 'speech', 'batch'],
	navigation: ['style', 'video', 'batch'],
	video: ['selection', 'videoSelection'],
	quick: ['recitation', 'speech'],
	speechEdit: ['speech', 'timeline', 'preview', 'project'],
	selection: ['videoSelection'],
	batch: ['style', 'recitation', 'speech']
};

/** @param {string} a Première commande. @param {string} b Autre commande. @returns {boolean} Même niveau de priorité dans au moins un contexte. */
export function conflicts(a: string, b: string): boolean {
	const x = shortcutContext(a),
		y = shortcutContext(b);
	return x === y || !!overlap[x]?.includes(y) || !!overlap[y]?.includes(x);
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
			let keys = data?.[category]?.[id]?.keys;
			// Une liste vide désactive l’action et doit primer sur les anciens identifiants.
			if (category === 'PREDEFINED_SUBTITLES') keys ??= data?.SUBTITLES_EDITOR?.[id]?.keys;
			if (id === 'SET_END_TO_PREVIOUS')
				keys ??= data?.SUBTITLES_EDITOR?.SET_START_TO_PREVIOUS?.keys;
			const bindings: string[] =
				Array.isArray(keys) && keys.every((key) => typeof key === 'string')
					? keys
							.map(normalizeKey)
							.filter((key) => key && key.endsWith('wheel') === (context === 'wheel'))
					: ([...defaults] as string[]);
			group[id] = { keys: [...new Set(bindings)] };
		}
	}
	return result as Bindings;
}
