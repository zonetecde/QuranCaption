import {
	AssetClip,
	CustomClip,
	PredefinedSubtitleClip,
	SubtitleClip,
	getForcedFontForPredefinedSubtitle
} from '$lib/classes/Clip.svelte';
import {
	getInlineStyleFlagsForWordIndex,
	tokenizeTranslationText,
	VerseTranslation,
	type TranslationInlineStyleFlags
} from '$lib/classes/Translation.svelte';
import type { StyleName, StylesData } from '$lib/classes/VideoStyle.svelte';
import { globalState } from '$lib/runes/main.svelte';
import { getOverlayLayerZIndex } from '$lib/services/OverlayLayerService';
import { isWordByWordVisualEnabled } from '$lib/services/StyleVisualResolver';
import { getTimedOverlayRanges } from '$lib/services/TimedOverlayRanges';
import { getRiwayahFontFamily, isNonHafsRiwayah } from '$lib/services/RiwayahProvider';
import QPC from '$lib/services/FontProvider';
import { getDecorativeBracketGlyphs } from './helpers/decorativeBrackets';
import {
	getMergedClipsWithoutWordOverlap,
	isVisualMergeTargetMerged,
	hasSharedMergedTranslation
} from './visualMergeOverlayUtils';
import { nativeDecorations } from './nativeDecorations';

type Subtitle = SubtitleClip | PredefinedSubtitleClip;
type Values = Record<string, unknown>;
type Run = Partial<TranslationInlineStyleFlags> & {
	text: string;
	font?: string;
	verse?: boolean;
	words?: number[];
};
type Layer = {
	id: string;
	z: number;
	styles: Values;
	runs: Run[];
	ranges?: number[][];
	background?: number[][];
	times?: number[][];
	subtitle?: boolean;
	changes?: Record<string, unknown[]>;
};

/** Résout les polices par page sans charger les fichiers dans la WebView pour l'export.
 * @param {Subtitle} clip Clip V3. @param {Values} s Valeurs effectives.
 * @returns {string} Nom demandé au cache Rust.
 */
function family(clip: Subtitle, s: Values): string {
	const name = String(s['font-family']);
	if (clip instanceof PredefinedSubtitleClip) {
		const type = clip.predefinedSubtitleType;
		const prefix = type === 'Basmala' ? 'basmala' : type === "Isti'adha" ? 'istiadha' : '';
		if (prefix && s[prefix + '-style'] !== 'current-font') {
			s['scale'] = s[prefix + '-scale'];
			s['letter-spacing'] = 0;
			return prefix === 'basmala' ? 'Basmalah' : 'Elgharib-istieadha';
		}
		return (
			getForcedFontForPredefinedSubtitle(type, name) ??
			(['QPC1', 'QPC2'].includes(name) ? name + 'BSML' : name)
		);
	}
	if (isNonHafsRiwayah(s.riwayah)) return getRiwayahFontFamily(s.riwayah);
	if (s['mushaf-style'] === 'Indopak') return 'IndoPak';
	if (s['mushaf-style'] === 'Tajweed')
		return (
			QPC.getTajweedFontNameForVerse(clip.surah, clip.verse) +
			', ' +
			QPC.getFontNameForVerse(clip.surah, clip.verse, '2')
		);
	return name === 'QPC1' || name === 'QPC2'
		? QPC.getFontNameForVerse(clip.surah, clip.verse, name === 'QPC1' ? '1' : '2')
		: name;
}

/** Conserve les indices coraniques et les correspondances des traductions à travers les fusions.
 * @param {Layer} row Calque à compléter. @param {Subtitle[]} clips Sources visibles.
 * @param {number} time Temps média. @param {boolean} shared Traduction commune à plusieurs clips.
 * @returns {void} Segments avec temps absolus en ms.
 */
function content(row: Layer, clips: Subtitle[], time: number, shared = false): void {
	const { id, styles: s, runs } = row;
	const arabic = id === 'arabic';
	const timed =
		!shared &&
		isWordByWordVisualEnabled((k) => s[k] as string | boolean | number) &&
		clips.every((c) => c instanceof SubtitleClip && c.alignmentMetadata?.words.length);
	const times: number[][] = [];
	const brackets =
		arabic && s['show-decorative-brackets']
			? getDecorativeBracketGlyphs(String(s['decorative-brackets-font-family']))
			: null;
	if (brackets) runs.push({ text: brackets.closing, font: 'QPC2BSML' });
	for (const [index, c] of clips.entries()) {
		const font = arabic ? family(c, s) : undefined;
		if (c instanceof PredefinedSubtitleClip) {
			const text = arabic ? c.getText(time) : c.translations[id]?.getText();
			if (text) runs.push({ text, font });
			continue;
		}
		const source = c.alignmentMetadata;
		const offset = clips.length > 1 ? c.startTime : (source?.timeFrom ?? c.startTime / 1000) * 1000;
		const words = source?.words ?? [];
		const base = times.length;
		if (arabic) {
			const parts = c.getArabicRenderParts('preview', time);
			const visible = parts.words ?? parts.text.split(/\s+/).filter(Boolean);
			const unique = words.filter(
				(w, i) => !w.location || words.findIndex((other) => other.location === w.location) === i
			);
			const skip = Math.max(0, c.text.split(/\s+/).filter(Boolean).length - visible.length);
			for (const [i, text] of visible.entries()) {
				const indexes = parts.sourceWordIndexes?.[i]?.map((n) => n - c.startWordIndex) ?? [
					i + skip
				];
				const flags = getInlineStyleFlagsForWordIndex(c.arabicInlineStyleRuns, indexes[0]);
				const timing = parts.sourceWordIndexes
					? indexes
							.map(
								(n) =>
									unique.find(
										(w) => w.location === c.surah + ':' + c.verse + ':' + (c.startWordIndex + n + 1)
									) ?? unique[n]
							)
							.filter(Boolean)
					: [unique[i + Math.max(0, unique.length - visible.length)]].filter(Boolean);
				if (i || index) runs.push({ text: ' ', font });
				const run: Run = { text, font, ...flags };
				if (timed && timing.length) {
					run.words = [times.length];
					times.push([
						offset + Math.min(...timing.map((w) => w.start)) * 1000,
						offset + Math.max(...timing.map((w) => w.end)) * 1000
					]);
				}
				runs.push(run);
			}
			if (parts.suffix)
				runs.push({
					text: s['verse-number-new-line'] ? '\n' + parts.suffix.trimStart() : parts.suffix,
					verse: true,
					font: parts.suffixFontFamily ?? font,
					words: times.length > base ? [times.length - 1] : []
				});
		} else {
			const tr = c.translations[id];
			if (!tr) continue;
			if (index && !runs.at(-1)?.text.endsWith('—') && !/[\u3040-\u9fff]/u.test(tr.text))
				runs.push({ text: ' ' });
			if (!(tr instanceof VerseTranslation)) {
				runs.push({ text: tr.getText() });
				continue;
			}
			const { prefix, suffix } = tr.getFormattedTextParts(id, c, time);
			if (prefix) runs.push({ text: prefix, verse: true });
			const ranges = timed
				? tr.getNormalizedWbwRanges(c.text.split(' ').filter(Boolean).length)
				: [];
			if (ranges.length) {
				const links = new Map<number, number>();
				for (const i of [...new Set(ranges.map((r) => r.arabicWordIndex))].sort((a, b) => a - b)) {
					const w = words[i];
					if (!w) continue;
					links.set(i, times.length);
					times.push([offset + w.start * 1000, offset + w.end * 1000]);
				}
				for (const token of tokenizeTranslationText(tr.text)) {
					const i = token.wordIndex;
					if (i === null) {
						runs.push({ text: token.text });
						continue;
					}
					runs.push({
						text: token.text,
						...getInlineStyleFlagsForWordIndex(tr.inlineStyleRuns ?? [], i),
						words: ranges
							.filter(
								(r) => i >= r.startUnitIndex && i <= r.endUnitIndex && links.has(r.arabicWordIndex)
							)
							.map((r) => links.get(r.arabicWordIndex)!)
					});
				}
			} else runs.push(...tr.getInlineStyledSegments());
			if (suffix) runs.push({ text: suffix, verse: true });
		}
	}
	if (brackets) runs.push({ text: brackets.opening, font: 'QPC2BSML' });
	if (times.length) row.times = times;
}

/** Lit les déclarations simples avec le même service que les contrôles V3.
 * @param {string} target Cible. @param {number|undefined} clip Référence. @param {number} time Temps absolu.
 * @returns {Values} Déclarations résolues, sans données de l'éditeur.
 */
function values(target: string, clip: number | undefined, time: number): Values {
	const styles = globalState.getVideoStyle.getStylesOfTarget(target);
	const result: Values = {};
	for (const category of styles.categories)
		for (const item of category.styles) {
			const k = item.id as StyleName;
			if (item.valueType === 'composite' || k.startsWith('reactive-')) continue;
			if (
				target === 'global' &&
				!/^(overlay-|background-overlay-|fade-duration|anti-collision|spacing|video-frame-|media-)/.test(
					k
				)
			)
				continue;
			result[k] =
				k === 'show-subtitles' || k === 'overlay-enable' || k === 'video-frame-enable'
					? styles.getEffectiveVisibilityOpacity(k, clip, time)
					: styles.getEffectiveValue(k, clip, time);
		}
	return result;
}

/** Accepte une mesure CSS simple, sans évaluer les fonctions du navigateur.
 * @param {string} token Valeur de la déclaration. @param {string} unit Unité attendue.
 * @returns {number} Mesure ou NaN si l’unité diffère.
 */
function cssMeasure(token: string, unit = 'px'): number {
	const part = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))([a-z%]*)$/.exec(token);
	if (!part || (part[2] !== unit && !(part[2] === '' && Number(part[1]) === 0))) return NaN;
	const n = Number(part[1]);
	return Math.abs(n) <= 1000000 ? n : NaN;
}

const cssColor =
	/^(?:#[\da-f]{3,4}|#[\da-f]{6}(?:[\da-f]{2})?|rgba?\([\d.%+,/\s-]+\)|black|white|red|yellow|blue|green|transparent)$/;

/**
 * Vérifie chaque déclaration avec le convertisseur utilisé en prévisualisation et à l'export.
 * @param {string} field Champ CSS de l'éditeur.
 * @param {string} css Contenu saisi.
 * @param {StylesData} [target] Styles des sous-titres ou de la traduction.
 * @param {number} [clipId] Clip sélectionné pour les surcharges de police.
 * @returns {string[]} Propriétés ignorées, sans doublons.
 */
export function unsupportedNativeCss(
	field: string,
	css: string,
	target?: StylesData,
	clipId?: number
): string[] {
	const text = css.replace(/\/\*[\s\S]*?\*\//g, '').trim();
	if (!text) return [];
	if (/[{}]/.test(text)) return [text.match(/@[\w-]+/)?.[0] ?? ''];
	const overlay = field === 'overlay-custom-css';
	const fullFrame =
		overlay && /background-image\s*:\s*url\(\s*['"]?data:image\/svg\+xml,/i.test(text);
	const ignored = new Set<string>();
	const entries = text.split(';').map((entry) => entry.trim());
	for (const entry of entries) {
		const rule = /^@[\w-]+/.exec(entry);
		if (rule) {
			ignored.add(rule[0]);
			continue;
		}
		const pair = /^([^:]+):\s*(.+)$/s.exec(entry);
		if (!pair) continue;
		const name = pair[1].trim();
		const key = name.toLowerCase();
		const value = pair[2].replace(/!\s*important$/i, '').trim();
		if (field === 'wbw-current-word-custom-css') {
			// Ce champ est interprété directement par le moteur de texte Rust.
			if (
				(['color', 'background', 'background-color'].includes(name) && cssColor.test(value)) ||
				(name === 'opacity' && Number.isFinite(cssMeasure(value, ''))) ||
				(name === 'text-decoration' && /^(underline|none)$/.test(value))
			)
				continue;
			ignored.add(name);
			continue;
		}
		// Le SVG de superposition est déjà étiré et centré sur toute l'image.
		if (
			fullFrame &&
			((key === 'background-size' && /^100%\s+100%$/.test(value)) ||
				(key === 'background-position' && value.toLowerCase() === 'center') ||
				(key === 'background-repeat' && value.toLowerCase() === 'no-repeat'))
		)
			continue;

		// Le moteur n'applique les marges latérales que si elles sont symétriques.
		const declaration = /^padding-(left|right)$/.test(key)
			? entries.filter((item) => /^padding-(left|right)\s*:/i.test(item)).join(';')
			: entry;
		// Les valeurs initiales sont héritées afin que Object.keys ne relève que
		// les propriétés écrites par le convertisseur, même pour zéro ou false.
		const defaults: Values = {
			[field]: declaration,
			'background-enable': field === 'background-css',
			width: 100,
			'max-height': 1080,
			'font-size': 60
		};
		if (key === 'font-family' && target) {
			defaults[key] = target.getEffectiveValue(key, clipId);
			if (target.target === 'arabic') {
				defaults.riwayah = target.getEffectiveValue('riwayah', clipId);
				defaults['mushaf-style'] = target.getEffectiveValue('mushaf-style', clipId);
			}
		}
		const styles: Values = Object.create(defaults);
		applyNativeCss(
			{ id: overlay ? 'global' : 'text', z: 0, runs: [], styles, subtitle: !!target && !overlay },
			[1920, 1080]
		);
		if (!Object.keys(styles).length) ignored.add(name);
	}
	return [...ignored];
}

/** Convertit seulement les déclarations reproductibles par les propriétés V3.
 * @param {Layer} row Calque déjà résolu au temps média.
 * @param {number[]} size Dimensions logiques de la vidéo.
 * @returns {void} Met à jour la copie transmise à Rust, sans toucher au projet.
 */
function applyNativeCss(row: Layer, size: number[]): void {
	const s = row.styles,
		overlay = row.id === 'global';
	const css = overlay ? s['overlay-custom-css'] : s['custom-css'];
	const background = s['background-enable'] && s['background-css'];
	if (!css && !background) return;
	const auto = !s['background-enable'] && !s['border-enable'];
	const calligraphy = row.id.endsWith(':arabic');
	const props = new Map<string, string>();
	for (const [text, boxOnly] of [
		[background, true],
		[css, false]
	] as const) {
		if (typeof text !== 'string' || /[{}]/.test(text)) continue;
		for (const entry of text.replace(/\/\*[\s\S]*?\*\//g, '').split(';')) {
			const pair = /^([a-z-]+)\s*:\s*(.+)$/is.exec(entry.trim());
			if (!pair) continue;
			const name = pair[1].toLowerCase();
			if (
				boxOnly &&
				!/^(?:background(?:-color)?|border(?:-width|-style|-color|-radius)?|box-shadow)$/.test(name)
			)
				continue;
			if (/!\s*important$/i.test(props.get(name) ?? '') && !/!\s*important$/i.test(pair[2]))
				continue;
			props.delete(name);
			props.set(name, pair[2]);
		}
	}
	for (const [k, raw] of props) {
		const v = raw.replace(/!\s*important$/i, '').trim();
		const t = v.toLowerCase(),
			px = cssMeasure(t);
		const ratio = t.endsWith('%') ? cssMeasure(t, '%') / 100 : cssMeasure(t, '');
		if (k === 'opacity' && Number.isFinite(ratio) && !calligraphy)
			s[overlay ? 'overlay-opacity' : 'opacity'] = Math.min(1, Math.max(0, ratio));
		if ((k === 'background' || k === 'background-color') && cssColor.test(t)) {
			if (overlay) {
				s['overlay-color'] = t;
				if (k === 'background') s['background-overlay-mode'] = 'uniform';
			} else {
				s['background-enable'] = true;
				s['background-color'] = t;
				s['background-opacity'] =
					t.length === 9 && t[0] === '#'
						? parseInt(t.slice(-2), 16) / 255
						: t.length === 5 && t[0] === '#'
							? parseInt(t.slice(-1), 16) / 15
							: 1;
			}
		}
		if (overlay) {
			if ((k === 'mask-image' || k === '-webkit-mask-image') && t === 'none')
				s['background-overlay-mode'] = 'uniform';
			if (k === 'background-image') {
				const image = /^url\(\s*(['"]?)data:image\/svg\+xml,(.+?)\1\s*\)$/is.exec(v);
				if (image && image[2].length <= 256 * 1024) {
					try {
						s['overlay-svg'] = decodeURIComponent(image[2]);
					} catch {
						// Une URL incomplète pendant la saisie ne doit pas bloquer le lecteur.
					}
				}
			}
			continue;
		}
		if (k === 'color' && cssColor.test(t)) s['text-color'] = t;
		if (k === '--verse-number-color' && cssColor.test(t)) s['verse-number-color'] = t;
		if (k === '--translate-x' && Number.isFinite(px)) s['horizontal-position'] = px;
		if (k === '--translate-y' && Number.isFinite(px)) s['vertical-position'] = px;
		// Les polices de page et les glyphes spéciaux font partie du contenu coranique.
		if (
			k === 'font-family' &&
			!calligraphy &&
			!isNonHafsRiwayah(s.riwayah) &&
			!['Indopak', 'Tajweed'].includes(String(s['mushaf-style']))
		) {
			const font = v
				.split(',')[0]
				.trim()
				.replace(/^(['"])(.*)\1$/, '$2');
			const original = String(s[k]);
			if (!font || /^(qpc|p\d+-v4)/i.test(original) || /^(qpc|p\d+-v4)|[()]/i.test(font)) continue;
			for (const run of row.runs) if (run.font === original) run.font = font;
			s[k] = font;
		}
		if (k === 'font-size' && px > 0 && !calligraphy) s[k] = px;
		if (k === 'font-weight' && /^(?:normal|bold|bolder|lighter|[1-9]00)$/.test(t)) s[k] = t;
		if (k === 'font-style' && /^(?:normal|italic|oblique)$/.test(t))
			s['enable-italic'] = t !== 'normal';
		if (k === 'text-transform' && /^(?:none|capitalize|uppercase|lowercase)$/.test(t)) s[k] = t;
		if ((k === 'letter-spacing' || k === 'word-spacing') && Number.isFinite(px)) s[k] = px;
		if (k === 'direction' && (t === 'rtl' || t === 'ltr')) s['text-direction'] = t === 'rtl';
		if (k === 'text-align' && /^(left|right|center|justify)$/.test(t))
			s['horizontal-text-alignment'] = t;
		if (k === 'align-items' && /^(flex-start|flex-end|center)$/.test(t))
			s['vertical-text-alignment'] = t === 'center' ? t : t === 'flex-start' ? 'top' : 'bottom';
		if ((k === 'text-decoration' || k === 'text-decoration-line') && /^(underline|none)$/.test(t))
			s.underline = t === 'underline';
		if (k === 'line-height' && ratio > 0) s[k] = ratio;
		if (k === 'width' && (px > 0 || cssMeasure(t, '%') > 0))
			s.width = px > 0 ? (100 * px) / size[0] : cssMeasure(t, '%');
		if ((k === 'height' || k === 'max-height') && px > 0) s['max-height'] = px;
		if (k === 'border-style' && /^(?:solid|dashed|dotted|double|none)$/.test(t)) {
			s[k] = t;
			s['border-enable'] = t !== 'none';
		}
		if (k === 'border-color' && cssColor.test(t)) s[k] = t;
		if ((k === 'border-width' || k === 'border-radius') && px >= 0) s[k] = px;
		if (
			k === 'border' ||
			k === '-webkit-text-stroke' ||
			k === 'text-shadow' ||
			k === 'box-shadow'
		) {
			const fields = t.match(/rgba?\([^)]*\)|[^\s]+/g) ?? [];
			const ink = fields.find((part) => cssColor.test(part));
			const parts = fields.filter((p) => p !== ink);
			const [x, y, blur] = parts.map((p) => cssMeasure(p));
			if (k === 'border' && (t === 'none' || t === '0')) s['border-enable'] = false;
			if (
				k === 'border' &&
				x >= 0 &&
				parts.length === 2 &&
				/^(solid|dashed|dotted|double)$/.test(parts[1])
			) {
				s['border-enable'] = x > 0;
				s['border-width'] = x;
				s['border-style'] = parts[1];
				s['border-color'] = ink ?? s['text-color'];
			}
			if (k === '-webkit-text-stroke' && x >= 0 && parts.length === 1) {
				s['outline-enable'] = x > 0;
				s['text-outline'] = x / 2;
				s['text-outline-color'] = ink ?? s['text-color'];
			}
			if (k.endsWith('-shadow')) {
				if (t === 'none') s[k + '-color'] = 'transparent';
				if (
					parts.length < 2 ||
					parts.length > 3 ||
					!Number.isFinite(x) ||
					!Number.isFinite(y) ||
					!(blur === undefined || blur >= 0)
				)
					continue;
				if (!s['shadow-enable'])
					s[k === 'box-shadow' ? 'text-shadow-color' : 'box-shadow-color'] = 'transparent';
				s['shadow-enable'] = true;
				s[k] = y;
				s[k + '-x'] = x;
				s[k + '-blur'] = blur ?? 0;
				s[k + '-color'] = ink ?? s['text-color'];
			}
		}
		if (
			k === 'padding' ||
			k === 'padding-inline' ||
			(k === 'padding-right' && props.get('padding-left') === raw)
		) {
			const parts = t.split(/\s+/);
			const pad = cssMeasure(parts[1] ?? parts[0]);
			if (pad >= 0 && (parts.length === 1 || (k === 'padding' && parts.length === 2))) {
				if (!s['background-enable']) {
					s['background-color'] = 'transparent';
					s['border-radius'] ??= 0;
				}
				s['background-enable'] = true;
				s['background-horizontal-padding'] = pad;
			}
		}
		if ((k === 'rotate' || k === '--rotation') && Number.isFinite(cssMeasure(t, 'deg')))
			s.rotation = cssMeasure(t, 'deg');
		if ((k === 'scale' || k === '--scale') && ratio > 0) s.scale = ratio * 100;
		if (k === 'transform' || k === 'filter' || k === 'translate') {
			const token = k === 'translate' ? 'translate(' + t + ')' : t;
			const ops = [...token.matchAll(/([a-z]+)\(([^()]*)\)/g)];
			if (
				t !== 'none' &&
				(!ops.length || ops.map((m) => m[0]).join('') !== token.replace(/\)\s+(?=[a-z])/g, ')'))
			)
				continue;
			const filter = k === 'filter';
			const patch: Values = filter
				? { blur: 0, brightness: 100, contrast: 100 }
				: k === 'transform' && row.subtitle
					? { rotation: 0, scale: 100, 'horizontal-position': 0, 'vertical-position': 0 }
					: {};
			// Les fonctions non prises en charge invalident la déclaration entière.
			const valid = ops.every(([, name, args]) => {
				const [a, b, extra] = args.trim().split(/[,\s]+/);
				if (extra || (b && name !== 'translate')) return false;
				const mult = a.endsWith('%') ? cssMeasure(a, '%') : cssMeasure(a, '') * 100;
				if (filter && name === 'blur' && cssMeasure(a) >= 0) patch.blur = cssMeasure(a);
				else if (filter && (name === 'brightness' || name === 'contrast') && mult >= 0)
					patch[name] = mult;
				else if (!filter && name === 'rotate' && Number.isFinite(cssMeasure(a, 'deg')))
					patch.rotation = cssMeasure(a, 'deg');
				else if (!filter && name === 'scale' && mult > 0) patch.scale = mult;
				else if (
					!filter &&
					/^(?:translate|translatex|translatey)$/.test(name) &&
					Number.isFinite(cssMeasure(a)) &&
					(!b || Number.isFinite(cssMeasure(b)))
				) {
					if (name !== 'translatey')
						patch['horizontal-position'] =
							Number(patch['horizontal-position'] ?? s['horizontal-position']) + cssMeasure(a);
					if (name !== 'translatex')
						patch['vertical-position'] =
							Number(patch['vertical-position'] ?? s['vertical-position']) +
							cssMeasure(name === 'translatey' ? a : (b ?? '0'));
				} else return false;
				return true;
			});
			if (valid) Object.assign(s, patch);
		}
	}
	const line = cssMeasure(
		props
			.get('line-height')
			?.toLowerCase()
			.replace(/!\s*important$/, '')
			.trim() ?? ''
	);
	if (line > 0) s['line-height'] = line / Number(s['font-size']);
	if (row.subtitle) {
		for (const [k, dim, extent, position] of [
			['left', size[0], (Number(s.width) * size[0]) / 100, 'horizontal-position'],
			['top', size[1], Number(s['max-height']), 'vertical-position']
		] as const) {
			const value = props.get(k) ?? '';
			const offset = value.endsWith('%') ? (cssMeasure(value, '%') * dim) / 100 : cssMeasure(value);
			if (extent > 0 && Number.isFinite(offset))
				s[position] = Number(s[position] ?? 0) + offset + (extent - dim) / 2;
		}
	}
	if (!overlay && auto && (s['background-enable'] || s['border-enable'])) {
		if (!props.has('border-radius')) s['border-radius'] = 0;
		if (!props.has('padding') && !props.has('padding-inline') && !props.has('padding-right'))
			s['background-horizontal-padding'] = 0;
		s['css-auto-background'] = true;
		row.background = row.ranges ?? [];
	}
}

/** Prépare les calques visibles entre deux événements du projet, indépendamment du curseur.
 * @param {number} time Temps absolu. @param {Subtitle|undefined} active Sous-titre affiché.
 * @param {Subtitle|undefined} bg Clip de fond. @param {string[]} targets Cibles.
 * @param {number[]} size Résolution logique. @returns {Layer[]} Calques triés par profondeur.
 */
function layers(
	time: number,
	active: Subtitle | undefined,
	bg: Subtitle | undefined,
	targets: string[],
	size: number[]
): Layer[] {
	const group =
		active instanceof SubtitleClip && active.visualMergeGroupId
			? globalState.getSubtitleTrack.getVisualMergeGroupForClipId(active.id)
			: null;
	const rows: Layer[] = nativeDecorations(time, active, size[0], size[1]);
	for (const id of targets) {
		const merged = group && isVisualMergeTargetMerged(group, id) ? group : null;
		const ref = merged?.firstClip ?? active;
		const s = values(id, ref?.id ?? bg?.id, time);

		const row: Layer = { id, styles: s, z: getOverlayLayerZIndex(id), runs: [], subtitle: true };
		if (s['background-enable'] || s['border-enable']) {
			// StyleCssGenerator ne produit de règle que pour le sélecteur hexadécimal.
			// Un fond déclaré via CSS est appliqué ensuite, avec son propre canal alpha.
			if (!String(s['background-color']).startsWith('#')) s['background-color'] = 'transparent';
			row.background = s['always-show']
				? []
				: getTimedOverlayRanges(
						s['time-ranges'],
						Number(s['time-appearance']),
						Number(s['time-disappearance'])
					).map((r) => [r.startTime, r.endTime]);
			// Une liste vide est réservée au fond permanent dans le moteur natif.
			if (!s['always-show'] && !row.background.length) delete row.background;
		}
		if (ref && (id === 'arabic' || ref.translations[id])) {
			const range = merged ?? ref;
			row.ranges = [[range.startTime, range.endTime]];
			let clips: Subtitle[] = [ref];
			const shared = !!merged && id !== 'arabic' && hasSharedMergedTranslation(merged.clips, id);
			if (merged) {
				const sources = getMergedClipsWithoutWordOverlap(merged.clips);
				clips = shared ? sources.slice(-1) : sources;
			}
			content(row, clips, time, shared);
		}
		if (row.runs.length || row.background) rows.push(row);
	}
	const track = globalState.getVideoTrack;
	const media =
		track.getCurrentVisualClip(time) ??
		track.clips.find((c) => time >= c.startTime && time < c.endTime) ??
		(track.clips.length === 1 &&
		(track.clips[0].endTime === 0 ||
			(track.clips[0] instanceof AssetClip && track.clips[0].loopUntilAudioEnd))
			? track.clips[0]
			: null);
	const styles = values('global', media?.id, time);
	rows.push({ id: 'global', z: -1, runs: [], styles });
	if (
		styles['video-frame-enable'] ||
		globalState.getVideoStyle.getStylesOfTarget('global').findStyle('video-frame-enable')?.keyframes
			.length
	)
		rows.push({
			id: 'video-frame',
			z: styles['video-frame-content-above'] ? 0 : getOverlayLayerZIndex('video-frame'),
			runs: [],
			styles
		});
	for (const row of rows) applyNativeCss(row, size);
	// Le SVG de fond est un décor plein cadre, sous les textes et leurs boîtes.
	delete styles['overlay-custom-css'];
	if (styles['overlay-svg']) {
		rows.push({
			id: 'overlay-svg',
			z: -2,
			runs: [],
			styles: {
				bitmap: styles['overlay-svg'],
				stretch: true,
				opacity: Number(styles['overlay-enable']) * Number(styles['overlay-opacity'] ?? 1)
			}
		});
		delete styles['overlay-svg'];
	}
	return rows.sort((a, b) => a.z - b.z);
}

/** Fige le modèle V3 sans lire les éléments HTML. Les changements continus de couleur et
 * d'opacité sont échantillonnés uniquement pendant les transitions par le résolveur V3.
 * @param {number} fps Cadence d’échantillonnage des animations.
 * @param {[number, number]} [range] Fenêtre de prévisualisation en millisecondes.
 * @returns {object[]} Intervalles et valeurs des propriétés animées à la cadence du moteur.
 */
export function nativeCaptions(fps = 30, range?: [number, number]): object[] {
	const video = globalState.getVideoStyle;
	const global = video.getStylesOfTarget('global');
	void globalState.getTimelineState.previewRefreshToken;
	const dim = global.findStyle('video-dimension')!.value as { width: number; height: number };
	const ratio = dim.width / dim.height;
	const size =
		Math.abs(ratio - 16 / 9) < 0.01
			? [1920, 1080]
			: ratio > 16 / 9
				? [1920, Math.round(1920 / ratio)]
				: [Math.round(1080 * ratio), 1080];
	const targets = [
		'arabic',
		...globalState.getProjectTranslation.addedTranslationEditions
			.map((e) => e.name)
			.filter((id) => video.doesTargetStyleExist(id))
	];
	const subs = (globalState.getSubtitleTrack.clips as import('$lib/classes/Clip.svelte').Clip[])
		.filter((c): c is Subtitle => c instanceof SubtitleClip || c instanceof PredefinedSubtitleClip)
		.sort((a, b) => a.startTime - b.startTime);
	const custom = globalState.getCustomClipTrack?.clips ?? [];
	const fade = Number(global.findStyle('fade-duration')?.value ?? 0);
	const frames = [
		...new Set(
			[...targets, 'global']
				.flatMap((id) => video.getStylesOfTarget(id).getAllKeyframeTimes())
				.concat(
					custom.flatMap((c) =>
						c instanceof CustomClip ? (c.category?.getAllKeyframeTimes() ?? []) : []
					)
				)
		)
	];
	const cuts = [
		...new Set([
			0,
			...globalState.currentProject!.content.timeline.tracks.flatMap((t) =>
				t.clips.flatMap((c) => [c.startTime, c.endTime])
			),
			...globalState.getVideoTrack.clips.flatMap((_, i) => [
				globalState.getVideoTrack.getVisualClipStartTime(i),
				globalState.getVideoTrack.getVisualClipEndTime(i)
			]),
			...frames.flatMap((t) => [Math.max(0, t - fade), t])
		])
	].sort((a, b) => a - b);
	let cursor = 0;
	// Conserve les bornes réelles des clips pour les fondus et le surlignage mot par mot.
	const firstCut = range
		? Math.max(
				0,
				cuts.findLastIndex((t) => t <= range[0])
			)
		: 0;
	const limit = range ? cuts.findIndex((t) => t >= range[1]) : -1;
	return cuts.slice(firstCut, limit < 0 ? undefined : limit).map((start, i) => {
		const end = cuts[firstCut + i + 1] ?? 2147483647;
		while (cursor + 1 < subs.length && subs[cursor + 1].startTime <= start) cursor++;
		const bg = subs[cursor];
		const active = bg && start >= bg.startTime && start < bg.endTime ? bg : undefined;
		const rows = layers(start, active, bg, targets, size);
		if (frames.some((t) => start >= t - fade && start < t)) {
			const first = Math.ceil((start * fps) / 1000);
			for (let n = first; n < Math.ceil((end * fps) / 1000); n++) {
				const next = layers((n * 1000) / fps, active, bg, targets, size);
				for (const item of next) {
					const row = rows.find((r) => r.id === item.id);
					if (!row) continue;
					for (const [name, value] of Object.entries(item.styles)) {
						if (typeof value === 'object' || (value === row.styles[name] && !row.changes?.[name]))
							continue;
						row.changes ??= {};
						(row.changes[name] ??= [])[n - first] = value;
					}
				}
			}
		}
		return {
			start,
			end,
			size,
			output: [dim.width, dim.height],
			fps,
			rows
		};
	});
}
