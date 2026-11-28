<script module lang="ts">
	const audioErrorNotifiedProjects = new Set<number>();
</script>

<script lang="ts">
	import { AssetType, ProjectEditorTabs, TrackType, AssetClip, type Asset } from '$lib/classes';
	import { globalState } from '$lib/runes/main.svelte';
	import { convertFileSrc, invoke } from '@tauri-apps/api/core';
	import { onDestroy, onMount, untrack } from 'svelte';
	import { Howl } from 'howler';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import ShortcutService from '$lib/services/ShortcutService';
	import Settings from '$lib/classes/Settings.svelte';
	import VideoPreviewControlsBar from './VideoPreviewControlsBar.svelte';
	import VideoOverlay from './VideoOverlay.svelte';
	import AntiCollisionNotice from './AntiCollisionNotice.svelte';
	import PreviewBackgroundMedia from './PreviewBackgroundMedia.svelte';

	let {
		showControls
	}: {
		showControls: boolean;
	} = $props();

	const isLinux = $derived(navigator?.userAgent?.toLowerCase()?.includes('linux') ?? false);
	const isExportCapturePreview =
		typeof window !== 'undefined' && window.location.pathname.includes('/exporter');
	const isImageExportPreview =
		isExportCapturePreview && new URLSearchParams(window.location.search).get('mode') === 'images';
	let showVideoPreview = $derived(isExportCapturePreview || globalState.uiState.showVideoPreview);
	let antiCollisionNoticeCopy = $derived(
		$LL.editor as unknown as {
			antiCollisionNotice: () => string;
			antiCollisionNoticeHelpEnabled: () => string;
			antiCollisionNoticeHelpAlternative: () => string;
			antiCollisionNoticeHelpAnd: () => string;
			antiCollisionNoticeHelpTargets: () => string;
		}
	);

	let showAntiCollisionNotice = $derived(
		!isExportCapturePreview &&
			Boolean(globalState.settings?.persistentUiState.showAntiCollisionNotice) &&
			Boolean(globalState.getStyleValue('global', 'anti-collision'))
	);

	/**
	 * Masque définitivement l'avertissement d'anti-collision et sauvegarde ce choix.
	 * @returns {Promise<void>} Promesse résolue après la sauvegarde des paramètres.
	 */
	async function dismissAntiCollisionNotice(): Promise<void> {
		const settings = globalState.settings;
		if (!settings) return;

		settings.persistentUiState.showAntiCollisionNotice = false;
		try {
			await Settings.save();
		} catch (error) {
			settings.persistentUiState.showAntiCollisionNotice = true;
			console.error('Failed to persist anti-collision notice dismissal:', error);
			toast.error(get(LL).common.unexpectedError());
		}
	}

	// === ÉTATS RÉACTIFS DÉRIVÉS ===
	// Récupère les paramètres de la timeline depuis l'état global
	let getTimelineSettings = $derived(() => {
		return globalState.currentProject!.projectEditorState.timeline;
	});

	// Récupère l'asset vidéo actuellement sous le curseur de la timeline
	// Seulement si movePreviewTo est défini (pour éviter les recalculs inutiles)
	let currentVideo = $derived(() => {
		if (!showVideoPreview) return null;
		if (getTimelineSettings().movePreviewTo !== undefined) {
			return untrack(() => {
				const asset = globalState.currentProject!.content.timeline.getCurrentAssetOnTrack(
					TrackType.Video
				);
				return asset?.type === AssetType.Video ? asset : null;
			});
		}
	});

	let currentImage = $derived(() => {
		if (getTimelineSettings().movePreviewTo !== undefined) {
			return untrack(() => {
				const timeline = globalState.currentProject!.content.timeline;
				const asset = timeline.getCurrentAssetOnTrack(TrackType.Video);
				return asset?.type === AssetType.Image ? asset : timeline.getBackgroundImage();
			});
		}
	});

	// Récupère l'asset audio actuellement sous le curseur de la timeline
	let currentAudio = $derived(() => {
		if (getTimelineSettings().movePreviewTo !== undefined)
			return untrack(() => {
				return globalState.currentProject!.content.timeline.getCurrentAssetOnTrack(TrackType.Audio);
			});
	});

	let currentVideoClip = $derived(() => {
		if (!globalState.currentProject) return null;
		try {
			const track = globalState.currentProject.content.timeline.tracks.find(
				(t) => t.type === TrackType.Video
			);
			return track?.getCurrentVisualClip() ?? null;
		} catch (_e) {
			return null;
		}
	});

	let isVideoLooping = $derived(() => {
		const clip = currentVideoClip();
		return clip instanceof AssetClip && clip.loopUntilAudioEnd;
	});

	let imageZoom = $derived.by(() => {
		const track = globalState.getVideoTrack;
		const clip =
			currentVideoClip() ??
			(track.clips.length === 1 && track.clips[0].endTime === 0 ? track.clips[0] : null);
		if (!(clip instanceof AssetClip) || !clip.animateImageZoom) return 1;
		return clip.getImageZoomScale(
			globalState.getTimelineState.cursorPosition,
			track.getVisualClipStartTime(track.clips.indexOf(clip)),
			clip.duration ||
				globalState.currentProject!.content.timeline.getLongestTrackDurationIgnoringLoopedVideo().ms
		);
	});

	let backgroundMediaStyle = $derived.by(() => {
		const clipId = currentVideoClip()?.id;
		const globalStyles = globalState.getVideoStyle.getStylesOfTarget('global');
		const mediaFill = Boolean(globalStyles.getEffectiveValue('media-fill', clipId));
		const rotation = Math.min(
			180,
			Math.max(-180, Number(globalStyles.getEffectiveValue('media-rotation', clipId) ?? 0))
		);
		const scale = Math.min(
			3,
			Math.max(1, Number(globalStyles.getEffectiveValue('media-scale', clipId) ?? 100) / 100)
		);
		const positionX =
			(Math.min(
				100,
				Math.max(-100, Number(globalStyles.getEffectiveValue('media-position-x', clipId) ?? 0))
			) +
				100) /
			200;
		const positionY =
			(Math.min(
				100,
				Math.max(-100, Number(globalStyles.getEffectiveValue('media-position-y', clipId) ?? 0))
			) +
				100) /
			200;

		// Le cadrage interne pivote avec le média ; seul le cadre doit déplacer un média pivoté.
		const objectPosition = rotation === 0 ? `${positionX * 100}% ${positionY * 100}%` : '50% 50%';

		return `position: absolute; width: ${scale * 100}% !important; height: ${scale * 100}% !important; max-width: none; left: ${-(scale - 1) * positionX * 100}%; top: ${-(scale - 1) * positionY * 100}%; object-fit: ${mediaFill ? 'cover' : 'contain'}; object-position: ${objectPosition}; transform: rotate(${rotation}deg);`;
	});

	// === ÉTATS LOCAUX ===
	let videoElement = $state<HTMLVideoElement | null>(null); // Référence à l'élément <video> HTML
	let fullscreenControlsVisible = $state(true);
	let fullscreenControlsTimer: ReturnType<typeof setTimeout> | undefined;
	type VideoClipTransitionMode = 'none' | 'fade-through-black' | 'crossfade';

	// === EFFETS RÉACTIFS ===

	// Effect qui redimensionne la vidéo quand la hauteur de la prévisualisation change
	$effect(() => {
		const _ = [
			globalState.settings?.persistentUiState.projectEditorLayout.upperSectionHeight,
			globalState.settings?.persistentUiState.projectEditorLayout.subtitlesEditorPreviewHeight,
			globalState.settings?.persistentUiState.projectEditorLayout.subtitlesEditorRightPanelWidth
		];

		resizeVideoToFitScreen();
	});

	// Effect qui recharge l'audio uniquement quand l'asset ou son contenu change
	$effect(() => {
		const audio = currentAudio();
		const audioClipId = globalState.getAudioTrack.getCurrentClip()?.id;
		const audioKey = audio
			? `${audioClipId}:${audio.id}:${audio.filePath}:${audio.mediaReloadToken}`
			: null;
		untrack(() => {
			if (audioKey === loadedAudioKey) return;
			loadedAudioKey = audioKey;
			void setupAudio();
		});
	});

	$effect(() => {
		const audioClips = globalState.getAudioTrack.clips;
		const volumeSignature = audioClips
			.map((clip) => `${clip.id}:${clip instanceof AssetClip ? clip.volumePercent : 100}`)
			.join('|');
		untrack(() => {
			void volumeSignature;
			const currentClip = globalState.getAudioTrack.getCurrentClip();
			applyAudioVolume(currentClip instanceof AssetClip ? currentClip.volumePercent : 100);
		});
	});

	// Effect principal de synchronisation - se déclenche quand le curseur bouge
	$effect(() => {
		if (globalState.currentProject?.projectEditorState.timeline.movePreviewTo) {
			untrack(() => {
				syncMediaToCursorPosition();
			});
		}
	});

	// Effect pour que le scroll soit automatique afin de suivre le curseur dans la timeline
	$effect(() => {
		if (getTimelineSettings().cursorPosition) {
			untrack(() => {
				if (!isPlaying) return;

				// Scroll jusqu'à la position du curseur
				const element = document.getElementById('cursor');
				const timeline = document.getElementById('timeline');

				if (element && timeline) {
					// Met le scroll à 0
					timeline.scrollLeft = 0;

					// Récupère la position du curseur par rapport à la timeline
					const cursorPositionRelativeToTimeline =
						element.getBoundingClientRect().left - timeline.getBoundingClientRect().left;

					const newScrollLeftPos = cursorPositionRelativeToTimeline - window.innerWidth / 2 + 300;

					// Scroll pour suivre le curseur
					timeline.scrollTo({
						left: newScrollLeftPos
					});
				}
			});
		}
	});

	// === FONCTIONS DE CALCUL DE TEMPS ===

	/**
	 * Calcule le temps à jouer dans l'audio en fonction de la position du curseur
	 * @returns {number} Temps en secondes dans l'audio.
	 */
	function getCurrentAudioTimeToPlay(): number {
		const currentClip = globalState.getAudioTrack.getCurrentClip();

		if (!currentClip) return 0;

		// Le temps dans l'audio = position du curseur - début du clip
		const sourceStartTime =
			currentClip instanceof AssetClip ? (currentClip.sourceStartTime ?? 0) : 0;
		const timeInClip =
			sourceStartTime + getTimelineSettings().movePreviewTo - currentClip.startTime;
		return Math.max(0, timeInClip / 1000); // Convertit en secondes pour les lecteurs audio
	}

	/**
	 * Calcule le temps à jouer dans la vidéo en fonction de la position du curseur
	 * @param {number} refTime Position de référence en millisecondes.
	 * @returns {number} Temps en secondes dans la vidéo.
	 */
	function getCurrentVideoTimeToPlay(
		refTime = getTimelineSettings().movePreviewTo ?? getTimelineSettings().cursorPosition
	): number {
		const track = globalState.getVideoTrack;
		const currentClip = track.getCurrentVisualClip(refTime);
		const asset = currentVideo();

		if (!currentClip || !asset) return 0;

		// Le temps dans la vidéo suit le début visuel pour rester aligné avec le crossfade exporté.
		const clipIndex = track.clips.findIndex((trackClip) => trackClip.id === currentClip.id);
		const visualStartTime =
			clipIndex === -1 ? currentClip.startTime : track.getVisualClipStartTime(clipIndex);
		let timeInClip =
			(currentClip instanceof AssetClip ? (currentClip.sourceStartTime ?? 0) : 0) +
			refTime -
			visualStartTime;

		if (isVideoLooping() && !asset.duration.isNull()) {
			timeInClip = timeInClip % asset.duration.ms;
		}

		return Math.max(0, timeInClip / 1000); // Convertit en secondes pour l'élément video HTML
	}

	/**
	 * Libere les lecteurs qui utilisent un fichier avant son remplacement sur disque.
	 *
	 * @param {Event} event Evenement global contenant le chemin du fichier.
	 * @returns {void}
	 */
	function releaseAssetMedia(event: Event): void {
		const filePath = (event as CustomEvent<{ filePath?: string }>).detail?.filePath;
		if (!filePath) return;

		const usesReleasedFile =
			currentAudio()?.filePath === filePath ||
			currentVideo()?.filePath === filePath ||
			currentImage()?.filePath === filePath;
		if (!usesReleasedFile) return;

		pause();
		if (nativeAudioReady) {
			nativeAudioSetupId++;
			nativeAudioReady = false;
			loadedAudioKey = undefined;
			stopNativeAudioClock();
			void controlNativeAudio('unload').catch((error) =>
				console.error('Native audio unload error:', error)
			);
		}
		if (audioHowl) {
			audioHowl.unload();
			audioHowl = null;
		}
		clearOverlappingAudioHowls();
		if (videoElement) {
			videoElement.pause();
			videoElement.removeAttribute('src');
			videoElement.load();
		}
	}

	onDestroy(() => {
		nativeAudioSetupId++;
		nativeAudioReady = false;
		stopNativeAudioClock();
		if (!isExportCapturePreview) {
			void controlNativeAudio('unload').catch((error) =>
				console.error('Native audio unload error:', error)
			);
		}
		if (audioHowl) {
			audioHowl.unload(); // Libère les ressources audio
			audioHowl = null;
		}
		clearOverlappingAudioHowls();

		window.removeEventListener('resize', resizeVideoToFitScreen);
		window.removeEventListener('qurancaption-release-asset-media', releaseAssetMedia);
	});

	// === CYCLE DE VIE DU COMPOSANT ===
	onMount(() => {
		resizeVideoToFitScreen(); // Redimensionne initial
		window.addEventListener('resize', resizeVideoToFitScreen); // Écoute le redimensionnement de fenêtre
		window.addEventListener('qurancaption-release-asset-media', releaseAssetMedia);

		// Force la synchronisation initiale vidéo/audio avec la position du curseur
		triggerVideoAndAudioToFitCursor();
		// Set les shortcuts pour le preview
		ShortcutService.registerShortcut({
			key: globalState.settings!.shortcuts.VIDEO_PREVIEW.PLAY_PAUSE,
			onKeyDown: (_e) => {
				togglePlayPause();
			}
		});

		ShortcutService.registerShortcut({
			key: globalState.settings!.shortcuts.VIDEO_PREVIEW.MOVE_FORWARD,
			onKeyDown: (_e) => {
				const currentTime = getTimelineSettings().cursorPosition;
				getTimelineSettings().cursorPosition = currentTime + 2000; // Avance de 2 secondes
				getTimelineSettings().movePreviewTo = currentTime + 2000;
				globalState.getVideoPreviewState.scrollTimelineToCursor();
			}
		});

		ShortcutService.registerShortcut({
			key: globalState.settings!.shortcuts.VIDEO_PREVIEW.MOVE_BACKWARD,
			onKeyDown: (_e) => {
				const currentTime = getTimelineSettings().cursorPosition;
				getTimelineSettings().cursorPosition = Math.max(1, currentTime - 2000); // Recule de 2 secondes
				getTimelineSettings().movePreviewTo = Math.max(1, currentTime - 2000);
				globalState.getVideoPreviewState.scrollTimelineToCursor();
			}
		});

		ShortcutService.registerShortcut({
			key: globalState.settings!.shortcuts.VIDEO_PREVIEW.INCREASE_SPEED,
			onKeyDown: (_e) => {
				setPlaybackSpeed(getSpeed() + 1);
			},
			onKeyUp: (_e) => {
				setPlaybackSpeed(getSpeed());
			}
		});

		ShortcutService.registerShortcut({
			key: globalState.settings!.shortcuts.VIDEO_PREVIEW.TOGGLE_FULLSCREEN,
			onKeyDown: (_e) => {
				globalState.getVideoPreviewState.toggleFullScreen();
			}
		});

		ShortcutService.registerShortcut({
			key: globalState.settings!.shortcuts.VIDEO_PREVIEW.GO_TO_START,
			onKeyDown: (_e) => {
				pause(); // Arrête la lecture
				getTimelineSettings().cursorPosition = 1; // Revient au début (1ms pour éviter les bugs)
				getTimelineSettings().movePreviewTo = 1; // Force la mise à jour de la prévisualisation
				globalState.getVideoPreviewState.scrollTimelineToCursor();
			}
		});
	});

	/**
	 * Synchronise la vitesse de lecture des sources audio et vidéo actives.
	 * @param {number} speed Multiplicateur de vitesse à appliquer.
	 * @returns {void}
	 */
	function setPlaybackSpeed(speed: number) {
		if (nativeAudioReady && isPlaying) {
			nativeAudioBasePositionMs = getNativeAudioPosition();
			nativeAudioBaseTime = performance.now();
		}
		audioSpeed = speed; // Met à jour la vitesse audio
		if (videoElement) {
			videoElement.playbackRate = speed;
		}
		if (nativeAudioReady) {
			void controlNativeAudio('setSpeed', { speed }).catch((error) =>
				console.error('Native audio speed error:', error)
			);
		} else if (audioHowl) {
			audioHowl.rate(speed);
		}
		for (const howl of overlappingAudioHowls.values()) howl.rate(speed);
	}

	$effect(() => {
		const speed = getSpeed();
		untrack(() => {
			setPlaybackSpeed(speed);
		});
	});

	/**
	 * Résout la vitesse de lecture adaptée au mode d'édition courant.
	 * @returns {number} Multiplicateur de vitesse à utiliser.
	 */
	function getSpeed() {
		let speed = globalState.getVideoPreviewState.playbackSpeed;
		if (
			globalState.currentProject?.projectEditorState.currentTab ===
			ProjectEditorTabs.SubtitlesEditor
		) {
			speed = globalState.getSubtitlesEditorState.playbackSpeed;
		}
		if (globalState.shared.wbwEdit.active) {
			speed = globalState.getSubtitlesEditorState.wbwPlaybackSpeed;
		}
		return speed;
	}

	onDestroy(() => {
		pause(); // Met en pause la lecture pour éviter les fuites de mémoire

		// Supprime la div de fond fullscreen si elle existe
		const backgroundDiv = document.getElementById('fullscreen-background');
		if (backgroundDiv) {
			backgroundDiv.remove();
		}

		// Enlève tout les shortcuts enregistrés
		ShortcutService.unregisterShortcut(globalState.settings!.shortcuts.VIDEO_PREVIEW.PLAY_PAUSE);
		ShortcutService.unregisterShortcut(globalState.settings!.shortcuts.VIDEO_PREVIEW.MOVE_FORWARD);
		ShortcutService.unregisterShortcut(globalState.settings!.shortcuts.VIDEO_PREVIEW.MOVE_BACKWARD);
		ShortcutService.unregisterShortcut(
			globalState.settings!.shortcuts.VIDEO_PREVIEW.INCREASE_SPEED
		);
		ShortcutService.unregisterShortcut(
			globalState.settings!.shortcuts.VIDEO_PREVIEW.TOGGLE_FULLSCREEN
		);
		ShortcutService.unregisterShortcut(globalState.settings!.shortcuts.VIDEO_PREVIEW.GO_TO_START);
	});

	// Effect pour s'assurer que l'événement ontimeupdate est toujours assigné à l'élément vidéo
	$effect(() => {
		if (videoElement) {
			videoElement.ontimeupdate = handleVideoTimeUpdate;
			/** Recale la vidéo réactivée sans interrompre l'audio. @returns {void} */
			videoElement.onloadedmetadata = () => {
				if (!videoElement) return;
				videoElement.currentTime = getCurrentVideoTimeToPlay(getTimelineSettings().cursorPosition);
				videoElement.playbackRate = getSpeed();
				if (isPlaying) void videoElement.play().catch(() => {});
			};
		} else if (!showVideoPreview) {
			untrack(() => {
				if (isPlaying && !currentAudio() && !audioUpdateInterval) playSilentAudio();
			});
		}
	});

	/**
	 * Force le déclenchement de la synchronisation en modifiant movePreviewTo
	 * Trick pour déclencher l'effect de synchronisation
	 * @returns {void}
	 */
	function triggerVideoAndAudioToFitCursor() {
		getTimelineSettings().movePreviewTo = getTimelineSettings().cursorPosition + 1;
	}

	// === GESTION DES MISES À JOUR DE TEMPS ===

	/**
	 * Gestionnaire principal pour les mises à jour du curseur de la timeline
	 * Priorité à l'audio si disponible, sinon utilise la vidéo
	 * @returns {void}
	 */
	function handleVideoTimeUpdate() {
		if (nativeAudioReady) return;
		if (audioUpdateInterval) {
			// Si on a un intervalle de mise à jour audio, on l'utilise car plus précis
			handleAudioTimeUpdate();
			return;
		}

		// Utilise la vidéo pour mettre à jour le curseur de la timeline
		if (videoElement && videoElement.currentTime !== undefined && isPlaying) {
			const currentClip = globalState.getVideoTrack.getCurrentClip();

			if (currentClip) {
				if (isVideoLooping()) {
					return;
				}

				const sourceStartTime =
					currentClip instanceof AssetClip ? (currentClip.sourceStartTime ?? 0) : 0;
				const timeInClip = videoElement.currentTime * 1000 - sourceStartTime;
				if (timeInClip >= currentClip.duration) {
					getTimelineSettings().cursorPosition = currentClip.endTime;
					goNextVideo();
					return;
				}

				// La position du curseur = début du clip + temps écoulé dans sa plage source.
				const absolutePosition = currentClip.startTime + Math.max(0, timeInClip);
				getTimelineSettings().cursorPosition = absolutePosition;
				syncAudioPlaybackAtCursor();
			}
		}
	}

	/**
	 * Met à jour le curseur de la timeline basé sur la position de l'audio
	 * Plus précis que la vidéo pour la synchronisation
	 * @returns {void}
	 */
	function handleAudioTimeUpdate() {
		if (audioHowl && isPlaying) {
			const currentAudioClip = globalState.getAudioTrack?.getCurrentClip();

			if (currentAudioClip) {
				// .seek() retourne la position en secondes, on la convertit en ms
				const audioPositionMs = audioHowl.seek() * 1000;
				const sourceStartTime =
					currentAudioClip instanceof AssetClip ? (currentAudioClip.sourceStartTime ?? 0) : 0;
				const timeInClip = audioPositionMs - sourceStartTime;
				if (timeInClip >= currentAudioClip.duration) {
					getTimelineSettings().cursorPosition = currentAudioClip.endTime;
					goNextAudio();
					return;
				}
				const absolutePosition = currentAudioClip.startTime + Math.max(0, timeInClip);
				getTimelineSettings().cursorPosition = absolutePosition;
				syncOverlappingAudioPlaybackAtCursor();
				syncVideoPlaybackAtCursor();
			}
		}
	}

	// === GESTION DU REDIMENSIONNEMENT ===

	/**
	 * Redimensionne la vidéo pour qu'elle s'adapte au conteneur sans déformation
	 * Utilise un système de mise à l'échelle avec ratio préservé
	 * La preview reste basée sur 1920x1080 mais avec le bon ratio de sortie
	 * @returns {void}
	 */
	function resizeVideoToFitScreen() {
		if (!globalState.currentProject) return;

		const previewContainer = document.getElementById('preview-container');
		const preview = document.getElementById('preview');

		const outputDimension = globalState.getStyle('global', 'video-dimension')!.value as {
			width: number;
			height: number;
		};

		if (previewContainer && preview) {
			// Calcul du ratio de sortie
			const outputRatio = outputDimension.width / outputDimension.height;
			const baseRatio = 16 / 9; // Ratio de référence (1920x1080)

			let previewWidth: number;
			let previewHeight: number;

			if (Math.abs(outputRatio - baseRatio) < 0.01) {
				// Si le ratio de sortie est 16:9 (ou très proche), utiliser 1920x1080
				previewWidth = 1920;
				previewHeight = 1080;
			} else {
				// Sinon, adapter 1920x1080 au ratio de sortie
				if (outputRatio > baseRatio) {
					// Format plus large que 16:9 (ex: 21:9)
					previewWidth = 1920;
					previewHeight = Math.round(1920 / outputRatio);
				} else {
					// Format plus haut que 16:9 (ex: 9:16 portrait)
					previewHeight = 1080;
					previewWidth = Math.round(1080 * outputRatio);
				}
			}

			// Configuration initiale avec les dimensions de preview calculées
			preview.style.width = `${previewWidth}px`;
			preview.style.height = `${previewHeight}px`;
			preview.style.minWidth = `${previewWidth}px`;
			preview.style.minHeight = `${previewHeight}px`;

			// Configuration du conteneur
			previewContainer.style.width = 'auto';
			previewContainer.style.height = globalState.getVideoPreviewState.isFullscreen
				? '100vh'
				: 'calc(100%)';

			// Reset des transformations précédentes
			previewContainer.style.position = 'relative';
			previewContainer.style.zIndex = '0';
			previewContainer.style.transform = 'none';
			previewContainer.style.top = '0';
			previewContainer.style.left = '0';

			let targetW: number;
			let targetH: number;
			if (globalState.getVideoPreviewState.isFullscreen) {
				// Créer ou récupérer la div de fond
				let backgroundDiv = document.getElementById('fullscreen-background');
				if (!backgroundDiv) {
					backgroundDiv = document.createElement('div');
					backgroundDiv.id = 'fullscreen-background';
					backgroundDiv.style.position = 'absolute';
					backgroundDiv.style.top = '0';
					backgroundDiv.style.left = '0';
					backgroundDiv.style.width = '100vw';
					backgroundDiv.style.height = '100vh';
					backgroundDiv.style.zIndex = '9998';
					backgroundDiv.style.backgroundColor = '#11151c';
					backgroundDiv.style.background =
						'repeating-linear-gradient(45deg, #161b22, #161b22 5px, #11151c 5px, #11151c 25px)';
					document.body.appendChild(backgroundDiv);
				}

				// Mode plein écran: fit (letterbox) pour voir toute la vidéo avec des bandes noires
				const screenW = window.innerWidth;
				const screenH = window.innerHeight;
				const scaleFit = Math.min(screenW / previewWidth, screenH / previewHeight);
				targetW = previewWidth * scaleFit;
				targetH = previewHeight * scaleFit;

				preview.style.transform = `scale(${scaleFit})`;
				previewContainer.style.width = `${targetW}px`;
				previewContainer.style.height = `${targetH}px`;
				previewContainer.style.position = 'fixed';
				previewContainer.style.top = '50%';
				previewContainer.style.left = '50%';
				previewContainer.style.transform = 'translate(-50%, -50%)';
				previewContainer.style.zIndex = '9999';
				previewContainer.style.background = 'black';
			} else {
				// Supprimer la div de fond si elle existe
				const backgroundDiv = document.getElementById('fullscreen-background');
				if (backgroundDiv) {
					backgroundDiv.remove();
				}
				// Mode normal: fit (letterbox) centré
				const containerWidth = previewContainer.clientWidth;
				const containerHeight = previewContainer.clientHeight;
				const widthRatio = containerWidth / previewWidth;
				const heightRatio = containerHeight / previewHeight;
				const scaleFit = Math.min(widthRatio, heightRatio);
				preview.style.transform = `scale(${scaleFit})`;
				previewContainer.style.width = `${previewWidth * scaleFit}px`;
				previewContainer.style.height = `${previewHeight * scaleFit}px`;
				previewContainer.style.left = '50%';
				previewContainer.style.top = '50%';
				previewContainer.style.position = 'relative';
				previewContainer.style.transform = 'translate(-50%, -50%)';
			}
		}

		untrack(() => {
			globalState.updateVideoPreviewUI();
		});
	}

	// === GESTION AUDIO NATIVE AVEC FALLBACK HOWLER ===
	type NativePreviewAudioAction =
		'load' | 'play' | 'pause' | 'seek' | 'setVolume' | 'setSpeed' | 'status' | 'unload';
	type NativePreviewAudioStatus = {
		loaded: boolean;
		playing: boolean;
		ended: boolean;
		positionMs: number;
		durationMs: number;
		speed: number;
	};
	type NativePreviewAudioOptions = {
		filePath?: string;
		positionMs?: number;
		durationMs?: number;
		volume?: number;
		speed?: number;
	};
	type BoostedMediaElement = HTMLMediaElement & {
		__quranCaptionAudioBoost?: {
			context: AudioContext;
			source: MediaElementAudioSourceNode;
			gain: GainNode;
		};
	};

	let audioHowl: Howl | null = null; // Instance Howler pour la lecture audio
	const overlappingAudioHowls = new Map<number, Howl>();
	let isPlaying = $state(false); // État de lecture global
	let audioUpdateInterval: ReturnType<typeof setInterval> | null = null; // Intervalle pour la mise à jour du curseur audio
	let audioSpeed = $state(1); // Vitesse de lecture audio
	let loadedAudioKey: string | null | undefined;
	let nativeAudioReady = false;
	let nativeAudioSetupId = 0;
	let nativeAudioSeekId = 0;
	let nativeAudioAnimationFrame: number | null = null;
	let nativeAudioSyncInterval: ReturnType<typeof setInterval> | null = null;
	let nativeAudioStatusPending = false;
	let nativeAudioBasePositionMs = 0;
	let nativeAudioBaseTime = 0;
	let nativeAudioDurationMs = 0;
	let nativeAudioClipStartTime = 0;
	let nativeAudioSourceStartTime = 0;
	let nativeAudioClipDuration = 0;
	let nativeAudioEndHandled = false;
	let requestedAudioClipId: number | null = null;
	let requestedVideoClipId: number | null = null;
	let transitionAnimationFrame: number | null = null;
	let transitionRenderCursorPosition = $state(0);

	/**
	 * Envoie une commande au lecteur audio natif Tauri.
	 * @param {NativePreviewAudioAction} action Action à exécuter.
	 * @param {NativePreviewAudioOptions} options Paramètres facultatifs de la commande.
	 * @returns {Promise<NativePreviewAudioStatus>} État du lecteur après la commande.
	 */
	function controlNativeAudio(
		action: NativePreviewAudioAction,
		options: NativePreviewAudioOptions = {}
	): Promise<NativePreviewAudioStatus> {
		return invoke<NativePreviewAudioStatus>('control_preview_audio', {
			action,
			filePath: options.filePath ?? null,
			positionMs: options.positionMs ?? null,
			durationMs: options.durationMs ?? null,
			volume: options.volume ?? null,
			speed: options.speed ?? null
		});
	}

	/**
	 * Retourne le volume effectif de la preview sous forme linéaire.
	 * @param {number} volumePercent Volume du clip demandé entre 0 et 200.
	 * @returns {number} Gain natif entre 0 et 2.
	 */
	function getNativeAudioVolume(volumePercent: number): number {
		if (globalState.getVideoPreviewState.showVideosAndAudios) return 0;
		return Math.min(2, Math.max(0, volumePercent / 100));
	}

	/**
	 * Libère les lecteurs secondaires utilisés pour les overlaps audio.
	 * @returns {void}
	 */
	function clearOverlappingAudioHowls(): void {
		for (const howl of overlappingAudioHowls.values()) howl.unload();
		overlappingAudioHowls.clear();
	}

	/**
	 * Synchronise les clips audio superposés au lecteur principal de la preview.
	 * @param {boolean} [forceSeek=false] Repositionne aussi les lecteurs déjà actifs.
	 * @returns {void}
	 */
	function syncOverlappingAudioPlaybackAtCursor(forceSeek: boolean = false): void {
		const track = globalState.getAudioTrack;
		const cursorPosition = getTimelineSettings().cursorPosition;
		const primaryClip = track.getCurrentClip(cursorPosition);
		const activeClips = track
			.getCurrentClips(cursorPosition)
			.filter(
				(clip): clip is AssetClip => clip instanceof AssetClip && clip.id !== primaryClip?.id
			);
		const activeIds = new Set(activeClips.map((clip) => clip.id));

		for (const [clipId, howl] of overlappingAudioHowls) {
			if (activeIds.has(clipId)) continue;
			howl.unload();
			overlappingAudioHowls.delete(clipId);
		}

		for (const clip of activeClips) {
			const asset = globalState.currentProject?.content.getAssetById(clip.assetId);
			if (!asset) continue;
			const positionS = ((clip.sourceStartTime ?? 0) + cursorPosition - clip.startTime) / 1000;
			let howl = overlappingAudioHowls.get(clip.id);
			if (!howl) {
				howl = new Howl({
					src: [`${convertFileSrc(asset.filePath)}?v=${asset.mediaReloadToken}`],
					// MKV utilise le conteneur Matroska de WebM ; laisser le décodeur tenter sa lecture.
					format: asset.getFileExtension() === 'mkv' ? ['webm'] : undefined,
					html5: !isLinux,
					rate: audioSpeed,
					mute: globalState.getVideoPreviewState.showVideosAndAudios,
					volume: Math.min(1, Math.max(0, clip.volumePercent / 100)),
					onplay: () => {
						if (howl) applyHowlerVolume(howl, clip.volumePercent);
					}
				});
				overlappingAudioHowls.set(clip.id, howl);
				applyHowlerVolume(howl, clip.volumePercent);
				if (isPlaying) {
					howl.play();
					howl.seek(positionS);
				}
				continue;
			}

			howl.mute(globalState.getVideoPreviewState.showVideosAndAudios);
			if (forceSeek) howl.seek(positionS);
			if (isPlaying && !howl.playing()) howl.play();
			else if (!isPlaying && howl.playing()) howl.pause();
		}
	}

	/**
	 * Recale l'horloge locale sur un instantané retourné par Rust.
	 * @param {NativePreviewAudioStatus} status État courant du lecteur natif.
	 * @returns {void}
	 */
	function applyNativeAudioStatus(status: NativePreviewAudioStatus): void {
		nativeAudioBasePositionMs = status.positionMs;
		nativeAudioDurationMs = status.durationMs;
		nativeAudioBaseTime = performance.now();
		if (!status.ended) nativeAudioEndHandled = false;
	}

	/**
	 * Passe une seule fois à la portion silencieuse suivant l'audio natif.
	 * @returns {void}
	 */
	function handleNativeAudioEnd(): void {
		if (nativeAudioEndHandled) return;
		nativeAudioEndHandled = true;
		stopNativeAudioClock();
		getTimelineSettings().cursorPosition = nativeAudioClipStartTime + nativeAudioClipDuration;
		goNextAudio();
	}

	/**
	 * Calcule la position source courante entre deux synchronisations Rust.
	 * @returns {number} Position courante dans l'audio en millisecondes.
	 */
	function getNativeAudioPosition(): number {
		return nativeAudioBasePositionMs + (performance.now() - nativeAudioBaseTime) * audioSpeed;
	}

	/**
	 * Met à jour le curseur à la fréquence d'affichage depuis l'horloge audio native.
	 * @returns {void}
	 */
	function updateNativeAudioClock(): void {
		if (!nativeAudioReady || !isPlaying) {
			nativeAudioAnimationFrame = null;
			return;
		}

		const positionMs = getNativeAudioPosition();
		const timeInClip = positionMs - nativeAudioSourceStartTime;
		const reachedClipEnd =
			nativeAudioClipDuration > 0
				? timeInClip >= nativeAudioClipDuration
				: nativeAudioDurationMs > 0 && positionMs >= nativeAudioDurationMs;
		if (reachedClipEnd) {
			handleNativeAudioEnd();
			return;
		}

		getTimelineSettings().cursorPosition = nativeAudioClipStartTime + Math.max(0, timeInClip);
		syncOverlappingAudioPlaybackAtCursor();
		syncVideoPlaybackAtCursor();
		nativeAudioAnimationFrame = requestAnimationFrame(updateNativeAudioClock);
	}

	/**
	 * Corrige périodiquement la légère dérive de l'horloge d'affichage.
	 * @returns {Promise<void>} Promesse résolue après la lecture de l'état natif.
	 */
	async function refreshNativeAudioStatus(): Promise<void> {
		if (!nativeAudioReady || !isPlaying || nativeAudioStatusPending) return;
		nativeAudioStatusPending = true;
		const setupId = nativeAudioSetupId;
		try {
			const status = await controlNativeAudio('status');
			if (setupId !== nativeAudioSetupId || !nativeAudioReady || !isPlaying) return;
			applyNativeAudioStatus(status);
			if (status.ended) handleNativeAudioEnd();
		} catch (error) {
			console.error('Native audio status error:', error);
		} finally {
			nativeAudioStatusPending = false;
		}
	}

	/**
	 * Démarre l'horloge d'affichage synchronisée avec le lecteur natif.
	 * @param {NativePreviewAudioStatus} status État natif servant de point de départ.
	 * @returns {void}
	 */
	function startNativeAudioClock(status: NativePreviewAudioStatus): void {
		applyNativeAudioStatus(status);
		if (nativeAudioAnimationFrame === null) {
			nativeAudioAnimationFrame = requestAnimationFrame(updateNativeAudioClock);
		}
		if (nativeAudioSyncInterval === null) {
			nativeAudioSyncInterval = setInterval(refreshNativeAudioStatus, 250);
		}
	}

	/**
	 * Arrête les mises à jour frontend de la position audio native.
	 * @returns {void}
	 */
	function stopNativeAudioClock(): void {
		if (nativeAudioAnimationFrame !== null) {
			cancelAnimationFrame(nativeAudioAnimationFrame);
			nativeAudioAnimationFrame = null;
		}
		if (nativeAudioSyncInterval !== null) {
			clearInterval(nativeAudioSyncInterval);
			nativeAudioSyncInterval = null;
		}
	}

	/**
	 * Bascule sur Howler lorsqu'une opération native n'est pas prise en charge.
	 * @param {unknown} error Erreur ayant provoqué le fallback.
	 * @returns {Promise<void>} Promesse résolue une fois le fallback prêt.
	 */
	async function activateHowlerFallback(error: unknown): Promise<void> {
		const audioAsset = currentAudio();
		if (!audioAsset) return;
		console.warn('Native audio unavailable, using Howler fallback:', error);
		const setupId = ++nativeAudioSetupId;
		nativeAudioSeekId++;
		nativeAudioReady = false;
		stopNativeAudioClock();
		try {
			await controlNativeAudio('unload');
		} catch (_unloadError) {
			// Le fallback reste utilisable même si le thread natif est indisponible.
		}
		if (setupId !== nativeAudioSetupId) return;
		if (audioHowl) audioHowl.unload();
		const fallbackAudio = setupHowlerFallback(audioAsset);
		if (isPlaying) fallbackAudio.play();
	}

	/**
	 * Lance le lecteur natif directement à la position courante de la timeline.
	 * @returns {Promise<void>} Promesse résolue une fois la lecture démarrée.
	 */
	async function playNativeAudioAtCursor(): Promise<void> {
		const setupId = nativeAudioSetupId;
		const currentAudioClip = globalState.getAudioTrack.getCurrentClip();
		const audioAsset = currentAudio();
		if (!audioAsset) return;
		if (currentAudioClip) {
			nativeAudioClipStartTime = currentAudioClip.startTime;
			nativeAudioSourceStartTime =
				currentAudioClip instanceof AssetClip ? (currentAudioClip.sourceStartTime ?? 0) : 0;
			nativeAudioClipDuration = currentAudioClip.duration;
		}
		try {
			const status = await controlNativeAudio('play', {
				filePath: audioAsset.filePath,
				positionMs: getCurrentAudioTimeToPlay() * 1000,
				durationMs: audioAsset.duration.ms,
				volume: getNativeAudioVolume(
					currentAudioClip instanceof AssetClip ? currentAudioClip.volumePercent : 100
				),
				speed: audioSpeed
			});
			if (setupId === nativeAudioSetupId && nativeAudioReady && isPlaying) {
				startNativeAudioClock(status);
			}
		} catch (error) {
			console.error('Native audio play error:', error);
			await activateHowlerFallback(error);
		}
	}

	/**
	 * Positionne le lecteur natif sur le curseur sans recharger le fichier.
	 * @param {boolean} shouldKeepPlaying Indique si la lecture doit continuer après le seek.
	 * @returns {Promise<void>} Promesse résolue après le repositionnement.
	 */
	async function seekNativeAudioToCursor(shouldKeepPlaying: boolean): Promise<void> {
		const setupId = nativeAudioSetupId;
		const seekId = ++nativeAudioSeekId;
		try {
			const status = await controlNativeAudio('seek', {
				positionMs: getCurrentAudioTimeToPlay() * 1000
			});
			if (setupId !== nativeAudioSetupId || seekId !== nativeAudioSeekId || !nativeAudioReady) {
				return;
			}
			if (shouldKeepPlaying && !status.playing) {
				await playNativeAudioAtCursor();
			} else if (shouldKeepPlaying) {
				startNativeAudioClock(status);
			} else {
				applyNativeAudioStatus(status);
			}
		} catch (error) {
			console.error('Native audio seek error:', error);
			await activateHowlerFallback(error);
		}
	}

	/**
	 * Met en pause le lecteur natif et reporte sa position exacte dans la timeline.
	 * @returns {Promise<void>} Promesse résolue après la pause native.
	 */
	async function pauseNativeAudio(): Promise<void> {
		const setupId = nativeAudioSetupId;
		const cursorAtRequest = getTimelineSettings().cursorPosition;
		try {
			const status = await controlNativeAudio('pause');
			if (
				setupId !== nativeAudioSetupId ||
				!nativeAudioReady ||
				isPlaying ||
				getTimelineSettings().cursorPosition !== cursorAtRequest
			) {
				return;
			}
			applyNativeAudioStatus(status);
			getTimelineSettings().cursorPosition =
				nativeAudioClipStartTime + Math.max(0, status.positionMs - nativeAudioSourceStartTime);
			getTimelineSettings().movePreviewTo = getTimelineSettings().cursorPosition;
		} catch (error) {
			console.error('Native audio pause error:', error);
		}
	}

	let videoClipTransitionMode = $derived(() => {
		return String(
			globalState.getStyleValue('global', 'video-clip-transition') ?? 'none'
		) as VideoClipTransitionMode;
	});

	let videoClipTransitionDurationMs = $derived(() => {
		return Math.max(
			0,
			Number(globalState.getStyleValue('global', 'video-clip-transition-duration') ?? 0)
		);
	});

	let videoClipTransitionState = $derived(() => {
		const mode = videoClipTransitionMode();
		const durationMs = videoClipTransitionDurationMs();
		const cursorPosition =
			isPlaying && mode !== 'none' && durationMs > 0
				? transitionRenderCursorPosition
				: getTimelineSettings().cursorPosition;
		const clip = globalState.getVideoTrack.getCurrentVisualClip(cursorPosition);
		const emptyState = {
			currentOpacity: 1,
			showCrossfadeNotice: false
		};

		if (!(clip instanceof AssetClip) || mode === 'none' || durationMs <= 0) return emptyState;

		const videoClips = globalState.getVideoTrack.clips.filter(
			(trackClip): trackClip is AssetClip => trackClip instanceof AssetClip
		);
		const currentIndex = videoClips.findIndex((trackClip) => trackClip.id === clip.id);
		const visualStartTime =
			currentIndex === -1
				? clip.startTime
				: globalState.getVideoTrack.getVisualClipStartTime(currentIndex);
		const visualEndTime = visualStartTime + clip.duration;
		const clipDurationMs = Math.max(1, clip.endTime - clip.startTime);
		const effectiveDurationMs = Math.min(
			mode === 'crossfade' && currentIndex > 0
				? globalState.getVideoTrack.getVideoCrossfadeDurationBeforeClip(currentIndex)
				: durationMs,
			clipDurationMs
		);
		if (effectiveDurationMs <= 0) return emptyState;
		const timeFromStartMs = Math.max(0, cursorPosition - visualStartTime);
		const timeToEndMs = Math.max(0, visualEndTime - cursorPosition);
		const startProgress = Math.min(1, timeFromStartMs / effectiveDurationMs);
		const endProgress = Math.min(1, timeToEndMs / effectiveDurationMs);

		if (mode === 'fade-through-black') {
			return {
				...emptyState,
				currentOpacity: Math.min(startProgress, endProgress)
			};
		}

		if (timeFromStartMs < effectiveDurationMs && currentIndex > 0) {
			return {
				...emptyState,
				showCrossfadeNotice: true
			};
		}

		return emptyState;
	});

	$effect(() => {
		const shouldRun =
			isPlaying && videoClipTransitionMode() !== 'none' && videoClipTransitionDurationMs() > 0;

		if (shouldRun) {
			startTransitionAnimationClock();
		} else {
			stopTransitionAnimationClock();
		}
	});

	/**
	 * Bascule la prévisualisation entre lecture et pause.
	 * @returns {void}
	 */
	export function togglePlayPause() {
		if (isPlaying) {
			pause();
		} else {
			const end = globalState.currentProject?.content.timeline.getLongestTrackDuration().ms ?? 0;
			if (end > 0 && getTimelineSettings().cursorPosition >= end) {
				getTimelineSettings().cursorPosition = 1;
				getTimelineSettings().movePreviewTo = 1;
			}
			play(true);
		}
	}

	/**
	 * Retourne la position de lecture actuelle pour animer les transitions de preview.
	 *
	 * @returns {number} Position courante en millisecondes.
	 */
	function getPreviewRenderCursorPosition(): number {
		if (nativeAudioReady) return getTimelineSettings().cursorPosition;

		const audioClip = globalState.getAudioTrack?.getCurrentClip();
		if (audioHowl && audioClip) {
			const sourceStartTime = audioClip instanceof AssetClip ? (audioClip.sourceStartTime ?? 0) : 0;
			return audioClip.startTime + Math.max(0, audioHowl.seek() * 1000 - sourceStartTime);
		}

		const videoClip = currentVideoClip();
		if (videoElement && videoClip) {
			const clipIndex = globalState.getVideoTrack.clips.findIndex(
				(trackClip) => trackClip.id === videoClip.id
			);
			const visualStartTime =
				clipIndex === -1
					? videoClip.startTime
					: globalState.getVideoTrack.getVisualClipStartTime(clipIndex);
			const sourceStartTime = videoClip instanceof AssetClip ? (videoClip.sourceStartTime ?? 0) : 0;
			return visualStartTime + Math.max(0, videoElement.currentTime * 1000 - sourceStartTime);
		}

		return getTimelineSettings().cursorPosition;
	}

	/**
	 * Anime les opacités de transition avec requestAnimationFrame.
	 *
	 * @returns {void}
	 */
	function startTransitionAnimationClock(): void {
		if (transitionAnimationFrame !== null) return;

		transitionRenderCursorPosition = getPreviewRenderCursorPosition();
		const tick = () => {
			transitionRenderCursorPosition = getPreviewRenderCursorPosition();
			if (
				isPlaying &&
				videoClipTransitionMode() !== 'none' &&
				videoClipTransitionDurationMs() > 0
			) {
				transitionAnimationFrame = requestAnimationFrame(tick);
			} else {
				transitionAnimationFrame = null;
			}
		};

		transitionAnimationFrame = requestAnimationFrame(tick);
	}

	/**
	 * Arrête l'horloge de transition de preview.
	 *
	 * @returns {void}
	 */
	function stopTransitionAnimationClock(): void {
		if (transitionAnimationFrame === null) return;

		cancelAnimationFrame(transitionAnimationFrame);
		transitionAnimationFrame = null;
	}

	/**
	 * Retourne le message affiché quand le crossfade est ignoré en preview.
	 *
	 * @returns {string} Message localisé de preview crossfade.
	 */
	function getCrossfadePreviewNotice(): string {
		return (
			get(LL).editor as unknown as {
				crossfadePreviewNotice: () => string;
			}
		).crossfadePreviewNotice();
	}

	/**
	 * Applique le volume de la piste au lecteur natif ou au fallback Howler.
	 * @param {number} volumePercent Volume du clip demandé entre 0 et 200.
	 * @returns {void}
	 */
	function applyAudioVolume(volumePercent: number): void {
		for (const [clipId, howl] of overlappingAudioHowls) {
			const clip = globalState.getAudioTrack.getClipById(clipId);
			applyHowlerVolume(howl, clip instanceof AssetClip ? clip.volumePercent : 100);
		}
		if (nativeAudioReady) {
			void controlNativeAudio('setVolume', {
				volume: getNativeAudioVolume(volumePercent)
			}).catch((error) => console.error('Native audio volume error:', error));
			return;
		}
		if (audioHowl) applyHowlerVolume(audioHowl, volumePercent);
	}

	/**
	 * Applique le gain du clip au fallback Howler, dont le volume public est borné à 1.
	 * @param {Howl} howl Lecteur audio du clip.
	 * @param {number} volumePercent Volume du clip demandé entre 0 et 200.
	 * @returns {void}
	 */
	function applyHowlerVolume(howl: Howl, volumePercent: number): void {
		const volume = Math.min(2, Math.max(0, volumePercent / 100));
		howl.volume(Math.min(1, volume));
		const sound = (
			howl as unknown as {
				_sounds?: Array<{ _node?: GainNode | HTMLMediaElement; _volume: number }>;
			}
		)._sounds?.[0];
		const node = sound?._node;

		if (node instanceof HTMLMediaElement) {
			const mediaElement = node as BoostedMediaElement;
			if (mediaElement.crossOrigin !== 'anonymous') {
				// Web Audio exige une requête CORS explicite pour les URLs du protocole asset Tauri.
				mediaElement.crossOrigin = 'anonymous';
				mediaElement.load();
			}
			let boost = mediaElement.__quranCaptionAudioBoost;
			if (volume > 1 && !boost) {
				try {
					const context = new AudioContext();
					const source = context.createMediaElementSource(mediaElement);
					const gain = context.createGain();
					source.connect(gain).connect(context.destination);
					boost = { context, source, gain };
					mediaElement.__quranCaptionAudioBoost = boost;
				} catch (error) {
					console.warn('Unable to amplify the reused HTML audio element:', error);
					return;
				}
			}
			if (boost) {
				boost.gain.gain.value = Math.max(1, volume);
				if (isPlaying && boost.context.state !== 'running') void boost.context.resume();
			}
			return;
		}

		if (sound && node?.gain && volume > 1) {
			// Howler réutilise le volume du son lorsqu'il reprend ou change de position.
			sound._volume = volume;
			if (!globalState.getVideoPreviewState.showVideosAndAudios) {
				node.gain.setValueAtTime(volume, node.context.currentTime);
			}
		}
	}

	/**
	 * Affiche une seule erreur audio par projet pendant la session de l'application.
	 * @param {string} message Message localisé à afficher.
	 * @param {number} projectId Projet propriétaire du lecteur en erreur.
	 * @returns {void}
	 */
	function showAudioPreviewError(message: string, projectId: number): void {
		if (
			globalState.currentProject?.detail.id !== projectId ||
			audioErrorNotifiedProjects.has(projectId)
		)
			return;
		audioErrorNotifiedProjects.add(projectId);
		toast.error(message, { id: `audio-preview-error-${projectId}`, position: 'bottom-left' });
	}

	/**
	 * Configure le fallback Howler lorsqu'un format n'est pas lu nativement.
	 * @param {Asset} audioAsset Asset à lire avec Howler.
	 * @returns {Howl} Instance Howler prête à être utilisée.
	 */
	function setupHowlerFallback(audioAsset: Asset): Howl {
		const projectId = globalState.currentProject!.detail.id;
		const setupId = nativeAudioSetupId;
		audioHowl = new Howl({
			mute: globalState.getVideoPreviewState.showVideosAndAudios,
			src: [`${convertFileSrc(audioAsset.filePath)}?v=${audioAsset.mediaReloadToken}`],
			// Howler ne reconnaît pas MKV, même si le décodeur du navigateur sait le lire.
			format: audioAsset.getFileExtension() === 'mkv' ? ['webm'] : undefined,
			html5: !isLinux,
			rate: audioSpeed,
			onplay: () => {
				seekAudio(getCurrentAudioTimeToPlay());
				const clip = globalState.getAudioTrack.getCurrentClip();
				if (audioHowl)
					applyHowlerVolume(audioHowl, clip instanceof AssetClip ? clip.volumePercent : 100);
				if (!audioUpdateInterval) {
					audioUpdateInterval = setInterval(handleAudioTimeUpdate, 10);
				}
			},
			onloaderror: (_id, error) => {
				if (setupId !== nativeAudioSetupId) return;
				console.error('Howler load error:', error);
				if (error === 'No codec support for selected audio sources.') {
					showAudioPreviewError(get(LL).editor.convertToMp4Error(), projectId);
					return;
				}
				if (isLinux && error === 'Decoding audio data failed.') return;
				if (error === 4) {
					showAudioPreviewError(get(LL).editor.audioFileMissing(), projectId);
				} else {
					showAudioPreviewError(
						get(LL).editor.unknownAudioError({ error: JSON.stringify(error) }),
						projectId
					);
				}
			},
			onplayerror: (_id, error) => {
				if (setupId !== nativeAudioSetupId) return;
				console.error('Howler play error:', error);
				if (isPlaybackUnlockError(error)) {
					audioHowl?.once('unlock', () => {
						if (isPlaying && audioHowl && !audioHowl.playing()) audioHowl.play();
					});
					return;
				}
				showAudioPreviewError(
					get(LL).editor.audioFailedToPlay({ error: JSON.stringify(error) }),
					projectId
				);
				pause();
			},
			onpause: () => {
				if (audioUpdateInterval) {
					clearInterval(audioUpdateInterval);
					audioUpdateInterval = null;
				}
			},
			onend: () => {
				if (audioUpdateInterval) {
					clearInterval(audioUpdateInterval);
					audioUpdateInterval = null;
				}
				goNextAudio();
			}
		});
		const currentAudioClip = globalState.getAudioTrack.getCurrentClip();
		applyAudioVolume(currentAudioClip instanceof AssetClip ? currentAudioClip.volumePercent : 100);
		return audioHowl;
	}

	/**
	 * Prépare l'asset courant dans le lecteur natif sans le recharger lors d'un seek.
	 * @returns {Promise<void>} Promesse résolue après le chargement natif ou du fallback.
	 */
	async function setupAudio(): Promise<void> {
		if (isExportCapturePreview) return;
		const setupId = ++nativeAudioSetupId;
		const audioAsset = currentAudio();
		const currentAudioClip = globalState.getAudioTrack.getCurrentClip();
		requestedAudioClipId = currentAudioClip?.id ?? null;
		nativeAudioSeekId++;
		nativeAudioReady = false;
		stopNativeAudioClock();
		if (audioHowl) {
			audioHowl.unload();
			audioHowl = null;
		}
		if (audioUpdateInterval) {
			clearInterval(audioUpdateInterval);
			audioUpdateInterval = null;
		}

		if (!audioAsset) {
			try {
				await controlNativeAudio('unload');
			} catch (error) {
				console.error('Native audio unload error:', error);
			}
			if (isPlaying && !currentVideo()) playSilentAudio();
			return;
		}

		try {
			nativeAudioClipStartTime = currentAudioClip?.startTime ?? 0;
			nativeAudioSourceStartTime =
				currentAudioClip instanceof AssetClip ? (currentAudioClip.sourceStartTime ?? 0) : 0;
			nativeAudioClipDuration = currentAudioClip?.duration ?? 0;
			const status = await controlNativeAudio('load', {
				filePath: audioAsset.filePath,
				durationMs: audioAsset.duration.ms,
				volume: getNativeAudioVolume(
					currentAudioClip instanceof AssetClip ? currentAudioClip.volumePercent : 100
				),
				speed: audioSpeed
			});
			if (setupId !== nativeAudioSetupId) return;
			nativeAudioReady = true;
			applyNativeAudioStatus(status);
			if (isPlaying) {
				await playNativeAudioAtCursor();
			} else {
				await seekNativeAudioToCursor(false);
			}
		} catch (error) {
			if (setupId !== nativeAudioSetupId) return;
			await activateHowlerFallback(error);
		}
	}

	// === CONTRÔLES DE LECTURE ===

	/**
	 * Joue l'audio silencieux quand aucun média n'est disponible
	 * Simule la présence d'un asset et clip pour le bon fonctionnement
	 * @returns {void}
	 */
	function playSilentAudio() {
		loadedAudioKey = undefined;
		requestedAudioClipId = null;
		if (nativeAudioReady) {
			nativeAudioSetupId++;
			nativeAudioReady = false;
			stopNativeAudioClock();
			void controlNativeAudio('unload').catch((error) =>
				console.error('Native audio unload error:', error)
			);
		}
		// Nettoie l'instance audio précédente
		if (audioHowl) {
			audioHowl.unload();
			audioHowl = null;
		}

		// Crée une nouvelle instance Howl pour silent.ogg
		audioHowl = new Howl({
			src: ['/silent.ogg'], // Chemin vers le fichier silent.ogg dans static/
			html5: !isLinux,
			loop: true, // Répète en boucle pour simuler une lecture continue
			volume: 0, // Volume à 0 pour être réellement silencieux
			onplay: () => {
				// Protection: si l'utilisateur a déjà mis pause avant que Howl
				// ait fini de charger, on ne démarre pas la lecture.
				if (!isPlaying) {
					audioHowl?.pause();
					return;
				}

				// Démarre la mise à jour du curseur
				if (!audioUpdateInterval) {
					audioUpdateInterval = setInterval(() => {
						// Avance le curseur manuellement de 10ms à chaque intervalle
						if (isPlaying) {
							getTimelineSettings().cursorPosition += 10;
							syncAudioPlaybackAtCursor();
							syncVideoPlaybackAtCursor();
						}
					}, 10);
				}
			},
			onpause: () => {
				// Arrête la mise à jour du curseur
				if (audioUpdateInterval) {
					clearInterval(audioUpdateInterval);
					audioUpdateInterval = null;
				}
			}
		});

		audioHowl.play();
	}

	/**
	 * Lance la lecture audio et vidéo
	 * @param {boolean} _fromButton Indique si l'action vient du bouton play.
	 * @returns {void}
	 */
	function play(_fromButton: boolean = false) {
		// Vérification de la présence de médias
		if (!currentVideo() && !currentAudio()) {
			// Si aucun média, joue silent.ogg pour simuler une lecture
			isPlaying = true;
			globalState.getVideoPreviewState.isPlaying = true;
			playSilentAudio();
			return;
		}

		if (!currentAudio() && isVideoLooping()) {
			playSilentAudio();
		}

		isPlaying = true;
		globalState.getVideoPreviewState.isPlaying = true;

		// Lance la lecture audio et vidéo simultanément
		if (nativeAudioReady && currentAudio()) {
			void playNativeAudioAtCursor();
		} else if (audioHowl) {
			audioHowl.play();
		}
		syncOverlappingAudioPlaybackAtCursor(true);
		if (videoElement) {
			videoElement.play();
		}
	}

	/**
	 * Met en pause la lecture audio et vidéo
	 * @returns {void}
	 */
	function pause() {
		isPlaying = false;
		globalState.getVideoPreviewState.isPlaying = false;
		stopTransitionAnimationClock();
		stopNativeAudioClock();

		// Pause audio et vidéo
		if (nativeAudioReady) {
			void pauseNativeAudio();
		} else if (audioHowl) {
			audioHowl.pause();

			// Si c'est un audio silencieux (pas de média réel), on le décharge complètement
			if (!currentVideo() && !currentAudio()) {
				audioHowl.unload();
				audioHowl = null;
			}
		}
		if (videoElement) {
			videoElement.pause();
		}
		for (const howl of overlappingAudioHowls.values()) howl.pause();

		// Prépare la synchronisation pour la prochaine lecture

		// Arrête la mise à jour du curseur audio AVANT de set le movePreviewTo
		if (audioUpdateInterval) {
			clearInterval(audioUpdateInterval);
			audioUpdateInterval = null;
		}

		getTimelineSettings().movePreviewTo = getTimelineSettings().cursorPosition;
	}

	/**
	 * Navigue vers une position spécifique dans l'audio
	 * @param {number} val Position en secondes.
	 * @returns {void}
	 */
	function seekAudio(val: number) {
		if (audioHowl) {
			audioHowl.seek(val);
		}
	}

	/**
	 * Détecte les erreurs de lecture liées au verrouillage autoplay du navigateur.
	 * @param {unknown} error Erreur renvoyée par le lecteur natif ou le navigateur.
	 * @returns {boolean} `true` lorsque l'erreur provient du verrouillage autoplay.
	 */
	function isPlaybackUnlockError(error: unknown): boolean {
		if (typeof error !== 'string') return false;

		const normalizedError = error.toLowerCase();
		return (
			normalizedError.includes('playback was unable to start') ||
			normalizedError.includes('notallowederror') ||
			normalizedError.includes('user interaction')
		);
	}

	/**
	 * Synchronise les médias avec le curseur sans redémarrer inutilement
	 * la lecture quand un simple seek suffit.
	 * @returns {void}
	 */
	function syncMediaToCursorPosition() {
		const shouldKeepPlaying = isPlaying;
		const video = currentVideo();
		const audio = currentAudio();

		if (videoElement && video) {
			videoElement.currentTime = getCurrentVideoTimeToPlay();

			if (shouldKeepPlaying && videoElement.paused) {
				void videoElement.play().catch(() => {
					// Vidéo muette: ignorer un blocage ponctuel n'affecte pas l'audio.
				});
			}
		}

		if (nativeAudioReady && audio) {
			void seekNativeAudioToCursor(shouldKeepPlaying);
		} else if (audioHowl && audio) {
			if (audioUpdateInterval) {
				clearInterval(audioUpdateInterval);
				audioUpdateInterval = null;
			}
			audioHowl.unload();
			const fallbackAudio = setupHowlerFallback(audio);
			if (shouldKeepPlaying) fallbackAudio.play();
		}
		syncOverlappingAudioPlaybackAtCursor(true);
	}

	/**
	 * Attend le fond chargé et synchronisé avant une capture d'image.
	 * @returns {Promise<void>} Promesse résolue lorsque le média courant est prêt.
	 */
	export async function waitForBackgroundMedia(): Promise<void> {
		const video = videoElement;
		if (video && currentVideo()) {
			const deadline = Date.now() + 10_000;
			while (video.readyState < 1 || video.currentSrc !== video.src) {
				if (video.error || Date.now() > deadline)
					throw new Error('Image export background failed to load');
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
			video.currentTime = Math.min(
				getCurrentVideoTimeToPlay(),
				Math.max(0, video.duration - 0.001)
			);
			while (video.seeking || video.readyState < 2) {
				if (video.error || Date.now() > deadline)
					throw new Error('Image export background seek timed out');
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
		}
		await Promise.all(
			Array.from(document.querySelectorAll<HTMLImageElement>('#preview img')).map((image) =>
				image.decode()
			)
		);
	}

	// === NAVIGATION ENTRE MÉDIAS ===
	/**
	 * Continue la lecture dans l'espace situé après un clip vidéo.
	 * @returns {void}
	 */
	function goNextVideo() {
		const timelineSettings = getTimelineSettings();
		const currentClip = globalState.getVideoTrack.getCurrentClip(timelineSettings.cursorPosition);
		if (!currentClip) return;
		timelineSettings.cursorPosition = currentClip.endTime + 1;
		requestedVideoClipId = null;
		timelineSettings.movePreviewTo = timelineSettings.cursorPosition;

		if (!globalState.getAudioTrack.getCurrentClip(timelineSettings.cursorPosition)) {
			playSilentAudio();
		}
	}

	/**
	 * Continue la lecture dans le silence situé après un clip audio.
	 * @returns {void}
	 */
	function goNextAudio() {
		const timelineSettings = getTimelineSettings();
		const currentClip = globalState.getAudioTrack.getCurrentClip(timelineSettings.cursorPosition);
		if (currentClip) timelineSettings.cursorPosition = currentClip.endTime + 1;
		requestedAudioClipId = null;
		timelineSettings.movePreviewTo = timelineSettings.cursorPosition;
	}

	/**
	 * Active automatiquement l'audio lorsque le curseur entre dans un clip depuis un silence.
	 * @returns {void}
	 */
	function syncAudioPlaybackAtCursor(): void {
		if (!isPlaying) return;
		syncOverlappingAudioPlaybackAtCursor();
		const currentClip = globalState.getAudioTrack.getCurrentClip(
			getTimelineSettings().cursorPosition
		);
		if (!currentClip || currentClip.id === requestedAudioClipId) return;

		requestedAudioClipId = currentClip.id;
		getTimelineSettings().movePreviewTo = getTimelineSettings().cursorPosition;
	}

	/**
	 * Active automatiquement la vidéo lorsque le curseur entre dans un clip depuis un espace vide.
	 * @returns {void}
	 */
	function syncVideoPlaybackAtCursor(): void {
		if (!isPlaying) return;
		const currentClip = globalState.getVideoTrack.getCurrentVisualClip(
			getTimelineSettings().cursorPosition
		);
		if (!currentClip) {
			if (requestedVideoClipId !== null || currentVideo()) {
				videoElement?.pause();
				getTimelineSettings().movePreviewTo = getTimelineSettings().cursorPosition;
			}
			requestedVideoClipId = null;
			return;
		}
		if (currentClip.id === requestedVideoClipId) return;

		requestedVideoClipId = currentClip.id;
		getTimelineSettings().movePreviewTo = getTimelineSettings().cursorPosition;
	}

	/**
	 * Affiche les contrôles plein écran puis les masque après deux secondes d'inactivité.
	 * @returns {void}
	 */
	function revealFullscreenControls(): void {
		if (!globalState.getVideoPreviewState.isFullscreen) return;
		fullscreenControlsVisible = true;
		clearTimeout(fullscreenControlsTimer);
		fullscreenControlsTimer = setTimeout(() => {
			fullscreenControlsVisible = false;
		}, 2000);
	}

	$effect(() => {
		if (!globalState.getVideoPreviewState.isFullscreen) return;
		revealFullscreenControls();
		return () => clearTimeout(fullscreenControlsTimer);
	});

	onMount(() => {
		// Si Quran Caption a été quitté en fullscreen, on enlève le fullscreen.
		if (globalState.getVideoPreviewState.isFullscreen) {
			globalState.getVideoPreviewState.toggleFullScreen();
		}

		globalState.getVideoPreviewState.togglePlayPause = togglePlayPause;
	});
</script>

<svelte:window
	onpointermove={revealFullscreenControls}
	onpointerdown={revealFullscreenControls}
	onkeydown={(e) => {
		revealFullscreenControls();
		if (e.key === 'Escape' && globalState.getVideoPreviewState.isFullscreen) {
			globalState.getVideoPreviewState.toggleFullScreen();
		}
	}}
/>

<section
	dir="ltr"
	class="overflow-hidden min-h-0"
	id="video-preview-section"
	style={showControls
		? `height: ${globalState.settings!.persistentUiState.projectEditorLayout.upperSectionHeight}%;`
		: ''}
>
	<div
		dir="ltr"
		class="w-full h-full flex flex-col relative overflow-hidden background-primary"
		id="preview-container"
	>
		<!-- Conteneur de la prévisualisation vidéo avec mise à l'échelle -->
		<div class="relative origin-top-left overflow-hidden bg-black" id="preview">
			{#if showAntiCollisionNotice}
				<AntiCollisionNotice
					copy={antiCollisionNoticeCopy}
					onDismiss={dismissAntiCollisionNotice}
				/>
			{/if}
			{#if !globalState.getVideoPreviewState.showVideosAndAudios || isImageExportPreview}
				{@const transitionState = videoClipTransitionState()}
				<PreviewBackgroundMedia
					bind:videoElement
					enabled={showVideoPreview}
					crossOrigin={isImageExportPreview ? 'anonymous' : undefined}
					video={currentVideo()}
					image={currentImage()}
					loop={isVideoLooping()}
					style={backgroundMediaStyle}
					zoom={imageZoom}
					opacity={transitionState.currentOpacity}
					showCrossfadeNotice={transitionState.showCrossfadeNotice && !isImageExportPreview}
					crossfadeNotice={getCrossfadePreviewNotice()}
					onVideoEnded={goNextVideo}
				/>
			{/if}

			<!-- Contient l'affichage des sous-titres et de tout les autres style -->
			<VideoOverlay />
		</div>
	</div>
</section>

{#if globalState.getVideoPreviewState.isFullscreen && !isExportCapturePreview}
	<div
		class="fullscreen-controls"
		hidden={globalState.presetLibrary.isGeneratingPreview}
		class:controls-hidden={!fullscreenControlsVisible}
		inert={!fullscreenControlsVisible}
		onfocusin={revealFullscreenControls}
	>
		<VideoPreviewControlsBar {togglePlayPause} />
	</div>
{:else if showControls}
	<VideoPreviewControlsBar {togglePlayPause} />
{/if}

<style>
	.fullscreen-controls {
		position: fixed;
		inset: auto 0 0;
		z-index: 10000;
		padding: 1.5rem;
		background: linear-gradient(transparent, rgba(0, 0, 0, 0.75));
		transition: opacity 200ms ease;
	}

	.controls-hidden {
		opacity: 0;
		pointer-events: none;
	}

	/* Styles pour assurer un dimensionnement correct */
	#preview-container {
		height: 100%;
		min-height: 0;
	}
	#preview {
		height: 100%;
		min-height: 0;
	}
</style>
