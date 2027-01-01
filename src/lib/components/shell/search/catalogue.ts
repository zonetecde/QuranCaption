import { batchActionGroups } from '$lib/components/batch/batchView.svelte';
import type { TranslationFunctions } from '$lib/i18n/i18n-types';
import { getStyleName, getStyleDescription } from '$lib/i18n/styleMapper';
import {
	actionDescription,
	actionLabel,
	categoryLabel,
	featureSearchLabels
} from '$lib/i18n/shortcutKey';
import { restoreShortcuts } from '$lib/services/shortcuts/shortcutKeys';
import { capabilities, desktopShortcuts, isAndroid } from '$lib/platform/capabilities';
import { ProjectEditorTabs as Tabs } from '$lib/classes/enums';
import { freeCameraLabels } from '$lib/components/projectEditor/tabs/animations/animationLabels';
import { cameraKinds, environments, sceneCatalog } from '$lib/core/cameraMotion';
import { screenKinds, screenCatalogue } from '$lib/core/screenEffects';
import { transitionCatalog } from '$lib/core/transitions';
import { wordLimits } from '$lib/core/wordAppearance';
import type ModalManager from '$lib/components/modals/ModalManager';
import {
	animationVariantCounts,
	isMadd,
	maddStretch,
	cameraControls,
	designBounds
} from '$lib/classes/styles/definitions/animations';
import globalStyles from '$lib/classes/styles/definitions/globalStyles';
import subtitles from '$lib/classes/styles/definitions/styles';
import composite from '$lib/classes/styles/definitions/compositeStyles';
import { effectGroups } from '$lib/editor/styles/styleEffects';
import {
	animationCategories,
	animationFields,
	animationNameKey,
	combinations,
	cameraCombinations
} from '$lib/editor/styles/animations';
import { styleLabelId } from '$lib/components/projectEditor/tabs/styleEditor/styleDependencies';
import { settingTargets, type SettingTab } from '$lib/components/settings/settingTargets';
import type { globalState } from '$lib/runes/globalState.svelte';

export type Area = Tabs | 'home' | 'batch' | 'settings' | 'tools' | 'monitor' | 'shell';
type Route = {
	area: Area;
	group?: string;
	audioEffect?: Parameters<typeof ModalManager.audioEffectsModal>[1];
	item?: string;
	field?: string;
	kind?: 'recitation' | 'speech';
	setting?: SettingTab;
	choice?: typeof globalState.getExportState.selectedChoice;
};
export type Destination = Route & {
	id: string;
	title: string;
	caption?: string;
	path: string[];
	icon: string;
	keywords: string;
};
const icons: Record<Area, string> = {
	home: 'home',
	batch: 'folder_copy',
	settings: 'settings',
	monitor: 'file_download',
	tools: 'construction',
	shell: 'apps',
	[Tabs.VideoEditor]: 'movie',
	[Tabs.Style]: 'palette',
	[Tabs.SubtitlesEditor]: 'subtitles',
	[Tabs.Translations]: 'translate',
	[Tabs.Animations]: 'animation',
	[Tabs.Export]: 'file_upload'
};

/** Réutilise les branches que typesafe-i18n recrée à chaque accès, le temps d'un catalogue.
 * @param {T} labels Branche de la langue courante.
 * @returns {T} Même interface avec les fonctions de traduction partagées. */
function sharedLabels<T extends object>(labels: T): T {
	const cache = new Map<PropertyKey, unknown>();
	return new Proxy(labels, {
		/** @param {T} target Branche courante. @param {PropertyKey} key Clé de traduction.
		 * @returns {unknown} Valeur ou branche mémorisée. */
		get(target, key) {
			if (!cache.has(key)) {
				const value = Reflect.get(target, key);
				cache.set(key, typeof value === 'function' ? sharedLabels(value) : value);
			}
			return cache.get(key);
		}
	});
}

/** @param {TranslationFunctions} ll Langue des résultats. @param {boolean} compact Disposition compacte.
 * @param {boolean} speech Projet de transcription. @returns {Destination[]} Commandes de navigation sans action d’édition. */
export function catalogue(
	ll: TranslationFunctions,
	compact: boolean,
	speech: boolean
): Destination[] {
	ll = sharedLabels(ll);
	const entries: Destination[] = [];
	const copy = featureSearchLabels(ll);
	const e = ll.editor,
		x = ll.export,
		s = ll.style;
	const a = s.animationControls,
		screens = s.screens;
	const roots: Record<Area, string> = {
		home: ll.home.allProjects(),
		batch: ll.batch.batch(),
		settings: ll.settings.settings(),
		tools: e.captionDesk.tools(),
		monitor: ll.exporterMonitor.exportsMonitor(),
		shell: 'Quran Caption',
		[Tabs.VideoEditor]: ll.status.videoEditor(),
		[Tabs.Style]: ll.status.style(),
		[Tabs.SubtitlesEditor]: ll.status.subtitlesEditor(),
		[Tabs.Translations]: ll.status.translations(),
		[Tabs.Animations]: a.title(),
		[Tabs.Export]: ll.status.export()
	};

	/** @param {string} path Clé d’un libellé sans paramètres. @returns {string} Traduction. */
	function label(path: string): string {
		const fn = path
			.split('.')
			.reduce<unknown>((node, key) => (node as Record<string, unknown>)?.[key], ll);
		if (typeof fn !== 'function') throw new Error('Missing feature label: ' + path);
		return fn();
	}
	/** @param {Route} route Emplacement. @param {string} id Identifiant stable. @param {string} title Nom.
	 * @param {string[]} [path] Sous-sections. @param {string} [keywords] Termes associés. @returns {void} */
	function add(route: Route, id: string, title: string, path: string[] = [], keywords = '') {
		// Le libellé original reste la cible de navigation dans le panneau.
		if (route.audioEffect && id !== 'tools.' + route.audioEffect)
			path.push(ll.tools[route.audioEffect]());
		if (route.group === 'video') {
			if (/\.(left|right|top|bottom)$/.test(id)) path.push(e.touchTimeline.crop());
			if (/\.(softness|spill|tolerance)$/.test(id)) path.push(e.nativePreview.key());
		}
		if (route.group === 'words' && route.field) {
			const key = route.field;
			if (['thickness', 'offset', 'underlineColor'].includes(key))
				path.push(s.wordStyles.underline());
			else if (key.startsWith('outline') && key !== 'outlineColor')
				path.push(s.wordStyles.outlineColor());
			else if (key.startsWith('shadow') && key !== 'shadowColor')
				path.push(s.wordStyles.shadowColor());
			else if (key.startsWith('glow') && key !== 'glow') path.push(s.wordStyles.glow());
			else if (['backgroundOpacity', 'paddingX', 'paddingY', 'radius'].includes(key))
				path.push(s.wordStyles.backgroundColor());
		}
		if (id.startsWith('style:word-translation-')) path.push(getStyleName('word-translation', ll));
		if (id.startsWith('style:word-phonetics-')) path.push(getStyleName('word-phonetics', ll));
		if (id.startsWith('key:LAYER_')) path.push(s.studioPresets.layers());
		if (id.startsWith('key:MOVE_')) path.push(ll.common.playhead());
		entries.push({
			...route,
			id,
			title,
			path: [roots[route.area], ...path],
			icon: icons[route.area],
			keywords
		});
	}
	/** @param {Route} route Panneau partagé. @param {string} keys Clés de traduction. @param {string} [parent] Rubrique. @returns {void} */
	function section(route: Route, keys: string, parent?: string) {
		for (const key of keys.split(' ')) add(route, key, label(key), parent ? [label(parent)] : []);
	}
	const video = Tabs.VideoEditor,
		sub = Tabs.SubtitlesEditor,
		tr = Tabs.Translations,
		style = Tabs.Style,
		anim = Tabs.Animations,
		output = Tabs.Export;
	for (const area of Object.values(Tabs)) add({ area }, 'tab:' + area, roots[area], []);
	section(
		{ area: 'home' },
		'home.newProject home.speech batch.newBatch home.importProject home.searchProjects home.sortBy home.filterByStatus home.library.listView home.library.gridView home.library.starred editor.batches'
	);
	section({ area: 'home', group: 'people' }, 'home.library.speakers home.library.reciters');
	section({ area: 'home', group: 'migration' }, 'home.migration.entry');
	section(
		{ area: 'monitor' },
		'exporterMonitor.queue exporterMonitor.history exporterMonitor.youtubeGenerate exporterMonitor.parallelVideoExports exporterMonitor.openExportFolder'
	);
	section(
		{ area: 'shell' },
		'home.searchProject editor.workspaceMedia.rename editor.workspaceMedia.reset batch.backToHome editor.manualAi.community'
	);
	const actions = new Set<string>();
	for (const speechBatch of [false, true]) {
		for (const [group, ...items] of batchActionGroups(speechBatch)) {
			for (const item of items) {
				if (actions.has(item)) continue;
				actions.add(item);
				add(
					{ area: 'batch', group, item },
					'batch.' + item,
					label('batch.' + item),
					[label('batch.' + group)],
					item === 'presetAction' ? ll.batch.applyStyle() : ''
				);
			}
		}
	}
	section({ area: 'batch' }, 'batch.newVariant');
	section(
		{ area: 'home', group: 'batchMenu' },
		'batch.dissolveBatch batch.deleteBatch',
		'editor.batches'
	);
	section(
		{ area: 'tools' },
		'editor.playbackSpeed tools.shiftAllSubtitles tools.assetTrimmer tools.mediaSpeed tools.audioEffects tools.normalizeAudio editor.regenerateWaveforms'
	);
	section(
		{ area: 'tools', kind: 'recitation' },
		'tools.mergeAllSubtitles tools.mergeAcrossVerses tools.importSrtTranslation tools.hifzRepetition tools.selectAyahRange'
	);
	for (const [audioEffect, keys] of [
		['denoise', 'tools.denoise tools.denoiseStrength tools.noiseFloor'],
		['clarity', 'tools.clarity tools.lowCut tools.presenceGain'],
		['echo', 'tools.echo tools.echoDelay tools.echoAmount'],
		['reverb', 'tools.reverb tools.roomSize tools.reverbAmount']
	] as const)
		section({ area: 'tools', audioEffect }, keys, 'tools.audioEffects');
	section(
		{ area: 'tools', group: 'shift' },
		'tools.backward tools.forward tools.shiftAmount tools.applyFromTime tools.usePlayhead',
		'tools.shiftAllSubtitles'
	);
	section(
		{ area: 'tools', group: 'hifz', kind: 'recitation' },
		'tools.repeatEachVerse tools.repeatEachSubtitle tools.repeatCount tools.keepVisualMerges tools.keepSubtitlesVisible tools.stretchCompleteSubtitles',
		'tools.hifzRepetition'
	);
	section(
		{ area: 'tools', group: 'speed' },
		'tools.mediaSpeedScale tools.mediaSpeedAdaptSubtitles',
		'tools.mediaSpeed'
	);
	section(
		{ area: 'tools', group: 'trim' },
		'tools.selectAsset tools.startTime tools.endTime tools.totalDurationToTrim',
		'tools.assetTrimmer'
	);
	add(
		{ area: video, group: 'project' },
		'editor.workspaceMedia.fromDevice',
		e.workspaceMedia.fromDevice(),
		[],
		e.workspaceMedia.files()
	);
	section({ area: video, group: 'project' }, 'editor.workspaceMedia.project editor.addToTimeline');
	if (compact) section({ area: video, group: 'project' }, 'editor.workspaceMedia.search');
	if (!compact)
		section(
			{ area: video, kind: 'recitation', group: 'project' },
			'editor.workspaceMedia.projectFiles'
		);
	section(
		{ area: video, group: 'stock' },
		'editor.stockMedia editor.searchStockMedia export.orientation home.duration common.resolutionLabel',
		'editor.workspaceMedia.stock'
	);
	section(
		{ area: video, group: 'recitation', kind: 'recitation' },
		'editor.workspaceMedia.recitation editor.quaModeAudioSegments editor.quaModeAudioOnly editor.selectReciter editor.segmentBoundaries editor.downloadAudio'
	);
	if (capabilities.youtubeDownload)
		section({ area: video, group: 'link' }, 'editor.workspaceMedia.link editor.downloadFromLink');
	section(
		{ area: video, group: 'timeline' },
		'editor.workspaceMedia.addTrack editor.touchTimeline.tracks editor.touchTimeline.previousPoint editor.touchTimeline.nextPoint editor.touchTimeline.marker editor.touchTimeline.snap editor.touchTimeline.centerPlayhead editor.splitAtCursor editor.zoomIn editor.zoomOut editor.visualMerge editor.showWaveforms editor.touchTimeline.duplicate editor.touchTimeline.link editor.touchTimeline.splitKeepText',
		'settings.shortcutCat.TIMELINE'
	);
	section(
		{ area: video, group: 'tracks' },
		'editor.touchTimeline.videoTrack editor.touchTimeline.audioTrack editor.touchTimeline.freeTrack',
		'editor.workspaceMedia.addTrack'
	);
	section(
		{ area: style, group: 'preview' },
		'editor.showAlignmentGrid editor.showTikTokOverlay',
		'settings.shortcutCat.VIDEO_PREVIEW'
	);
	section(
		{ area: video, group: 'preview' },
		'editor.nativePreview.playbackQuality editor.fullscreenMode',
		'settings.shortcutCat.VIDEO_PREVIEW'
	);
	section(
		{ area: video, group: 'video' },
		'editor.nativePreview.key editor.nativePreview.tolerance editor.nativePreview.softness editor.nativePreview.spill editor.nativePreview.opacity editor.touchTimeline.transform editor.touchTimeline.position editor.touchTimeline.anchor editor.touchTimeline.crop editor.touchTimeline.left editor.touchTimeline.right editor.touchTimeline.top editor.touchTimeline.bottom editor.touchTimeline.linkZoom editor.touchTimeline.flipX editor.touchTimeline.flipY editor.animateImageZoom editor.imageZoomEnd',
		'editor.touchTimeline.inspector'
	);
	section(
		{ area: video, group: 'video' },
		'editor.nativePreview.blur editor.nativePreview.exposure editor.nativePreview.contrast editor.nativePreview.shadows editor.nativePreview.highlights editor.nativePreview.saturation editor.nativePreview.temperature editor.nativePreview.tint editor.nativePreview.hue',
		'editor.touchTimeline.inspector'
	);
	for (const field of ['scale', 'rotation'])
		add(
			{ area: video, group: 'video', field },
			'clip:' + field,
			label('editor.styleName.media-' + field),
			[e.touchTimeline.inspector()]
		);
	section(
		{ area: video, group: 'media' },
		'editor.touchTimeline.fadeIn editor.touchTimeline.fadeOut',
		'editor.touchTimeline.inspector'
	);
	section(
		{ area: video, group: 'audio' },
		'editor.volumeLabel editor.touchTimeline.balance editor.touchTimeline.mix',
		'editor.touchTimeline.inspector'
	);
	section(
		{ area: video, group: 'cut' },
		'editor.transitions.duration editor.transitions.alignment editor.transitions.interpolation editor.transitions.curveStart editor.transitions.curveEnd editor.transitions.savePreset',
		'editor.transitions.title'
	);
	for (const item of Object.keys(transitionCatalog))
		add(
			{ area: video, group: 'transition', item },
			'transition:' + item,
			label('editor.transitions.effects.' + item),
			[e.transitions.title()]
		);
	for (const [item, key] of Object.entries({
		basic: 'basic',
		title: 'titleText',
		subtitle: 'subtitleText',
		verse: 'verseRef',
		surah: 'surahText'
	}))
		add(
			{
				area: video,
				group: 'text',
				item,
				kind: ['surah', 'verse'].includes(item) ? 'recitation' : undefined
			},
			'text:' + item,
			label('editor.touchTimeline.' + key),
			[e.touchTimeline.texts()]
		);
	section(
		{ area: sub, group: 'tools', kind: 'recitation' },
		'editor.autoSegment editor.nativeTiming editor.captionDesk.introTitle editor.captionDesk.byLength editor.captionDesk.gaps editor.captionDesk.wbw editor.captionDesk.rules editor.captionDesk.semantic editor.captionDesk.guided editor.removeAllSubtitles editor.captionDesk.watch',
		'editor.captionDesk.tools'
	);
	section(
		{ area: sub, group: 'rules', kind: 'recitation' },
		'editor.minWords editor.maxWordsPerSegment editor.maxDurationPerSegment editor.onlySplitAtStopSigns',
		'editor.captionDesk.rules'
	);
	section(
		{ area: sub, group: 'wbw', kind: 'recitation' },
		'editor.computeTimestamps editor.computeMissingTimings editor.localTimingTitle',
		'editor.captionDesk.wbw'
	);
	section(
		{ area: sub, group: 'list' },
		'common.followPlayhead editor.captionDesk.search editor.captionDesk.newSubtitle editor.captionDesk.marked'
	);
	section(
		{ area: sub, group: 'workspace', kind: 'recitation' },
		'editor.showWordTranslation editor.showWordTransliteration editor.captionDesk.wordSize editor.captionDesk.preset editor.splitAutomaticallyAtWord editor.touchTimeline.splitByWords'
	);
	section(
		{ area: sub, group: 'inspector', kind: 'recitation' },
		'editor.captionDesk.manual editor.captionDesk.editWords'
	);
	section(
		{ area: sub, group: 'speech', kind: 'speech' },
		'editor.speechToText.title editor.subtitleCorrection.title editor.speechToText.rearrangeTitle editor.referenceDetection.title',
		'editor.transcription'
	);
	section(
		{ area: sub, group: 'tools', kind: 'speech' },
		'editor.speechToText.tashkeelTitle',
		'editor.speechToText.aiTools'
	);
	section(
		{ area: tr, group: 'tools', kind: 'recitation' },
		'editor.translationDesk.trim editor.fetchButton editor.reviewTranslationsWithAi editor.translationDesk.link editor.aiWbwTranslationAssistant',
		'editor.captionDesk.tools'
	);
	section(
		{ area: tr, group: 'tools', kind: 'speech' },
		'translations.translateVideoWithAi',
		'editor.captionDesk.tools'
	);
	section(
		{ area: tr, group: 'tools' },
		'editor.translationDesk.review',
		'editor.captionDesk.tools'
	);
	section(
		{ area: tr, group: 'settings' },
		'translations.addTranslation editor.translationDesk.editions editor.translationDesk.display editor.translationDesk.centerText editor.translationDesk.meanings editor.wbwHelperLanguage editor.translationDesk.play'
	);
	section(
		{ area: tr, group: 'workspace' },
		'editor.translationDesk.focus editor.translationDesk.continuous'
	);
	section(
		{ area: tr, group: 'workspace', kind: 'recitation' },
		'editor.translationDesk.reportIssue editor.translationDesk.ignoreIssue'
	);
	section({ area: style, group: 'presets' }, 'editor.presetsLabel style.savePreset');
	section({ area: style, group: 'merge' }, 'style.studio.merge', 'style.studio.textTab');
	section({ area: style, group: 'elements' }, 'style.studio.elements');
	section({ area: style, group: 'misc', kind: 'recitation' }, 'style.hifzMode');
	section(
		{ area: style, group: 'words' },
		'style.wordStyles.title style.wordStyles.brush style.wordStyles.eraser style.wordStyles.select style.wordStyles.toggle style.wordStyles.replace style.wordStyles.pick style.wordStyles.clear'
	);
	for (const field of [
		...Object.keys(wordLimits).filter((k) => k !== 'lift'),
		'color',
		'backgroundColor',
		'outlineColor',
		'shadowColor',
		'underlineColor',
		'glow',
		'bold',
		'italic',
		'underline',
		'lineBreak'
	])
		add(
			{ area: style, group: 'words', field },
			'word:' + field,
			label('style.wordStyles.' + field),
			[s.wordStyles.title()]
		);
	add(
		{ area: style, group: 'customText', field: 'custom-text-direction' },
		'style:custom-text-direction',
		getStyleName('custom-text-direction', ll),
		[e.customText()],
		getStyleDescription('custom-text-direction', ll)
	);
	for (const [group, defs] of [
		['global', globalStyles],
		['arabic', subtitles]
	] as const) {
		for (const category of defs) {
			const item = category.id;
			if (item === 'animation') continue;
			const kind =
				group === 'global' && ['surah-name', 'verse-number', 'ayah-container'].includes(item)
					? 'recitation'
					: undefined;
			const effect = effectGroups.find((g) => g.category === item);
			const route: Route = { area: style, group: effect ? 'effect' : group, item, kind };
			const name =
				item === 'custom-css' ? s.studio.fontText() : getStyleName(styleLabelId(item, speech), ll);
			if (effect) {
				add(route, 'effect:' + item, name, [s.studio.effects()]);
				for (const preset of effect.presets)
					add(
						{ ...route, field: preset.name },
						'look:' + item + ':' + preset.name,
						label('style.studio.' + preset.name),
						[s.studio.effects(), name]
					);
			}
			for (const field of category.styles) {
				const id = field.id;
				if (id.startsWith('animation-') || item === 'word-by-word-highlight') continue;
				const key = styleLabelId(id, speech);
				const title = getStyleName(id.endsWith('-time-ranges') ? 'time-ranges' : key, ll);
				const quran =
					/^(riwayah|mushaf-style|word-(translation|phonetics)|basmala|istiadha|show-decorative|decorative-brackets|show-verse|verse-number)/.test(
						id
					);
				const speechBrackets = speech && id.includes('decorative-brackets');
				const translated =
					speechBrackets ||
					(group === 'arabic' &&
						[
							'text-direction',
							'verse-number-use-translation-color',
							'verse-number-position',
							'verse-number-format',
							'verse-number-numeral-system'
						].includes(id));
				const prop: Route = {
					...route,
					group: translated ? 'translation' : route.group,
					field: id,
					kind:
						speechBrackets || ['salawat-as-symbol', 'text-orientation'].includes(id)
							? 'speech'
							: quran && id !== 'verse-number-use-translation-color'
								? 'recitation'
								: kind
				};
				add(
					prop,
					(item === 'verse-number' ? 'number:' : 'style:') + id,
					title,
					translated ? [e.translations(), name] : [name],
					getStyleDescription(key, ll)
				);
				if (field.valueType === 'composite')
					for (const child of composite) {
						if (!child.id.startsWith('animation-'))
							add(
								{ ...prop, group: 'composite', field: child.id },
								'child:' + id + ':' + child.id,
								getStyleName(child.id, ll),
								[name, title]
							);
					}
			}
		}
	}
	add({ area: anim, group: 'animationControls', field: 'css' }, 'word:css', s.wordStyles.css(), [
		s.wordStyles.title()
	]);
	for (const field of Object.keys(cameraControls)) {
		if (!['neighbors', 'past', 'future'].includes(field))
			add(
				{ area: anim, group: 'cameraControls', field },
				'camera:' + field,
				label('style.animationControls.camera' + field),
				[s.studio.scenes(), e.touchTimeline.inspector()]
			);
	}
	for (const field of [
		...Object.keys(designBounds),
		'color',
		'accent',
		'secondary',
		'borderColor',
		'borderEnabled'
	])
		add(
			{ area: anim, group: 'animationControls', field: 'design' + field },
			'design:' + field,
			label('style.animationControls.design' + field),
			[e.touchTimeline.inspector(), a.designLook()]
		);
	// Toutes les clés de l’inspecteur, y compris les réglages conditionnels masqués.
	const fields = animationFields(
		{ layer: maddStretch.layer, project: maddStretch },
		maddStretch.family,
		maddStretch
	);
	for (const key of [...Object.keys(fields), 'maddRate', 'maddCalculate', 'maddPreview']) {
		const madd = key.startsWith('madd');
		const id = 'style.animationControls.' + key;
		add(
			{
				area: anim,
				group: madd ? 'maddControls' : 'animationControls',
				field: key === 'maddRate' ? 'intensity' : key,
				kind: madd ? maddStretch.kind : undefined
			},
			id,
			label(id),
			[e.touchTimeline.inspector(), ...(madd ? [a.maddTitle()] : [])]
		);
	}
	for (const item of cameraKinds)
		add(
			{ area: anim, group: 'motion', item },
			'motion:' + item,
			label('style.animationControls.' + item),
			[a.cameraMotion()]
		);
	for (const [field, key] of Object.entries(freeCameraLabels))
		add(
			{ area: anim, group: 'motionControls', item: 'freeCamera', field },
			'freeCamera:' + field,
			label('style.animationControls.' + key),
			[a.cameraMotion(), label('style.animationControls.freeCamera')]
		);
	for (const item of environments)
		add({ area: anim, group: 'environment', item }, 'environment:' + item, a[item](), [
			a.cameraTab(),
			a.environment(),
			a[sceneCatalog[item].category]()
		]);
	for (const item of screenKinds) {
		const path = [screens.effects(), screens.screen(), screens[screenCatalogue[item].category]()];
		add({ area: anim, group: 'screen', item }, 'screen:' + item, screens[item](), path);
		for (const field of Object.keys(screenCatalogue[item].controls))
			add(
				{ area: anim, group: 'screen', item, field },
				'control:' + item + ':' + field,
				label('style.screens.' + field),
				[screens.effects(), screens.screen(), screens[item]()]
			);
	}
	section(
		{ area: anim, group: 'screen' },
		'style.screens.peace style.screens.winter style.screens.golden style.screens.nights style.screens.vintage style.screens.window',
		'style.screens.screen'
	);
	for (const item of [
		'intensity',
		'speed',
		'opacity',
		'seed',
		'color',
		'blend',
		'protect',
		'strength',
		'margin',
		'fadeIn',
		'fadeOut'
	] as const)
		add({ area: anim, group: 'screenControls' }, 'style.screens.' + item, screens[item](), [
			screens.effects(),
			screens.screen()
		]);
	section(
		{ area: anim, group: 'motionControls' },
		'style.animationControls.camZoom style.animationControls.camX style.animationControls.camY style.animationControls.camAngle style.animationControls.camHold style.animationControls.camEdge style.animationControls.camDamping style.animationControls.turnCount',
		'style.animationControls.cameraMotion'
	);
	section(
		{ area: anim, group: 'environmentControls' },
		'style.animationControls.backgroundMode style.animationControls.mediaParallax style.animationControls.ambient style.animationControls.ambientStrength style.animationControls.sceneFloor style.animationControls.scenePilot style.animationControls.sceneDust style.animationControls.sceneLight style.animationControls.followScene style.animationControls.camBrightness style.animationControls.camBlur',
		'style.animationControls.environment'
	);
	const families = [
		a.enter(),
		a.out(),
		a.loop(),
		...animationCategories
			.slice(3, 12)
			.map((k) => label('style.studio.' + (k === 'effects' ? 'filters' : k))),
		a.wholeSubtitle(),
		s.studio.scenes()
	];
	animationVariantCounts.forEach((count, family) => {
		for (let i = 0; i < count; i++)
			add(
				{
					area: anim,
					group: String(family),
					item: family + '-' + i,
					kind: isMadd(family, i) ? maddStretch.kind : undefined
				},
				'animation:' + family + '-' + i,
				label('style.animationNames.' + animationNameKey(family, i)),
				[families[family]]
			);
	});
	combinations.forEach((_, i) =>
		add(
			{ area: anim, group: 'preset', item: 'scene-' + i },
			'scene:' + i,
			label('style.animationNames.mix' + i),
			[e.presetsLabel()]
		)
	);
	for (const key of Object.keys(cameraCombinations))
		add(
			{ area: anim, group: 'preset', item: 'camera-' + key },
			'mix:' + key,
			label('style.animationControls.' + key),
			[e.presetsLabel()]
		);
	for (const [choice, title] of Object.entries({
		video: x.videoExportOption(),
		subtitles: x.subtitlesExportOption(),
		project: x.projectDataOption(),
		chapters: x.youtubeChaptersOption(),
		images: x.imageExportOption(),
		thumbnail: x.desk.thumbnail()
	})) {
		if (isAndroid && choice === 'images') continue;
		add(
			{
				area: output,
				choice: choice as Route['choice'],
				kind: ['chapters', 'thumbnail'].includes(choice) ? 'recitation' : undefined
			},
			'export:' + choice,
			title,
			[],
			choice === 'subtitles' ? 'srt vtt json captions' : ''
		);
	}
	section(
		{ area: output, choice: 'video', group: 'output' },
		'export.desk.resolution export.desk.fps export.videoCodec export.advancedSettings export.exportWithoutBackground export.transparentExportFormat export.exportFileName export.desk.folder export.desk.rate export.desk.keyframes export.addRandomBackground export.exportButton',
		'export.videoExportOption'
	);
	for (const key of ['export.oneVideoPerVerse', 'export.oneVideoPerSubtitle']) {
		add(
			{
				area: output,
				choice: 'video',
				group: 'output',
				kind: key === 'export.oneVideoPerVerse' ? 'recitation' : undefined
			},
			key,
			label(key),
			[ll.export.videoExportOption(), ll.export.advancedSettings()]
		);
	}
	if (!isAndroid)
		section(
			{ area: output, choice: 'video', group: 'output' },
			'export.desk.speed export.desk.encoder',
			'export.videoExportOption'
		);
	section(
		{ area: output, choice: 'video', group: 'range' },
		'export.exportRange export.startTime export.endTime export.addSkip export.addQuranCaptionPromotion',
		'export.videoExportOption'
	);
	section(
		{ area: output, choice: 'video', group: 'range', kind: 'recitation' },
		'export.verseRangeMode export.meaningRangeMode export.exportOnlyRecitation export.recitationMinimumSilence export.recitationCutMargin',
		'export.videoExportOption'
	);
	section(
		{ area: output, choice: 'subtitles', group: 'range' },
		'export.contentSelection export.arabicText export.includeVerseNumbers export.arabicTextFormat',
		'export.subtitlesExportOption'
	);
	section(
		{ area: output, choice: 'chapters', kind: 'recitation', group: 'range' },
		'export.chapterPerSurah export.chapterPerVerse export.chapterPerHizb export.chapterPerJuz export.chapterPerRub',
		'export.youtubeChaptersOption'
	);
	section(
		{ area: output, choice: 'project', group: 'range' },
		'export.exportProjectData export.exportProjectPackage export.exportSubtitlesJsonButton',
		'export.projectDataOption'
	);
	section(
		{ area: output, choice: 'thumbnail', kind: 'recitation', group: 'range' },
		'export.thumbnailTemplates export.blankCanvas export.thumbnailTranslationLanguage',
		'export.desk.thumbnail'
	);
	// Conserver les identifiants de recherche lors du déplacement d’un réglage.
	for (const [setting, title, item, keywords, id] of settingTargets(ll, compact))
		add(
			{ area: 'settings', setting, item },
			id ?? 'setting:' + setting + ':' + item,
			title,
			setting === 'telemetry' ? [label('settings.preferences.telemetry')] : [],
			keywords
		);
	for (const [setting, keys] of Object.entries({
		theme: 'settings.preferences.look',
		'default-values': 'settings.preferences.edit',
		'local-ai': 'settings.preferences.ai',
		backup: 'settings.preferences.data settings.exportAllProjects',
		telemetry: 'settings.preferences.telemetry',
		bug: 'settings.preferences.bug',
		idea: 'settings.preferences.idea',
		about: 'settings.preferences.help home.migration.fillPreviews',
		support: 'settings.preferences.support',
		resources: 'settings.preferences.files',
		'quran-foundation': 'settings.preferences.reflect'
	}))
		section({ area: 'settings', setting: setting as SettingTab }, keys);
	if (desktopShortcuts) {
		section({ area: 'settings', setting: 'shortcuts' }, 'settings.shortcuts');
		for (const [group, actions] of Object.entries(restoreShortcuts()))
			for (const item of Object.keys(actions)) {
				const help = ll.settings.shortcutUI.help as Record<string, () => string>;
				const desc = ll.settings.shortcutActionDesc as Record<string, () => string>;
				const title = ll.settings.shortcutAction as Record<string, () => string>;
				add(
					{ area: 'settings', setting: 'shortcuts', group: 'shortcut', item },
					'key:' + item,
					actionLabel(item),
					[ll.settings.shortcuts(), categoryLabel(group)],
					[
						item.replaceAll('_', ' '),
						actionDescription(item),
						title[item]?.(),
						help[item]?.(),
						desc[item]?.()
					].join(' ')
				);
			}
	}
	// Un résultat doit rester identifiable même si plusieurs panneaux utilisent le même nom.
	const names = new Set<string>();
	const repeated = new Set<string>();
	for (const { title } of entries) {
		if (names.has(title)) repeated.add(title);
		names.add(title);
	}
	const captions: Record<string, string> = {
		'style.screens.speed': copy.screenSpeed(),
		'style.animationControls.unit': copy.animationUnit(),
		'export.desk.speed': copy.encodingSpeed(),
		'tools.denoiseStrength': copy.denoiseStrength(),
		'tools.mediaSpeedScale': copy.mediaSpeedScale(),
		'editor.fetchButton': e.fetchTranslations(),
		'editor.captionDesk.marked': copy.markedSubtitles(),
		'editor.workspaceMedia.link': copy.importLink()
	};
	for (const entry of entries) {
		const { id, group, title, path } = entry;
		if (captions[id]) {
			entry.caption = captions[id];
			continue;
		}
		let context = path.at(-1);
		if (group === 'screenControls') context = copy.screenEffect();
		else if (group === 'motionControls') context = copy.motion();
		else if (group === 'cameraControls') context = s.studio.scenes();
		else if (group === 'animationControls' && context === e.touchTimeline.inspector())
			context = a.title();
		else if (group === 'audio') context = ll.status.audio();
		else if (id === 'editor.imageZoomEnd') context = e.animateImageZoom();
		else if (group === 'video' && path.length === 2 && id !== 'editor.animateImageZoom')
			context = ll.status.video();
		else if (group === 'recitation') context = e.workspaceMedia.recitation();
		else if (id === 'tools.mergeAcrossVerses') context = ll.tools.mergeAllSubtitles();
		else if (id === 'export.verseRangeMode' || id === 'export.meaningRangeMode')
			context = ll.export.exportRange();
		else if (
			!group?.endsWith('Controls') &&
			!repeated.has(title) &&
			!id.startsWith('control:') &&
			!(group === 'words' && entry.field) &&
			!['cut', 'video', 'trim', 'shift'].includes(group ?? '')
		)
			continue;
		if (context && !title.toLowerCase().includes(context.toLowerCase()))
			entry.caption = title.replace(/\s*:$/, '') + ' (' + context + ')';
	}
	return entries;
}
