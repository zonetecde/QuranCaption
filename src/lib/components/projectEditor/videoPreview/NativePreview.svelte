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
	import {
		projectGeometry,
		type FrameGeometry,
		type PreviewView,
		type SubtitleDrag
	} from './helpers/previewGeometry';
	import { nativeMedia } from '$lib/render/nativeProject';
	import { transitionUi } from '../timeline/timelineTransitions.svelte';
	import { onMount, untrack } from 'svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	let { speed }: { speed: number } = $props();
	type PreviewStatus = {
		error: string;
		time: number;
		duration: number;
		playing: boolean;
		presented: number;
		viewRevision: number;
		presentation: number;
		geometryId: number;
		sampleUs: number;
		geometry?: FrameGeometry;
	};
	let status = $state.raw<PreviewStatus>();
	let viewRevision = 0;
	let viewport: PreviewView;
	let pixelRatio = 1;
	let lastPresentation = 0;
	let knownGeometry: number | undefined;
	let geometry = $state.raw<FrameGeometry>();
	let projected = $state.raw<ReturnType<typeof projectGeometry>>();
	let sampleUs = $state(0);
	let current = $state(false);
	let subtitleDrag = $state.raw<SubtitleDrag>();

	/** Fige les décalages de la trame saisie uniquement dans l'aperçu.
	 * @param {SubtitleDrag} [drag] Décalages des autres sous-titres pendant le geste.
	 * @returns {void}
	 */
	function setSubtitleDrag(drag?: SubtitleDrag): void {
		subtitleDrag = drag;
	}

	/** @returns {FrameGeometry|undefined} Boîtes locales de diagnostic. */
	export function frameGeometry() {
		return current ? geometry : undefined;
	}

	/** @returns {object|undefined} Cibles correspondant au dernier échantillon présenté. */
	export function interactionGeometry() {
		return current && projected ? { ...projected, sampleUs, pauseAt, setSubtitleDrag } : undefined;
	}

	/** Écarte les réponses en vol et force la prochaine lecture complète. @returns {void} */
	function invalidateGeometry(): void {
		current = false;
		geometry = undefined;
		projected = undefined;
		knownGeometry = undefined;
		lastPresentation = 0;
	}

	/** Accepte uniquement une présentation de la scène et de la surface attendues.
	 * @param {PreviewStatus} state État atomique du lecteur.
	 * @returns {void}
	 */
	function acceptFrame(state: PreviewStatus): void {
		if (seeking || state.presentation < lastPresentation || !state.presentation) return;
		if (state.presentation === lastPresentation && current) return;
		if (state.geometry) {
			geometry = state.geometry;
			knownGeometry = state.geometryId;
			projected = projectGeometry(geometry, viewport, pixelRatio);
		} else if (state.geometryId !== knownGeometry) {
			invalidateGeometry();
			return;
		}
		current = true;
		sampleUs = state.sampleUs;
		lastPresentation = state.presentation;
	}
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
		// Pendant le geste, le texte saisi suit le pointeur et les autres restent en place.
		if (subtitleDrag) {
			const { timeMs, target, offsets } = subtitleDrag;
			const active = captions.find(({ start, end }) => start <= timeMs && timeMs < end);
			const global = active?.rows.find((row) => row.id === 'global');
			if (global) global.styles['preview-drag'] = { target, offsets };
		}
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
			revision = ++nextRevision;
			current = false;
			update = send('paint', { composition: appearance, captions, revision });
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
	 * @param {'load' | 'seek' | 'pause-at'} action Commande du lecteur.
	 * @param {number} time Position en secondes.
	 * @param {object} extra Paramètres du chargement.
	 * @returns {Promise<void>} Transmission de la commande.
	 */
	function positionPlayer(
		action: 'load' | 'seek' | 'pause-at',
		time: number,
		extra: object = {}
	): Promise<void> {
		page = Math.floor(timelineSecondsToMs(time) / PAGE_MS) * PAGE_MS;
		revision = ++nextRevision;
		current = false;
		const captions = captionData === submitted ? undefined : JSON.parse(captionData);
		submitted = captionData;
		return send(action, { ...extra, time, revision, captions });
	}

	/** Arrête le lecteur sur l'image saisie, indépendamment des statuts encore en vol.
	 * @param {number} us Instant présenté à l'appui, en microsecondes.
	 * @returns {void}
	 */
	function pauseAt(us: number): void {
		if (!mounted) return;
		const time = us / 1000;
		const preview = globalState.getVideoPreviewState;
		const reposition = preview.isPlaying || status?.playing || hover || seeking || sampleUs !== us;
		globalState.getTimelineState.cursorPosition = time;
		if (!reposition) return;
		clearTimeout(queued);
		seekVersion++;
		seeking = false;
		playAfterHover = undefined;
		transitionUi.hover = undefined;
		preview.isPlaying = false;
		void positionPlayer('pause-at', timelineMsToSeconds(time));
	}

	let seeking = false;
	let seekVersion = 0;
	let queued: ReturnType<typeof setTimeout>;
	/** Regroupe les déplacements rapides de la tête de lecture. @param {number} time Secondes. @returns {void} */
	function seek(time: number): void {
		if (!mounted) return;
		clearTimeout(queued);
		seeking = true;
		current = false;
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
				const response = await invoke<PreviewStatus>('native_preview', {
					request: action === 'status' ? { action, knownGeometry } : { action, ...extra }
				});
				if (!mounted) return;
				error = response.error;
				if (error) {
					invalidateGeometry();
					if (action === 'status' && globalState.currentProject && !hover)
						globalState.getVideoPreviewState.isPlaying = response.playing;
				}
				if (globalState.currentProject && action === 'status') {
					// Le lecteur traite les commandes en différé. Ne jamais réutiliser son ancien curseur.
					if (
						error ||
						!revision ||
						!viewRevision ||
						response.presented !== revision ||
						response.viewRevision !== viewRevision
					)
						return;
					status = response;
					acceptFrame(response);
					ready = true;
					if (!seeking && !hover && submittedHoverTime === undefined && status.duration) {
						const position = timelineSecondsToMs(status.time);
						globalState.getTimelineState.cursorPosition = position;
						page = Math.floor(position / PAGE_MS) * PAGE_MS;
					}
					if (!hover && submittedHoverTime === undefined)
						globalState.getVideoPreviewState.isPlaying = status.playing;
				}
			} catch (e) {
				error = String(e);
				invalidateGeometry();
			}
		});
		return pending;
	}

	/** @returns {number} Durée navigable de la timeline en millisecondes. */
	export function durationMs(): number {
		return timelineSecondsToMs(status?.duration ?? 0);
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
		} else if (!status?.playing && status?.duration && status.time >= status.duration - 0.001) {
			void positionPlayer('seek', 0);
		}
		void send('toggle');
	}

	onMount(() => {
		const preview = document.getElementById('preview')!;
		let emptySince: number | undefined;
		let previous = '',
			raf = 0,
			lastPoll = -Infinity,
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
				previous = '';
				viewRevision = 0;
				// Le changement de disposition peut annuler la largeur avant le prochain ResizeObserver.
				invalidateGeometry();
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
				revision = 0;
				submitted = '';
				submittedSources = '';
				return;
			}
			emptySince = undefined;
			const view = {
				size: [innerWidth, innerHeight].map((x) => Math.round(x * d)),
				rect: [r.left, r.top, r.width, r.height].map((x) => Math.round(x * d)),
				clip
			};
			const key = JSON.stringify([view, d]);
			if (key !== previous) {
				invalidateGeometry();
				if (viewBusy) {
					previous = '';
					viewRevision = 0;
					return;
				}
				viewport = view;
				pixelRatio = d;
				viewRevision = ++nextRevision;
				previous = key;
				mounted = true;
				viewBusy = true;
				void send('view', { view, viewRevision }).finally(() => {
					viewBusy = false;
				});
			}
		}
		/** Regroupe les mesures par trame et borne les requêtes simultanées. @param {number} now Temps navigateur. @returns {void} */
		function tick(now: number): void {
			update();
			syncScene(now);
			const interval = !ready || status?.playing || (!current && !error) ? 28 : 120;
			if (mounted && viewRevision && !busy && now - lastPoll >= interval) {
				busy = true;
				lastPoll = now;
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
			revision = 0;
			invalidateGeometry();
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
	:global(#preview-container:has(.native.glyphs) [data-overlay-layer='ayah'] > img),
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
	:global(#preview-container:has(.native.glyphs) #subtitles-container .subtitle > span) {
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
