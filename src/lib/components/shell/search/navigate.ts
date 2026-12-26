import { batchActionGroups, batchView } from '$lib/components/batch/batchView.svelte';
import { tick } from 'svelte';
import { get } from 'svelte/store';
import toast from 'svelte-5-french-toast';
import type { StyleName } from '$lib/classes/styles';
import { AssetType, ProjectEditorTabs as Tabs, TrackType } from '$lib/classes/enums';
import LL from '$lib/i18n/i18n-svelte';
import type { Locales } from '$lib/i18n/i18n-types';
import { i18nObject } from '$lib/i18n/i18n-util';
import { loadLocale } from '$lib/i18n/i18n-util.sync';
import { featureSearchLabels } from '$lib/i18n/shortcutKey';
import { globalState as state } from '$lib/runes/globalState.svelte';
import { display } from '$lib/runes/display.svelte';
import {
	inspector,
	textSelection,
	transitionSelection
} from '$lib/editor/selection/textSelection.svelte';
import {
	animationScope,
	animationCategories,
	getAnimation,
	animationFields
} from '$lib/editor/styles/animations';
import {
	animationDesign,
	animationList,
	animationKeys
} from '$lib/classes/styles/definitions/animations';
import ModalManager from '$lib/components/modals/ModalManager';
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
	inspectScreen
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
	if (state.shared.wbwEdit.active || state.presetLibrary.publishMode) return t.busy();
	if (d.id === 'editor.showTikTokOverlay' && !project.content.videoStyle.isPortrait())
		return t.portrait();
	if (d.id === 'editor.touchTimeline.splitKeepText') return t.split();
	if (d.id === 'editor.showWaveforms') return t.waveforms();
	if (d.id === 'editor.touchTimeline.link' && !linkAction()) return t.link();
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
	if (d.group === 'motionControls' && !project.content.cameraMotion.length)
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
	styles.compactAnimationTimeline = false;
	styles.compactAnimationInspector = false;
	const screen = group === 'screen' || group === 'screenControls';
	const environment = group === 'environment' || group === 'environmentControls';
	const motion = group === 'motion' || group === 'motionControls';
	const control = group?.endsWith('Controls');
	if (group === 'animationControls' || group === 'cameraControls') {
		const scope = animationScope(project, 'arabic');
		const field = d.field ?? d.id.split('.').at(-1)!;
		textSelection(project).layer = 'arabic';
		const slots = animationKeys.flatMap((_, i) =>
			animationList(getAnimation(scope, i)).map((animation) => ({ i, animation }))
		);
		const match = slots.find(({ i, animation }) => {
			if (field === 'css')
				return animationCategories[i] === 'word-by-word-highlight' && animation.variant === 12;
			if (group === 'cameraControls') return i === 13;
			if (i === 13) return false;
			const fields = animationFields(scope, i, animation);
			return (
				fields[field as keyof typeof fields] ||
				(field.startsWith('design') &&
					field.slice(6) in (animationDesign(i, animation.variant) ?? {}))
			);
		});
		browseAnimation(match?.i ?? (group === 'cameraControls' ? 13 : 0));
		if (!match) return '';
		panelContext(project, 'animation-inspector').query = '';
		styles.compactAnimationInspector = true;
		animationUi.variant = match.animation.variant;
		return '[data-slot] [data-field="' + field + '"]';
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
	if (!motion && !environment && !screen) textSelection(project).layer = 'arabic';
	browseAnimation(family);
	if (screen) styles.screenMode = true;
	if (environment) {
		styles.environmentTab = true;
		panelContext(project, 'environment-library').criteria = 'allScenes';
	}
	const filters = animationFilters(project);
	filters.query = '';
	filters.favorites = false;
	if (screen && field) {
		const active = Object.entries(project.content.screenEffects).find(([, fx]) => fx.kind === item);
		if (active) {
			inspectScreen(project, active[0]);
			return '';
		}
	}
	if (control) {
		styles.compactAnimationInspector = true;
		return '';
	}
	if (!item) return '';
	if (screen) return '[data-screen="' + item + '"]';
	return (
		'[data-animation="' + (motion ? 'motion:' : environment ? 'environment:' : '') + item + '"]'
	);
}

/** @param {Destination} d Propriété ou modèle. @returns {Promise<string>} Repère dans l’inspecteur actif. */
async function style(d: Destination): Promise<string> {
	const project = state.currentProject!;
	const styles = state.getStylesState;
	const { group, item, field } = d;
	const effects = group === 'effect' || group === 'words';
	const global = group === 'global' || group === 'composite' || group === 'misc';
	styles.compactStyleTimeline = false;
	styles.compactStyleInspector = false;
	styles.searchQuery = '';
	transitionSelection.current = undefined;
	inspector.effectKey = undefined;
	styles.currentSelectionArabic = 'arabic';
	if (group === 'presets' || group === 'elements') {
		styles.libraryTab = group;
		return '.library .panel-tabs [aria-pressed=true]';
	}
	if (effects) {
		textSelection(project).layer = 'arabic';
		await tick();
		if (project !== state.currentProject) return '';
		panelContext(project, 'style-effects').query = '';
		styles.libraryTab = 'effects';
		styles.effectCategory = item ?? 'word-by-word-highlight';
		if (d.id.startsWith('look:')) return '[data-effect="' + field + '"]';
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
	if (display.compact && global) styles.selectedSubtitles = [];
	styles.libraryTab = global ? 'elements' : 'effects';
	if (!global && styles.effectCategory === 'word-by-word-highlight')
		styles.effectCategory = 'background';
	if (group === 'translation') {
		const edition = state.getProjectTranslation.addedTranslationEditions[0];
		highlightCategory(project, 'translation', edition.name);
	} else highlightCategory(project, global ? 'global' : 'arabic', item ?? 'general');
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

/** @param {Destination} d Choix de la palette. @returns {Promise<void>} Ouvre uniquement les vues et déplie les sections. */
export async function reveal(d: Destination): Promise<void> {
	const project = state.currentProject,
		ui = state.uiState;
	const t = featureSearchLabels(get(LL));
	if (requirement(d)) return;
	const modal = Array.from(
		document.querySelectorAll<HTMLElement>(
			'dialog[open],.modal-wrapper:not(:has([data-settings-content],.drawer))'
		)
	).findLast((el) => el.getClientRects().length);
	if (modal) {
		const found = findLabel(modal, d.title);
		if (!found || !highlight(found)) toast(t.busy());
		return;
	}
	let selector = '',
		scope = 'main';
	let panel: typeof state.uiState.searchPanel = '';
	ui.showExportMonitor = d.area === 'monitor';
	ui.isSettingsOpen = d.area === 'settings';
	if (d.area === 'settings') {
		if (!d.setting) return;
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
		if (d.id === 'exporterMonitor.history') panel = 'history';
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
					? '#tools-popover select'
					: '';
	} else if (project) {
		const editor = project.projectEditorState;
		editor.videoPreview.isFullscreen = false;
		editor.currentTab = d.area;
		if (d.area === Tabs.Export) editor.export.selectedChoice = d.choice ?? 'video';
		await tick();
		if (state.currentProject !== project) return;
		const { group } = d;
		if (!group && !d.choice)
			selector = d.area === Tabs.Export ? '#export-mode' : '[data-tab][aria-current=page]';
		else {
			inspector.open = true;
			inspector.libraryOpen = true;
			editor.videoPreview.showLayers = false;
			if (d.area === Tabs.Animations) {
				selector = animation(d);
				if (group?.endsWith('Controls') || (group === 'screen' && d.field && !selector))
					scope = display.compact ? '.panel-start' : '.panel-end';
			}
			if (d.area === Tabs.Style) {
				if (group === 'preview') {
					state.getStylesState.compactStyleInspector = false;
					selector =
						d.id === 'editor.showAlignmentGrid' ? '[data-preview-grid]' : '[data-preview-safe]';
				} else selector = await style(d);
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
				panelContext(project, 'translation-reading').collapsed = false;
				panel = group === 'workspace' ? '' : group === 'tools' ? 'tools' : 'settings';
				scope = display.compact && panel ? '.drawer' : panel ? '.panel-end' : '.panel-center';
			}
			if (d.area === Tabs.Export) {
				panel = group === 'range' ? 'range' : 'output';
				if (d.id === 'export.addSkip') selector = '.export-desk .add';
				if (d.id === 'export.desk.folder') selector = '.export-desk .destination';
				if (!group)
					selector = display.compact
						? 'nav.exporting select'
						: 'nav.exporting [aria-current="page"]';
			}
			if (d.area === Tabs.VideoEditor) {
				if (d.id === 'editor.workspaceMedia.projectFiles') {
					document
						.querySelector<HTMLButtonElement>('.bin .import button[aria-haspopup=menu]')
						?.click();
					scope = '[role=menu]';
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
					const filters = panelContext(
						project,
						editor.showTextLibrary ? 'text-templates' : 'transitions'
					);
					filters.query = '';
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
					if (d.id === 'editor.workspaceMedia.fromDevice') selector = '.bin .import button';
				}
			}
		}
	}
	ui.searchPanel = panel;
	await tick();
	ui.searchPanel = '';
	await tick();
	await new Promise(requestAnimationFrame);
	if (project !== state.currentProject) return;
	const root = document.querySelector<HTMLElement>(scope) ?? document.body;
	let target = selector ? document.querySelector<HTMLElement>(selector) : undefined;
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
		return;
	}
	if (d.area === 'settings' && !d.item && root !== document.body && highlight(root)) return;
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
		return;
	}
	const ll = get(LL);
	const prerequisite =
		d.group === 'words'
			? d.path[2]
			: (
					{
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
		return;
	}
	if (
		d.group === 'inspector' ||
		/^style:(basmala|istiadha)/.test(d.id) ||
		d.id === 'editor.splitAutomaticallyAtWord'
	) {
		toast(t.subtitle());
		return;
	}
	if (d.group === 'words') {
		toast(t.wordRequired());
		return;
	}
	const parent =
		d.item && d.area === Tabs.Style
			? document.querySelector<HTMLElement>('[data-category="' + d.item + '"]')
			: null;
	if (parent) highlight(parent);
	toast(t.hidden());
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
