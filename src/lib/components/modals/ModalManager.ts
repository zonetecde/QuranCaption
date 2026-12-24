import { ToolTask } from './background.svelte';
import type { Navigation } from '$lib/components/projectEditor/tabs/translationsEditor/navigation.svelte';
import type { Project } from '$lib/classes/project/Project';
import { type Component, mount, unmount } from 'svelte';
import { get } from 'svelte/store';
import Confirm from './Confirm.svelte';
import Input from './Input.svelte';
import Error from './Error.svelte';
import DeleteConfirmation from './DeleteConfirmation.svelte';
import type { Edition } from '$lib/classes/translations/Edition';
import { type ReleaseEntry } from '$lib/services/app/VersionService.svelte';
import LL from '$lib/i18n/i18n-svelte';
import type Exportation from '$lib/classes/export/Exportation.svelte';
import { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
import ManualAiPromptModal from '../ai/ManualAiPromptModal.svelte';

type YouTubePublicationUpdate = {
	status: 'uploading' | 'published' | 'failed';
	progress: number;
	url?: string;
	error?: string;
};

type AudioEffectId = 'denoise' | 'clarity' | 'echo' | 'reverb';

export default class ModalManager {
	private static wordTimingSetupOpen = false;

	/**
	 * Monte un outil et restaure le focus à la fermeture ou au départ de l'éditeur.
	 * @param {Component<P & {close: () => void}>} Tool Composant à afficher.
	 * @param {P} props Paramètres propres à l'outil.
	 * @param {AbortSignal} [signal] Durée de vie de l'éditeur appelant.
	 * @returns {Promise<void>} Résolution après fermeture.
	 */
	private static openTool<P extends Record<string, unknown>>(
		Tool: Component<NoInfer<P> & { close: () => void }>,
		props: P,
		signal?: AbortSignal
	): Promise<void> {
		if (signal?.aborted) return Promise.resolve();
		return new Promise<void>((resolve) => {
			const previous = document.activeElement;
			const target = document.createElement('div');
			target.className = 'modal-wrapper';
			document.body.appendChild(target);
			/** Libère la fenêtre une seule fois. @returns {void} */
			function dispose(): void {
				const visible = target.isConnected;
				signal?.removeEventListener('abort', leave);
				void unmount(modal);
				target.remove();
				if (visible && previous instanceof HTMLElement && previous.isConnected)
					previous.focus({ preventScroll: true });
				resolve();
			}
			const task = new ToolTask(target, dispose);
			/** @returns {void} Une opération détachée survit au départ de l'éditeur. */
			function close(): void {
				if (task.active) task.complete();
				else task.remove();
			}
			/** @returns {void} Seules les configurations sans traitement appartiennent encore à la vue. */
			function leave(): void {
				if (!task.active && !task.minimized) close();
			}
			let modal: Record<string, unknown>;
			try {
				modal = mount(Tool, {
					target,
					context: new Map([[ToolTask, task]]),
					props: { ...props, close }
				});
			} catch (error) {
				target.remove();
				throw error;
			}
			signal?.addEventListener('abort', leave, { once: true });
		});
	}

	/**
	 * Affiche un outil de récitation tant que l'éditeur reste ouvert.
	 * @param {'auto' | 'intro'} kind Outil demandé.
	 * @param {AbortSignal} signal Durée de vie de l'éditeur.
	 * @returns {Promise<void>} Résolution à la fermeture.
	 */
	static async recitationTool(kind: 'auto' | 'intro', signal: AbortSignal): Promise<void> {
		const tool =
			kind === 'auto'
				? await import('../projectEditor/tabs/subtitlesEditor/modal/AutoSegmentationModal.svelte')
				: await import('../projectEditor/tabs/subtitlesEditor/modal/RecitationIntroModal.svelte');
		return ModalManager.openTool(tool.default, {}, signal);
	}

	/**
	 * Charge à la demande les outils de la piste de discours et conserve leur projet d'origine.
	 * @param {() => Promise<{default: Component<{close: () => void}>}>} load Chargement de l'outil.
	 * @returns {Promise<void>} Résolution à la fermeture ou après changement de projet.
	 */
	private static async speechTool(
		load: () => Promise<{ default: Component<{ close: () => void }> }>
	): Promise<void> {
		const { globalState } = await import('$lib/runes/globalState.svelte');
		const project = globalState.currentProject;
		if (project?.kind !== 'speech') return;
		const tool = await load();
		if (globalState.currentProject !== project) return;
		return ModalManager.openTool(tool.default, {});
	}

	/**
	 * Ouvre la configuration du modèle depuis le passage ou le raccourci de la timeline.
	 * @param {Project} project Projet d'origine.
	 * @param {boolean} [resume] Reprendre le calcul dès que le moteur est prêt.
	 * @returns {Promise<boolean>} Vrai uniquement si le calcul demandé peut reprendre.
	 */
	static async localWordTimingSetup(project: Project, resume = false): Promise<boolean> {
		if (this.wordTimingSetupOpen) return false;
		this.wordTimingSetupOpen = true;
		try {
			const { default: Setup } = await import(
				'../projectEditor/tabs/subtitlesEditor/LocalWordTimingSetup.svelte'
			);
			const container = document.createElement('div');
			container.className = 'modal-wrapper';
			document.body.appendChild(container);
			return await new Promise<boolean>((resolve) => {
				/** @param {boolean} ready Moteur prêt pour le calcul demandé. @returns {void} Ferme la feuille. */
				function finish(ready: boolean): void {
					void unmount(dialog);
					container.remove();
					resolve(ready);
				}
				const dialog = mount(Setup, {
					target: container,
					props: {
						project,
						onReady: resume ? () => finish(true) : undefined,
						close: () => finish(false)
					}
				});
			});
		} finally {
			this.wordTimingSetupOpen = false;
		}
	}

	/** Ouvre la transcription audio. @returns {Promise<void>} Résolution après fermeture. */
	static speechToTextModal(): Promise<void> {
		return ModalManager.speechTool(() => import('./tools/SpeechToTextModal.svelte'));
	}

	/** Ouvre la réorganisation des mots. @returns {Promise<void>} Résolution après fermeture. */
	static rearrangeSubtitlesModal(): Promise<void> {
		return ModalManager.speechTool(() => import('./tools/RearrangeSubtitlesModal.svelte'));
	}

	/** Ouvre la détection des références. @returns {Promise<void>} Résolution après fermeture. */
	static detectReferencesModal(): Promise<void> {
		return ModalManager.speechTool(() => import('./tools/DetectReferencesModal.svelte'));
	}

	/** Ouvre la correction des sous-titres. @returns {Promise<void>} Résolution après fermeture. */
	static correctTranscriptionModal(): Promise<void> {
		return ModalManager.speechTool(() => import('./tools/CorrectTranscriptionModal.svelte'));
	}

	/** Ouvre le sélecteur d’extraits. @returns {Promise<void>} Résolution après fermeture. */
	static meaningExportModal(): Promise<void> {
		return ModalManager.speechTool(() => import('./tools/MeaningExportModal.svelte'));
	}

	/**
	 * Attend une réponse manuelle au prompt API et nettoie la fenêtre après validation ou annulation.
	 * @param {string} title Titre localisé de la fonctionnalité.
	 * @param {string} prompt Instructions exactes construites pour l'API.
	 * @param {(result: unknown) => T} validate Validation métier sans mutation du projet.
	 * @param {string} error Échec API localisé à afficher, le cas échéant.
	 * @returns {Promise<T>} Réponse validée.
	 */
	static async manualAiPrompt<T>(
		title: string,
		prompt: string,
		validate: (result: unknown) => T,
		error = ''
	): Promise<T> {
		const session = new ManualAiSession();
		const container = document.createElement('div');
		container.classList.add('modal-wrapper');
		document.body.appendChild(container);
		const modal = mount(ManualAiPromptModal, {
			target: container,
			props: {
				title,
				session,
				error,
				/** Annule l'attente lorsque la fenêtre est fermée. @returns {void} */
				close: () => session.cancel()
			}
		});
		session.start();
		try {
			return await session.request('local', {}, validate, prompt);
		} finally {
			session.cancel();
			void unmount(modal);
			container.remove();
		}
	}

	static async confirmModal(
		text: string,
		yesNo: boolean = false,
		alternative?: { confirm: string; label: string; choose: () => void }
	): Promise<boolean> {
		return new Promise<boolean>((resolve) => {
			// Créer un conteneur pour le modal
			const container = document.createElement('div');
			container.classList.add('modal-wrapper');
			document.body.appendChild(container);

			// Monter le composant Svelte 5
			const confirm = mount(Confirm, {
				target: container,
				props: {
					text: text,
					yesNo: yesNo,
					alternative,
					resolve: (result: boolean) => {
						// Nettoyer et résoudre
						unmount(confirm);
						container.remove();
						resolve(result);
					}
				}
			});
		});
	}

	static async deleteConfirmationModal(
		text: string,
		allowDeleteFromDisk: boolean = true
	): Promise<{ confirmed: boolean; deleteFile: boolean }> {
		return new Promise<{ confirmed: boolean; deleteFile: boolean }>((resolve) => {
			// Créer un conteneur pour le modal
			const container = document.createElement('div');
			container.classList.add('modal-wrapper');
			document.body.appendChild(container);

			// Monter le composant Svelte 5
			const confirm = mount(DeleteConfirmation, {
				target: container,
				props: {
					text: text,
					allowDeleteFromDisk: allowDeleteFromDisk,
					resolve: (result: { confirmed: boolean; deleteFile: boolean }) => {
						// Nettoyer et résoudre
						unmount(confirm);
						container.remove();
						resolve(result);
					}
				}
			});
		});
	}

	static async settingsModal(): Promise<void> {
		const { globalState } = await import('$lib/runes/globalState.svelte');
		globalState.uiState.openSettingsSectionDirectly = false;
		globalState.uiState.isSettingsOpen = !globalState.uiState.isSettingsOpen;
	}

	/** Ouvre le panneau de gestion des outils multimédias. @returns {Promise<void>} Ouverture du panneau. */
	static async mediaDependenciesSettings(): Promise<void> {
		const { globalState } = await import('$lib/runes/globalState.svelte');
		globalState.uiState.settingsTab = 'media-dependencies';
		globalState.uiState.openSettingsSectionDirectly = true;
		globalState.uiState.isSettingsOpen = true;
	}

	static async errorModal(title: string, message: string, logs?: string): Promise<void> {
		return new Promise<void>((resolve) => {
			// Créer un conteneur pour le modal
			const container = document.createElement('div');
			container.classList.add('modal-wrapper');
			document.body.appendChild(container);
			// Monter le composant Svelte 5
			const confirm = mount(Error, {
				target: container,
				props: {
					title: title,
					message: message,
					logs: logs,
					resolve: () => {
						// Nettoyer et résoudre
						unmount(confirm);
						container.remove();
						resolve();
					}
				}
			});
		});
	}

	static async inputModal(
		text: string,
		defaultText: string = '',
		maxlength: number = 100,
		placeholder: string = get(LL).common.enterTextHere(),
		inputType: 'text' | 'reciters' | 'speakers' | 'multiline' | string[] = 'text'
	): Promise<string> {
		return new Promise<string>((resolve) => {
			// Créer un conteneur pour le modal
			const container = document.createElement('div');
			container.className = 'modal-wrapper';
			document.body.appendChild(container);

			// Monter le composant Svelte 5
			const input = mount(Input, {
				target: container,
				props: {
					text: text,
					defaultText: defaultText,
					maxlength: maxlength,
					placeholder: placeholder,
					inputType: inputType,
					resolve: (result: string) => {
						// Nettoyer et résoudre
						unmount(input);
						container.remove();
						resolve(result);
					}
				}
			});
		});
	}

	/**
	 * Ouvre l'historique, la vérification manuelle ou une installation demandée.
	 * @param {'history' | 'check' | 'install'} mode Action demandée.
	 * @param {ReleaseEntry} [entry] Publication sélectionnée depuis l'accueil.
	 * @returns {Promise<void>} Résolution à la fermeture.
	 */
	static async newUpdateModal(
		mode: 'history' | 'check' | 'install',
		entry?: ReleaseEntry
	): Promise<void> {
		const { default: NewUpdateModal } = await import('../home/modals/NewUpdateModal.svelte');
		if (document.querySelector('[data-update-modal]')) return;
		return new Promise<void>((resolve) => {
			const container = document.createElement('div');
			container.classList.add('modal-wrapper');
			container.dataset.updateModal = '';
			container.classList.add('z-[10001]!');
			document.body.appendChild(container);

			// Monter le composant Svelte 5
			const confirm = mount(NewUpdateModal, {
				target: container,
				props: {
					mode,
					entry,
					resolve: () => {
						// Nettoyer et résoudre
						unmount(confirm);
						container.remove();
						resolve();
					}
				}
			});
		});
	}

	static async shiftSubtitlesModal(): Promise<void> {
		const { default: ShiftSubtitlesModal } = await import('./tools/ShiftSubtitlesModal.svelte');
		return ModalManager.openTool(ShiftSubtitlesModal, {});
	}

	/**
	 * Ouvre la modale du tool de répétition Hifz.
	 *
	 * @returns {Promise<void>} Résolution après fermeture de la modale.
	 */
	static async hifzRepetitionModal(): Promise<void> {
		const { default: HifzRepetitionModal } = await import('./tools/HifzRepetitionModal.svelte');
		return ModalManager.openTool(HifzRepetitionModal, {});
	}

	/**
	 * Ouvre la modale de rognage du projet à une plage d'Ayahs.
	 *
	 * @returns {Promise<void>} Résolution après fermeture de la modale.
	 */
	static async verseRangeCropModal(): Promise<void> {
		const { default: VerseRangeCropModal } = await import('./tools/VerseRangeCropModal.svelte');
		return ModalManager.openTool(VerseRangeCropModal, {});
	}

	/**
	 * Ouvre l'outil de vitesse avec un clip présélectionné si fourni.
	 * @param {number | undefined} initialClipId Clip audio ou vidéo sélectionné.
	 * @returns {Promise<void>} Résolution après fermeture.
	 */
	static async mediaSpeedModal(initialClipId?: number): Promise<void> {
		const { default: MediaSpeedModal } = await import('./tools/MediaSpeedModal.svelte');
		return ModalManager.openTool(MediaSpeedModal, { initialClipId });
	}

	static async audioCutterModal(initialAssetId?: number): Promise<void> {
		const { default: AudioCutterModal } = await import('./tools/AudioCutterModal.svelte');
		return ModalManager.openTool(AudioCutterModal, { initialAssetId });
	}

	/**
	 * Ouvre la modale des effets audio avec une sélection initiale facultative.
	 * @param {number | undefined} initialClipId Clip audio sélectionné.
	 * @param {AudioEffectId | undefined} initialEffectId Effet sélectionné.
	 * @returns {Promise<void>} Résolution après fermeture.
	 */
	static async audioEffectsModal(
		initialClipId?: number,
		initialEffectId?: AudioEffectId
	): Promise<void> {
		const { default: AudioEffectsModal } = await import('./tools/AudioEffectsModal.svelte');
		return ModalManager.openTool(AudioEffectsModal, { initialClipId, initialEffectId });
	}

	/**
	 * Ouvre la modale de publication YouTube pour un export terminé.
	 *
	 * @param {Exportation} exportation Export vidéo à publier.
	 * @param {(update: YouTubePublicationUpdate) => void} onUpdate Callback de progression.
	 * @returns {Promise<void>} Résolution après fermeture de la modale.
	 */
	static async youtubeUploadModal(
		exportation: Exportation,
		onUpdate: (update: YouTubePublicationUpdate) => void
	): Promise<void> {
		const { default: YouTubeUploadModal } = await import('../export/YouTubeUploadModal.svelte');
		return ModalManager.openTool(YouTubeUploadModal, { exportation, onUpdate });
	}

	static async bookmarkVerseModal(surah: number, verse: number): Promise<void> {
		const { default: BookmarkVerseModal } = await import('./BookmarkVerseModal.svelte');
		return new Promise<void>((resolve) => {
			const container = document.createElement('div');
			container.classList.add('modal-wrapper');
			document.body.appendChild(container);

			const modal = mount(BookmarkVerseModal, {
				target: container,
				props: {
					surah,
					verse,
					resolve: () => {
						unmount(modal);
						container.remove();
						resolve();
					}
				}
			});
		});
	}

	/**
	 * Ouvre la modale AI Bold au niveau de la page.
	 *
	 * @returns {Promise<void>} Résolution après fermeture de la modale.
	 */
	static async aiBoldModal(): Promise<void> {
		const { default: AiBoldModal } = await import(
			'$lib/components/projectEditor/tabs/styleEditor/AiBoldModal.svelte'
		);
		return ModalManager.openTool(AiBoldModal, {});
	}

	/**
	 * Ouvre la modale de découpage sémantique des sous-titres.
	 *
	 * @returns {Promise<void>} Résolution après fermeture de la modale.
	 */
	static async aiSubtitleSplitModal(): Promise<void> {
		const { default: AiSubtitleSplitModal } = await import(
			'$lib/components/projectEditor/tabs/subtitlesEditor/modal/AiSubtitleSplitModal.svelte'
		);
		return ModalManager.openTool(AiSubtitleSplitModal, {});
	}

	/**
	 * Ouvre la modale AI WBW translation au niveau de la page.
	 *
	 * @returns {Promise<void>} Résolution après fermeture de la modale.
	 */
	static async aiWbwTranslationModal(): Promise<void> {
		const { default: AiWbwTranslationModal } = await import(
			'$lib/components/projectEditor/tabs/translationsEditor/modal/AiWbwTranslationModal.svelte'
		);
		return ModalManager.openTool(AiWbwTranslationModal, {});
	}

	/**
	 * Ouvre la modale de vérification IA de toutes les traductions du projet.
	 *
	 * @returns {Promise<void>} Résolution après fermeture de la modale.
	 */
	static async aiTranslationReviewModal(): Promise<void> {
		const { default: AiTranslationReviewModal } = await import(
			'$lib/components/projectEditor/tabs/translationsEditor/modal/AiTranslationReviewModal.svelte'
		);
		return ModalManager.openTool(AiTranslationReviewModal, {});
	}

	/**
	 * Ouvre la modale de traduction IA au niveau de la page.
	 * @param {Edition} edition Édition de traduction à traiter.
	 * @param {Navigation} [nav] Navigation de l’éditeur de traductions.
	 * @returns {Promise<void>} Résolution après fermeture de la modale.
	 */
	static async askTranslationModal(edition: Edition, nav?: Navigation): Promise<void> {
		const { globalState } = await import('$lib/runes/globalState.svelte');
		const project = globalState.currentProject;
		const { default: AskIAModal } =
			project?.kind === 'speech'
				? await import(
						'$lib/components/projectEditor/tabs/speechTranslations/modal/AskIAModal.svelte'
					)
				: await import(
						'$lib/components/projectEditor/tabs/translationsEditor/modal/AskIAModal.svelte'
					);
		if (globalState.currentProject !== project) return;
		return ModalManager.openTool(AskIAModal, { edition, nav });
	}
}
