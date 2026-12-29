/** Options visuelles locales, en pixels de composition et en pourcentage. */
export const wordLimits = {
	size: [10, 400],
	opacity: [0, 100],
	outlineWidth: [0, 60],
	outlineOpacity: [0, 100],
	backgroundOpacity: [0, 100],
	paddingX: [0, 100],
	paddingY: [0, 100],
	radius: [0, 200],
	glowRadius: [0, 100],
	glowIntensity: [0, 300],
	shadowBlur: [0, 100],
	shadowX: [-100, 100],
	shadowY: [-100, 100],
	shadowOpacity: [0, 100],
	thickness: [1, 200],
	offset: [-100, 100],
	lift: [-200, 200]
};
export type WordAppearance = Partial<
	Record<keyof typeof wordLimits, number> &
		Record<
			| 'outlineColor'
			| 'backgroundColor'
			| 'shadowColor'
			| 'underlineColor'
			| 'color'
			| 'unreadColor',
			string
		> &
		Record<'keep' | 'instant' | 'verse' | 'applyToVerseNumber' | 'tint' | 'tail', boolean> & {
			css: string;
		}
>;

/** @param {unknown} value Options enregistrées. @returns {boolean} Valeurs compatibles avec le moteur natif. */
export function validWordAppearance(value: unknown): boolean {
	if (value === undefined) return true;
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
	return Object.entries(value).every(([key, v]) => {
		if (Object.hasOwn(wordLimits, key)) {
			const [min, max] = wordLimits[key as keyof typeof wordLimits];
			return typeof v === 'number' && v >= min && v <= max;
		}
		if (['keep', 'instant', 'verse', 'applyToVerseNumber', 'tint', 'tail'].includes(key))
			return typeof v === 'boolean';
		if (key === 'css') return typeof v === 'string';
		return (
			[
				'outlineColor',
				'backgroundColor',
				'shadowColor',
				'underlineColor',
				'color',
				'unreadColor'
			].includes(key) &&
			typeof v === 'string' &&
			/^#[a-f0-9]{6}$/i.test(v)
		);
	});
}
