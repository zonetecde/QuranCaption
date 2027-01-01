import { batchActionGroups, batchView } from '$lib/components/batch/batchView.svelte';
import { tick } from 'svelte';
import { studioLabels } from '$lib/components/projectEditor/tabs/styleEditor/studioLabels';
import { styleMergeSelection } from '$lib/components/projectEditor/tabs/styleEditor/visualMergeStyleUtils';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import { sceneCatalog, type EnvironmentKind } from '$lib/core/cameraMotion';
import type { StyleName } from '$lib/classes/styles';
import { AssetType, ProjectEditorTabs as Tabs, TrackType } from '$lib/classes/enums';
import LL from '$lib/i18n/i18n-svelte';
import type { Locales } from '$lib/i18n/i18n-types';
import { i18nObject } from '$lib/i18n/i18n-util';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { featureSearchLabels } from '$lib/i18n/shortcutKey';
import { globalState as state } from '$lib/runes/globalState.svelte';
import { display } from '$lib/runes/display.svelte';
import { isMobile } from '$lib/platform/capabilities';
import {
	inspector,
	textSelection,
	textStyle,
	transitionSelection
} from '$lib/editor/selection/textSelection.svelte';
import {
	animationScope,
	animationSlots,
	animationVariant,
	supportsAnimation,
	supportsVariant,
	animationFields
} from '$lib/editor/styles/animations';
import { animationDesign, isMadd } from '$lib/classes/styles/definitions/animations';
import ModalManager from '$lib/components/modals/ModalManager';
import { customTextClip } from '$lib/editor/styles/textTrackStyles';
import { highlightCategory } from '$lib/editor/styles/styleNavigation';
import { panelContext } from '$lib/components/projectEditor/panelContext.svelte';
import {
	inspectedMedia,
	inspectedTransition,
	linkAction
} from '$lib/components/projectEditor/timeline/timelineAssetClipboard.svelte';
import {
	animationUi,
	animationFilters,
	browseAnimation,
	inspectScreen,
	screenInstance,
	preferredAnimation
} from '$lib/components/projectEditor/tabs/animations/animationUi.svelte';
import { catalogue, type Destination } from './catalogue';
import { indexWords } from './rank';
export { rank } from './rank';

let cache:
	| { key: string; entries: Destination[]; index: ReturnType<typeof indexWords> }
	| undefined;

/** @param {Locales} lang Langue de l’interface. @param {boolean} compact Disposition. @param {boolean} speech Type de projet.
 * @returns {NonNullable<typeof cache>} Index partagé entre les ouvertures de la palette. */
export function prepare(lang: Locales, compact: boolean, speech: boolean) {
	const key = [lang, compact, speech].join('/');
	if (cache?.key === key) return cache;
	const entries = catalogue(get(LL), compact, speech);
	if (lang !== 'en') loadLocale('en');
	const english = lang === 'en' ? entries : catalogue(i18nObject('en'), compact, speech);
	return (cache = { key, entries, index: indexWords(entries, english) });
}

/** @param {string} context Espace ouvert. @param {string} [kind] Type de projet. @returns {string[]} Raccourcis utiles dans cette vue. */
export function suggestions(context: string, kind?: string) {
	if (!kind)
		return context === 'batch'
			? [
					'batch.importMedia',
					'batch.presetAction',
					'batch.exportBatch',
					'settings.preferences.look'
				]
			: [
					'home.newProject',
					'home.importProject',
					'home.migration.entry',
					'setting:theme:language',
					'settings.preferences.look',
					'settings.shortcuts'
				];
	return [
		...(context === Tabs.Animations
			? ['motion:shake', 'screen:rain']
			: context === Tabs.Translations
				? [
						'translations.addTranslation',
						kind === 'speech' ? 'translations.translateVideoWithAi' : 'editor.translationDesk.trim'
					]
				: context === Tabs.Export
					? ['export.desk.resolution', 'export:subtitles']
					: []),
		kind === 'speech' ? 'editor.speechToText.title' : 'editor.autoSegment',
		'style:font-size',
		'translations.addTranslation',
		'motion:shake',
		'export.desk.resolution',
		'editor.stockMedia',
		'setting:theme:language'
	];
}

/** @param {Destination} d Résultat consulté. @returns {string} Prérequis manquant, sans sélectionner un clip à la place de l’utilisateur. */
export function requirement(d: Destination): string {
	const t = featureSearchLabels(get(LL));
	const project = state.currentProject;
	if (d.area === 'settings' || d.area === 'monitor' || d.id === 'editor.manualAi.community')
		return '';
	if (d.group === 'batchMenu') return t.batchMenu();
	if (d.area === 'home') return !project && state.currentPage === 'home' ? '' : t.home();
	if (d.area === 'batch') {
		if (project || state.currentPage !== 'batch-workspace') return t.batch();
		const speech =
			state.userBatchDetails.find((b) => b.id === state.currentBatchId)?.kind === 'speech';
		if (d.item && !batchActionGroups(speech).some((group) => group.includes(d.item!)))
			return speech ? t.quranBatch() : t.speechBatch();
		return '';
	}
	if (d.kind && project?.kind !== d.kind) return t[d.kind]();
	if (!project) return t.project();
	if (d.group === 'customText' && !customTextClip(project, textSelection(project).layer ?? ''))
		return t.customText();
	if (d.group === 'merge' && !styleMergeSelection(project)) return get(studioLabels).mergeHint();
	if (state.shared.wbwEdit.active || state.presetLibrary.publishMode) return t.busy();
	if (d.id === 'editor.showTikTokOverlay' && !project.content.videoStyle.isPortrait())
		return t.portrait();
	if (d.id === 'editor.touchTimeline.splitKeepText') return t.split();
	if (d.id === 'editor.showWaveforms') return t.waveforms();
	if (d.id === 'editor.touchTimeline.link' && !linkAction()) return t.link();
	if (
		display.compact &&
		d.area === Tabs.Style &&
		['global', 'composite', 'misc'].includes(d.group!) &&
		state.getStylesState.selectedSubtitles.length
	)
		return get(LL).editor.cannotEditGlobalWithSelection();
	if (d.group === 'translation' && !state.getProjectTranslation.addedTranslationEditions.length)
		return t.edition();
	if (d.area === Tabs.VideoEditor) {
		if (d.group === 'media' && !inspectedMedia()) return t.media();
		if (d.group === 'video' && inspectedMedia()?.track.type !== TrackType.Video) return t.video();
		if (d.id === 'editor.animateImageZoom' || d.id === 'editor.imageZoomEnd') {
			const media = inspectedMedia();
			if (!media || project.content.getAssetById(media.clip.assetId)?.type !== AssetType.Image)
				return t.image();
		}
		if (d.group === 'audio' && inspectedMedia()?.track.type !== TrackType.Audio) return t.audio();
		if (d.group === 'cut' && !inspectedTransition()) return t.transition();
	}
	if (
		d.group === 'motionControls' &&
		!project.content.cameraMotion.some((m) => !d.item || m.kind === d.item)
	)
		return t.motionRequired();
	if (d.group === 'screenControls' && !Object.keys(project.content.screenEffects).length)
		return t.screenRequired();
	return '';
}

/** @param {Destination} d Carte ou propriété. @returns {string} Sélecteur de la cible après montage de la vue. */
function animation(d: Destination): string {
	const project = state.currentProject!;
	const styles = state.getStylesState;
	const { group, item, field } = d;
	const screen = group === 'screen' || group === 'screenControls';
	const environment = group === 'environment' || group === 'environmentControls';
	const motion = group === 'motion' || group === 'motionControls';
	const control = group?.endsWith('Controls');
	const selection = textSelection(project);
	const current = selection.layer && selection.layer !== 'global' ? selection.layer : 'arabic';
	if (group === 'animationControls' || group === 'maddControls' || group === 'cameraControls') {
		for (const layer of new Set([
			current,
			'arabic',
			...state.getProjectTranslation.addedTranslationEditions.map((e) => e.name)
		])) {
			const scope = animationScope(project, layer);
			const slots = animationSlots(scope);
			const match = preferredAnimation(
				slots.filter(({ family, animation, paused }) => {
					if (!animation || animationVariant(family, animation) === 'cut') return false;
					if (group === 'cameraControls') return family === 13;
					if (family === 13 || paused) return false;
					if (field === 'css') return family === 11 && animation.variant === 12;
					if (d.group === 'maddControls')
						return (
							isMadd(family, animation.variant) && supportsVariant(scope, family, animation.variant)
						);
					const fields = animationFields(scope, family, animation);
					return (
						fields[field as keyof typeof fields] ||
						(field?.startsWith('design') &&
							field.slice(6) in (animationDesign(family, animation.variant) ?? {}))
					);
				})
			);
			if (!match?.animation) continue;
			selection.layer = layer;
			browseAnimation(match.family, true, 'text');
			styles.compactAnimationInspector = true;
			animationUi.variant = match.animation.variant;
			return (
				'[data-slot="' +
				match.family +
				'"][data-variant="' +
				match.animation.variant +
				'"] [data-field="' +
				field +
				'"]'
			);
		}
		return '';
	}
	const family = motion
		? -2
		: environment
			? 13
			: screen
				? 3
				: group === 'preset'
					? -1
					: Number(group ?? 0);
	if (screen && field && item) {
		const active = screenInstance(project, item);
		if (active) {
			inspectScreen(project, active);
			return '[data-screen-field="' + field + '"]';
		}
	}
	if (!motion && !environment && !screen) {
		const scope = animationScope(project, current);
		if (
			!supportsAnimation(scope, Math.max(0, family)) ||
			(family >= 0 && item && !supportsVariant(scope, family, Number(item.split('-')[1])))
		)
			selection.layer = 'arabic';
	}
	browseAnimation(family, true, environment ? 'environment' : screen ? 'screen' : 'text');
	if (environment && item) {
		const memory = panelContext(project, 'environment-library');
		if (
			memory.criteria &&
			memory.criteria !== 'allScenes' &&
			memory.criteria !== sceneCatalog[item as EnvironmentKind].category
		)
			memory.criteria = 'allScenes';
	}
	if (control) {
		styles.compactAnimationInspector = true;
		if (motion && item === 'freeCamera' && field) {
			const stack = project.content.cameraMotion;
			if (stack[styles.cameraIndex]?.kind !== item)
				styles.cameraIndex = stack.findIndex((m) => m.kind === item);
			return '[data-free-field="' + field + '"]';
		}
		return '';
	}
	if (!item) return '';
	if (screen) return '[data-screen="' + item + '"]';
	return (
		'button[data-animation="' +
		(motion ? 'motion:' : environment ? 'environment:' : '') +
		item +
		'"]'
	);
}

/** @param {Destination} d Propriété ou modèle. @returns {Promise<string>} Repère dans l’inspecteur actif. */
async function style(d: Destination): Promise<string> {
	const project = state.currentProject!;
	const styles = state.getStylesState;
	const { group, item, field } = d;
	const effects = group === 'effect' || group === 'words';
	const editions = state.getProjectTranslation.addedTranslationEditions;
	const selected = editions.find((e) => e.name === textSelection(project).layer);
	const global = group === 'global' || group === 'composite' || group === 'misc';
	styles.searchQuery = '';
	styles.compactStyleTimeline = false;
	styles.compactStyleInspector = true;
	transitionSelection.current = undefined;
	inspector.effectKey = undefined;
	if (group === 'customText') {
		styles.currentPanel = 'essentials';
		return '[data-style="' + field + '"]';
	}
	if (group === 'merge') {
		styles.libraryTab = 'effects';
		styles.currentPanel = 'merge';
		return '#style-panel-merge';
	}
	if (group === 'presets' || group === 'elements') {
		if (group === 'elements') textSelection(project).layer = 'global';
		styles.currentPanel = group;
		styles.libraryTab = group;
		return group === 'elements' ? '.elements' : '.library';
	}
	if (effects) {
		if (group === 'words' || d.kind || !selected) textSelection(project).layer = 'arabic';
		await tick();
		if (project !== state.currentProject) return '';
		Object.assign(panelContext(project, 'style-effects'), {
			query: '',
			gallery: d.id.startsWith('look:')
		});
		styles.libraryTab = 'effects';
		styles.currentPanel = 'effect';
		styles.effectCategory = item ?? 'word-by-word-highlight';
		if (d.id.startsWith('look:')) return '[data-effect="' + CSS.escape(field!) + '"]';
		if (group === 'words') return d.id === 'style.wordStyles.title' ? '[data-word-inspector]' : '';
		if (field) inspector.effectKey = field as StyleName;
		return field
			? '[data-effect-property="' + field + '"],[data-style="' + field + '"]'
			: item
				? '[data-effect-group="' + item + '"]'
				: '';
	}
	if (!item && group !== 'misc') return '';
	styles.compactStyleInspector = true;
	styles.libraryTab = 'effects';
	if (!global && styles.effectCategory === 'word-by-word-highlight')
		styles.effectCategory = 'background';
	if (
		group === 'translation' ||
		(group === 'arabic' &&
			!d.kind &&
			selected &&
			field &&
			textStyle(project, selected.name, field as StyleName))
	) {
		const edition =
			selected ??
			editions.find((e) => e.name === styles.currentSelectionTranslation) ??
			editions[0];
		highlightCategory(project, 'translation', edition.name);
		if (field === 'verse-number-use-translation-color' || field?.includes('decorative-brackets'))
			styles.currentSelectionTranslationContent = project.kind === 'speech' ? 'quran' : 'normal';
	} else {
		if (!global) styles.currentSelectionArabic = 'arabic';
		highlightCategory(project, global ? 'global' : 'arabic', item ?? 'general');
	}
	await tick();
	if (project !== state.currentProject) return '';
	if (group === 'misc') {
		styles.currentPanel = 'misc';
		return '#style-panel-misc';
	}
	const parent = group === 'composite' ? d.id.split(':')[1] : undefined;
	inspector.keyframe = { id: field!, parent };
	styles.scrollAndHighlight = item!;
	return (
		(parent ? '[data-style="' + parent + '"] ' : '') +
		'[data-style="' +
		field +
		'"], [data-property="' +
		field +
		'"]'
	);
}

/** @param {Destination} d Choix de la palette. @returns {Promise<boolean>} Vrai si la cible a été révélée sans exécuter la commande. */
export async function reveal(d: Destination): Promise<boolean> {
	const project = state.currentProject,
		ui = state.uiState;
	const t = featureSearchLabels(get(LL));
	if (requirement(d)) return false;
	const modal = Array.from(
		document.querySelectorAll<HTMLElement>(
			'dialog[open],.modal-wrapper:not(:has([data-settings-content],.drawer))'
		)
	).findLast((el) => el.getClientRects().length);
	if (modal) {
		const found = findLabel(modal, d.title);
		if (found && highlight(found)) return true;
		toast(t.busy());
		return false;
	}
	let selector = '',
		scope = 'main';
	let filters: ReturnType<typeof panelContext> | undefined;
	let panel: typeof state.uiState.searchPanel = '';
	ui.showExportMonitor = d.area === 'monitor';
	ui.isSettingsOpen = d.area === 'settings';
	if (d.area === 'settings') {
		if (!d.setting) return false;
		ui.openSettingsSectionDirectly = true;
		ui.settingsTab = d.setting;
		panel = 'preferences';
		scope = '[data-settings-content]';
		selector =
			d.group === 'shortcut'
				? '[data-shortcut="' + d.item + '"]'
				: d.item
					? '[data-setting="' + d.item + '"]'
					: '';
	} else if (d.area === 'monitor') {
		scope = '[aria-labelledby="export-monitor-title"]';
		if (d.id === 'exporterMonitor.history' || d.id === 'exporterMonitor.youtubeGenerate')
			panel = 'history';
		if (d.id === 'exporterMonitor.queue') panel = 'queue';
	} else if (d.area === 'batch') {
		if (d.item) {
			batchView(state.currentBatchId).category = d.group!;
			panel = 'catalog';
			selector = '.workspace [data-command="' + d.item + '"]';
		} else panel = 'variants';
		scope = '.workspace';
	} else if (d.area === 'home') {
		if (d.group === 'people') panel = 'people';
		if (d.id === 'home.library.starred' || d.id === 'editor.batches') panel = 'explorer';
		if (d.group === 'migration') {
			panel = 'migration';
			selector = '#dialog-heading';
		}
		if (d.id === 'home.newProject' || d.id === 'home.speech' || d.id === 'batch.newBatch') {
			panel =
				d.id === 'home.speech'
					? 'newSpeech'
					: d.id === 'home.newProject'
						? 'newProject'
						: 'newBatch';
			selector = '.creation .modal-surface header,.creation [role=group],.creation legend';
		}
		scope = d.group === 'migration' ? '.modal-wrapper' : 'body';
	} else if (d.area === 'tools' && (d.group || d.audioEffect)) {
		// Ces fenêtres attendent une validation explicite avant tout traitement.
		if (d.audioEffect) void ModalManager.audioEffectsModal(undefined, d.audioEffect);
		else if (d.group === 'shift') void ModalManager.shiftSubtitlesModal();
		else if (d.group === 'hifz') void ModalManager.hifzRepetitionModal();
		else if (d.group === 'speed') void ModalManager.mediaSpeedModal();
		else if (d.group === 'trim') void ModalManager.audioCutterModal();
		scope = 'body > .modal-wrapper';
		const deadline = performance.now() + 1500;
		while (
			!document.querySelector(scope) &&
			project === state.currentProject &&
			performance.now() < deadline
		)
			await new Promise(requestAnimationFrame);
	} else if (d.area === 'shell' || d.area === 'tools') {
		if (d.area === 'tools') panel = 'menu';
		else if (
			[
				'home.searchProject',
				'editor.workspaceMedia.rename',
				'editor.workspaceMedia.reset'
			].includes(d.id)
		)
			panel = 'projectMenu';
		scope = d.area === 'tools' ? '#tools-popover' : 'header';
		selector =
			d.id === 'editor.manualAi.community'
				? '#qc-assistant'
				: d.id === 'tools.mergeAcrossVerses'
					? '#tools-popover .panel-select'
					: '';
	} else if (project) {
		const editor = project.projectEditorState;
		editor.videoPreview.isFullscreen = false;
		editor.currentTab = d.area;
		if (d.area === Tabs.Export) editor.export.selectedChoice = d.choice ?? 'video';
		await tick();
		if (state.currentProject !== project) return false;
		const { group } = d;
		if (!group && !d.choice)
			selector =
				d.area !== Tabs.Export
					? '[data-tab][aria-current=page]'
					: isMobile && display.compact
						? 'nav.exporting [aria-current="page"]'
						: '#export-mode';
		else {
			inspector.open = true;
			inspector.libraryOpen = true;
			editor.videoPreview.showLayers = false;
			if (d.area === Tabs.Animations) {
				selector = animation(d);

				if (group?.endsWith('Controls') || selector.startsWith('[data-screen-field')) {
					scope = display.compact ? '.panel-start' : '.panel-end';
					Object.assign(animationFilters(project), { query: '', gallery: false });
				} else if (selector) {
					filters = animationFilters(project);
					filters.gallery = true;
				}
			}
			if (d.area === Tabs.Style) {
				if (group === 'preview') {
					state.getStylesState.compactStyleInspector = false;
					selector =
						d.id === 'editor.showAlignmentGrid' ? '[data-preview-grid]' : '[data-preview-safe]';
				} else selector = await style(d);
				if (group === 'effect') filters = panelContext(project, 'style-effects');
				if (group === 'words' && d.field) scope = '[data-word-inspector]';
			}
			if (d.area === Tabs.SubtitlesEditor) {
				editor.subtitlesEditor.showTools = !['speech', 'workspace', 'inspector'].includes(group!);
				editor.subtitlesEditor.tool = group === 'wbw' || group === 'rules' ? group : null;
				panel =
					group === 'list'
						? 'list'
						: group === 'workspace'
							? [
									'editor.captionDesk.preset',
									'editor.splitAutomaticallyAtWord',
									'editor.touchTimeline.splitByWords'
								].includes(d.id)
								? 'words'
								: 'display'
							: 'settings';
				scope =
					display.compact && group !== 'workspace'
						? '.drawer'
						: panel === 'settings'
							? '.panel-end'
							: panel === 'list'
								? '.panel-start'
								: '.panel-center';
			}
			if (d.area === Tabs.Translations) {
				editor.translationsEditor.hideSettings = false;
				if (d.id === 'editor.translationDesk.ignoreIssue') selector = '.card button.issue';
				if (d.id === 'editor.translationDesk.reportIssue') selector = '.card button.report';
				panelContext(project, 'translation-reading').collapsed = false;
				panel = group === 'workspace' ? '' : group === 'tools' ? 'tools' : 'settings';
				scope = display.compact && panel ? '.drawer' : panel ? '.panel-end' : '.panel-center';
			}
			if (d.area === Tabs.Export) {
				if (d.id === 'export.addSkip') selector = '.export-desk .add';
				if (d.id === 'export.desk.folder') selector = '.export-desk .destination';
				if (!group) selector = 'nav.exporting [aria-current="page"]';
			}
			if (d.area === Tabs.VideoEditor) {
				if (d.id === 'editor.workspaceMedia.projectFiles') {
					document
						.querySelector<HTMLButtonElement>('.bin .import button[aria-haspopup=menu]')
						?.click();
					scope = '[role=menu]';
				} else if (
					display.compact &&
					display.orientation === 'portrait' &&
					(group === 'tracks' || d.id === 'editor.workspaceMedia.addTrack')
				) {
					if (d.id === 'editor.touchTimeline.freeTrack') {
						editor.showTextLibrary = true;
						panelContext(project, 'text-templates').query = '';
						panel = 'library';
					} else panel = 'tools';
					scope = '.dock';
				} else if (d.id === 'editor.nativePreview.playbackQuality' || group === 'tracks') {
					// Seuls les deux boutons d’ouverture de menus sont sollicités.
					const trigger =
						group === 'tracks'
							? 'button.add[aria-haspopup=menu]'
							: '.preview-settings,.preview-options button.format';
					document.querySelector<HTMLButtonElement>(trigger)?.click();
					scope = '[role=menu]';
				} else if (group === 'transition' || group === 'text') {
					editor.showTextLibrary = group === 'text';
					filters = panelContext(
						project,
						editor.showTextLibrary ? 'text-templates' : 'transitions'
					);
					if (
						group === 'transition' &&
						d.item &&
						!state.settings!.transitionSettings.favorites.includes(d.item)
					)
						filters.favorites = false;
					panel = 'library';
					selector =
						group === 'text'
							? '[data-text-template="' + d.item + '"]'
							: '[data-transition-effect="' + d.item + '"]';
				} else if (group === 'video' || group === 'media' || group === 'audio' || group === 'cut') {
					editor.browseMedia = false;
					panel = 'inspect';
					scope = '.dock';
					if (d.id === 'editor.nativePreview.key') selector = '[data-property="chroma"]';
					if (d.field)
						selector = '.dock [data-property="' + (d.field === 'scale' ? 'zoom' : d.field) + '"]';
				} else if (
					group === 'project' ||
					group === 'recitation' ||
					group === 'link' ||
					group === 'stock'
				) {
					if (group !== 'project' || display.compact) {
						editor.mediaSource = group;
						editor.browseMedia = true;
						panel =
							group === 'stock' &&
							['export.orientation', 'home.duration', 'common.resolutionLabel'].includes(d.id)
								? 'stockFilters'
								: 'media';
					}
					scope = group === 'project' ? '.bin' : '.media-dock';
					if (d.id === 'editor.workspaceMedia.fromDevice')
						selector = display.compact ? '.bin .device' : '.bin .import button';
					if (d.id === 'editor.workspaceMedia.search') selector = '.bin input[type=search]';
				}
			}
		}
	}
	ui.searchPanel = panel;
	await tick();
	ui.searchPanel = '';
	await tick();
	await new Promise(requestAnimationFrame);
	if (project !== state.currentProject) return false;
	const root = document.querySelector<HTMLElement>(scope) ?? document.body;
	// Laisser d’abord la bibliothèque appliquer ses propres critères de recherche.
	let target = selector ? document.querySelector<HTMLElement>(selector) : undefined;
	if (!target && selector && filters?.query) {
		filters.query = '';
		await tick();
		if (project !== state.currentProject) return false;
		target = document.querySelector<HTMLElement>(selector);
	}
	if (!target && selector && d.area === Tabs.Style && state.getStylesState.searchQuery) {
		state.getStylesState.searchQuery = '';
		await tick();
		target = document.querySelector<HTMLElement>(selector);
	}
	if (
		!target &&
		d.area === Tabs.Style &&
		d.field &&
		['global', 'arabic', 'translation', 'composite'].includes(d.group!)
	) {
		// La recherche locale de l’inspecteur peut afficher une dépendance inactive sans l’activer.
		state.getStylesState.searchQuery = d.field;
		await tick();
		target = document.querySelector<HTMLElement>(selector);
		if (!target) state.getStylesState.searchQuery = '';
	}
	if (!target && d.group === 'maddControls') {
		const labels = get(LL).style.animationControls;
		const dependency =
			d.field === 'maddReturn'
				? 'maddEnd'
				: d.field === 'maddReveal'
					? 'maddVisible'
					: 'maddCalculate';
		const control =
			selector &&
			document.querySelector<HTMLElement>('[data-slot] [data-field="' + dependency + '"]');
		if (control) highlight(control);
		toast((control ? labels[dependency]() : labels.maddTitle()) + ' — ' + t.prerequisite());
		return false;
	}
	target ??= findLabel(root, d.title);
	if (target && highlight(target)) {
		if (d.group === 'screen' && d.field && target.dataset.screen)
			toast(d.path.at(-1) + ' — ' + t.effect());
		if (target.closest('[inert]') || target.matches(':disabled')) {
			if (
				d.area === Tabs.Translations &&
				!state.getProjectTranslation.addedTranslationEditions.length
			)
				toast(t.edition());
			else toast(t.hidden());
		}
		return true;
	}
	if (d.area === 'settings' && !d.item && root !== document.body && highlight(root)) return true;
	if (d.group?.endsWith('Controls')) {
		const hint =
			d.group === 'motionControls'
				? t.motionRequired()
				: d.group === 'environmentControls'
					? t.environmentRequired()
					: d.group === 'cameraControls'
						? t.cameraRequired()
						: d.group === 'screenControls'
							? t.screenRequired()
							: t.animationRequired();
		toast(hint);
		return false;
	}
	const ll = get(LL);
	const prerequisite =
		d.group === 'words'
			? d.path[2]
			: (
					{
						'editor.translationDesk.ignoreIssue': ll.editor.translationDesk.issues(),
						'editor.translationDesk.reportIssue': ll.editor.translationDesk.communityStatus(),
						'export.addSkip': ll.export.exportRange(),
						'export.transparentExportFormat': ll.export.exportWithoutBackground(),
						'export.desk.speed': ll.export.desk.encoder(),
						'export.recitationMinimumSilence': ll.export.exportOnlyRecitation(),
						'export.recitationCutMargin': ll.export.exportOnlyRecitation(),
						'style:decorative-brackets-font-family':
							ll.editor.styleName['show-decorative-brackets'](),
						'style:max-height': ll.editor.styleName['fit-text-to-box'](),
						'style:vertical-text-alignment': ll.editor.styleName['fit-text-to-box'](),
						'editor.computeTimestamps': ll.editor.localTimingTitle(),
						'editor.computeMissingTimings': ll.editor.localTimingTitle()
					} as Record<string, string>
				)[d.id];
	if (prerequisite) {
		const control = findLabel(root, prerequisite);
		if (control) highlight(control);
		toast(prerequisite + ' — ' + t.prerequisite());
		return false;
	}
	if (
		d.group === 'inspector' ||
		/^style:(basmala|istiadha)/.test(d.id) ||
		d.id === 'editor.splitAutomaticallyAtWord'
	) {
		toast(t.subtitle());
		return false;
	}
	if (d.group === 'words') {
		toast(t.wordRequired());
		return false;
	}
	const parent =
		d.item && d.area === Tabs.Style
			? document.querySelector<HTMLElement>('[data-category="' + d.item + '"]')
			: null;
	if (parent) highlight(parent);
	toast(t.hidden());
	return false;
}

/** @param {HTMLElement} root Panneau monté. @param {string} label Libellé de la commande.
 * @returns {HTMLElement | undefined} Contrôle ou titre associé, sans consulter les valeurs saisies. */
function findLabel(root: HTMLElement, label: string): HTMLElement | undefined {
	const nodes = root.querySelectorAll<HTMLElement>(
		'#tools-popover div,.heading,button,label,summary,h2,h3,h4,strong,span,p,small,b,dt,.word-size,.btn-icon,[role=menuitem],[title],[aria-label],[placeholder]'
	);
	for (const node of nodes) {
		if (
			node.closest('[hidden],.find') ||
			(!node.getClientRects().length && !node.closest('details:not([open])'))
		)
			continue;
		if (
			[node.title, node.getAttribute('aria-label'), node.getAttribute('placeholder')].some(
				(s) => s === label || s?.startsWith(label + ' ')
			) ||
			Array.from(node.childNodes).some(
				(n) =>
					n.nodeType === Node.TEXT_NODE &&
					n.textContent?.trim().replace(/^[＋✓]\s*|\s*\($/g, '') === label
			)
		)
			return (
				node.closest<HTMLElement>('button,label,summary,.setting,.property,[role=menuitem]') ?? node
			);
	}
}

/** @param {HTMLElement} node Cible montée. @returns {boolean} La commande est affichée et mise en évidence. */
function highlight(node: HTMLElement): boolean {
	for (let el: HTMLElement | null = node; el; el = el.parentElement)
		if (el instanceof HTMLDetailsElement) el.open = true;
	if (!node.getClientRects().length) return false;
	node.scrollIntoView({ block: 'center', inline: 'nearest' });
	node.animate(
		[
			{
				outline: '2px solid var(--accent-primary)',
				outlineOffset: '-2px',
				boxShadow: 'inset 0 0 0 4px color-mix(in srgb,var(--accent-primary) 24%,transparent)',
				offset: 0
			},
			{ outline: '2px solid var(--accent-primary)', outlineOffset: '-2px', offset: 0.65 },
			{ outline: '2px solid transparent', outlineOffset: '-2px', boxShadow: 'none' }
		],
		{ duration: 1900, easing: 'ease-out' }
	);
	return true;
}
