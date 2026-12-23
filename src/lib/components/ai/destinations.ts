import { globalState } from '$lib/runes/globalState.svelte';
import { desktopShortcuts, isWindows } from '$lib/platform/capabilities';
import { preferences } from '$lib/i18n/preferences';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';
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

/** @param {Project|null} project Projet affiché. @returns {Map<string,()=>void>} Seules commandes de navigation exposées. */
export function destinations(project: Project | null) {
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
						inspector.effectSearch = '';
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
		for (const clip of project.content.timeline.getSubtitleTrack().clips) {
			if (clip.type !== 'Subtitle') continue;
			routes.set(`clip:${clip.id}`, () => {
				editor.currentTab = ProjectEditorTabs.SubtitlesEditor;
				if ('translations' in clip) {
					editor.stylesEditor.selectedSubtitles = [clip as Parameters<typeof goToSubtitleClip>[1]];
					goToSubtitleClip(project, clip as Parameters<typeof goToSubtitleClip>[1]);
				}
			});
		}
	}
	return routes as Map<string, () => void>;
}
