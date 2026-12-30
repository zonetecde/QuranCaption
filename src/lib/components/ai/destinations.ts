import { panelContext } from '$lib/components/projectEditor/panelContext.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { desktopShortcuts, isWindows } from '$lib/platform/capabilities';
import { preferences } from '$lib/i18n/preferences';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
import { navigation } from '$lib/components/projectEditor/tabs/translationsEditor/navigation.svelte';
import ModalManager from '$lib/components/modals/ModalManager';
import { translationLock } from '$lib/editor/translations/translationEdits';
import { inspector } from '$lib/editor/selection/textSelection.svelte';
import { effectGroups } from '$lib/editor/styles/styleEffects';
import { display } from '$lib/runes/display.svelte';
import { tick } from 'svelte';
import { goToSubtitleClip } from '$lib/services/subtitles/SubtitleNavigation';
import { highlightCategory } from '$lib/editor/styles/styleNavigation';
import { ProjectEditorTabs } from '$lib/classes/enums';
import type { Project } from '$lib/classes/project/Project';
type Section = typeof globalState.uiState.settingsTab;

/** @returns {Partial<Record<Section, string>>} Chemins disponibles dans les paramètres de cet appareil. */
export function settingsMenu(): Partial<Record<Section, string>> {
	const t = get(preferences);
	return {
		support: t.support(),
		theme: t.look(),
		'default-values': t.edit(),
		...(desktopShortcuts ? { shortcuts: get(LL).settings.shortcuts() } : {}),
		'ai-key': t.ai() + ' → ' + t.text(),
		'transcript-key': t.ai() + ' → ' + t.audio(),
		'local-ai': t.ai() + ' → ' + t.localAi(),
		'ai-batches': t.ai() + ' → ' + t.queries(),
		'hugging-face': t.account() + ' → Hugging Face',
		'quran-foundation': t.account() + ' → Quran.com',
		...(isWindows ? { 'media-dependencies': t.files() + ' → ' + t.media() } : {}),
		resources: isWindows ? t.files() + ' → ' + t.quran() : t.files(),
		backup: t.data(),
		bug: t.bug(),
		idea: t.idea(),
		review: t.review(),
		about: t.help()
	};
}

type Route =
	| `settings:${Section}`
	| 'settings'
	| 'exports'
	| `translate:${string}`
	| 'tool:shift'
	| 'tool:repeat'
	| 'tool:crop'
	| 'tool:media-speed'
	| 'tool:audio-effects'
	| 'tool:audio-cut'
	| 'tool:split'
	| 'tool:review'
	| 'tool:word-mapping'
	| 'tool:bold'
	| 'tool:correct'
	| 'tool:rearrange'
	| 'tool:references'
	| 'tool:meaning-export'
	| `tab:${ProjectEditorTabs}`
	| `style:${string}:${string}`
	| `clip:${number}`;

/** @param {Project|null} project Projet affiché. @param {string} [requested] Lien dynamique à résoudre au clic. @returns {Map<string,()=>void>} Seules commandes de navigation exposées. */
export function destinations(project: Project | null, requested?: string) {
	const routes = new Map<Route, () => void>();
	routes.set('settings', () => document.getElementById('qc-settings')?.click());
	for (const section of Object.keys(settingsMenu()) as Section[]) {
		routes.set(`settings:${section}`, () => {
			const ui = globalState.uiState;
			ui.settingsTab = section;
			ui.openSettingsSectionDirectly = true;
			ui.isSettingsOpen = true;
		});
	}
	routes.set('exports', () => document.getElementById('export-button')?.click());
	if (project) {
		const editor = project.projectEditorState;
		const { timeline, projectTranslation } = project.content;
		const editions = projectTranslation.addedTranslationEditions.filter(
			(e) => !translationLock(project, [e.name])
		);
		for (const edition of editions)
			routes.set(`translate:${edition.name}`, () => {
				void ModalManager.askTranslationModal(edition);
			});
		routes.set('tool:media-speed', () => void ModalManager.mediaSpeedModal());
		routes.set('tool:audio-effects', () => void ModalManager.audioEffectsModal());
		routes.set('tool:audio-cut', () => void ModalManager.audioCutterModal());
		if (!timeline.getSubtitleTrack().locked && !timeline.hasLockedTranslation()) {
			routes.set('tool:shift', () => void ModalManager.shiftSubtitlesModal());
			if (project.kind === 'recitation') {
				routes.set('tool:repeat', () => void ModalManager.hifzRepetitionModal());
				routes.set('tool:crop', () => void ModalManager.verseRangeCropModal());
			}
		}
		if (project.kind === 'speech') {
			routes.set('tool:meaning-export', () => {
				void ModalManager.meaningExportModal();
			});
			if (!timeline.getSubtitleTrack().locked && !timeline.hasLockedTranslation()) {
				routes.set('tool:correct', () => {
					void ModalManager.correctTranscriptionModal();
				});
				routes.set('tool:rearrange', () => {
					void ModalManager.rearrangeSubtitlesModal();
				});
				routes.set('tool:references', () => {
					void ModalManager.detectReferencesModal();
				});
			}
		} else {
			const track = timeline.getRecitationTrack();
			if (!track.isLocked() && track.hasWordByWordTimestamps())
				routes.set('tool:split', () => {
					void ModalManager.aiSubtitleSplitModal();
				});
			if (editions.length) {
				routes.set('tool:review', () => {
					void ModalManager.aiTranslationReviewModal();
				});
				routes.set('tool:word-mapping', () => {
					void ModalManager.aiWbwTranslationModal();
				});
				routes.set('tool:bold', () => {
					void ModalManager.aiBoldModal();
				});
			}
		}
		for (const tab of Object.values(ProjectEditorTabs))
			routes.set(`tab:${tab}`, () => {
				editor.currentTab = tab;
			});
		for (const { target, categories } of project.content.videoStyle.styles) {
			if (
				target !== 'arabic' &&
				target !== 'global' &&
				!project.content.projectTranslation.addedTranslationEditions.some((e) => e.name === target)
			)
				continue;
			for (const { id } of categories) {
				if (id === 'custom-css' || id === 'word-by-word-highlight') continue;
				routes.set(`style:${target}:${id}`, () => {
					editor.videoPreview.showLayers = false;
					editor.stylesEditor.compactStyleInspector = true;
					highlightCategory(
						project,
						target === 'arabic' ? 'arabic' : target === 'global' ? 'global' : 'translation',
						target === 'global' ? id : target
					);
					editor.stylesEditor.scrollAndHighlight = id;
					if (effectGroups.some((group) => group.category === id)) {
						inspector.libraryOpen = true;
						panelContext(project, 'style-effects').query = '';
						editor.stylesEditor.libraryTab = 'effects';
						editor.stylesEditor.effectCategory = id;
						if (display.compact) editor.stylesEditor.compactStyleInspector = false;
						void tick().then(() => {
							const section = Array.from(
								document.querySelectorAll<HTMLElement>('[data-effect-group]')
							).find((el) => el.dataset.effectGroup === id);
							section?.scrollIntoView({ block: 'nearest' });
							section?.animate(
								[
									{ outline: '2px solid var(--accent-primary)' },
									{ outline: '2px solid transparent' }
								],
								{ duration: 1350 }
							);
						});
					}
				});
			}
		}
		const dynamic = /^clip:(\d+)(?::(.+))?$/.exec(requested ?? '');
		if (dynamic) {
			const edition = dynamic[2];
			const clip = timeline.getSubtitleTrack().clips.find((c) => c.id === Number(dynamic[1]));
			if (
				clip &&
				'translations' in clip &&
				(!edition || projectTranslation.addedTranslationEditions.some((e) => e.name === edition))
			) {
				routes.set(requested as Route, () => {
					editor.currentTab = edition
						? ProjectEditorTabs.Translations
						: ProjectEditorTabs.SubtitlesEditor;
					editor.stylesEditor.selectedSubtitles = [clip as Parameters<typeof goToSubtitleClip>[1]];
					goToSubtitleClip(project, clip as Parameters<typeof goToSubtitleClip>[1]);
					if (edition) {
						const nav = navigation(project);
						nav.filter();
						nav.edition = edition;
						nav.jump(clip.id);
					}
				});
			}
		}
	}
	return routes as Map<string, () => void>;
}
