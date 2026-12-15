<script lang="ts">
	import { toggleFullScreen } from '$lib/components/projectEditor/videoPreview/toggleFullScreen';
	import { corpusRevision } from '$lib/classes/quran/Quran';
	import { androidBackButton } from '$lib/platform/android/back';
	import { movePlayhead } from '../timeline/timelineActions';
	import { invoke } from '@tauri-apps/api/core';
	import { desktopShortcuts, isAndroid } from '$lib/platform/capabilities';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { onDestroy, onMount, setContext, untrack } from 'svelte';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import VideoPreviewControlsBar from './VideoPreviewControlsBar.svelte';
	import VideoOverlay from './VideoOverlay.svelte';
	import NativePreview from './NativePreview.svelte';
	import { previewGeometryKey, type PreviewGeometry } from './helpers/previewGeometry';
	import { previewSize } from '$lib/render/previewSize';

	let nativePlayer = $state<NativePreview>();
	setContext<PreviewGeometry>(previewGeometryKey, () => nativePlayer?.interactionGeometry());
	const diagnostic =
		import.meta.env.DEV &&
		typeof window !== 'undefined' &&
		sessionStorage.getItem('qc.previewGeometry') === '1';
	const frame = $derived(
		diagnostic && !globalState.presetLibrary?.isGeneratingPreview
			? nativePlayer?.frameGeometry()
			: undefined
	);
	import AntiCollisionNotice from './AntiCollisionNotice.svelte';
	let {
		showControls
	}: {
		showControls: boolean;
	} = $props();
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

	$effect(() => {
		if (!isAndroid || !globalState.getVideoPreviewState.isFullscreen) return;
		const size = globalState.getStyle('global', 'video-dimension')?.value as
			| { width: number; height: number }
			| undefined;
		if (!size || size.width < size.height) return;

		// Le lecteur Android autorise le paysage uniquement en plein écran horizontal.
		void invoke('set_android_landscape_allowed', { allowed: true });
		return () => {
			void invoke('set_android_landscape_allowed', { allowed: false });
		};
	});

	let fullscreenControlsVisible = $state(true);
	let fullscreenControlsTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const _ = [
			globalState.settings?.persistentUiState.projectEditorLayout.upperSectionHeight,
			globalState.settings?.persistentUiState.projectEditorLayout.subtitlesEditorPreviewHeight,
			globalState.settings?.persistentUiState.projectEditorLayout.subtitlesEditorRightPanelWidth
		];

		resizeVideoToFitScreen();
	});
	onMount(() =>
		corpusRevision.subscribe((revision) => {
			if (revision && globalState.currentProject) globalState.updateVideoPreviewUI();
		})
	);

	onMount(() => {
		resizeVideoToFitScreen(); // Redimensionne initial
		// Un panneau peut changer de taille sans redimensionner la fenêtre (séparateur tactile).
		const section = document.getElementById('video-preview-section');
		const observer = new ResizeObserver(() => {
			if (!globalState.getVideoPreviewState.isFullscreen) resizeVideoToFitScreen();
		});
		if (section) observer.observe(section);
		window.addEventListener('resize', resizeVideoToFitScreen); // Écoute le redimensionnement de fenêtre
		return () => observer.disconnect();
	});

	$effect(() => {
		const keys = globalState.settings?.shortcuts.VIDEO_PREVIEW;
		if (!desktopShortcuts || !keys) return;
		return ShortcutService.registerShortcuts([
			{ key: keys.PLAY_PAUSE, onKeyDown: togglePlayPause },
			{ key: keys.MOVE_FORWARD, repeat: true, onKeyDown: () => movePlayhead(2000) },
			{ key: keys.MOVE_BACKWARD, repeat: true, onKeyDown: () => movePlayhead(-2000) },
			{
				key: keys.INCREASE_SPEED,
				onKeyDown: () => setBoost(true),
				onKeyUp: () => setBoost(false),
				cancel: () => setBoost(false)
			},
			{
				key: keys.TOGGLE_FULLSCREEN,
				onKeyDown: () => toggleFullScreen(globalState.getVideoPreviewState)
			},
			{
				key: keys.EXIT_FULLSCREEN,
				enabled: () => globalState.getVideoPreviewState.isFullscreen,
				priority: 40,
				onKeyDown: () => toggleFullScreen(globalState.getVideoPreviewState)
			},
			{ key: keys.GO_TO_START, onKeyDown: () => movePlayhead() }
		]);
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
		// Supprime la div de fond fullscreen si elle existe
		const backgroundDiv = document.getElementById('fullscreen-background');
		if (backgroundDiv) {
			backgroundDiv.remove();
		}
	});
	let speedOverride = $state<number | undefined>();
	/** Active l'accélération temporaire au clavier et au toucher.
	 * @param {boolean} enabled État de l'appui.
	 * @returns {void}
	 */
	function setBoost(enabled: boolean): void {
		speedOverride = enabled ? getSpeed() + 1 : undefined;
	}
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
			const [previewWidth, previewHeight] = previewSize(outputDimension);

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
				preview.style.setProperty('--preview-scale', String(scaleFit));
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
				preview.style.setProperty('--preview-scale', String(scaleFit));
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
			toggleFullScreen(globalState.getVideoPreviewState);
		}

		const player = globalState.getVideoPreviewState;
		player.togglePlayPause = togglePlayPause;
		player.setTemporaryPlaybackSpeed = setBoost;
		player.playFrom = (positionMs) => nativePlayer?.playFrom(positionMs);
		return () => {
			player.playFrom = () => {};
			player.togglePlayPause = () => {};
			if (player.setTemporaryPlaybackSpeed === setBoost)
				player.setTemporaryPlaybackSpeed = () => {};
		};
	});
</script>

<svelte:window
	onpointermove={revealFullscreenControls}
	onpointerdown={revealFullscreenControls}
	onkeydown={desktopShortcuts ? revealFullscreenControls : undefined}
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
			<!-- Contient l'affichage des sous-titres et de tout les autres style -->
			<VideoOverlay />
			{#if frame && frame.width > 0 && frame.height > 0}
				<svg
					data-preview-geometry
					aria-hidden="true"
					class="pointer-events-none absolute inset-0 w-full h-full"
					style="z-index: 9997"
					viewBox="0 0 {frame.width} {frame.height}"
					preserveAspectRatio="none"
					fill="none"
				>
					{#each frame.layers as layer}
						<g
							data-native-layer={layer.id}
							data-collision-y={layer.collisionY}
							transform="matrix({layer.transform.join(' ')})"
						>
							{#each [layer.background, layer.frame, layer.ink] as box, i}
								{#if box}
									<rect
										x={box[0]}
										y={box[1]}
										width={box[2]}
										height={box[3]}
										stroke={['#fdba74', '#22d3ee', '#a3e635'][i]}
										stroke-dasharray={i === 1 ? '4 3' : undefined}
										vector-effect="non-scaling-stroke"
									/>
								{/if}
							{/each}
						</g>
					{/each}
				</svg>
			{/if}
		</div>
		{#key globalState.currentProject}
			<NativePreview bind:this={nativePlayer} speed={speedOverride ?? getSpeed()} />
		{/key}
	</div>
</section>

{#if globalState.getVideoPreviewState.isFullscreen}
	<div
		class="fullscreen-controls"
		use:androidBackButton={() => {
			if (!globalState.presetLibrary.isGeneratingPreview)
				void toggleFullScreen(globalState.getVideoPreviewState);
		}}
		hidden={globalState.presetLibrary.isGeneratingPreview}
		class:controls-hidden={!fullscreenControlsVisible}
		inert={!fullscreenControlsVisible}
		onfocusin={revealFullscreenControls}
	>
		<VideoPreviewControlsBar
			{togglePlayPause}
			{setBoost}
			nativeDuration={nativePlayer?.durationMs()}
		/>
	</div>
{:else if showControls}
	<VideoPreviewControlsBar
		{togglePlayPause}
		{setBoost}
		nativeDuration={nativePlayer?.durationMs()}
	/>
{/if}

<style>
	.fullscreen-controls {
		position: fixed;
		inset: auto 0 0;
		z-index: 10000;
		padding: 1.5rem max(1.5rem, env(safe-area-inset-right)) max(1.5rem, env(safe-area-inset-bottom))
			max(1.5rem, env(safe-area-inset-left));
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
