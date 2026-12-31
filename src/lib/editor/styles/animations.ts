import { effectKeyPatch, type Keyframe } from '$lib/core/keyframes';
import {
	type Environment,
	environmentDefaults,
	cameraPreset,
	type CameraPreset
} from '$lib/core/cameraMotion';
import {
	screenDefaults,
	recitationScreenId,
	type ScreenEffect,
	type ScreenKind
} from '$lib/core/screenEffects';
import {
	layerFlags,
	cameraConflicts,
	applyCameraPreset
} from '$lib/services/styles/OverlayLayerService';
import type { Project } from '$lib/classes/project/Project';
import { SubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
import { VerseTranslation } from '$lib/classes/translations/Translation.svelte';
import { needsWordTiming } from '$lib/services/segmentation/review';
import { fromStore } from 'svelte/store';
import LL from '$lib/i18n/i18n-svelte';
import {
	animationDesign,
	progressiveReading,
	animationKeys,
	isMadd,
	maddStretch,
	animationList,
	animationStack,
	animationVariantCounts,
	subtitleEchoes,
	parseAnimation,
	type CameraSettings,
	type Animation
} from '$lib/classes/styles/definitions/animations';
import type { StyleName } from '$lib/classes/styles';
import { applyStyleMutation } from '$lib/services/styles/StyleMutationService';
import { getProjectSession } from '../session/projectSession';
import {
	effectScope,
	effectGroups,
	effectTargets,
	effectValues,
	property,
	type EffectScope,
	type SavedEffect
} from './styleEffects';

/** @param {Project} project Owning document. @param {string} layer Native text layer.
 * @returns {EffectScope} Inline speech styles belong to the same animated paragraph. */
export function animationScope(project: Project, layer: string): EffectScope {
	const scope = effectScope(project, layer);
	if (scope.styles && scope.styles.target !== layer)
		scope.styles = project.content.videoStyle.getStylesOfTarget(layer);
	return scope;
}

export const animationCategories = [
	'',
	'',
	'',
	'line-background',
	'text-glow',
	'background',
	'border',
	'outline',
	'shadow',
	'text-neon',
	'effects',
	'word-by-word-highlight',
	'whole-subtitle',
	''
] as const;
export const animationGroups = animationCategories.map((category) =>
	effectGroups.find((g) => g.category === category)
);
type Values = SavedEffect['values'];
export type Combination = {
	camera?: CameraPreset;
	animations: Partial<Record<number, Animation>>;
	look: Values;
	translation?: Combination;
	screen?: ScreenEffect;
};
export type SavedCombination = Combination & {
	id: string;
	name: string;
	thumbnail?: SavedEffect['thumbnail'];
};

/** @param {number} family Native slot. @returns {number} Number of variants in this slot. */
export function variantCount(family: number): number {
	return animationVariantCounts[family];
}

const messages = fromStore(LL);

/** @param {string} key Catalogue key shared by the four locales. @returns {string} Localized title. */
function title(key: string): string {
	const labels = messages.current.style as unknown as {
		animationNames: Record<string, () => string>;
	};
	return labels.animationNames[key]();
}

/** @param {number} family Native slot. @param {Animation} animation Stored settings.
 * @returns {number|'cut'} Distinguish an instant cut from a configurable fade. */
export function animationVariant(family: number, animation: Animation): number | 'cut' {
	return family < 2 && animation.variant === 0 && animation.duration === 0
		? 'cut'
		: animation.variant;
}

/** @param {number} family Native slot. @param {number} variant Stored effect index.
 * @returns {string} Label key describing the direction of travel without changing saved effects. */
export function animationNameKey(family: number, variant: number): string {
	if (family === 0 && (variant === 1 || variant === 2)) return variant === 1 ? 'f0v2' : 'f0v1';
	if (family === 1 && (variant === 3 || variant === 4)) return variant === 3 ? 'f0v4' : 'f0v3';
	return 'f' + (family === 1 ? 0 : family) + 'v' + variant;
}

/** @param {number} family Native slot. @param {number|'cut'} variant Effect index. @returns {string} Title shared between entry and exit. */
export function animationName(family: number, variant: number | 'cut'): string {
	if (variant === 'cut') return title('cut');
	return title(animationNameKey(family, variant));
}

/** @param {number} index Built-in preset index. @returns {string} Localized composition title. */
export function combinationName(index: number): string {
	return title('mix' + index);
}

/** @param {number} family Native slot. @param {number|'cut'} variant Selected variant.
 * @returns {Animation} Store only parameters that differ from the renderer defaults. */
export function defaultAnimation(family: number, variant: number | 'cut'): Animation {
	if (variant === 'cut') return { variant: 0, duration: 0 };
	const animation: Animation = { variant };
	const design = animationDesign(family, variant);
	if (design) {
		animation.design = { ...design };
		if (
			family === 11 ||
			(family === 3 && [8, 10, 11, 13].includes(variant)) ||
			(family === 4 && [9, 12].includes(variant)) ||
			(family === 7 && variant === 11) ||
			(family === 8 && variant === 12) ||
			(family === 9 && [11, 13].includes(variant)) ||
			(family === 10 && variant === 13)
		)
			animation.sync = 'word';
		return animation;
	}
	if (family === 12) {
		const { intensity, echoSize, echoOpacity, echoX, echoY } = subtitleEchoes[variant];
		return { variant, intensity, echoSize, echoOpacity, echoX, echoY };
	}
	if (family === 11 && variant === progressiveReading.variant)
		animation.appearance = {
			color: progressiveReading.color,
			unreadColor: progressiveReading.unreadColor
		};
	if (family === 11 && [1, 2, 7].includes(variant)) {
		animation.appearance =
			variant === 7
				? { color: '#ffb341', glowRadius: 22, tint: false }
				: { color: variant === 1 ? '#65e6ca' : '#73ceff' };
	}
	if (family < 2) animation.duration = 1000;
	if (animationUnit(family, animation) === 'word') animation.unit = 'word';
	if (
		family === 11 ||
		(family === 3 && [4, 7].includes(variant)) ||
		([4, 7, 8].includes(family) && variant === 7) ||
		(family === 9 && variant === 3) ||
		(family === 10 && variant === 2)
	)
		animation.sync = 'word';
	if (family === 2 && variant !== 6 && variant !== 7) animation.repeat = 2;
	return animation;
}

/** @param {Record<number, number | Animation>} slots Variants or customized animations by family. @param {Values} look Optional visual changes.
 * @returns {Combination} Complete patch without modifying unrelated properties. */
function mix(slots: Record<number, number | Animation>, look: Values): Combination {
	const animations = Object.fromEntries(
		Object.entries(slots).map(([family, variant]) => [
			family,
			typeof variant === 'number' ? defaultAnimation(Number(family), variant) : variant
		])
	);
	return { animations, look };
}

/** @param {number} variant Motion from the native transition catalogue.
 * @param {number} duration Milliseconds before compression on short clips.
 * @param {number} [intensity] Motion amplitude.
 * @returns {Animation} Short entrance with a soft landing. */
function enter(variant: number, duration: number, intensity = 1): Animation {
	return { ...defaultAnimation(0, variant), duration, intensity, easing: 'easeOut' };
}

/** @param {ScreenKind} kind Atmosphere behind the lettering.
 * @param {number} intensity Screen strength in percent.
 * @param {number} speed Playback speed in percent.
 * @param {Combination} arabic Lead typography.
 * @param {Combination} translation Quieter companion motion.
 * @returns {Combination} Paired subtitle preset with a screen effect. */
function scene(
	kind: ScreenKind,
	intensity: number,
	speed: number,
	arabic: Combination,
	translation: Combination
): Combination {
	return {
		...arabic,
		translation,
		screen: { ...screenDefaults(kind), intensity, speed }
	};
}

/**
 * The native exit clock runs backwards, so the same side gives the opposite motion.
 * @param {'left'|'right'} side Starting and ending edge.
 * @param {number} duration Entrance duration in milliseconds.
 * @param {boolean} [arc] Follow a curved path instead of sliding straight.
 * @returns {{0:Animation,1:Animation}} Matched entrance and shorter exit.
 */
function crossSlide(
	side: 'left' | 'right',
	duration: number,
	arc = false
): { 0: Animation; 1: Animation } {
	const motion = arc
		? { ...enter(6, duration), reverse: side === 'left' }
		: enter(side === 'left' ? 2 : 1, duration);
	return { 0: motion, 1: { ...motion, duration: Math.round(duration * 0.75) } };
}

const fade = { variant: 0, duration: 180, easing: 'easeIn' } as const;

/** @param {Environment} environment Lighting and parallax of the reading track.
 * @param {number} variant Native 3D text layout.
 * @param {CameraSettings} camera Word travel and perspective.
 * @param {Combination} layers Paired lettering and screen atmosphere.
 * @returns {Combination} A reading scene that leaves manual camera movements intact. */
function readingScene(
	environment: Environment,
	variant: number,
	camera: CameraSettings,
	layers: Combination
): Combination {
	return {
		...layers,
		animations: { ...layers.animations, 13: { variant, camera } },
		camera: { environment }
	};
}

export const cameraCombinations = {
	amberArcade: readingScene(
		{ ...environmentDefaults('andalusianPalace'), light: 84, reflection: 36, dust: 5 },
		10,
		{ zTravel: 36, angle: 23, radius: 104, travel: 760, strength: 72, opacity: 42, warmth: 7 },
		scene(
			'dust',
			26,
			42,
			mix(
				{ 0: enter(25, 360), 1: fade, 4: 7 },
				{ 'text-glow-color': '#ffd08a', 'text-glow-blur': 11 }
			),
			mix({ 0: enter(0, 420), 1: fade, 8: 2 }, { 'text-shadow-color': '#21120b', 'text-shadow': 6 })
		)
	),
	starAtlas: readingScene(
		{ ...environmentDefaults('nebula'), tint: '#a692ff', light: 76, follow: 86, dust: 10, fog: 48 },
		6,
		{ zTravel: 41, gap: 44, spread: 31, depth: 44, seed: 8, travel: 720, opacity: 48, blur: 0.8 },
		scene(
			'stars',
			32,
			38,
			mix(
				{ 0: enter(24, 360, 0.45), 1: fade, 4: 3 },
				{ 'text-glow-color': '#a7c7ff', 'text-glow-blur': 14 }
			),
			mix(
				{ 0: enter(18, 430), 1: fade, 8: 2 },
				{ 'text-shadow-color': '#160e37', 'text-shadow': 5 }
			)
		)
	),
	petalDrift: readingScene(
		{ ...environmentDefaults('cherryBlossom'), light: 82, follow: 62, fog: 58, dust: 4 },
		3,
		{
			zTravel: 22,
			gap: 49,
			spread: 14,
			float: 2,
			rise: 6,
			strength: 68,
			drift: 2,
			opacity: 44,
			travel: 820
		},
		scene(
			'bokeh',
			14,
			29,
			mix({ 0: enter(0, 390), 1: fade, 11: 1 }, { 'wbw-color': '#ffd0de' }),
			mix(
				{ 0: enter(3, 380, 0.09), 1: fade, 8: 1 },
				{ 'text-shadow-color': '#30172c', 'text-shadow': 5 }
			)
		)
	),
	gildedPages: readingScene(
		{ ...environmentDefaults('floatingPages'), light: 58, follow: 72, depth: 78, dust: 8 },
		9,
		{
			rhythm: 3,
			count: 2,
			gap: 68,
			angle: 17,
			travel: 850,
			opacity: 24,
			warmth: 8,
			previous: 1,
			following: 1
		},
		scene(
			'grain',
			12,
			35,
			mix(
				{ 0: enter(0, 280), 1: fade, 4: 1 },
				{ 'text-glow-color': '#ffc676', 'text-glow-blur': 7 }
			),
			mix(
				{ 0: enter(31, 460), 1: fade, 8: 2 },
				{ 'text-shadow-color': '#201108', 'text-shadow': 6 }
			)
		)
	),
	tidalLight: readingScene(
		{
			...environmentDefaults('underwater'),
			tint: '#43d8e6',
			dust: 25,
			depth: 118,
			follow: 66,
			ambient: 2,
			ambientStrength: 22
		},
		11,
		{ zTravel: 28, rhythm: 1, gap: 44, rise: 5, bend: 14, depth: 28, travel: 800, strength: 68 },
		scene(
			'rays',
			17,
			26,
			mix(
				{ 0: enter(24, 460, 0.38), 1: fade, 4: 4 },
				{ 'text-glow-color': '#6defff', 'text-glow-blur': 12 }
			),
			mix({ 0: enter(0, 480), 1: fade, 8: 0 }, { 'text-shadow-color': '#072135', 'text-shadow': 6 })
		)
	),
	lanternWalk: readingScene(
		{ ...environmentDefaults('lanternAlley'), reflection: 52, fog: 26, dust: 4, follow: 88 },
		7,
		{
			zTravel: 34,
			points: 7,
			gap: 42,
			rise: 5,
			bend: 22,
			travel: 690,
			previous: 1,
			opacity: 39,
			warmth: 9
		},
		scene(
			'embers',
			14,
			30,
			mix(
				{ 0: enter(25, 340), 1: fade, 4: 0 },
				{ 'text-glow-color': '#ffad5c', 'text-glow-blur': 12 }
			),
			mix(
				{ 0: enter(3, 380, 0.08), 1: fade, 8: 2 },
				{ 'text-shadow-color': '#200d04', 'text-shadow': 6 }
			)
		)
	),
	polarVeil: readingScene(
		{ ...environmentDefaults('celestialOcean'), reflection: 68, dust: 3, follow: 60 },
		13,
		{
			radius: 104,
			angle: 24,
			rise: 4,
			bend: 40,
			strength: 65,
			travel: 920,
			opacity: 48,
			blur: 0.9
		},
		scene(
			'aurora',
			19,
			26,
			mix({ 0: enter(0, 420), 1: fade, 11: 2 }, { 'wbw-color': '#a5ffed' }),
			mix(
				{ 0: enter(18, 440), 1: fade, 8: 2 },
				{ 'text-shadow-color': '#081436', 'text-shadow': 5 }
			)
		)
	),
	emeraldVault: readingScene(
		{
			...environmentDefaults('emeraldPalace'),
			light: 82,
			depth: 82,
			fog: 34,
			reflection: 40,
			dust: 9
		},
		1,
		{
			zTravel: 65,
			depth: 30,
			offset: 23,
			vanish: 18,
			rise: 4,
			previous: 1,
			opacity: 36,
			strength: 65,
			travel: 780
		},
		scene(
			'fog',
			15,
			25,
			mix(
				{ 0: enter(24, 320, 0.4), 1: fade, 4: 7 },
				{ 'text-glow-color': '#97ffe0', 'text-glow-blur': 9 }
			),
			mix({ 0: enter(0, 320), 1: fade, 8: 1 }, { 'text-shadow-color': '#03241e', 'text-shadow': 5 })
		)
	),
	quietGrove: readingScene(
		{ ...environmentDefaults('enchantedForest'), follow: 68, fog: 42, light: 88, dust: 4 },
		12,
		{ gap: 56, rise: 4, depth: 30, travel: 860, drift: 1, strength: 70, opacity: 44 },
		scene(
			'fireflies',
			34,
			41,
			mix({ 0: enter(0, 400), 1: fade, 11: 7 }, { 'wbw-color': '#ffe596' }),
			mix(
				{ 0: enter(3, 420, 0.06), 1: fade, 8: 2 },
				{ 'text-shadow-color': '#0a2216', 'text-shadow': 6 }
			)
		)
	),
	dawnOrbit: readingScene(
		{ ...environmentDefaults('sunsetClouds'), light: 68, follow: 55, floor: 42, dust: 5 },
		0,
		{
			positions: 16,
			angle: 24,
			radius: 108,
			rise: 5,
			strength: 72,
			travel: 900,
			opacity: 48,
			warmth: 5
		},
		scene(
			'leak',
			15,
			22,
			mix(
				{ 0: enter(25, 420), 1: fade, 4: 1 },
				{ 'text-glow-color': '#ffcb9c', 'text-glow-blur': 9 }
			),
			mix({ 0: enter(0, 430), 1: fade, 8: 2 }, { 'text-shadow-color': '#311628', 'text-shadow': 6 })
		)
	),
	blueInfinity: readingScene(
		{ ...environmentDefaults('spaceScene'), ambient: 2, ambientStrength: 24, dust: 18, follow: 78 },
		1,
		{
			zTravel: 62,
			rhythm: 1,
			depth: 32,
			vanish: 6,
			offset: 10,
			rise: 2,
			travel: 940,
			strength: 54,
			drift: 1
		},
		scene(
			'meteors',
			24,
			46,
			mix(
				{ 0: enter(24, 480, 0.4), 1: fade, 4: 1 },
				{ 'text-glow-color': '#80caff', 'text-glow-blur': 14 }
			),
			mix({ 0: enter(0, 520), 1: fade, 8: 2 }, { 'text-shadow-color': '#07132b', 'text-shadow': 6 })
		)
	),
	solarCrown: readingScene(
		{
			...environmentDefaults('solarEclipse'),
			light: 84,
			ambient: 2,
			ambientStrength: 14,
			follow: 42,
			dust: 4
		},
		14,
		{ zTravel: 30, rhythm: 1, gap: 28, depth: 24, strength: 48, travel: 840, drift: 1, warmth: 7 },
		scene(
			'embers',
			12,
			26,
			mix(
				{ 0: enter(25, 460), 1: fade, 4: 5 },
				{ 'text-glow-color': '#ffc573', 'text-glow-blur': 10 }
			),
			mix({ 0: enter(0, 420), 1: fade, 8: 1 }, { 'text-shadow-color': '#271008', 'text-shadow': 6 })
		)
	),
	orbitalWaltz: readingScene(
		{ ...environmentDefaults('planetaryOrbit'), follow: 68, dust: 8, light: 74 },
		0,
		{
			rhythm: 2,
			positions: 16,
			angle: 22,
			radius: 110,
			rise: 3,
			travel: 740,
			strength: 70,
			opacity: 38,
			previous: 1,
			following: 1
		},
		scene(
			'grain',
			9,
			34,
			mix(
				{ 0: enter(0, 300), 1: fade, 4: 7 },
				{ 'text-glow-color': '#ffc698', 'text-glow-blur': 12 }
			),
			mix({ 0: enter(0, 410), 1: fade, 8: 2 }, { 'text-shadow-color': '#1a101a', 'text-shadow': 5 })
		)
	),
	starRiver: readingScene(
		{
			...environmentDefaults('milkyWay'),
			light: 72,
			ambient: 2,
			ambientStrength: 26,
			dust: 5,
			follow: 64
		},
		13,
		{ rhythm: 1, radius: 112, angle: 18, rise: 3, bend: 22, travel: 1050, strength: 56, drift: 2 },
		scene(
			'stars',
			24,
			28,
			mix(
				{ 0: enter(18, 430), 1: fade, 4: 3 },
				{ 'text-glow-color': '#ccb6ff', 'text-glow-blur': 11 }
			),
			mix({ 0: enter(0, 490), 1: fade, 8: 2 }, { 'text-shadow-color': '#17102e', 'text-shadow': 6 })
		)
	),
	distantThunder: readingScene(
		{
			...environmentDefaults('stormClouds'),
			ambient: 2,
			ambientStrength: 34,
			follow: 56,
			dust: 0,
			light: 80
		},
		7,
		{
			zTravel: 38,
			rhythm: 1,
			gap: 34,
			points: 8,
			bend: 12,
			rise: 4,
			travel: 980,
			strength: 52,
			drift: 1
		},
		scene(
			'rain',
			29,
			64,
			mix(
				{ 0: enter(3, 440, 0.08), 1: fade, 8: 2 },
				{ 'text-shadow-color': '#050c20', 'text-shadow': 8 }
			),
			mix({ 0: enter(0, 450), 1: fade, 8: 1 }, { 'text-shadow-color': '#060d21', 'text-shadow': 6 })
		)
	),
	vaultPassage: readingScene(
		{ ...environmentDefaults('goldenHall'), light: 76, follow: 80, fog: 36, dust: 7 },
		17,
		{ rhythm: 2, gap: 29, travel: 840, hold: 24, previous: 0, following: 2, warmth: 7 },
		scene(
			'dust',
			19,
			35,
			mix({ 4: 3 }, { 'text-glow-color': '#ffc980', 'text-glow-blur': 10 }),
			mix({ 0: enter(0, 420), 1: fade, 8: 2 }, { 'text-shadow-color': '#211409', 'text-shadow': 6 })
		)
	),
	cosmicArrival: readingScene(
		{ ...environmentDefaults('spaceScene'), light: 76, follow: 80, fog: 36, dust: 7 },
		15,
		{ rhythm: 1, travel: 1360, hold: 38, anticipate: 22, entryDepth: 140, exitDepth: 58, rise: 3 },
		scene(
			'stars',
			25,
			37,
			mix({ 4: 3 }, { 'text-glow-color': '#a6ceff', 'text-glow-blur': 10 }),
			mix({ 0: enter(0, 420), 1: fade, 8: 2 }, { 'text-shadow-color': '#0d173a', 'text-shadow': 6 })
		)
	),
	stellarRush: readingScene(
		{ ...environmentDefaults('milkyWay'), light: 76, follow: 80, fog: 36, dust: 7 },
		20,
		{ rhythm: 3, count: 2, travel: 840, hold: 34, size: 85, radius: 85, angle: 34 },
		scene(
			'stars',
			21,
			68,
			mix({ 4: 3 }, { 'text-glow-color': '#b4a1ff', 'text-glow-blur': 10 }),
			mix({ 0: enter(0, 420), 1: fade, 8: 2 }, { 'text-shadow-color': '#190e35', 'text-shadow': 6 })
		)
	),
	eclipseFragments: readingScene(
		{ ...environmentDefaults('solarEclipse'), light: 76, follow: 80, fog: 36, dust: 7 },
		22,
		{ rhythm: 2, travel: 980, hold: 50, spread: 42, seed: 35, focusBlur: 2, warmth: 6 },
		scene(
			'dust',
			16,
			29,
			mix({ 4: 3 }, { 'text-glow-color': '#ffc882', 'text-glow-blur': 10 }),
			mix({ 0: enter(0, 420), 1: fade, 8: 2 }, { 'text-shadow-color': '#230d18', 'text-shadow': 6 })
		)
	),
	cloudBreath: readingScene(
		{ ...environmentDefaults('cloudScene'), light: 76, follow: 80, fog: 36, dust: 7 },
		26,
		{ rhythm: 1, travel: 920, hold: 46, float: 6, strength: 65, drift: 0 },
		scene(
			'dust',
			12,
			26,
			mix({ 4: 3 }, { 'text-glow-color': '#d3edff', 'text-glow-blur': 10 }),
			mix({ 0: enter(0, 420), 1: fade, 8: 2 }, { 'text-shadow-color': '#101c39', 'text-shadow': 6 })
		)
	),
	libraryPortal: readingScene(
		{ ...environmentDefaults('libraryScene'), light: 76, follow: 80, fog: 36, dust: 7 },
		24,
		{ rhythm: 3, count: 2, angle: 54, gap: 32, travel: 880, warmth: 10 },
		scene(
			'dust',
			21,
			32,
			mix({ 4: 3 }, { 'text-glow-color': '#ffdeaa', 'text-glow-blur': 10 }),
			mix({ 0: enter(0, 420), 1: fade, 8: 2 }, { 'text-shadow-color': '#23130d', 'text-shadow': 6 })
		)
	)
};

export const cumulativeReading = mix({ 11: progressiveReading.variant }, {});

export const combinations: Combination[] = [
	// Rainfall — a silver stroke beneath the recitation.
	scene(
		'rain',
		76,
		80,
		mix(
			{
				0: enter(24, 320, 0.48),
				1: fade,
				2: { variant: 1, intensity: 0.12 },
				3: 0,
				4: { variant: 1, intensity: 0.35 }
			},
			{
				'line-background-color': '#3971a0',
				'line-background-height': 8,
				'line-background-padding': 4,
				'line-background-position': 32,
				'text-glow-color': '#a2dbff',
				'text-glow-blur': 10
			}
		),
		mix({ 0: enter(0, 300), 1: fade, 8: 2 }, { 'text-shadow-color': '#081425', 'text-shadow': 6 })
	),
	// Gilded Dawn — a gold reading cue under warm shafts of light.
	scene(
		'rays',
		51,
		42,
		mix({ 0: enter(25, 440), 1: fade, 11: 0 }, { 'wbw-color': '#ffd788' }),
		mix({ 0: { ...enter(0, 340), delay: 85 }, 1: fade }, {})
	),
	// Afterimage — oversized lettering moves behind a crisp foreground.
	scene(
		'fog',
		38,
		55,
		mix(
			{ ...crossSlide('left', 380), 2: { variant: 13, intensity: 0.11 }, 8: 5, 12: 0 },
			{ 'text-shadow-color': '#14152c', 'text-shadow': 6 }
		),
		mix(crossSlide('right', 380), {})
	),
	scene(
		'aurora',
		73,
		72,
		mix(
			{
				...crossSlide('left', 460, true),
				2: { variant: 15, intensity: 0.14 },
				9: { variant: 6, intensity: 0.48 }
			},
			{ 'text-neon-color': '#48dfc9', 'text-intensity': 9 }
		),
		mix(
			{ ...crossSlide('right', 460, true), 3: 2 },
			{
				'line-background-color': '#175658',
				'line-background-height': 20,
				'line-background-padding': 10,
				'line-background-position': 24
			}
		)
	),
	scene(
		'glass',
		80,
		85,
		mix(
			{ 0: enter(24, 400, 0.65), 1: fade, 5: { variant: 5, intensity: 0.42 }, 6: 2 },
			{
				'background-color': '#102035',
				'background-opacity': 0.66,
				'border-color': '#96cdeb',
				'border-width': 1.5,
				'border-radius': 18
			}
		),
		mix({ 0: { ...enter(0, 260), delay: 110 }, 1: fade }, {})
	),
	scene(
		'leak',
		66,
		75,
		mix(
			{
				0: enter(8, 270, 0.18),
				1: { variant: 24, duration: 190, intensity: 0.35 },
				2: { variant: 7, intensity: 0.16 },
				10: 3
			},
			{ brightness: 104, contrast: 110 }
		),
		mix({ 0: enter(26, 310), 1: fade }, {})
	),
	scene(
		'fireflies',
		75,
		62,
		mix({ 0: enter(0, 170), 1: fade, 11: 6 }, { 'wbw-color': '#fff1bb' }),
		mix(
			{ 0: enter(0, 370), 1: fade, 4: { variant: 0, intensity: 0.18 } },
			{ 'text-glow-color': '#ffc378', 'text-glow-blur': 6 }
		)
	),
	scene(
		'stars',
		80,
		44,
		mix(
			{ 0: enter(30, 420), 1: fade, 4: 7, 11: 7 },
			{ 'text-glow-color': '#89acff', 'text-glow-blur': 12, 'wbw-color': '#d6eeff' }
		),
		mix({ 0: enter(18, 340), 1: fade }, {})
	),
	scene(
		'vhs',
		54,
		74,
		mix(
			{
				0: enter(17, 240),
				1: { variant: 16, duration: 180 },
				2: { variant: 7, intensity: 0.075 },
				12: 0,
				9: 4
			},
			{ 'text-neon-color': '#ff649c', 'text-intensity': 10 }
		),
		mix(
			{ 0: enter(0, 150), 1: fade, 5: 4 },
			{ 'background-color': '#17132f', 'background-opacity': 0.74, 'border-radius': 3 }
		)
	),
	scene(
		'snow',
		63,
		45,
		mix(
			{ ...crossSlide('left', 520), 2: { variant: 0, intensity: 0.14 }, 7: 2 },
			{ 'text-outline': 1, 'text-outline-color': '#92b4d2' }
		),
		mix(crossSlide('right', 520), {})
	),
	scene(
		'embers',
		80,
		70,
		mix(
			{ 0: enter(31, 460), 1: fade, 3: 7, 11: 4 },
			{
				'line-background-color': '#bc4527',
				'line-background-position': 26,
				'line-background-height': 21,
				'line-background-padding': 5.25,
				'wbw-color': '#ffca91'
			}
		),
		mix({ 0: enter(17, 250), 1: fade, 8: 0 }, { 'text-shadow': 6, 'text-shadow-color': '#38110c' })
	),
	scene(
		'meteors',
		89,
		90,
		mix(
			{ ...crossSlide('left', 320, true), 2: { variant: 10, intensity: 0.4 }, 11: 2 },
			{ 'wbw-color': '#99deff' }
		),
		mix(crossSlide('right', 320, true), {})
	),
	scene(
		'grain',
		29,
		48,
		mix(
			{ 0: enter(17, 360), 1: fade, 3: 1 },
			{
				'line-background-color': '#508577',
				'line-background-height': 10,
				'line-background-padding': 5,
				'line-background-position': 31
			}
		),
		mix({ 0: { ...enter(0, 260), delay: 60 }, 1: fade }, {})
	),
	scene(
		'bokeh',
		28,
		35,
		mix(
			{ 0: enter(0, 340), 1: fade, 2: { variant: 0, intensity: 0.08 }, 11: 1 },
			{ 'wbw-color': '#b3e8d7' }
		),
		mix({ 0: enter(0, 320), 1: fade }, {})
	)
];

/** @param {Combination} combo Built-in preset. @param {boolean} rtl Reading direction.
 * @returns {Combination} Match paired draws and wipes without changing explicit user choices. */
export function orientCombination(combo: Combination, rtl: boolean): Combination {
	const animations = { ...combo.animations };
	for (const family of [0, 1, 3]) {
		const a = animations[family];
		const start = family === 3 ? 0 : 16;
		if (a && (a.variant === start || a.variant === start + 1))
			animations[family] = { ...a, variant: rtl ? start : start + 1 };
	}
	return { ...combo, animations };
}

/** @param {EffectScope} scope Inspector target. @param {number} family Native slot.
 * @returns {boolean} Composite text supports only effects present in its own catalogue. */
export function supportsAnimation(scope: EffectScope, family: number): boolean {
	if (family >= 12 && !scope.styles) return false;
	const group = animationGroups[family];
	return !!property(scope, animationKeys[family]) && (!group || !!property(scope, group.toggle));
}

/** @param {EffectScope} scope Text target. @param {number} family Native slot.
 * @param {number} variant Card index. @returns {boolean} Availability within a supported family. */
export function supportsVariant(scope: EffectScope, family: number, variant: number): boolean {
	if (isMadd(family, variant))
		return scope.project.kind === maddStretch.kind && scope.layer === maddStretch.layer;
	if (scope.styles && scope.layer !== 'ayah-container') return true;
	const a = defaultAnimation(family, variant);
	return (
		(scope.layer !== 'ayah-container' || a.unit !== 'word') && (!!scope.styles || a.sync !== 'word')
	);
}

/** @param {EffectScope} scope Inspector target.
 * @returns {Array} Supported slots in timeline order, including mixed or cleared overrides. */
export function animationSlots(scope: EffectScope) {
	const slots = [0, 2, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]
		.filter((f) => supportsAnimation(scope, f))
		.map((family) => ({
			family,
			animation: getAnimation(scope, family),
			local:
				scope.clips.length > 0 &&
				effectTargets(scope).some((target) =>
					target.styles?.hasOverrideForAny(target.clips, animationKeys[family])
				)
		}))
		.filter((s) => s.animation !== undefined || s.local)
		.flatMap((slot) =>
			slot.animation
				? animationList(slot.animation).map((animation) => ({ ...slot, animation }))
				: [slot]
		);
	const camera = slots.some((s) => s.family === 13 && s.animation && s.animation.enabled !== false);
	const madd = slots.some(
		(s) =>
			s.family === 11 &&
			s.animation?.variant === maddStretch.variant &&
			s.animation.enabled !== false
	);
	return slots.map((s) => ({
		...s,
		paused:
			camera &&
			(s.family < 3 ||
				s.family === 12 ||
				(s.family === 11 && (s.animation?.variant === 13 || (s.animation?.variant === 6 && !madd))))
	}));
}

/** @param {number} family Native slot. @param {Animation} a Settings.
 * @returns {NonNullable<Animation['unit']>} Same implicit grouping as the renderer. */
export function animationUnit(family: number, a: Animation): NonNullable<Animation['unit']> {
	return (
		a.unit ??
		((family < 2 && a.variant >= 26) || (family === 2 && [8, 9, 10, 14].includes(a.variant))
			? 'word'
			: 'block')
	);
}

/** @param {number} family Native slot. @param {Animation} a Current settings.
 * @returns {NonNullable<Animation['easing']>} Match the native clock for the whole sweep. */
export function animationEasing(family: number, a: Animation): NonNullable<Animation['easing']> {
	return (
		a.easing ??
		(family < 2 && !(a.variant === 31 && animationUnit(family, a) === 'word')
			? 'easeOut'
			: 'linear')
	);
}

// These variants expose a reading direction instead of reversing time (sweep/mirror in timing.rs).
const directionalVariants: Partial<Record<(typeof animationCategories)[number], number[]>> = {
	'line-background': [5],
	'text-glow': [3],
	background: [2, 4, 5],
	outline: [0, 2],
	'text-neon': [4, 6],
	effects: [3]
};

/** @param {EffectScope} scope Layer and project. @param {number} family Native slot.
 * @param {Animation} a Current settings. @returns {object} Fields shared by search and controls. */
export function animationFields(
	scope: Pick<EffectScope, 'layer' | 'styles'> & { project: Pick<Project, 'kind'> },
	family: number,
	a: Animation
) {
	const edge = family < 2;
	const sync = a.sync ?? (edge ? 'fixed' : 'clip');
	const unit = animationUnit(family, a);
	const category = animationCategories[family];
	const design = animationDesign(family, a.variant);
	const strength = (() => {
		if (design) return false;
		if (edge) return !([0, 26, 31].includes(a.variant) || (a.variant >= 14 && a.variant <= 23));
		switch (category) {
			case 'line-background':
				return false;
			case 'background':
				return a.variant >= 3;
			case 'border':
				return [4, 5].includes(a.variant);
			case 'outline':
				return [2, 3, 4, 6].includes(a.variant);
			case 'word-by-word-highlight':
				return [4, 5, 7, maddStretch.variant].includes(a.variant);
			default:
				return true;
		}
	})();
	const directional =
		(family === 2 && a.variant === 10) || !!directionalVariants[category]?.includes(a.variant);
	const reversible =
		!edge ||
		unit !== 'block' ||
		(a.variant >= 1 && a.variant <= 7) ||
		[11, 12, 16, 17, 21, 22, 27, 28, 29, 31].includes(a.variant);
	const pivot = edge
		? (a.variant >= 8 && a.variant <= 15) || a.variant === 28
		: family === 2 && ![1, 2, 3, 6, 8, 10].includes(a.variant);

	const madd = isMadd(family, a.variant);
	const units = family < 3 && scope.layer !== 'ayah-container';
	return {
		echoColors: family === 12,
		echoSize: family === 12,
		echoOpacity: family === 12,
		echoX: family === 12,
		echoY: family === 12,
		sync: !madd,
		maddMin: madd,
		maddMax: madd,
		maddReveal: madd && !a.maddVisible,
		maddFixed: madd,
		maddVisible: madd,
		maddEnd: madd,
		maddReturn: madd && (a.maddEnd === 'shrink' || a.maddEnd === 'next'),
		fadeIn: family === 11 && !design && !madd,
		fadeOut: family === 11 && !design && !madd && a.variant !== progressiveReading.variant,
		moveDuration: family === 11 && a.variant === 3,
		duration: sync === 'fixed' || (!edge && sync !== 'word' && a.repeat === 0),
		delay: sync !== 'word',
		wholeAyah:
			(edge || !!a.wholeAyah) &&
			!!scope.styles &&
			scope.project.kind === 'recitation' &&
			sync !== 'ayah' &&
			sync !== 'word',
		repeat: !edge && sync !== 'word' && a.repeat !== 0,
		continuous: !edge && sync !== 'word',
		intensity: strength,
		direction: directional,
		origin: pivot,
		unit: units,
		stagger:
			units &&
			unit !== 'block' &&
			!(edge && (sync === 'word' || a.variant === 31) && unit === 'word'),
		easing: madd || sync !== 'word',
		reverse: sync !== 'word' && reversible && !directional,
		pingPong: !edge && sync !== 'word'
	};
}

/** @param {Animation} a Word effect. @returns {object} Durations in milliseconds shared by controls and mixed selections. */
export function wordEffectTiming(a: Animation) {
	return {
		fadeIn: a.fadeIn ?? 250,
		fadeOut:
			a.fadeOut ??
			(a.variant === 7
				? 650
				: [1, 6, 11, progressiveReading.variant].includes(a.variant)
					? 0
					: 250),
		moveDuration: a.variant === 3 ? (a.moveDuration ?? 160) : undefined
	};
}

/** @param {EffectScope} scope Target. @param {number} family Native slot. @param {Animation|undefined} a Effective settings.
 * @returns {string|undefined} Compare active controls in a stable order without rewriting stored overrides. */
function animationSignature(scope: EffectScope, family: number, a?: Animation): string | undefined {
	if (!a) return;
	if (family === 13) return JSON.stringify([a.variant, a.enabled ?? true, a.camera, a.parameters]);
	const fields = animationFields(scope, family, a);
	const edge = family < 2;
	return JSON.stringify({
		variant: a.variant,
		parameters: a.parameters,
		appearance: a.appearance,
		maddMin: a.maddMin,
		maddMax: a.maddMax,
		maddReveal: a.maddReveal,
		maddFixed: fields.maddFixed ? (a.maddFixed ?? true) : undefined,
		maddVisible: a.maddVisible,
		maddEnd: fields.maddEnd ? (a.maddEnd ?? 'keep') : undefined,
		maddReturn: fields.maddReturn ? (a.maddReturn ?? 420) : undefined,
		design: a.design,
		additional: a.additional?.map((item) => animationSignature(scope, family, item)),
		enabled: a.enabled ?? true,
		echoColors: a.echoColors,
		echoSize: a.echoSize,
		echoOpacity: a.echoOpacity,
		echoX: a.echoX,
		echoY: a.echoY,
		sync: a.sync ?? (edge ? 'fixed' : 'clip'),
		duration: fields.duration ? (a.duration ?? (edge ? 1000 : 500)) : undefined,
		delay: fields.delay ? (a.delay ?? 0) : undefined,
		...(family === 11 && wordEffectTiming(a)),
		wholeAyah: fields.wholeAyah && !!a.wholeAyah,
		repeat: fields.continuous ? (a.repeat ?? 1) : undefined,
		pingPong: fields.pingPong && !!a.pingPong,
		reverse: fields.direction ? a.reverse : fields.reverse && !!a.reverse,
		intensity: fields.intensity ? (a.intensity ?? 1) : undefined,
		origin: fields.origin ? (a.origin ?? [edge && a.variant === 11 ? 0 : 0.5, 0.5]) : undefined,
		unit: fields.unit ? animationUnit(family, a) : undefined,
		stagger: fields.stagger ? (a.stagger ?? 0.6) : undefined,
		easing: fields.easing ? animationEasing(family, a) : undefined
	});
}

/** @param {EffectScope} scope Selected clips or base style. @param {number} family Native slot.
 * @returns {Animation|null|undefined} Null for mixed settings, undefined for an empty slot. */
export function getAnimation(scope: EffectScope, family: number): Animation | null | undefined {
	const key = animationKeys[family];
	const { styles, clips } = scope;
	const value = styles?.getEffectiveValue(key, clips[0]) ?? property(scope, key)?.value;
	const animation = parseAnimation(value);
	for (const peer of scope.peers ?? []) {
		if (!supportsAnimation(peer, family)) continue;
		const other = getAnimation(peer, family);
		if (
			other === null ||
			animationSignature(scope, family, animation) !== animationSignature(peer, family, other)
		)
			return null;
	}
	if (styles && clips.length > 1) {
		const signature = animationSignature(scope, family, animation);
		for (const clip of clips) {
			const other = styles.getEffectiveValue(key, clip);
			if (other !== value && animationSignature(scope, family, parseAnimation(other)) !== signature)
				return null;
		}
	}
	return animation;
}

/** @param {EffectScope} scope Selected layer and clip selection.
 * @param {Combination} combo Library entry.
 * @returns {{scope: EffectScope, combo: Combination}[]} Keep personal presets and non-recitation layers single-target. */
export function combinationTargets(
	scope: EffectScope,
	combo: Combination
): { scope: EffectScope; combo: Combination }[] {
	const { project, clips } = scope;
	if (combo === cumulativeReading && scope.styles && project.kind === 'recitation') {
		const { timeline, projectTranslation } = project.content;
		const selected = clips.length ? new Set(clips) : undefined;
		const subtitles = timeline
			.getSubtitleTrack()
			.clips.filter((c) => !selected || selected.has(c.id));
		const layers = ['arabic', ...projectTranslation.addedTranslationEditions.map((e) => e.name)];
		return layers.flatMap((layer) => {
			if (layerFlags(project.content, layer).locked) return [];
			let ids = clips;
			if (layer !== 'arabic') {
				const linked = subtitles.filter((clip) => {
					if (!(clip instanceof SubtitleClip) || needsWordTiming(project, clip)) return false;
					const translation = clip.translations[layer];
					return (
						translation instanceof VerseTranslation &&
						translation.getNormalizedWbwRanges(clip.alignmentMetadata!.words.length).length > 0
					);
				});
				if (!linked.length) return [];
				// A global color would also grey out subtitles with no links.
				if (selected || linked.length !== subtitles.length) ids = linked.map((c) => c.id);
			}
			return [{ scope: { ...animationScope(project, layer), clips: ids }, combo }];
		});
	}
	if (scope.peers) {
		return effectTargets(scope).map((target) => {
			const motion = target.layer === 'arabic' || !combo.translation ? combo : combo.translation;
			const rtl =
				target.layer === 'arabic' ||
				!!target.styles?.getEffectiveValue('text-direction', target.clips[0]);
			return {
				scope: target,
				combo: combo.translation
					? { ...orientCombination(motion, rtl), screen: combo.screen }
					: motion
			};
		});
	}
	if (!combo.translation || !scope.styles || project.kind !== 'recitation')
		return [{ scope, combo }];
	const editions = project.content.projectTranslation.addedTranslationEditions;
	const edition = scope.layer === 'arabic' ? editions[0]?.name : scope.layer;
	const targets = ['arabic', ...(edition ? [edition] : [])];
	return targets.flatMap((layer) => {
		if (layerFlags(project.content, layer).locked) return [];
		const target = layer === scope.layer ? scope : animationScope(project, layer);
		const ids =
			layer === scope.layer
				? clips
				: [
						...new Set(
							clips.flatMap(
								(id) =>
									project.content.timeline
										.getSubtitleTrack()
										.getVisualMergeGroupForClipId(id, layer)
										?.clips.map((clip) => clip.id) ?? [id]
							)
						)
					];
		const rtl =
			layer === 'arabic' || !!target.styles?.getEffectiveValue('text-direction', clips[0]);
		const motion = layer === 'arabic' ? combo : combo.translation!;
		return [
			{
				scope: { ...target, clips: ids },
				combo: { ...orientCombination(motion, rtl), screen: combo.screen }
			}
		];
	});
}

/** @param {EffectScope} scope Active selection.
 * @param {Combination} combo Library entry.
 * @param {boolean} full Apply the atmosphere only to a full project look.
 * @returns {ScreenEffect|undefined} Screen layer shared by preview and application. */
export function combinationScreen(
	scope: EffectScope,
	combo: Combination,
	full: boolean
): ScreenEffect | undefined {
	const { project, clips } = scope;
	if (
		!combo.screen ||
		!full ||
		!scope.styles ||
		clips.length ||
		project.kind !== 'recitation' ||
		layerFlags(project.content, scope.layer).locked ||
		project.content.layerFlags[recitationScreenId]?.locked ||
		project.content.layerFlags[recitationScreenId]?.hidden
	)
		return;
	return combo.screen;
}

/** @param {EffectScope} scope Target. @param {Combination} combo Selected composition.
 * @param {boolean} full Include authored colors and appearance. @returns {Values} Exact patch for preview and application. */
export function combinationPatch(scope: EffectScope, combo: Combination, full: boolean): Values {
	const patch: Values = {};
	// Remove only unchanged effects from the preceding full scene, never a user's custom stack.
	const active = scope.project.content.screenEffects[recitationScreenId];
	if (active && combinationScreen(scope, combo, full)) {
		const previous =
			Object.values(cameraCombinations).find(
				(item) =>
					item.screen?.kind === active.kind &&
					item.camera?.environment?.kind === scope.project.content.environment.kind
			) ?? combinations.find((item) => item.screen?.kind === active.kind);
		const layer = scope.layer === 'arabic' ? previous : previous?.translation;
		if (layer) {
			const rtl = scope.layer === 'arabic' || !!scope.styles?.getEffectiveValue('text-direction');
			const prior = combinationPatch(
				scope,
				{ ...orientCombination(layer, rtl), screen: undefined },
				true
			);
			for (const [family, key] of animationKeys.entries()) {
				if (
					family < 2 ||
					combo.animations[family] ||
					!prior[key] ||
					scope.styles?.getEffectiveValue(key) !== prior[key]
				)
					continue;
				patch[key] = '';
				const group = animationGroups[family];
				if (
					group &&
					group.keys.every(
						(k) => prior[k] === undefined || scope.styles?.getEffectiveValue(k) === prior[k]
					)
				)
					patch[group.toggle] = false;
			}
		}
	}
	for (const [slot, animation] of Object.entries(combo.animations)) {
		const family = Number(slot);
		if (
			!animation ||
			!supportsAnimation(scope, family) ||
			animationList(animation).some(
				(item) =>
					!supportsVariant(scope, family, item.variant) ||
					(!scope.styles && item.sync === 'word') ||
					(scope.layer === 'ayah-container' && (item.unit ?? 'block') !== 'block')
			)
		)
			continue;
		let resolved = animation;
		if (family === 11) {
			const current = animationList(getAnimation(scope, family));
			const color = combo.look['wbw-color'];

			resolved = animationStack(
				animationList(animation).map((item) => {
					if (full)
						return typeof color === 'string'
							? { ...item, appearance: { ...item.appearance, color } }
							: item;
					if (combo === cumulativeReading) item = defaultAnimation(11, 1);
					const existing = current.find((other) => other.variant === item.variant);
					return {
						...item,
						appearance: (existing ?? defaultAnimation(11, item.variant)).appearance
					};
				})
			)!;
		}
		patch[animationKeys[family]] = JSON.stringify(resolved);
		const group = animationGroups[family];
		if (!group || animationList(animation).every((item) => item.enabled === false)) continue;
		patch[group.toggle] = true;

		if (full && family !== 11) {
			for (const key of group.keys) {
				if (key !== group.toggle && combo.look[key] !== undefined && property(scope, key))
					patch[key] = combo.look[key];
			}
		}
	}
	return patch;
}

/** @param {EffectScope} scope Target. @param {Values} patch Resolved settings. @returns {void} One history step, including style switches. */
export function applyPatch(scope: EffectScope, patch: Values): void {
	if (layerFlags(scope.project.content, scope.layer).locked) return;
	const { project, styles, clips } = scope;
	getProjectSession(project).history.track('apply text animation', () => {
		for (const [key, value] of Object.entries(patch)) {
			const style = property(scope, key as StyleName);
			if (!style) continue;
			applyStyleMutation({
				videoStyle: project.content.videoStyle,
				style,
				target: styles?.target,
				clipIds: clips,
				time:
					style.valueType === 'animation'
						? undefined
						: project.projectEditorState.timeline.cursorPosition,
				value,
				applyBaseValue: (next) => (style.value = next)
			});
		}
	});
}

/** @param {EffectScope} scope Target. @param {Combination} combo Active slots and look.
 * @param {boolean} full Include authored appearance. @returns {void} Apply exactly the previewed changes. */
export function applyCombination(scope: EffectScope, combo: Combination, full: boolean): void {
	if (combo.camera && cameraConflicts(scope.project.content, combo.camera).length) return;
	getProjectSession(scope.project).history.track('apply text animation', () => {
		for (const { scope: target, combo: motion } of combinationTargets(scope, combo)) {
			if (!full && motion.animations[11] && target.clips.length > 1) {
				for (const clip of target.clips) {
					const single = { ...target, clips: [clip] };
					applyPatch(single, combinationPatch(single, motion, false));
				}
			} else applyPatch(target, combinationPatch(target, motion, full));
		}
		if (combo.camera) applyCameraPreset(scope.project.content, combo.camera);
		const screen = combinationScreen(scope, combo, full);
		if (screen) scope.project.content.screenEffects[recitationScreenId] = structuredClone(screen);
	});
}

/** @param {Animation|undefined|null} current Active scene. @param {number} variant Chosen layout.
 * @returns {Animation} Restore this scene's settings without carrying timing data from a clip. */
export function cameraScene(current: Animation | undefined | null, variant: number): Animation {
	if (!current) return { variant };
	const views = { ...current.views, [current.variant]: current.camera ?? {} };
	const camera = views[variant] ?? { rhythm: current.camera?.rhythm, count: current.camera?.count };
	delete views[variant];
	return { variant, camera, views, parameters: current.parameters };
}

/** @param {EffectScope} scope Edited selection. @param {CameraSettings|null} patch Changed controls, or reset.
 * @param {object} [track] Edited property and its replacement curve.
 * @returns {void} Keep independent values even when several clips have different scenes. */
export function changeCamera(
	scope: EffectScope,
	patch: CameraSettings | null,
	track?: { key: string; keys?: Keyframe<number>[] }
): void {
	const targets = effectTargets(scope).flatMap((target) =>
		target.clips.length ? target.clips.map((id) => ({ ...target, clips: [id] })) : [target]
	);
	getProjectSession(scope.project).history.track('adjust camera', () => {
		for (const target of targets) {
			const current = getAnimation(target, 13);
			if (!current) continue;
			const camera = { ...current.camera };
			let parameters = patch ? { ...current.parameters } : {};
			// Reset or edit an animated field at the playhead without dropping its other keys.
			for (const [key, value] of Object.entries(patch ?? {})) {
				if (parameters[key]?.length && typeof value === 'number') {
					parameters =
						effectKeyPatch(
							{ parameters },
							key,
							scope.project.projectEditorState.timeline.cursorPosition,
							value
						).parameters ?? {};
				} else Object.assign(camera, { [key]: value });
			}
			if (track?.keys) parameters[track.key] = track.keys;
			else if (track) delete parameters[track.key];
			updateAnimation(target, 13, {
				...current,
				parameters: Object.keys(parameters).length ? parameters : undefined,
				camera: patch ? camera : {}
			});
		}
	});
}

/** @param {EffectScope} scope Target. @param {number} family Native slot.
 * @param {Animation|undefined} animation Edited settings. @param {number} [variant] Variant to edit or remove.
 * @returns {void} Leave other variants, style switches and keyframes untouched. */
export function updateAnimation(
	scope: EffectScope,
	family: number,
	animation?: Animation,
	variant = animation?.variant
): void {
	if (scope.peers?.length) {
		getProjectSession(scope.project).history.track('update text animation', () => {
			for (const target of effectTargets(scope))
				if (supportsAnimation(target, family)) updateAnimation(target, family, animation, variant);
		});
		return;
	}
	if (family >= 2 && family !== 13 && variant !== undefined) {
		const items = animationList(getAnimation(scope, family));
		const index = items.findIndex((item) => item.variant === variant);
		if (index >= 0) {
			if (animation) items[index] = animation;
			else items.splice(index, 1);
			animation = animationStack(items);
		}
	}
	applyPatch(scope, { [animationKeys[family]]: animation ? JSON.stringify(animation) : '' });
}

/** @param {EffectScope} scope Target. @param {number} family Native slot.
 * @param {Animation|undefined} animation Clear the slot if omitted. @returns {void} Apply one effect or text motion. */
export function applyAnimation(scope: EffectScope, family: number, animation?: Animation): void {
	if (!animation) updateAnimation(scope, family);
	else applyCombination(scope, { animations: { [family]: animation }, look: {} }, true);
}

/** @param {EffectScope} scope Selected clips. @param {number} family Native slot. @returns {void} Drop only this local override. */
export function inheritAnimation(scope: EffectScope, family: number): void {
	if (layerFlags(scope.project.content, scope.layer).locked) return;
	getProjectSession(scope.project).history.track('inherit text animation', () => {
		for (const target of effectTargets(scope))
			target.styles?.clearStyleForClips(target.clips, animationKeys[family]);
	});
}

/** @param {EffectScope} scope Selected clips or base style. @param {string} name User title.
 * @returns {SavedCombination|undefined} Snapshot without clip identities or unrelated settings. */
export function saveCombination(scope: EffectScope, name: string): SavedCombination | undefined {
	const animations: Combination['animations'] = {};
	const look: Values = {};
	for (const family of animationKeys.keys()) {
		const animation = getAnimation(scope, family);
		if (animation === null) return;
		if (!animation) continue;
		animations[family] = animation;
		const group = animationGroups[family];
		if (family === 11) {
			const color = scope.styles?.getEffectiveValue('wbw-color', scope.clips[0]);
			if (typeof color === 'string' && color)
				animations[family] = animationStack(
					animationList(animation).map((item) =>
						[0, 1, 2, 3, 7, 8, 9].includes(item.variant) && !item.appearance?.color
							? { ...item, appearance: { ...item.appearance, color } }
							: item
					)
				);
			continue;
		}
		if (!group) continue;
		const values = effectValues(scope, group);
		if (!values) continue;
		for (const key of group.keys) {
			if (key !== group.toggle) look[key] = values[key];
		}
	}
	if (!Object.keys(animations).length) return;
	const camera = cameraPreset(scope.project.content);
	return {
		id: crypto.randomUUID(),
		name,
		animations,
		look,
		...(Object.keys(camera).length ? { camera } : {})
	};
}
