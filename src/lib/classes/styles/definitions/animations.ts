import { validWordAppearance, type WordAppearance } from '$lib/core/wordAppearance';
/** Native slots are shared by the style catalogue, renderer and personal compositions. */
export const animationKeys = [
	'animation-0',
	'animation-1',
	'animation-2',
	'animation-3',
	'animation-4',
	'animation-5',
	'animation-6',
	'animation-7',
	'animation-8',
	'animation-9',
	'animation-10',
	'animation-11'
] as const;

export const animationVariantCounts = [32, 32, 16, 8, 8, 8, 8, 8, 8, 8, 8, 14] as const;

export const animationProperties = animationKeys.map((id) => ({
	id,
	valueType: 'animation' as const,
	value: '',
	name: 'Animation',
	description: 'Text animation settings',
	icon: 'animation'
}));

export type Animation = {
	variant: number;
	appearance?: WordAppearance;
	additional?: Animation[];
	enabled?: boolean;
	sync?: 'fixed' | 'clip' | 'ayah' | 'word';
	duration?: number;
	delay?: number;
	fadeIn?: number;
	fadeOut?: number;
	moveDuration?: number;
	repeat?: number;
	pingPong?: boolean;
	reverse?: boolean;
	intensity?: number;
	origin?: [number, number];
	stagger?: number;
	unit?: 'block' | 'line' | 'word';
	easing?: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | [number, number, number, number];
	wholeAyah?: boolean;
};

/** @param {Animation|null|undefined} animation Stored family. @returns {Animation[]} Individual settings in paint order. */
export function animationList(animation?: Animation | null): Animation[] {
	if (!animation) return [];
	if (!animation.additional) return [animation];
	const { additional, ...first } = animation;
	return [first, ...additional];
}

/** @param {Animation[]} items Individual settings. @returns {Animation|undefined} One style value for the whole family. */
export function animationStack(items: Animation[]): Animation | undefined {
	return items.length > 1 ? { ...items[0], additional: items.slice(1) } : items[0];
}

/** @param {unknown} value Serialized style value. @returns {Animation|undefined} Empty slots deliberately suppress an inherited animation. */
export function parseAnimation(value: unknown): Animation | undefined {
	if (typeof value !== 'string' || !value) return;
	const animation: Animation = JSON.parse(value);
	if (!Number.isInteger(animation?.variant) || animation.variant < 0)
		throw new TypeError('Invalid animation variant');
	return animation;
}

/** @param {string} key Native slot. @param {string} value Persisted definition.
 * @returns {boolean} Reject malformed settings at document load before publishing a scene. */
export function validAnimation(key: string, value: string): boolean {
	if (value === '') return true;
	const family = animationKeys.findIndex((id) => id === key);
	try {
		const a = parseAnimation(value);
		if (!a || !(a.variant < animationVariantCounts[family])) return false;
		if (a.additional !== undefined) {
			if (
				family < 2 ||
				!Array.isArray(a.additional) ||
				a.additional.length >= animationVariantCounts[family]
			)
				return false;
			const variants = new Set([a.variant]);
			for (const item of a.additional) {
				if (
					item.additional !== undefined ||
					variants.has(item.variant) ||
					!validAnimation(key, JSON.stringify(item))
				)
					return false;
				variants.add(item.variant);
			}
		}
		const { easing, origin, repeat, unit, sync } = a;
		return (
			validWordAppearance(a.appearance) &&
			(unit === undefined || ['block', 'line', 'word'].includes(unit)) &&
			(sync === undefined || ['fixed', 'clip', 'ayah', 'word'].includes(sync)) &&
			(repeat === undefined || (Number.isInteger(repeat) && repeat >= 0 && repeat <= 0xffffffff)) &&
			[a.fadeIn, a.fadeOut, a.moveDuration].every(
				(n) => n === undefined || (Number.isFinite(n) && n >= 0 && n <= 3600000)
			) &&
			[a.duration, a.delay, a.intensity, a.stagger].every(
				(n) => n === undefined || Number.isFinite(n)
			) &&
			[a.reverse, a.pingPong, a.wholeAyah, a.enabled].every(
				(b) => b === undefined || typeof b === 'boolean'
			) &&
			(origin === undefined ||
				(Array.isArray(origin) && origin.length === 2 && origin.every(Number.isFinite))) &&
			(easing === undefined ||
				(Array.isArray(easing)
					? easing.length === 4 && easing.every(Number.isFinite)
					: ['linear', 'easeIn', 'easeOut', 'easeInOut'].includes(easing)))
		);
	} catch {
		return false;
	}
}

/** @param {Record<string, unknown>} values Valeurs de la cible après application des éventuelles surcharges.
 * @returns {string} Convertit les anciens effets synchronisés une seule fois, sans écraser une variante personnalisée. */
export function wordAnimations(values: Record<string, unknown>): string {
	const slot = values['animation-11'] ?? '';
	if (typeof slot !== 'string' || !validAnimation('animation-11', slot))
		throw new TypeError('Invalid style value: animation-11');
	const items = animationList(parseAnimation(slot));
	if (!values['wbw-enable'])
		return values['wbw-enable'] === false && items.length
			? JSON.stringify(animationStack(items.map((item) => ({ ...item, enabled: false }))))
			: slot;
	const keep = !!values['wbw-persist-color'];
	const color = String(values['wbw-color'] ?? '#facc15');
	for (const item of items) {
		if (item.appearance) continue;
		if ([0, 1, 2, 3, 7].includes(item.variant)) item.appearance = { color };
		if (item.variant === 2)
			item.appearance = { color, thickness: Number(values['wbw-underline-thickness'] ?? 5) };
		if (item.variant === 7) item.appearance = { color, tint: true, glowRadius: 29 };
	}
	/** @param {number} variant Effet équivalent. @param {WordAppearance} appearance Réglages du style précédent.
	 * @returns {void} Ajoute les effets absents de la pile. */
	function add(variant: number, appearance: WordAppearance): void {
		if (!items.some((item) => item.variant === variant))
			items.push({ variant, sync: 'word', appearance });
	}
	if (values['enable-wbw-highlight']) add(keep ? 1 : 0, { color });
	if (values['enable-wbw-underline'])
		add(2, {
			color,
			keep,
			instant: true,
			thickness: Number(values['wbw-underline-thickness'] ?? 5)
		});
	if (values['wbw-reveal-on-recitation'])
		add(6, { verse: !!values['wbw-always-show-verse-number'] });
	if (values['enable-wbw-glow'])
		add(7, {
			keep,
			color: String(values['wbw-glow-color'] ?? '#facc15'),
			glowRadius: Number(values['wbw-glow-blur'] ?? 10)
		});
	if (values['enable-wbw-background'])
		add(8, { keep, color: String(values['wbw-bg-color'] ?? '#2d2a14'), opacity: 100 });
	if (values['enable-wbw-line-background']) {
		const shared = values['line-background-enable'];
		const thickness = Number(
			values[shared ? 'line-background-height' : 'wbw-line-background-height'] ?? 50
		);
		add(9, {
			keep,
			color: String(values['wbw-line-background-color'] ?? '#facc15'),
			thickness,
			radius: thickness / 2,
			paddingX: Number(values['wbw-line-background-padding'] ?? 0),
			offset: Number(
				values[shared ? 'line-background-position' : 'wbw-line-background-position'] ?? 15
			)
		});
	}
	if (values['enable-wbw-current-word-opacity'])
		add(10, { keep, opacity: Number(values['wbw-current-word-opacity'] ?? 1) * 100 });
	if (values['wbw-reveal-specific-word-style'])
		add(11, { keep: values['wbw-keep-specific-word-style'] !== false });
	const css = String(values['wbw-current-word-custom-css'] ?? '').trim();
	if (css) add(12, { css });
	if (values['wbw-show-current-word-only']) add(13, {});
	return JSON.stringify(animationStack(items)) ?? '';
}
