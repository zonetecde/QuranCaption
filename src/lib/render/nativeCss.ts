import type { StylesData } from '$lib/classes/styles';
import { isNonHafsRiwayah } from '$lib/services/quran/RiwayahProvider';
import type { Layer, Values } from './nativeCaptions';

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
		overlay &&
		/background-image\s*:\s*url\(\s*['"]?data:image\/(?:svg\+xml,|png;base64,)/i.test(text);
	const ignored = new Set<string>();
	const entries = text.split(/;(?!base64,)/i).map((entry) => entry.trim());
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
export function applyNativeCss(row: Layer, size: number[]): void {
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
		for (const entry of text.replace(/\/\*[\s\S]*?\*\//g, '').split(/;(?!base64,)/i)) {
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
				const png = /^url\(\s*['"]?data:image\/png;base64,([a-z0-9+/]+=*)['"]?\s*\)\s*,\s*/i.exec(
					v
				);
				const image = /^url\(\s*(['"]?)data:image\/svg\+xml,(.+?)\1\s*\)$/is.exec(
					v.slice(png?.[0].length ?? 0)
				);
				if (image && v.length <= 256 * 1024) {
					try {
						const svg = decodeURIComponent(image[2]);
						// Les deux couches partagent la même clé de cache dans le moteur natif.
						s['overlay-svg'] = png ? 'data:image/png;base64,' + png[1] + '\n' + svg : svg;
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
