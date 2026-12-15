<script lang="ts" module>
	// Une seule file entre les onglets, pour que le démontage précédent ne ferme pas la nouvelle surface.
	let pending = Promise.resolve();
	let nextRevision = 0;
	const PAGE_MS = 10_000;
	const MEDIA_SETTLE_MS = 90;
</script>

<script lang="ts">
	import { playbackFps, timelineMsToSeconds, timelineSecondsToMs } from '$lib/core/time';
	import { invoke } from '@tauri-apps/api/core';
	import { formatTimelineError, touchTimeline } from '$lib/i18n/touchTimeline';
	import { prefetchTranscriptReferences } from '$lib/services/speech/TranscriptReferenceService';
	import { nativeCaptions } from '$lib/render/nativeCaptions';
	import { nativeMedia } from '$lib/render/nativeProject';
	import { transitionUi } from '../timeline/timelineTransitions.svelte';
	import { onMount, untrack } from 'svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	let { speed }: { speed: number } = $props();
	let status = $state({ error: '', playing: false, duration: 0, time: 0, presented: 0 });
	let error = $state('');
	let mounted = false;
	let ready = $state(false);
	let revision = 0;
	let page = $state<number>();
	let submitted = '';
	let submittedSources = '';
	let submittedComposition = '';
	let submittedHoverTime: number | undefined;
	let submittedAuditionEnd: number | undefined;
	let playAfterHover: number | undefined;
	const hover = $derived(
		transitionUi.hover?.project === globalState.currentProject ? transitionUi.hover : undefined
	);
	let unstableSources = '';
	let lastSourceChange = 0;
	let sceneBusy = false;
	$effect(() => {
		if (globalState.currentProject?.kind !== 'speech') return;
		const parts = globalState.getSpeechClips.map((clip) => clip.parts);
		// Le cache réactif des versets invalide la scène quand les références sont disponibles.
		untrack(
			() => void prefetchTranscriptReferences(parts).catch((reason) => console.error(reason))
		);
	});
	// Prépare la suite avant la fin du passage pour garder une lecture continue.
	let fps = $derived(playbackFps(globalState.getExportState.fps));
	let captionData = $derived.by(() => {
		if (page === undefined) return '';
		void globalState.getTimelineState.previewRefreshToken;
		const captions = nativeCaptions(
			globalState.currentProject!,
			fps,
			[page - 3000, page + PAGE_MS + 3000],
			{
				startTime: globalState.getExportState.videoStartTime,
				endTime: globalState.getExportState.videoEndTime
			}
		);
		// Les éléments personnalisés sont rendus dans la surface, hors du DOM.
		const library = globalState.presetLibrary;
		if (library?.isGeneratingPreview) {
			for (const caption of captions) {
				caption.rows = caption.rows.filter(
					({ id }) =>
						!id.startsWith('custom:') || library.includedCustomClipIds.has(Number(id.slice(7)))
				);
			}
		}
		return JSON.stringify(captions);
	});
	const sceneMedia = $derived.by(() => {
		const media = nativeMedia(globalState.currentProject!, fps, hover);
		if (!globalState.uiState.showVideoPreview) media.videos = [];
		const { videos, audios, ...sources } = media;
		const clips = Object.fromEntries(
			[...videos, ...audios].map(({ id, appearance }) => [id, appearance])
		);
		return {
			media,
			sources: JSON.stringify({
				...sources,
				videos: videos.map(({ appearance, ...video }) => video),
				audios: audios.map(({ appearance, ...audio }) => audio)
			}),
			composition: JSON.stringify({ clips })
		};
	});

	/**
	 * Publie la dernière scène au rythme de l'affichage, sans accumuler de commandes.
	 * @param {number} now Temps du navigateur en millisecondes.
	 * @returns {void}
	 */
	function syncScene(now: number): void {
		if (!mounted || sceneBusy) return;
		const { media, sources, composition } = sceneMedia;
		const first = submittedSources === '';
		if (sources !== unstableSources) {
			unstableSources = sources;
			lastSourceChange = now;
		}
		const hoverTime = hover?.time;
		const auditionEnd =
			hover?.auditionEnd === undefined ? undefined : timelineMsToSeconds(hover.auditionEnd);
		if (submittedAuditionEnd !== undefined && auditionEnd === undefined) {
			submittedAuditionEnd = undefined;
			void send('pause-audition');
		}
		const playAt = playAfterHover;
		const scrub = hoverTime !== undefined && auditionEnd === undefined && playAt === undefined;
		const cursor = playAt ?? hoverTime ?? globalState.getTimelineState.cursorPosition;
		let update: Promise<void>;
		if (sources !== submittedSources) {
			// Les transitions peuvent modifier le placement des médias et nécessiter un décodage.
			if (!first && playAt === undefined && now - lastSourceChange < MEDIA_SETTLE_MS) return;
			submittedSources = sources;
			submittedComposition = composition;
			submittedHoverTime = hoverTime;
			submittedAuditionEnd = auditionEnd;
			update = positionPlayer('load', timelineMsToSeconds(cursor), {
				media,
				speed: first ? speed : undefined,
				auditionEnd,
				scrub
			});
		} else if (
			playAt !== undefined ||
			hoverTime !== submittedHoverTime ||
			auditionEnd !== submittedAuditionEnd
		) {
			submittedHoverTime = hoverTime;
			submittedAuditionEnd = auditionEnd;
			update = positionPlayer('seek', timelineMsToSeconds(cursor), { auditionEnd, scrub });
		} else {
			const snapshot = captionData;
			const captions = snapshot && snapshot !== submitted ? JSON.parse(snapshot) : undefined;
			const appearance = composition !== submittedComposition ? JSON.parse(composition) : undefined;
			if (!captions && !appearance) return;
			submitted = snapshot;
			submittedComposition = composition;
			update = send('paint', { composition: appearance, captions });
		}
		if (playAt !== undefined) {
			playAfterHover = undefined;
			update = update.then(() => send('play', { time: timelineMsToSeconds(playAt) }));
		}
		sceneBusy = true;
		void update.finally(() => {
			sceneBusy = false;
		});
	}

	$effect(() => {
		const value = speed;
		if (mounted) void send('speed', { speed: value });
	});
	/**
	 * Envoie dans la même commande le saut et les sous-titres du nouveau passage.
	 * @param {'load' | 'seek'} action Commande du lecteur.
	 * @param {number} time Position en secondes.
	 * @param {object} extra Paramètres du chargement.
	 * @returns {Promise<void>} Transmission de la commande.
	 */
	function positionPlayer(
		action: 'load' | 'seek',
		time: number,
		extra: object = {}
	): Promise<void> {
		page = Math.floor(timelineSecondsToMs(time) / PAGE_MS) * PAGE_MS;
		revision = ++nextRevision;
		const captions = captionData === submitted ? undefined : JSON.parse(captionData);
		submitted = captionData;
		return send(action, { ...extra, time, revision, captions });
	}

	let seeking = false;
	let seekVersion = 0;
	let queued: ReturnType<typeof setTimeout>;
	/** Regroupe les déplacements rapides de la tête de lecture. @param {number} time Secondes. @returns {void} */
	function seek(time: number): void {
		if (!mounted) return;
		clearTimeout(queued);
		seeking = true;
		const version = ++seekVersion;
		queued = setTimeout(() => {
			void positionPlayer('seek', time).finally(() => {
				if (version === seekVersion) seeking = false;
			});
		}, 90);
	}

	$effect(() => {
		const position = globalState.getTimelineState.movePreviewTo;
		if (position !== undefined) seek(timelineMsToSeconds(position));
	});

	/**
	 * Sérialise le montage et le démontage, même en cas de changement rapide d’onglet.
	 * @param {string} action Commande du lecteur.
	 * @param {object} extra Paramètres de la commande.
	 * @returns {Promise<void>} Fin de mise à jour de l’état.
	 */
	function send(action: string, extra: object = {}): Promise<void> {
		pending = pending.then(async () => {
			try {
				status = await invoke<typeof status>('native_preview', { request: { action, ...extra } });
				error = status.error;
				if (mounted && globalState.currentProject && action === 'status') {
					// Le lecteur traite les commandes en différé. Ne jamais réutiliser son ancien curseur.
					if (status.presented !== revision) return;
					ready = true;
					if (!seeking && !hover && submittedHoverTime === undefined && status.duration) {
						const position = Math.max(1, timelineSecondsToMs(status.time));
						globalState.getTimelineState.cursorPosition = position;
						page = Math.floor(position / PAGE_MS) * PAGE_MS;
					}
					if (!hover && submittedHoverTime === undefined)
						globalState.getVideoPreviewState.isPlaying = status.playing;
				}
			} catch (e) {
				error = String(e);
			}
		});
		return pending;
	}

	/** @returns {number} Durée navigable de la timeline en millisecondes. */
	export function durationMs(): number {
		return timelineSecondsToMs(status.duration);
	}

	/**
	 * Starts normal playback only after discarding the temporary transition scene.
	 * @param {number} position Starting point in project milliseconds.
	 * @returns {boolean} Whether playback was queued behind scene restoration.
	 */
	function restoreBeforePlaying(position: number): boolean {
		if (!hover && submittedHoverTime === undefined) return false;
		transitionUi.hover = undefined;
		clearTimeout(queued);
		seeking = false;
		playAfterHover = position;
		globalState.getVideoPreviewState.isPlaying = true;
		return true;
	}

	/**
	 * Démarre un passage sans attendre le délai de regroupement des gestes de défilement.
	 * @param {number} positionMs Début du passage en millisecondes.
	 * @returns {void}
	 */
	export function playFrom(positionMs: number): void {
		if (!mounted || restoreBeforePlaying(positionMs)) return;
		clearTimeout(queued);
		seeking = false;
		void positionPlayer('seek', timelineMsToSeconds(positionMs));
		if (!globalState.getVideoPreviewState.isPlaying) void send('toggle');
	}

	/** Bascule la lecture depuis la barre V3. @returns {void} */
	export function toggle(): void {
		if (!mounted || restoreBeforePlaying(globalState.getTimelineState.cursorPosition)) return;
		if (seeking) {
			clearTimeout(queued);
			seeking = false;
			void positionPlayer('seek', timelineMsToSeconds(globalState.getTimelineState.cursorPosition));
		} else if (!status.playing && status.duration && status.time >= status.duration - 0.001) {
			void positionPlayer('seek', 0);
		}
		void send('toggle');
	}

	onMount(() => {
		const preview = document.getElementById('preview')!;
		let emptySince: number | undefined;
		let previous = '',
			raf = 0,
			next = 0,
			busy = false,
			viewBusy = false;
		/** Suit aussi les transformations CSS sans reboucler sur les notifications du ResizeObserver. @returns {void} */
		function update(): void {
			const d = window.devicePixelRatio;
			const r = preview.getBoundingClientRect();
			const c = preview.parentElement!.getBoundingClientRect();
			const section = globalState.getVideoPreviewState.isFullscreen
				? c
				: preview.parentElement!.parentElement!.getBoundingClientRect();
			const clip = [
				Math.max(0, c.left, r.left, section.left),
				Math.max(0, c.top, r.top, section.top),
				Math.min(innerWidth, c.right, r.right, section.right),
				Math.min(innerHeight, c.bottom, r.bottom, section.bottom)
			].map((x) => Math.round(x * d));

			if (document.hidden || clip[2] <= clip[0] || clip[3] <= clip[1]) {
				// Le changement de disposition peut annuler la largeur avant le prochain ResizeObserver.
				emptySince ??= performance.now();
				if (!document.hidden && mounted && performance.now() - emptySince < MEDIA_SETTLE_MS) return;
				if (mounted) {
					clearTimeout(queued);
					seeking = false;
					page = undefined;
					void send('stop');
					if (globalState.currentProject) globalState.getVideoPreviewState.isPlaying = false;
				}
				mounted = false;
				ready = false;
				submitted = '';
				submittedSources = '';
				previous = '';
				return;
			}
			emptySince = undefined;
			const view = {
				size: [innerWidth, innerHeight].map((x) => Math.round(x * d)),
				rect: [r.left, r.top, r.width, r.height].map((x) => Math.round(x * d)),
				clip
			};
			const key = JSON.stringify(view);
			if (key !== previous && !viewBusy) {
				previous = key;
				mounted = true;
				viewBusy = true;
				void send('view', { view }).finally(() => {
					viewBusy = false;
				});
			}
		}
		/** Regroupe les mesures par trame et borne les requêtes simultanées. @param {number} now Temps navigateur. @returns {void} */
		function tick(now: number): void {
			update();
			syncScene(now);
			if (mounted && !busy && now >= next) {
				busy = true;
				next = now + (!ready || status.playing ? 28 : 120);
				void send('status').finally(() => {
					busy = false;
				});
			}
			raf = requestAnimationFrame(tick);
		}
		/** Recharge l'aperçu après recréation de la surface ou installation des outils. @returns {void} */
		function surfaceChanged(): void {
			clearTimeout(queued);
			seeking = false;
			mounted = false;
			ready = false;
			submitted = '';
			submittedSources = '';
			previous = '';
			update();
		}
		window.addEventListener('qc-surface', surfaceChanged);
		window.addEventListener('qc-media-tools', surfaceChanged);
		window.addEventListener('scroll', update, true);
		window.addEventListener('resize', update);
		const observer = new ResizeObserver(update);
		observer.observe(preview);
		document.addEventListener('visibilitychange', update);
		raf = requestAnimationFrame(tick);
		return () => {
			cancelAnimationFrame(raf);
			clearTimeout(queued);
			observer.disconnect();
			window.removeEventListener('qc-surface', surfaceChanged);
			window.removeEventListener('qc-media-tools', surfaceChanged);
			window.removeEventListener('scroll', update, true);
			window.removeEventListener('resize', update);
			document.removeEventListener('visibilitychange', update);
			if (mounted) {
				void send('stop');
				if (globalState.currentProject) globalState.getVideoPreviewState.isPlaying = false;
			}
			mounted = false;
		};
	});
</script>

<span class="native glyphs" class:ready hidden></span>
{#if error}<output>{formatTimelineError(error, $touchTimeline)}</output>{/if}

<style>
	:global(#preview-container:has(.native.glyphs) img[alt='Ayah container']),
	:global(#preview-container:has(.native.glyphs) #subtitles-backgrounds),
	:global(
		#preview-container:has(.native.glyphs)
			[data-overlay-layer]:is(
				[data-overlay-layer='surah-name'],
				[data-overlay-layer='reciter-name'],
				[data-overlay-layer='verse-number'],
				[data-overlay-layer^='custom:']
			)
	),
	:global(
		#preview-container:has(.native.glyphs)
			#subtitles-container
			.subtitle
			> span:not(.subtitle-resize-frame)
	) {
		opacity: 0 !important;
	}
	:global(#preview-container:has(.native.glyphs) #subtitles-container .subtitle) {
		box-shadow: none !important;
		background: transparent !important;
	}
	:global(body:has(#fullscreen-background):has(.native)) {
		visibility: hidden;
	}
	:global(body:has(#fullscreen-background) #preview-container:has(.native)),
	:global(body:has(.native) :is(.fullscreen-controls, .fullscreen-preview-controls)) {
		visibility: visible;
	}
	:global(html:has(.native.ready)),
	:global(body:has(.native.ready)),
	:global(body *:has(.native.ready)),
	:global(#preview-container:has(.native.ready) #preview),
	:global(body:has(.native.ready) #fullscreen-background) {
		background: transparent !important;
	}
	output {
		position: absolute;
		inset: auto 6px 6px auto;
		z-index: 10001;
		background: #101926ed;
		padding: 6px;
		max-width: 95%;
		color: #ffb3aa;
		overflow-wrap: anywhere;
		max-height: 30%;
		pointer-events: none;
	}
</style>
