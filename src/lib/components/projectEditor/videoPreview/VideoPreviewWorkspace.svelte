<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import { previewLabels, workspaceMedia } from '$lib/i18n/touchTimeline';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import { applyStyleMutation, asDimensionValue } from '$lib/services/styles/StyleMutationService';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { toggleFullScreen } from '$lib/components/projectEditor/videoPreview/toggleFullScreen';
	import { corpusRevision } from '$lib/classes/quran/Quran';
	import { androidBackButton } from '$lib/platform/android/back';
	import { movePlayhead } from '../timeline/timelineActions';
	import { invoke } from '@tauri-apps/api/core';
	import { desktopShortcuts, isAndroid, isIOS } from '$lib/platform/capabilities';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { onDestroy, onMount, setContext } from 'svelte';
	import toast from 'svelte-5-french-toast';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import VideoPreviewControlsBar from './VideoPreviewControlsBar.svelte';
	import PreviewInteractions from './PreviewInteractions.svelte';
	import NativePreview from './NativePreview.svelte';
	import { previewGeometryKey, type PreviewGeometry } from './helpers/previewGeometry';
	import { previewSize } from '$lib/render/previewSize';

	let muted = $state(false);
	let quality = $state(0);
	let formats: ReturnType<typeof ContextMenu>;
	const editingVideo = $derived(
		globalState.currentProject?.projectEditorState.currentTab === ProjectEditorTabs.VideoEditor
	);
	const dimensions = $derived(globalState.getStyle('global', 'video-dimension'));
	const size = $derived(
		asDimensionValue(
			globalState.presetLibrary.preview?.content.videoStyle
				.getStylesOfTarget('global')
				.findStyle('video-dimension')?.value ?? dimensions?.value
		)
	);
	const ratios = [
		[16, 9],
		[9, 16],
		[1, 1],
		[4, 5]
	];
	const ratio = $derived(
		ratios.find(([w, h]) => size.width * h === size.height * w)?.join(':') ??
			size.width + '×' + size.height
	);
	/** Conserve la définition du côté court lors du changement de format.
	 * @param {number} w Largeur du rapport.
	 * @param {number} h Hauteur du rapport.
	 * @returns {void}
	 */
	function changeRatio(w: number, h: number): void {
		const style = dimensions;
		if (!style || size.width * h === size.height * w) return;
		const scale = Math.min(size.width, size.height) / Math.min(w, h);
		ProjectHistoryManager.track('set style value', () => {
			style.value = {
				width: 2 * Math.round((w * scale) / 2),
				height: 2 * Math.round((h * scale) / 2)
			};
		});
		globalState.updateVideoPreviewUI();
	}
	let nativePlayer = $state<NativePreview>();
	setContext<PreviewGeometry>(previewGeometryKey, () => nativePlayer?.interactionGeometry());
	const diagnostic =
		import.meta.env.DEV &&
		typeof window !== 'undefined' &&
		sessionStorage.getItem('qc.previewGeometry') === '1';
	const frame = $derived(diagnostic ? nativePlayer?.frameGeometry() : undefined);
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
			disableAntiCollision: () => string;
			antiCollisionNoticeHelpAlternative: () => string;
			antiCollisionNoticeHelpAnd: () => string;
			antiCollisionNoticeHelpTargets: () => string;
		}
	);

	let showAntiCollisionNotice = $derived(
		globalState.currentProject?.projectEditorState.currentTab === ProjectEditorTabs.Style &&
			Boolean(globalState.settings?.persistentUiState.showAntiCollisionNotice) &&
			Boolean(globalState.getStyleValue('global', 'anti-collision'))
	);

	/** Désactive l’anti-collision avec la même portée que le réglage de composition.
	 * @returns {void}
	 */
	function disableAntiCollision(): void {
		const style = globalState.getStyle('global', 'anti-collision');
		applyStyleMutation({
			videoStyle: globalState.getVideoStyle,
			style,
			target: 'global',
			clipIds: [],
			time: globalState.getTimelineState.cursorPosition,
			value: false,
			applyBaseValue: (value) => (style.value = value)
		});
		globalState.updateVideoPreviewUI();
	}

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
			size,
			globalState.settings?.persistentUiState.projectEditorLayout.timelineHeight,
			globalState.settings?.persistentUiState.projectEditorLayout.subtitlesEditorPreviewHeight,
			globalState.settings?.persistentUiState.projectEditorLayout.inspectorWidth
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
			{ key: keys.PLAY_PAUSE, allowOnButton: true, onKeyDown: togglePlayPause },
			{ key: keys.MOVE_FORWARD, repeat: true, onKeyDown: () => movePlayhead(2000) },
			{ key: keys.MOVE_BACKWARD, repeat: true, onKeyDown: () => movePlayhead(-2000) },
			{
				key: keys.INCREASE_SPEED,
				overlay: globalState.shared.wbwEdit.active,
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
			speed = globalState.settings!.persistentUiState.wbwPlaybackSpeed;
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
		if (!enabled) {
			speedOverride = undefined;
			return;
		}
		const speed = getSpeed();
		speedOverride = globalState.shared.wbwEdit.active ? speed * 2 : speed + 1;
	}
	/** Bascule la lecture sur la surface native de l'éditeur.
	 * @returns {void}
	 */
	export function togglePlayPause(): void {
		const toggleExport = globalState.getVideoPreviewState.toggleExportPlayback;
		if (toggleExport) return toggleExport(globalState.getTimelineState.cursorPosition);
		nativePlayer?.toggle();
	}

	/** Adapte le conteneur de la composition au panneau ou au plein écran.
	 * @returns {void}
	 */
	function resizeVideoToFitScreen() {
		if (!globalState.currentProject) return;

		const previewContainer = document.getElementById('preview-container');
		const preview = document.getElementById('preview');

		const outputDimension = size as {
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
		player.pauseAt = (positionMs) => nativePlayer?.pauseAt(Math.round(positionMs * 1000));
		player.playRange = (startMs, endMs, skips) => nativePlayer?.playRange(startMs, endMs, skips);
		return () => {
			player.playFrom = () => {};
			player.pauseAt = () => {};
			player.playRange = () => {};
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

{#snippet previewOptions()}
	{#if display.compact}
		<button
			class="preview-settings"
			aria-haspopup="menu"
			aria-label={$LL.editor.displayOptions()}
			title={$LL.editor.displayOptions()}
			onclick={(event) => formats.show(event)}
		>
			{#if muted}<span class="material-icons-outlined text-lg">volume_off</span>{:else}<Icon
					name="Settings2"
					size={18}
				/>{/if}
		</button>
	{:else}
		<div class="preview-options">
			<button
				class="sound"
				aria-label={muted ? $workspaceMedia.unmute() : $workspaceMedia.mute()}
				title={muted ? $workspaceMedia.unmute() : $workspaceMedia.mute()}
				aria-pressed={muted}
				onclick={() => (muted = !muted)}
			>
				{#if muted}<span class="material-icons-outlined text-lg">volume_off</span>{:else}<Icon
						name="Volume2"
						size={18}
					/>{/if}
			</button>
			<button
				class="format"
				aria-haspopup="menu"
				title={$LL.export.orientation()}
				onclick={(event) => formats.show(event)}
				>{ratio}<Icon name="ChevronDown" size={14} /></button
			>
		</div>
	{/if}
{/snippet}
<ContextMenu bind:this={formats}>
	{#if display.compact}
		<Item onclick={() => (muted = !muted)}>
			<span class="material-icons-outlined text-lg">{muted ? 'volume_up' : 'volume_off'}</span>
			{muted ? $workspaceMedia.unmute() : $workspaceMedia.mute()}
		</Item>
	{/if}
	{#each ratios as [w, h] (w + ':' + h)}
		<Item onclick={() => changeRatio(w, h)}>
			{#if display.compact}
				<span class="inline-grid size-5 place-items-center" aria-hidden="true">
					<span
						class="rounded-sm border-2 border-current"
						style:width={(18 * w) / Math.max(w, h) + 'px'}
						style:height={(18 * h) / Math.max(w, h) + 'px'}
					></span>
				</span>
			{/if}
			{w}:{h}
			{#if display.compact && ratio === w + ':' + h}<Icon name="Check" size={16} />{/if}
		</Item>
	{/each}
	{#if !isIOS}
		<Item submenuLabel={$previewLabels.playbackQuality()}>
			{$previewLabels.playbackQuality()}
			{#snippet submenu()}
				{#each [0, 100, 75, 50, 33] as value (value)}
					<Item onclick={() => (quality = value)}>
						{value ? value + '%' : $previewLabels.automatic()}
						{#if quality === value}<Icon name="Check" size={16} />{/if}
					</Item>
				{/each}
			{/snippet}
		</Item>
	{/if}
</ContextMenu>
<section
	dir="ltr"
	class="relative overflow-hidden min-h-0"
	id="video-preview-section"
	style:height="100%"
>
	{#if globalState.presetLibrary.preview}
		<div
			class="pointer-events-none absolute top-1 inset-x-1 gap-1 z-50 flex items-start justify-between text-xs text-white"
		>
			<div class="flex min-w-0 flex-wrap items-center gap-x-2 rounded bg-black/70 px-2 py-1">
				<span dir="auto" class="truncate">{globalState.presetLibrary.previewLabel}</span>
				{#if globalState.presetLibrary.previewHint}
					<span class="text-blue-200">{globalState.presetLibrary.previewHint}</span>
				{/if}
			</div>
			<span class="whitespace-nowrap rounded bg-black/70 px-2 py-1"
				>{size.width} × {size.height}</span
			>
		</div>
	{/if}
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
					onDisable={disableAntiCollision}
					onDismiss={dismissAntiCollisionNotice}
				/>
			{/if}
			<!-- Contient l'affichage des sous-titres et de tout les autres style -->
			<PreviewInteractions />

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
					{#each frame.layers as layer, index (index)}
						<g
							data-native-layer={layer.id}
							data-collision-y={layer.collisionY}
							transform="matrix({layer.transform.join(' ')})"
						>
							{#each [layer.background, layer.frame, layer.ink] as box, i (i)}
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
			<NativePreview
				{muted}
				{quality}
				bind:this={nativePlayer}
				speed={speedOverride ?? getSpeed()}
			/>
		{/key}
	</div>
</section>

{#if globalState.getVideoPreviewState.isFullscreen}
	<div
		class="fullscreen-controls"
		use:androidBackButton={() => void toggleFullScreen(globalState.getVideoPreviewState)}
		class:controls-hidden={!fullscreenControlsVisible}
		inert={!fullscreenControlsVisible}
		onfocusin={revealFullscreenControls}
	>
		<VideoPreviewControlsBar {togglePlayPause} {setBoost} />
	</div>
{:else if showControls}
	<VideoPreviewControlsBar
		options={editingVideo ? previewOptions : undefined}
		{togglePlayPause}
		{setBoost}
	/>
{/if}

<style>
	.preview-options {
		display: flex;
		align-items: center;
		gap: 4px;
	}
	.preview-options button {
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 32px;
		height: 30px;
		font-size: 12px;
		gap: 4px;
		cursor: pointer;
		border-radius: 8px;
	}
	.preview-options button:hover {
		background: var(--bg-accent);
	}
	.preview-settings {
		display: grid;
		place-items: center;
		width: 30px;
		height: 36px;
		border-radius: 6px;
	}
	@container (width < 500px) {
		.preview-options {
			display: none;
		}
	}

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
	#video-preview-section {
		background: var(--bg-primary);
	}
	#preview-container {
		box-shadow: 0 0 0 100vmax var(--bg-primary);
		height: 100%;
		min-height: 0;
	}
	#preview {
		height: 100%;
		min-height: 0;
	}
</style>
