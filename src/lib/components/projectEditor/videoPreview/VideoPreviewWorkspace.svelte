<script lang="ts">
	import { ProjectEditorTabs } from '$lib/classes';
	import { globalState } from '$lib/runes/main.svelte';
	import { invoke } from '@tauri-apps/api/core';
	import { onDestroy, onMount, untrack } from 'svelte';
	import VideoPreviewControlsBar from './VideoPreviewControlsBar.svelte';
	import VideoOverlay from './VideoOverlay.svelte';
	import NativePreview from './NativePreview.svelte';

	let nativePlayer = $state<NativePreview>();
	let {
		showControls,
		useSplitHeight = true
	}: {
		showControls: boolean;
		useSplitHeight?: boolean;
	} = $props();
	let fullscreenControlsVisible = $state(false);
	let fullscreenControlsTimer: ReturnType<typeof setTimeout> | undefined;

	// === ÉTATS RÉACTIFS DÉRIVÉS ===
	// Récupère les paramètres de la timeline depuis l'état global
	let getTimelineSettings = $derived(() => {
		return globalState.currentProject!.projectEditorState.timeline;
	});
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

		const dimensions = globalState.getStyle('global', 'video-dimension')?.value as
			| { width: number; height: number }
			| undefined;
		void invoke('set_android_landscape_allowed', {
			allowed:
				globalState.getVideoPreviewState.isFullscreen &&
				Boolean(dimensions && dimensions.width >= dimensions.height)
		}).catch((error) => console.error('Android orientation error:', error));
	});
	$effect(() => {
		if (getTimelineSettings().cursorPosition) {
			untrack(() => {
				if (!globalState.getVideoPreviewState.isPlaying) return;
				globalState.getVideoPreviewState.scrollTimelineToCursor();
			});
		}
	});
	onMount(() => {
		resizeVideoToFitScreen(); // Redimensionne initial
		window.addEventListener('resize', resizeVideoToFitScreen); // Écoute le redimensionnement de fenêtre
		const observer = new ResizeObserver(resizeVideoToFitScreen);
		observer.observe(document.getElementById('video-preview-section')!);
		return () => observer.disconnect();
	});
	/** Renvoie la vitesse du mode d'édition actif. @returns {number} Vitesse relative. */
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
		window.removeEventListener('resize', resizeVideoToFitScreen);
		void invoke('set_android_landscape_allowed', { allowed: false });

		// Supprime la div de fond fullscreen si elle existe
		const backgroundDiv = document.getElementById('fullscreen-background');
		if (backgroundDiv) {
			backgroundDiv.remove();
		}
	});
	let speedOverride = $state<number | undefined>();
	/** Bascule la lecture sur la surface native de l'éditeur.
	 * @returns {void}
	 */
	export function togglePlayPause(): void {
		nativePlayer?.toggle();
	}

	/** Adapte le conteneur de la composition au panneau ou au plein écran.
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
			<!-- Contient l'affichage des sous-titres et de tout les autres style -->
			<VideoOverlay />
		</div>
		<NativePreview bind:this={nativePlayer} speed={speedOverride ?? getSpeed()} />
	</div>
</section>

{#if globalState.getVideoPreviewState.isFullscreen}
	{#if fullscreenControlsVisible}
		<div class="fullscreen-preview-controls" hidden={globalState.presetLibrary.isGeneratingPreview}>
			<VideoPreviewControlsBar
				{togglePlayPause}
				nativeDuration={nativePlayer?.durationMs()}
				overlay
			/>
		</div>
	{/if}
{:else if showControls}
	<VideoPreviewControlsBar {togglePlayPause} nativeDuration={nativePlayer?.durationMs()} />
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
</style>
