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
	import VideoPreviewControlsBar from './VideoPreviewControlsBar.svelte';
	import VideoOverlay from './VideoOverlay.svelte';
	import { playableLocalVideo } from '$lib/services/PlayableLocalVideo';

	let {
		showControls,
		useSplitHeight = true
	}: {
		showControls: boolean;
		useSplitHeight?: boolean;
	} = $props();

	const isLinux = $derived(navigator?.userAgent?.toLowerCase()?.includes('linux') ?? false);
	const isAndroid = /android/i.test(navigator?.userAgent ?? '');
	const isExportRenderer =
		typeof window !== 'undefined' && window.location.pathname.includes('/exporter');
	const NATIVE_SILENCE_PATH = '__qurancaption_silence__';
	let showVideoPreview = $derived(isExportRenderer || globalState.uiState.showVideoPreview);
	let audioSetupId = 0;
	let fullscreenControlsVisible = $state(false);
	let fullscreenControlsTimer: ReturnType<typeof setTimeout> | undefined;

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
		if (!showVideoPreview) return null;
		if (getTimelineSettings().movePreviewTo !== undefined) {
			return untrack(() => {
				const timeline = globalState.currentProject!.content.timeline;
				const asset = timeline.getCurrentAssetOnTrack(TrackType.Video);
				return asset?.type === AssetType.Image ? asset : timeline.getBackgroundImage();
			});
		}
	});

	// Récupère l'asset audio actuellement sous le curseur de la timeline
	let currentAudioAsset = $derived(
		globalState.currentProject!.content.timeline.getCurrentAssetOnTrack(TrackType.Audio)
	);
	let currentAudio = $derived(() => {
		if (getTimelineSettings().movePreviewTo !== undefined) return currentAudioAsset;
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
	type VideoClipTransitionMode = 'none' | 'fade-through-black' | 'crossfade';

	// === EFFETS RÉACTIFS ===
	$effect(() => {
		if (!globalState.getVideoPreviewState.isFullscreen) fullscreenControlsVisible = false;
	});

	// Effect qui redimensionne la vidéo quand la hauteur de la prévisualisation change
	$effect(() => {
		const layout = globalState.settings?.persistentUiState.projectEditorLayout;
		const _ = [layout?.upperSectionHeight, layout?.stylePreviewHeight];

		resizeVideoToFitScreen();
	});

	$effect(() => {
		// Le plein écran du renderer d'export sert uniquement aux captures.
		if (isExportRenderer) return;
		const dimensions = globalState.getStyle('global', 'video-dimension')?.value as
			{ width: number; height: number } | undefined;
		void invoke('set_android_landscape_allowed', {
			allowed:
				globalState.getVideoPreviewState.isFullscreen &&
				Boolean(dimensions && dimensions.width >= dimensions.height)
		}).catch((error) => console.error('Android orientation error:', error));
	});

	// Effect qui recharge l'audio quand l'asset audio change
	$effect(() => {
		const audio = currentAudio();
		audio?.mediaReloadToken;
		untrack(() => {
			setupAudio(); // Configure le nouveau fichier audio avec Howler
		});
	});

	$effect(() => {
		const volumePercent = getEffectiveAudioVolume();
		untrack(() => applyAudioVolume(volumePercent));
	});

	// Effect principal de synchronisation - se déclenche quand le curseur bouge
	$effect(() => {
		if (globalState.currentProject?.projectEditorState.timeline.movePreviewTo !== undefined) {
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
				globalState.getVideoPreviewState.scrollTimelineToCursor();
			});
		}
	});

	// === FONCTIONS DE CALCUL DE TEMPS ===

	/**
	 * Calcule le temps à jouer dans l'audio en fonction de la position du curseur
	 * @returns Temps en secondes dans l'audio
	 */
	function getCurrentAudioTimeToPlay(): number {
		const currentClip = globalState.getAudioTrack.getCurrentClip();

		if (!currentClip) return 0;

		// Le temps dans l'audio = position du curseur - début du clip
		const sourceStartTime =
			currentClip instanceof AssetClip ? (currentClip.sourceStartTime ?? 0) : 0;
		const timeInClip =
			sourceStartTime + getTimelineSettings().movePreviewTo - currentClip.startTime;
		return Math.max(0, timeInClip / 1000); // Convertit en secondes pour Howler
	}

	/**
	 * Calcule le temps à jouer dans la vidéo en fonction de la position du curseur
	 * @param {number} refTime Position de référence dans la timeline, en millisecondes.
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
		if (nativeAudioActive) void invoke('native_audio_release');
		if (audioHowl) {
			audioHowl.unload();
			audioHowl = null;
		}
		if (videoElement) {
			videoElement.pause();
			videoElement.removeAttribute('src');
			videoElement.load();
		}
	}

	/**
	 * Met la prévisualisation en pause lorsque l'application quitte le premier plan.
	 * @returns {void}
	 */
	function pauseWhenAppIsHidden(): void {
		if (document.visibilityState === 'hidden' && isPlaying) pause();
	}

	onDestroy(() => {
		audioSetupId++;
		if (audioHowl) {
			audioHowl.unload(); // Libère les ressources audio
			audioHowl = null;
		}

		window.removeEventListener('resize', resizeVideoToFitScreen);
		window.removeEventListener('qurancaption-release-asset-media', releaseAssetMedia);
		document.removeEventListener('visibilitychange', pauseWhenAppIsHidden);
	});

	// === CYCLE DE VIE DU COMPOSANT ===
	onMount(() => {
		resizeVideoToFitScreen(); // Redimensionne initial
		window.addEventListener('resize', resizeVideoToFitScreen); // Écoute le redimensionnement de fenêtre
		window.addEventListener('qurancaption-release-asset-media', releaseAssetMedia);
		document.addEventListener('visibilitychange', pauseWhenAppIsHidden);

		// Force la synchronisation initiale vidéo/audio avec la position du curseur
		triggerVideoAndAudioToFitCursor();
	});

	function setPlaybackSpeed(speed: number) {
		audioSpeed = speed; // Met à jour la vitesse audio
		if (videoElement) {
			videoElement.playbackRate = speed;
		}
		if (nativeAudioActive) {
			void invoke('native_audio_set_speed', { speed });
		} else if (audioHowl) {
			audioHowl.rate(speed);
		}
	}

	$effect(() => {
		const speed = getSpeed();
		untrack(() => {
			setPlaybackSpeed(speed);
		});
	});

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
		if (!isExportRenderer) void invoke('set_android_landscape_allowed', { allowed: false });

		// Supprime la div de fond fullscreen si elle existe
		const backgroundDiv = document.getElementById('fullscreen-background');
		if (backgroundDiv) {
			backgroundDiv.remove();
		}
	});

	// Effect pour s'assurer que l'événement ontimeupdate est toujours assigné à l'élément vidéo
	$effect(() => {
		if (videoElement) {
			videoElement.ontimeupdate = handleVideoTimeUpdate;
		}
	});

	/**
	 * Force le déclenchement de la synchronisation en modifiant movePreviewTo
	 * Trick pour déclencher l'effect de synchronisation
	 */
	function triggerVideoAndAudioToFitCursor() {
		getTimelineSettings().movePreviewTo = getTimelineSettings().cursorPosition + 1;
	}

	// === GESTION DES MISES À JOUR DE TEMPS ===

	/**
	 * Gestionnaire principal pour les mises à jour du curseur de la timeline
	 * Priorité à l'audio si disponible, sinon utilise la vidéo
	 */
	function handleVideoTimeUpdate() {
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

				const absolutePosition = currentClip.startTime + Math.max(0, timeInClip);
				getTimelineSettings().cursorPosition = absolutePosition;
				syncAudioPlaybackAtCursor();
			}
		}
	}

	/**
	 * Met à jour le curseur de la timeline basé sur la position de l'audio
	 * Plus précis que la vidéo pour la synchronisation
	 */
	function handleAudioTimeUpdate() {
		if (nativeAudioActive && isPlaying) {
			if (nativeAudioPollPending) return;
			nativeAudioPollPending = true;
			void invoke<{ positionMs: number; isPlaying: boolean; ended: boolean }>(
				'native_audio_get_state'
			)
				.then((state) => {
					nativeAudioPositionMs = state.positionMs;
					const currentAudioClip = globalState.getAudioTrack?.getCurrentClip();
					if (nativeAudioSilent) {
						getTimelineSettings().cursorPosition =
							nativeAudioTimelineStartMs + nativeAudioPositionMs;
					} else if (currentAudioClip) {
						const timeInClip = nativeAudioPositionMs - nativeAudioSourceStartTime;
						if (timeInClip >= nativeAudioClipDuration || state.ended) {
							getTimelineSettings().cursorPosition = currentAudioClip.endTime;
							nativeAudioEndHandled = true;
							if (audioUpdateInterval) {
								clearInterval(audioUpdateInterval);
								audioUpdateInterval = null;
							}
							goNextAudio();
							return;
						}
						getTimelineSettings().cursorPosition =
							currentAudioClip.startTime + Math.max(0, timeInClip);
					}
					syncAudioPlaybackAtCursor();
					syncVideoPlaybackAtCursor();
					if (state.ended && !nativeAudioEndHandled) {
						nativeAudioEndHandled = true;
						if (audioUpdateInterval) {
							clearInterval(audioUpdateInterval);
							audioUpdateInterval = null;
						}
						goNextAudio();
					}
				})
				.catch((error) => console.error('Media3 state error:', error))
				.finally(() => {
					nativeAudioPollPending = false;
				});
			return;
		}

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
				syncVideoPlaybackAtCursor();
			}
		}
	}

	// === GESTION DU REDIMENSIONNEMENT ===

	/**
	 * Redimensionne la vidéo pour qu'elle s'adapte au conteneur sans déformation
	 * Utilise un système de mise à l'échelle avec ratio préservé
	 * La preview reste basée sur 1920x1080 mais avec le bon ratio de sortie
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
					backgroundDiv.addEventListener('click', toggleFullscreenControls);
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

	// === GESTION AUDIO AVEC HOWLER ===
	type BoostedMediaElement = HTMLMediaElement & {
		__quranCaptionAudioBoost?: {
			context: AudioContext;
			source: MediaElementAudioSourceNode;
			gain: GainNode;
		};
	};

	let audioHowl: Howl | null = null; // Instance Howler pour la lecture audio
	let nativeAudioActive = false;
	let nativeAudioPositionMs = 0;
	let nativeAudioTimelineStartMs = 0;
	let nativeAudioSilent = false;
	let nativeAudioPollPending = false;
	let nativeAudioEndHandled = false;
	let nativeAudioLoadPromise: Promise<unknown> | null = null;
	let nativeAudioSourceStartTime = 0;
	let nativeAudioClipDuration = 0;
	let requestedAudioClipId: number | null = null;
	let requestedVideoClipId: number | null = null;
	let audioBoostContext: AudioContext | null = null;
	let isPlaying = $state(false); // État de lecture global
	let audioUpdateInterval: ReturnType<typeof setInterval> | null = null; // Intervalle pour la mise à jour du curseur audio
	let audioSpeed = $state(1); // Vitesse de lecture audio
	let transitionAnimationFrame: number | null = null;
	let transitionRenderCursorPosition = $state(0);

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
		const audioClip = globalState.getAudioTrack?.getCurrentClip();
		if (nativeAudioActive && audioClip) {
			return audioClip.startTime + Math.max(0, nativeAudioPositionMs - nativeAudioSourceStartTime);
		}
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

	/** Calcule le gain de préécoute du clip et de la piste. @returns {number} Gain en pourcentage. */
	function getEffectiveAudioVolume(): number {
		const track = globalState.getAudioTrack;
		const clip = track.getCurrentClip();
		return track.volumePercent * (clip instanceof AssetClip ? clip.volumePercent / 100 : 1);
	}

	/**
	 * Applique le volume de la piste à Howler, y compris au-delà de 100 %.
	 * @param {number} volumePercent Volume demandé entre 0 et 200.
	 * @returns {void}
	 */
	function applyAudioVolume(volumePercent: number): void {
		if (nativeAudioActive) {
			const volume = globalState.getVideoPreviewState.showVideosAndAudios
				? 0
				: Math.min(2, Math.max(0, volumePercent / 100));
			void invoke('native_audio_set_volume', { volume });
			return;
		}
		if (!audioHowl) return;

		const volume = Math.min(2, Math.max(0, volumePercent / 100));
		audioHowl.volume(Math.min(1, volume));
		const node = (
			audioHowl as unknown as {
				_sounds?: Array<{ _node?: GainNode | HTMLMediaElement }>;
			}
		)._sounds?.[0]?._node;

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
				audioBoostContext = boost.context;
			}
			return;
		}

		if (node?.gain) node.gain.value = volume;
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
	 * Configure et initialise l'instance Howler pour l'audio actuel
	 */
	function setupAudio() {
		const setupId = ++audioSetupId;
		const projectId = globalState.currentProject!.detail.id;
		const audioAsset = currentAudio();
		const currentAudioClip = globalState.getAudioTrack.getCurrentClip();
		requestedAudioClipId = currentAudioClip?.id ?? null;
		const wasNativeAudioActive = nativeAudioActive;

		// Nettoyage de l'instance précédente
		if (audioHowl) {
			audioHowl.unload();
			audioHowl = null;
		}
		if (audioUpdateInterval) {
			clearInterval(audioUpdateInterval);
			audioUpdateInterval = null;
		}
		// FFmpeg lit directement les fichiers audio; le renderer caché ne doit pas
		// remplacer le lecteur Media3 singleton utilisé par le projet visible.
		if (isExportRenderer) {
			nativeAudioActive = false;
			nativeAudioSilent = false;
			nativeAudioLoadPromise = null;
			return;
		}
		if (!audioAsset && isAndroid && isPlaying) {
			playSilentAudio();
			return;
		}
		nativeAudioActive = isAndroid && Boolean(audioAsset);
		nativeAudioSilent = false;
		if (wasNativeAudioActive && !nativeAudioActive) {
			void invoke('native_audio_release');
		}
		nativeAudioEndHandled = false;

		if (audioAsset) {
			nativeAudioSourceStartTime =
				currentAudioClip instanceof AssetClip ? (currentAudioClip.sourceStartTime ?? 0) : 0;
			nativeAudioClipDuration = currentAudioClip?.duration ?? 0;
			if (nativeAudioActive) {
				nativeAudioPositionMs = getCurrentAudioTimeToPlay() * 1000;
				const volume = globalState.getVideoPreviewState.showVideosAndAudios
					? 0
					: Math.min(2, Math.max(0, getEffectiveAudioVolume() / 100));
				nativeAudioLoadPromise = invoke('native_audio_load', {
					filePath: audioAsset.filePath,
					positionMs: Math.round(nativeAudioPositionMs),
					speed: audioSpeed,
					volume
				}).catch((error) => {
					if (setupId !== audioSetupId) return;
					console.error('Media3 load error:', error);
					showAudioPreviewError(
						get(LL).editor.audioFailedToPlay({ error: JSON.stringify(error) }),
						projectId
					);
				});
				return;
			}

			audioHowl = new Howl({
				mute: globalState.getVideoPreviewState.showVideosAndAudios,
				src: [`${convertFileSrc(audioAsset.filePath)}?v=${audioAsset.mediaReloadToken}`],
				// Howler ne reconnaît pas MKV, même si le décodeur du navigateur sait le lire.
				format: audioAsset.getFileExtension() === 'mkv' ? ['webm'] : undefined,
				html5: !isLinux, // Use Web Audio API only on Linux for better compatibility
				rate: audioSpeed, // Vitesse de lecture initiale
				onplay: () => {
					void audioBoostContext?.resume();
					// Synchronise la position dans l'audio avec la position du curseur
					seekAudio(getCurrentAudioTimeToPlay());

					// Démarre la mise à jour régulière du curseur
					if (!audioUpdateInterval) {
						audioUpdateInterval = setInterval(handleAudioTimeUpdate, 10); // Mise à jour toutes les 10ms
					}
				},
				onloaderror: (id, error) => {
					if (setupId !== audioSetupId) return;
					console.error('Howler load error:', error);
					if (error === 'No codec support for selected audio sources.') {
						showAudioPreviewError(get(LL).editor.convertToMp4Error(), projectId);
						return;
					}
					// On Linux, Web Audio API might report decoding errors even if it works partially or for VBR.
					if (isLinux && error === 'Decoding audio data failed.') {
						return;
					}
					if (error === 4) {
						showAudioPreviewError(get(LL).editor.audioFileMissing(), projectId);
					} else {
						showAudioPreviewError(
							get(LL).editor.unknownAudioError({ error: JSON.stringify(error) }),
							projectId
						);
					}
				},
				onplayerror: (id, error) => {
					if (setupId !== audioSetupId) return;
					console.error('Howler play error:', error);

					if (isPlaybackUnlockError(error)) {
						audioHowl?.once('unlock', () => {
							if (isPlaying && audioHowl && !audioHowl.playing()) {
								audioHowl.play();
							}
						});
						return;
					}

					showAudioPreviewError(
						get(LL).editor.audioFailedToPlay({ error: JSON.stringify(error) }),
						projectId
					);
					// Fallback si la lecture échoue réellement
					pause();
				},
				onpause: () => {
					// Arrête la mise à jour du curseur lors de la pause
					if (audioUpdateInterval) {
						clearInterval(audioUpdateInterval);
						audioUpdateInterval = null;
					}
				},
				onend: () => {
					// Nettoyage et passage au média suivant quand l'audio se termine
					if (audioUpdateInterval) {
						clearInterval(audioUpdateInterval);
						audioUpdateInterval = null;
					}
					goNextAudio();
				}
			});
			applyAudioVolume(getEffectiveAudioVolume());
		}
	}

	// === CONTRÔLES DE LECTURE ===

	/**
	 * Joue l'audio silencieux quand aucun média n'est disponible
	 * Simule la présence d'un asset et clip pour le bon fonctionnement
	 */
	function playSilentAudio() {
		requestedAudioClipId = null;
		if (isAndroid) {
			nativeAudioActive = true;
			nativeAudioSilent = true;
			nativeAudioTimelineStartMs = getTimelineSettings().cursorPosition;
			nativeAudioPositionMs = 0;
			nativeAudioEndHandled = false;
			nativeAudioLoadPromise = invoke('native_audio_load', {
				filePath: NATIVE_SILENCE_PATH,
				positionMs: 0,
				speed: audioSpeed,
				volume: 0
			});
			void nativeAudioLoadPromise
				.then(() => {
					if (!isPlaying) return;
					return invoke('native_audio_play', { positionMs: 0 });
				})
				.catch((error) => {
					console.error('Media3 silence error:', error);
					pause();
				});
			if (!audioUpdateInterval) {
				audioUpdateInterval = setInterval(handleAudioTimeUpdate, 30);
			}
			return;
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
	 * @param fromButton - Indique si l'action vient du bouton play (pour afficher un toast si nécessaire)
	 */
	function play(_fromButton: boolean = false) {
		isPlaying = true;
		globalState.getVideoPreviewState.isPlaying = true;

		// Vérification de la présence de médias
		if (!currentVideo() && !currentAudio()) {
			// Si aucun média, joue silent.ogg pour simuler une lecture
			playSilentAudio();
			return;
		}

		if (!currentAudio() && (isAndroid || isVideoLooping())) {
			playSilentAudio();
		} else if (nativeAudioActive) {
			// Lance la lecture audio et vidéo simultanément
			nativeAudioEndHandled = false;
			nativeAudioPositionMs = getCurrentAudioTimeToPlay() * 1000;
			void (nativeAudioLoadPromise ?? Promise.resolve())
				.then(() => {
					if (!isPlaying) return;
					return invoke('native_audio_play', {
						positionMs: Math.round(nativeAudioPositionMs)
					});
				})
				.catch((error) => {
					console.error('Media3 play error:', error);
					pause();
				});
			if (!audioUpdateInterval) {
				audioUpdateInterval = setInterval(handleAudioTimeUpdate, 30);
			}
		} else if (audioHowl) {
			audioHowl.play();
		}
		if (videoElement) {
			videoElement.play();
		}
	}

	/**
	 * Met en pause la lecture audio et vidéo
	 */
	function pause() {
		isPlaying = false;
		globalState.getVideoPreviewState.isPlaying = false;
		stopTransitionAnimationClock();

		// Pause audio et vidéo
		if (nativeAudioActive) {
			void invoke('native_audio_pause');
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

		// Prépare la synchronisation pour la prochaine lecture

		// Arrête la mise à jour du curseur audio AVANT de set le movePreviewTo
		if (audioUpdateInterval) {
			clearInterval(audioUpdateInterval);
			audioUpdateInterval = null;
		}

		// Prépare la synchronisation pour la prochaine lecture
		getTimelineSettings().movePreviewTo = getTimelineSettings().cursorPosition;
	}

	/**
	 * Navigue vers une position spécifique dans l'audio
	 * @param val - Position en secondes
	 */
	function seekAudio(val: number) {
		if (nativeAudioActive) {
			nativeAudioPositionMs = val * 1000;
			void (nativeAudioLoadPromise ?? Promise.resolve()).then(() =>
				invoke('native_audio_seek', { positionMs: Math.round(nativeAudioPositionMs) })
			);
		} else if (audioHowl) {
			audioHowl.seek(val);
		}
	}

	/**
	 * Détecte les erreurs de lecture liées au verrouillage autoplay du navigateur.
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
	 * Recale la vidéo rechargée sans interrompre l'audio déjà en lecture.
	 * @returns {void}
	 */
	function syncLoadedVideoToCursor(): void {
		if (!videoElement) return;
		videoElement.currentTime = getCurrentVideoTimeToPlay(getTimelineSettings().cursorPosition);
		videoElement.playbackRate = audioSpeed;
		if (isPlaying) void videoElement.play().catch(() => {});
	}

	/**
	 * Synchronise les médias avec le curseur sans redémarrer inutilement
	 * la lecture quand un simple seek suffit.
	 */
	function syncMediaToCursorPosition() {
		const shouldKeepPlaying = isPlaying;
		const video = currentVideo();
		const audio = currentAudio();
		const audioClip = globalState.getAudioTrack.getCurrentClip();
		const videoClip = globalState.getVideoTrack.getCurrentVisualClip(
			getTimelineSettings().movePreviewTo
		);
		requestedAudioClipId = audioClip?.id ?? null;
		requestedVideoClipId = videoClip?.id ?? null;

		if (videoElement && video) {
			videoElement.currentTime = getCurrentVideoTimeToPlay();

			if (shouldKeepPlaying && videoElement.paused) {
				void videoElement.play().catch(() => {
					// Vidéo muette: ignorer un blocage ponctuel n'affecte pas l'audio.
				});
			}
		}

		if (nativeAudioActive) {
			nativeAudioSourceStartTime =
				audioClip instanceof AssetClip ? (audioClip.sourceStartTime ?? 0) : 0;
			nativeAudioClipDuration = audioClip?.duration ?? 0;
			const positionMs = nativeAudioSilent ? 0 : getCurrentAudioTimeToPlay() * 1000;
			if (nativeAudioSilent) {
				nativeAudioTimelineStartMs = getTimelineSettings().cursorPosition;
			}
			nativeAudioPositionMs = positionMs;
			void (nativeAudioLoadPromise ?? Promise.resolve())
				.then(() =>
					invoke(shouldKeepPlaying && isPlaying ? 'native_audio_play' : 'native_audio_seek', {
						positionMs: Math.round(positionMs)
					})
				)
				.then(() => {
					if (shouldKeepPlaying && isPlaying && !audioUpdateInterval) {
						audioUpdateInterval = setInterval(handleAudioTimeUpdate, 30);
					}
				});
		} else if (audioHowl) {
			seekAudio(getCurrentAudioTimeToPlay());

			if (shouldKeepPlaying && audio && !audioHowl.playing()) {
				audioHowl.play();
			}
		}
	}

	// === NAVIGATION ENTRE MÉDIAS ===
	/**
	 * Passe au prochain média quand une vidéo se termine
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
	 * Passe au prochain média quand un audio se termine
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
		const currentClip = globalState.getAudioTrack.getCurrentClip(
			getTimelineSettings().cursorPosition
		);
		if (!currentClip || currentClip.id === requestedAudioClipId) return;

		requestedAudioClipId = currentClip.id;
		getTimelineSettings().movePreviewTo = getTimelineSettings().cursorPosition;
	}

	/**
	 * Active automatiquement la vidéo et la retire dès que le curseur quitte tous les clips.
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
	 * Affiche ou masque les contrôles depuis la vidéo ou son arrière-plan en plein écran.
	 * @param {MouseEvent} event Événement de clic reçu par la vidéo ou son arrière-plan.
	 * @returns {void}
	 */
	function toggleFullscreenControls(event: MouseEvent): void {
		if (!globalState.getVideoPreviewState.isFullscreen) return;
		if (
			event.target instanceof Element &&
			event.target.closest('button, input, select, textarea, a, [contenteditable="true"]')
		) {
			return;
		}
		revealFullscreenControls();
	}

	/**
	 * Affiche les contrôles tactiles plein écran pendant deux secondes.
	 * @returns {void} Rien.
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
		if (globalState.getVideoPreviewState.isFullscreen) revealFullscreenControls();
		return () => clearTimeout(fullscreenControlsTimer);
	});

	onDestroy(() => clearTimeout(fullscreenControlsTimer));

	onMount(() => {
		// Si Quran Caption a été quitté en fullscreen, on enlève le fullscreen.
		if (globalState.getVideoPreviewState.isFullscreen) {
			globalState.getVideoPreviewState.toggleFullScreen();
		}

		globalState.getVideoPreviewState.togglePlayPause = togglePlayPause;
	});
</script>

<svelte:window onpointerdown={revealFullscreenControls} />

<section
	dir="ltr"
	class="overflow-hidden min-h-0"
	class:flex-1={!useSplitHeight}
	id="video-preview-section"
	style={showControls && useSplitHeight
		? `height: ${globalState.settings!.persistentUiState.projectEditorLayout.upperSectionHeight}%;`
		: ''}
>
	<div
		dir="ltr"
		class="w-full h-full flex flex-col relative overflow-hidden background-primary"
		id="preview-container"
		onclick={toggleFullscreenControls}
	>
		<!-- Conteneur de la prévisualisation vidéo avec mise à l'échelle -->
		<div class="relative origin-top-left overflow-hidden bg-black" id="preview">
			{#if !globalState.getVideoPreviewState.showVideosAndAudios}
				{#if currentVideo()}
					{@const transitionState = videoClipTransitionState()}
					<video
						bind:this={videoElement}
						use:playableLocalVideo={{
							filePath: currentVideo()!.filePath,
							reloadToken: currentVideo()!.mediaReloadToken
						}}
						muted
						loop={isVideoLooping()}
						playsinline
						preload="auto"
						onloadedmetadata={syncLoadedVideoToCursor}
						onended={goNextVideo}
						style={`${backgroundMediaStyle} opacity: ${transitionState.currentOpacity};`}
					></video>
					{#if transitionState.showCrossfadeNotice}
						<div class="crossfade-preview-notice">{getCrossfadePreviewNotice()}</div>
					{/if}
				{:else if currentImage()}
					<div
						style={`position: absolute; inset: 0; overflow: hidden; transform: scale(${imageZoom});`}
					>
						<img
							src={`${convertFileSrc(currentImage()!.filePath)}?v=${currentImage()!.mediaReloadToken}`}
							style={backgroundMediaStyle}
							alt=""
						/>
					</div>
				{/if}
			{/if}

			<!-- Contient l'affichage des sous-titres et de tout les autres style -->
			<VideoOverlay />
		</div>
	</div>
</section>

{#if globalState.getVideoPreviewState.isFullscreen}
	{#if fullscreenControlsVisible}
		<div class="fullscreen-preview-controls" hidden={globalState.presetLibrary.isGeneratingPreview}>
			<VideoPreviewControlsBar {togglePlayPause} overlay />
		</div>
	{/if}
{:else if showControls}
	<VideoPreviewControlsBar {togglePlayPause} />
{/if}

<style>
	.fullscreen-preview-controls {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 10000;
		padding: 8px max(8px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom))
			max(8px, env(safe-area-inset-left));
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
	video {
		height: 100% !important;
		width: 100% !important;
		min-height: 0 !important;
		display: block;
	}
	.crossfade-preview-notice {
		position: absolute;
		left: 50%;
		bottom: 18px;
		z-index: 20;
		max-width: min(90%, 720px);
		transform: translateX(-50%);
		border-radius: 4px;
		background: rgba(0, 0, 0, 0.82);
		color: #ffffff;
		padding: 7px 12px;
		text-align: center;
		font-size: 20px;
		line-height: 1.35;
	}
</style>
