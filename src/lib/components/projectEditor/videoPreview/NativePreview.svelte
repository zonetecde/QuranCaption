<script lang="ts" module>
	// Une seule file entre les onglets, pour que le démontage précédent ne ferme pas la nouvelle surface.
	let pending = Promise.resolve();
	let nextRevision = 0;
	const PAGE_MS = 10_000;
	const MEDIA_SETTLE_MS = 90;
</script>

<script lang="ts">
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import { prepareCalligraphy } from '$lib/render/calligraphy';
	import QPCFontProvider from '$lib/services/styles/FontProvider';
	import { installResource } from '$lib/services/translations/translationCatalog.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { presetHoverTime } from '$lib/services/styles/presetScene';
	import { retainedRanges, type TimeRange } from '$lib/services/export/exportRanges';
	import { wordEditor } from '$lib/editor/styles/wordStyles.svelte';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { playbackFps, timelineMsToSeconds, timelineSecondsToMs } from '$lib/core/time';
	import { isAndroid, isIOS } from '$lib/platform/capabilities';
	import { IOSPlayer } from '$lib/platform/ios/player';
	import { invoke } from '@tauri-apps/api/core';
	import { fade } from 'svelte/transition';
	import { loadingPreviews } from '$lib/services/project/projectThumbnail';
	import { formatTimelineError, previewLabels, touchTimeline } from '$lib/i18n/touchTimeline';
	import { prefetchTranscriptReferences } from '$lib/services/speech/TranscriptReferenceService';
	import { screenPreview } from '../tabs/animations/animationUi.svelte';
	import { effectPreview } from '../tabs/styleEditor/effectPreview.svelte';
	import { nativeCaptions, nativePilot, resolveWordGuides } from '$lib/render/nativeCaptions';
	import {
		projectGeometry,
		type FrameGeometry,
		type PreviewView,
		type PreviewDrag
	} from './helpers/previewGeometry';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import { nativeMedia, resolveVisualizer } from '$lib/render/nativeProject';
	import { transitionUi } from '../timeline/timelineTransitions.svelte';
	import { onMount, untrack } from 'svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	let {
		speed,
		muted = false,
		quality = 0
	}: { speed: number; muted?: boolean; quality?: number } = $props();
	const stages = ['renderer', 'guides', 'captions', 'media', 'frame'] as const;
	let phase = $state<(typeof stages)[number]>('renderer');
	let generation = 0;
	let sentPilot: number | undefined;
	let retry = $state<() => void>();
	const renderer = $derived(globalState.settings?.exportSettings?.renderer ?? 'auto');
	let fallback = false;
	let restarted = false;
	let compatibilityAvailable = $state(false);

	/** @returns {Promise<void>} Relance le lecteur avec les effets réduits sur demande. */
	async function retryCompatible(): Promise<void> {
		const session = generation;
		try {
			await invoke('android_preview_mode', { mode: 2 });
			if (generation === session) retry?.();
		} catch (cause) {
			AnalyticsService.diagnose('preview', 'initialize', cause);
		}
	}
	type PreviewStatus = {
		retryCpu?: boolean;
		software?: boolean;
		error: string;
		preparing?: [number, 'captions' | 'media' | 'frame'];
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
	const ios = isIOS ? new IOSPlayer() : undefined;
	let status = $state.raw<PreviewStatus>();
	let viewRevision = 0;
	let viewport: PreviewView | undefined;
	let pixelRatio = 1;
	let lastPresentation = 0;
	let knownGeometry: number | undefined;
	let geometry = $state.raw<FrameGeometry>();
	const ranks = $derived(new Map(globalState.overlayOrder.map((id, i) => [id, i])));
	const projected = $derived(
		geometry && viewport && projectGeometry(geometry, viewport, pixelRatio, ranks)
	);
	let sampleUs = $state(0);
	let current = $state(false);
	let previewDrag = $state.raw<PreviewDrag>();
	let dragStartRevision = 0;

	/** Suit les trames intermédiaires présentées pendant le déplacement.
	 * @param {PreviewDrag} [drag] Calque déplacé et décalages éventuels des sous-titres.
	 * @returns {void}
	 */
	function setPreviewDrag(drag?: PreviewDrag): void {
		dragStartRevision = revision;
		if (!drag && status?.presented !== revision) current = false;
		previewDrag = drag;
	}

	/** @returns {FrameGeometry|undefined} Boîtes locales de diagnostic. */
	export function frameGeometry() {
		return current ? geometry : undefined;
	}

	/** @returns {object|undefined} Cibles correspondant au dernier échantillon présenté. */
	export function interactionGeometry() {
		return !globalState.presetLibrary.preview && current && projected
			? { ...projected, sampleUs, pauseAt, setPreviewDrag }
			: undefined;
	}

	/** Écarte les réponses en vol et force la prochaine lecture complète. @returns {void} */
	function invalidateGeometry(): void {
		current = false;
		geometry = undefined;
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
		} else if (state.geometryId !== knownGeometry) {
			invalidateGeometry();
			return;
		}
		current = true;
		sampleUs = state.sampleUs;
		lastPresentation = state.presentation;
	}
	let error = $state('');
	let calligraphy = $state<'idle' | 'ready' | 'loading' | 'failed'>('idle');
	let afterPack: { action: 'seek' | 'pause-at' | 'play'; time: number; extra: object } | undefined;

	/** @returns {Promise<void>} Prépare la police commune à toutes les pages du lecteur. */
	async function loadCalligraphy(): Promise<void> {
		if (calligraphy === 'loading') return;
		calligraphy = 'loading';
		try {
			await (ios ? QPCFontProvider.loadCalligraphy() : installResource('calligraphy'));
			calligraphy = 'ready';
		} catch {
			afterPack = undefined;
			AnalyticsService.diagnose('font', 'initialize', undefined);
			calligraphy = 'failed';
		}
	}
	let mounted = false;
	let previewCovered = $state(false);
	let androidSurface = isAndroid;
	let restoreViewportAt: number | undefined;
	let ready = $state(false);
	let loading = $state(false);
	let starting = $state(false);
	$effect(() => {
		if (
			previewCovered ||
			error ||
			(packBlocked && calligraphy === 'failed') ||
			(!loading && !starting && !packBlocked)
		)
			return;
		const priorityMarker = marker;
		loadingPreviews.add(priorityMarker);
		return () => {
			loadingPreviews.delete(priorityMarker);
		};
	});
	let revision = 0;
	let page = $state<number>();
	let editingAt = $state<number>();
	let submitted = '';
	let submittedSources = '';
	let submittedComposition = '';
	let submittedHoverTime: number | undefined;
	let submittedAuditionEnd: number | undefined;
	let playAfterHover: number | undefined;
	const transitionHover = $derived(
		transitionUi.hover?.project === globalState.currentProject ? transitionUi.hover : undefined
	);
	const presetMode = $derived(
		globalState.presetLibrary.preview &&
			!transitionHover &&
			!globalState.getVideoPreviewState.isPlaying
			? globalState.presetLibrary.previewMode
			: undefined
	);
	const hover = $derived.by(() => {
		if (!presetMode) return transitionHover;
		const time = presetHoverTime(
			globalState.presetLibrary.preview!,
			globalState.getTimelineState.cursorPosition
		);
		return time === undefined ? undefined : { time, auditionEnd: undefined };
	});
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
	const exportPreview = $derived(
		globalState.currentProject?.projectEditorState.currentTab === ProjectEditorTabs.Export
	);
	const pilot = $derived.by(() => {
		const project = globalState.presetLibrary.preview ?? globalState.currentProject;
		const env = effectPreview.value?.camera?.environment ?? project?.content.environment;
		if (env?.kind === 'staticScene' && !sceneMedia.media.videos.length) return;
		const rows = project && nativePilot(project, effectPreview.value);
		return rows ? { rows, id: ++nextRevision } : undefined;
	});
	// Le montage garde les deux voisins 3D, quelle que soit la dernière sélection d’export.
	const exportBounds = $derived.by(() => {
		if (!exportPreview) return;
		const selection = globalState.getExportState;
		const startTime = selection.videoStartTime;
		const endTime = selection.videoEndTime;
		return {
			startTime,
			endTime,
			cameraRanges: retainedRanges(globalState.currentProject!, startTime, endTime || Infinity),
			skipRanges: selection.exportRangeMode !== 'verse' ? selection.skipRanges : undefined
		};
	});
	const captionScene = $derived.by(() => {
		if (page === undefined) return;
		void globalState.getTimelineState.previewRefreshToken;
		const start = editingAt === undefined ? page - 3000 : editingAt - 500;
		const end = editingAt === undefined ? page + PAGE_MS + 3000 : editingAt + 500;
		const captions = nativeCaptions(
			globalState.presetLibrary.preview ?? globalState.currentProject!,
			fps,
			[start, end, 'neighbors'],
			exportBounds,
			effectPreview.value,
			wordEditor(globalState.currentProject!).active,
			(ios ? pilot?.rows : pilot?.id) ?? []
		);
		if (presetMode === 'hover') {
			const time = hover?.time ?? globalState.getTimelineState.cursorPosition;
			const active = captions.find(({ start, end }) => start <= time && time < end);
			// -1 rejoue la plage complète avec les animations combinées du sous-titre.
			for (const row of active?.rows ?? []) {
				if (row.subtitle && row.ranges) row.styles['preview-motion'] = -1;
			}
		}
		// Pendant le geste, le texte saisi suit le pointeur et les autres restent en place.
		if (previewDrag?.offsets) {
			const { timeMs, target, offsets, originY } = previewDrag;
			const active = captions.find(({ start, end }) => start <= timeMs && timeMs < end);
			const global = active?.rows.find((row) => row.id === 'global');
			if (global) global.styles['preview-drag'] = { target, offsets, originY };
		}
		const usesPack = prepareCalligraphy(captions, [{ start, end }]);
		return { data: JSON.stringify(captions), usesPack };
	});
	const captionData = $derived(captionScene?.data ?? '');
	const packBlocked = $derived(!!captionScene?.usesPack && calligraphy !== 'ready');

	$effect(() => {
		if (packBlocked && calligraphy === 'idle') untrack(() => void loadCalligraphy());
	});
	const sceneMedia = $derived.by(() => {
		const media = nativeMedia(
			globalState.presetLibrary.preview ?? globalState.currentProject!,
			fps,
			transitionHover,
			screenPreview.held ?? screenPreview.preset ?? screenPreview.effect,
			effectPreview.value?.screen
		);
		if (screenPreview.bypass && !screenPreview.held) media.screen = [];
		// La plage d'export est pilotée par playRange, sans changer l'identité des sources.
		if (!globalState.uiState.showVideoPreview) media.videos = [];
		// Seule la scène de prévisualisation est muette, les pistes restent intactes à l’export.
		if (muted) media.audios = [];
		const { videos, screen, visualizer, ...sources } = media;
		const audios = visualizer?.clips ?? media.audios;
		const clips = Object.fromEntries(
			[...videos, ...audios].map(({ id, appearance }) => [id, appearance])
		);
		return {
			media,
			sources: JSON.stringify({
				...sources,
				visualizer: visualizer && { muted },
				videos: videos.map(({ appearance: _appearance, ...video }) => video),
				audios: audios.map(({ appearance: _appearance, ...audio }) => audio)
			}),
			composition: JSON.stringify({ clips, screen })
		};
	});

	// La boucle d’affichage lit ces valeurs hors du graphe réactif. Les garder abonnées
	// évite de réévaluer les sous-titres à chaque trame quand la scène est inchangée.
	$effect(() => {
		void captionData;
		void sceneMedia;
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
		const cursor =
			playAt ??
			(afterPack && timelineSecondsToMs(afterPack.time)) ??
			hoverTime ??
			(queuedSeek === undefined
				? globalState.getTimelineState.cursorPosition
				: timelineSecondsToMs(queuedSeek));
		const reload = sources !== submittedSources;
		const reposition =
			playAt !== undefined ||
			hoverTime !== submittedHoverTime ||
			auditionEnd !== submittedAuditionEnd;
		// Les transitions peuvent modifier le placement des médias et nécessiter un décodage.
		if (reload && !first && playAt === undefined && now - lastSourceChange < MEDIA_SETTLE_MS)
			return;
		if (reload || reposition) {
			editingAt = undefined;
			page = Math.floor(cursor / PAGE_MS) * PAGE_MS;
		}
		if (packBlocked) return;
		// L’installation recrée la surface. Attendre la nouvelle scène avant de reprendre l’audition.
		if (!reload && afterPack) {
			const { action, time, extra } = afterPack;
			afterPack = undefined;
			void positionPlayer(action, time, extra);
			return;
		}
		let update: Promise<void>;
		if (reload) {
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
		} else if (reposition) {
			submittedHoverTime = hoverTime;
			submittedAuditionEnd = auditionEnd;
			update = positionPlayer('seek', timelineMsToSeconds(cursor), { auditionEnd, scrub });
		} else {
			// À la pause, éviter de reconstruire toute la page à chaque réglage du texte.
			if (editingAt !== undefined || captionData !== submitted) {
				const project = globalState.currentProject;
				const paused = status && !status.playing && !starting && !loading && !seeking && !hover;
				if (
					!paused ||
					!project ||
					globalState.getVideoPreviewState.isPlaying ||
					(!previewDrag && !getProjectSession(project).history.inTransaction)
				) {
					editingAt = undefined;
				} else if (editingAt === undefined && current) {
					editingAt = sampleUs / 1000;
					dragStartRevision = revision;
				}
			}
			if (packBlocked) return;
			const snapshot = captionData;
			const captions = snapshot && snapshot !== submitted ? JSON.parse(snapshot) : undefined;
			const appearance = composition !== submittedComposition ? JSON.parse(composition) : undefined;
			if (!captions && !appearance) return;
			submitted = snapshot;
			submittedComposition = composition;
			revision = ++nextRevision;
			// Garder le cadre de l’image affichée jusqu’à la présentation du réglage suivant.
			if (editingAt === undefined) current = false;
			update = send('paint', { composition: appearance, captions, revision });
		}
		if (playAt !== undefined) {
			playAfterHover = undefined;
			const session = generation;
			update = update.then(() => {
				if (mounted && !previewCovered && session === generation && !error)
					return send('play', { time: timelineMsToSeconds(playAt) });
			});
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
	 * @param {'load' | 'seek' | 'pause-at' | 'play'} action Commande du lecteur.
	 * @param {number} time Position en secondes.
	 * @param {object} extra Paramètres du chargement.
	 * @returns {Promise<void>} Transmission de la commande.
	 */
	function positionPlayer(
		action: 'load' | 'seek' | 'pause-at' | 'play',
		time: number,
		extra: object = {}
	): Promise<void> {
		editingAt = undefined;
		page = Math.floor(timelineSecondsToMs(time) / PAGE_MS) * PAGE_MS;
		revision = ++nextRevision;
		dragStartRevision = revision;
		current = false;
		if (action !== 'load') afterPack = undefined;
		if (packBlocked) {
			if (action !== 'load' && calligraphy !== 'failed') afterPack = { action, time, extra };
			return Promise.resolve();
		}
		const captions = captionData === submitted ? undefined : JSON.parse(captionData);
		submitted = captionData;
		return send(action, { ...extra, time, revision, captions });
	}

	/** Arrête le lecteur sur l'image saisie, indépendamment des statuts encore en vol.
	 * @param {number} us Instant présenté à l'appui, en microsecondes.
	 * @returns {void}
	 */
	export function pauseAt(us: number): void {
		if (!mounted) return;
		const time = us / 1000;
		const preview = globalState.getVideoPreviewState;
		const reposition = preview.isPlaying || status?.playing || hover || seeking || sampleUs !== us;
		globalState.getTimelineState.cursorPosition = time;
		if (!reposition) return;
		queuedSeek = undefined;
		seeking = false;
		playAfterHover = undefined;
		transitionUi.hover = undefined;
		preview.isPlaying = false;
		void positionPlayer('pause-at', timelineMsToSeconds(time));
	}

	let seeking = $state(false);
	let queuedSeek: number | undefined;
	let seekBusy = false;

	$effect(() => {
		const timeline = globalState.getTimelineState;
		const position = timeline.movePreviewTo;
		if (position === undefined || !mounted) return;
		afterPack = undefined;
		queuedSeek = timelineMsToSeconds(position);
		// Une lecture peut ensuite éloigner le curseur sans modifier la dernière destination.
		timeline.movePreviewTo = undefined;
		seeking = true;
		current = false;
	});

	/** Envoie seulement la dernière position demandée une fois le décodage précédent terminé.
	 * @returns {void}
	 */
	function flushSeek(): void {
		if (queuedSeek === undefined || seekBusy || !mounted || sceneBusy || !submittedSources) return;
		const time = queuedSeek;
		if (presetMode && hover) {
			queuedSeek = undefined;
			seeking = false;
			return;
		}
		editingAt = undefined;
		page = Math.floor(timelineSecondsToMs(time) / PAGE_MS) * PAGE_MS;
		if (packBlocked) return;
		queuedSeek = undefined;
		seekBusy = true;
		loading = true;
		void positionPlayer('seek', time, { scrub: true }).finally(() => {
			seekBusy = false;
			if (queuedSeek === undefined) seeking = false;
			// Une image vient d’être décodée, même si le pointeur a déjà avancé.
			else loading = false;
		});
	}

	/**
	 * Sérialise le montage et le démontage, même en cas de changement rapide d’onglet.
	 * @param {string} action Commande du lecteur.
	 * @param {object} extra Paramètres de la commande.
	 * @returns {Promise<void>} Fin de mise à jour de l’état.
	 */
	function send(action: string, extra: object = {}): Promise<void> {
		// La commande peut rester en file avant que le lecteur ne présente la première image.
		if (action === 'load') loading = true;
		const session = generation;
		// Les guides du texte et la création du périphérique graphique peuvent avancer ensemble.
		const captions =
			'captions' in extra && Array.isArray(extra.captions) ? extra.captions : undefined;
		const path = captions?.[0]?.camera_path_id === undefined ? undefined : pilot;
		const guides = captions && resolveWordGuides(captions).catch((cause: unknown) => ({ cause }));
		if (action === 'toggle') starting = !starting && !status?.playing;
		if (action === 'play') starting = true;
		if (action === 'pause-at' || action === 'stop') starting = false;
		if (action === 'stop') loading = false;
		pending = pending.then(async () => {
			try {
				if (action !== 'stop' && (!mounted || session !== generation)) return;
				if (action === 'load' && !ready) phase = 'guides';
				if (action === 'load' && 'media' in extra)
					await resolveVisualizer(extra.media as ReturnType<typeof nativeMedia>);
				const failed = await guides;
				if (action !== 'stop' && (!mounted || session !== generation)) return;
				if (failed) throw failed.cause;
				if (captions && path && path.id !== sentPilot) captions[0].camera_path = path.rows;
				if (action === 'load' && !ready) phase = 'captions';
				const response: PreviewStatus = ios
					? await ios.send(action, extra)
					: await invoke<PreviewStatus>('native_preview', {
							request: action === 'status' ? { action, knownGeometry } : { action, ...extra }
						});
				if (!mounted || session !== generation || action === 'stop') return;
				if (captions && !response.error) sentPilot = path?.id;
				if (!ready && response.preparing?.[0] === revision) phase = response.preparing[1];
				if (response.error) {
					AnalyticsService.diagnose(
						'preview',
						action === 'load' ? 'initialize' : 'render',
						response.error
					);
					// Recréer la surface et recharger la scène au curseur, une seule fois.
					if (response.retryCpu && renderer === 'auto' && !fallback) {
						fallback = true;
						retry?.();
						return;
					}
					error = response.error;
					sentPilot = undefined;
					loading = starting = false;
					invalidateGeometry();
					if (action === 'status' && globalState.currentProject && !hover)
						globalState.getVideoPreviewState.isPlaying = response.playing;
				}
				if (globalState.currentProject && action === 'status') {
					// Le lecteur traite les commandes en différé. Ne jamais réutiliser son ancien curseur.
					if (
						response.error ||
						!revision ||
						!viewRevision ||
						response.viewRevision !== viewRevision
					)
						return;
					if (canvas && response.presentation !== lastPresentation) await paintFrame();
					if (!mounted || session !== generation || response.viewRevision !== viewRevision) return;
					if (response.presented !== revision) {
						// Pendant le glisser, le cadre suit aussi les positions intermédiaires déjà visibles.
						const gestureTime = previewDrag?.timeMs ?? editingAt;
						if (
							gestureTime !== undefined &&
							response.presented > dragStartRevision &&
							response.presented < revision &&
							response.sampleUs === Math.round(gestureTime * 1000)
						)
							acceptFrame(response);
						return;
					}
					restoreViewportAt = undefined;
					error = '';
					status = response;
					acceptFrame(response);
					ready = true;
					loading = false;
					if (status.playing || !status.duration) starting = false;
					if (!seeking && !hover && submittedHoverTime === undefined && status.duration) {
						const position = timelineSecondsToMs(status.time);
						globalState.getTimelineState.cursorPosition = position;
						page = Math.floor(position / PAGE_MS) * PAGE_MS;
					}
					if (!hover && submittedHoverTime === undefined)
						globalState.getVideoPreviewState.isPlaying = status.playing;
				}
			} catch (e) {
				if (!mounted || session !== generation) return;
				sentPilot = undefined;
				// Un démontage tardif peut arrêter le lecteur après le montage du nouvel aperçu.
				if (mounted && String(e) === 'viewport' && restoreViewportAt !== Infinity) {
					// Attendre la libération de la surface Android avant de recréer le lecteur.
					restoreViewportAt ??= performance.now() + 300;
					return;
				}
				AnalyticsService.diagnose('preview', action === 'load' ? 'initialize' : 'render', e);
				if (String(e) === 'PREVIEW_PROCESS_EXIT') {
					// Invalider les commandes de l'ancien lecteur avant de reconstruire la scène.
					generation++;
					status = undefined;
					ready = mounted = false;
					if (globalState.currentProject) globalState.getVideoPreviewState.isPlaying = false;
					if (!restarted) {
						restarted = true;
						retry?.();
						return;
					}
					void send('stop');
					error = String(e);
					if (isAndroid) {
						const failedSession = generation;
						const mode = await invoke<number>('android_preview_mode').catch(() => 2);
						if (failedSession !== generation) return;
						compatibilityAvailable = mode < 2;
					}
				}
				error = String(e);
				loading = starting = false;
				invalidateGeometry();
			}
		});
		return pending;
	}

	/**
	 * Starts normal playback only after restoring the full playback window.
	 * @param {number} position Starting point in project milliseconds.
	 * @returns {boolean} Whether playback was queued behind scene restoration.
	 */
	function restoreBeforePlaying(position: number): boolean {
		if (!hover && submittedHoverTime === undefined && editingAt === undefined) return false;
		transitionUi.hover = undefined;
		queuedSeek = undefined;
		seeking = false;
		afterPack = undefined;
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
		if (!mounted || previewCovered || restoreBeforePlaying(positionMs)) return;
		queuedSeek = undefined;
		seeking = false;
		void positionPlayer('play', timelineMsToSeconds(positionMs));
	}

	/**
	 * Demande au lecteur natif de s'arrêter précisément à la fin d'un passage.
	 * @param {number} startMs Début sur la timeline.
	 * @param {number} endMs Fin sur la timeline.
	 * @param {TimeRange[]} [skips] Coupes ordonnées à franchir sans interrompre la lecture.
	 * @returns {void}
	 */
	export function playRange(startMs: number, endMs: number, skips?: TimeRange[]): void {
		if (!mounted || previewCovered || endMs <= startMs) return;
		queuedSeek = undefined;
		seeking = false;
		playAfterHover = undefined;
		transitionUi.hover = undefined;
		void positionPlayer('seek', timelineMsToSeconds(startMs), {
			auditionEnd: timelineMsToSeconds(endMs),
			auditionSkips: skips?.map(({ start, end }) => [
				timelineMsToSeconds(start),
				timelineMsToSeconds(end)
			])
		});
	}

	/** Bascule la lecture depuis la barre V3. @returns {void} */
	export function toggle(): void {
		if (!mounted || previewCovered || !submittedSources) return;
		if (packBlocked) {
			if (status?.playing) void send('toggle');
			return;
		}
		if (restoreBeforePlaying(globalState.getTimelineState.cursorPosition)) return;
		if (seeking) {
			queuedSeek = undefined;
			seeking = false;
			void positionPlayer('seek', timelineMsToSeconds(globalState.getTimelineState.cursorPosition));
		} else if (
			status?.presented === revision &&
			!status.playing &&
			status.duration &&
			status.time >= status.duration - 0.001
		) {
			// Une ancienne fin de lecture ne doit pas annuler un saut encore en cours de décodage.
			void positionPlayer('seek', 0);
		}
		void send('toggle');
	}

	let canvas: HTMLCanvasElement | undefined;

	/** Affiche la dernière trame RGBA du compositeur dans WebKitGTK. @returns {Promise<void>} */
	async function paintFrame(): Promise<void> {
		const bytes = await invoke<ArrayBuffer>('preview_frame');
		if (!canvas || !mounted || bytes.byteLength < 4) return;
		const width = new DataView(bytes).getUint32(0, true);
		const image = new ImageData(new Uint8ClampedArray(bytes, 4), width);
		if (canvas.width !== width) canvas.width = width;
		if (canvas.height !== image.height) canvas.height = image.height;
		canvas.getContext('2d')?.putImageData(image, 0, 0);
	}

	let marker: HTMLSpanElement;
	onMount(() => {
		// Le lecteur peut être momentanément hors du document pendant un changement de projet.
		const preview = marker.parentElement!.querySelector<HTMLElement>('#preview')!;
		if (import.meta.env.TAURI_ENV_PLATFORM === 'linux') {
			canvas = document.createElement('canvas');
			canvas.className = 'pointer-events-none absolute inset-0 w-full h-full';
			preview.prepend(canvas);
		} else if (ios) {
			ios.canvas.className = 'pointer-events-none absolute inset-0 w-full h-full';
			preview.prepend(ios.canvas);
		}
		const dialogs = document.getElementsByClassName('modal-wrapper');
		let emptySince: number | undefined;
		let lastMeasure = -Infinity;
		let lastQuality = quality;
		let lastRenderer = renderer;
		let lastBackdrop = 0,
			raf = 0,
			lastPoll = -Infinity,
			busy = false,
			viewBusy = false;
		/** Suit aussi les transformations CSS sans reboucler sur les notifications du ResizeObserver. @returns {void} */
		function update(): void {
			if (!globalState.currentProject || error === 'PREVIEW_PROCESS_EXIT') return;
			lastMeasure = performance.now();
			const d = window.devicePixelRatio;
			const r = preview.getBoundingClientRect();
			const c = preview.parentElement!.getBoundingClientRect();
			const section = globalState.getVideoPreviewState.isFullscreen
				? c
				: preview.parentElement!.parentElement!.getBoundingClientRect();
			const left = Math.round(Math.max(0, c.left, r.left, section.left) * d);
			const top = Math.round(Math.max(0, c.top, r.top, section.top) * d);
			const right = Math.round(Math.min(innerWidth, c.right, r.right, section.right) * d);
			const bottom = Math.round(Math.min(innerHeight, c.bottom, r.bottom, section.bottom) * d);
			const hidden = document.hidden || right <= left || bottom <= top;
			// Android peut retirer la surface pendant une activité externe ou un changement de panneau.
			if (
				mounted &&
				((androidSurface && hidden) ||
					(!document.hidden &&
						!r.width &&
						preview.closest('.preview-area.listing, .translation-desk[inert]')))
			) {
				if (previewCovered) return;
				previewCovered = true;
				viewRevision = 0;
				invalidateGeometry();
				playAfterHover = undefined;
				const player = globalState.getVideoPreviewState;
				if (starting || status?.playing || player.isPlaying || submittedAuditionEnd !== undefined) {
					const time = timelineMsToSeconds(globalState.getTimelineState.cursorPosition);
					void send('pause-at', { time });
					player.isPlaying = false;
				}
				return;
			}
			previewCovered = false;
			if (hidden) {
				viewRevision = 0;
				// Le changement de disposition peut annuler la largeur avant le prochain ResizeObserver.
				invalidateGeometry();
				emptySince ??= performance.now();
				// Une bascule de panneau peut masquer le lecteur pendant plusieurs trames.
				if (
					!document.hidden &&
					mounted &&
					lastMeasure - emptySince < (status?.playing ? MEDIA_SETTLE_MS : 600)
				)
					return;
				if (mounted) {
					generation++;
					sentPilot = undefined;
					afterPack = undefined;
					queuedSeek = undefined;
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
			// Le filtre CSS ne voit pas la surface native sous la WebView.
			const dialog = dialogs[dialogs.length - 1];
			const filter = canvas ? undefined : dialog && getComputedStyle(dialog).backdropFilter;
			const backdrop = Number(filter?.match(/blur\(([\d.]+)px\)/)?.[1] ?? 0) * d;
			const width = Math.round(innerWidth * d);
			const height = Math.round(innerHeight * d);
			const x = Math.round(r.left * d);
			const y = Math.round(r.top * d);
			const w = Math.round(r.width * d);
			const h = Math.round(r.height * d);
			// Éviter les tableaux et la sérialisation JSON à chaque rafraîchissement stable.
			if (
				viewRevision &&
				viewport &&
				d === pixelRatio &&
				backdrop === lastBackdrop &&
				width === viewport.size[0] &&
				height === viewport.size[1] &&
				x === viewport.rect[0] &&
				y === viewport.rect[1] &&
				w === viewport.rect[2] &&
				h === viewport.rect[3] &&
				left === viewport.clip[0] &&
				top === viewport.clip[1] &&
				right === viewport.clip[2] &&
				bottom === viewport.clip[3]
			)
				return;
			invalidateGeometry();
			if (viewBusy) {
				viewRevision = 0;
				return;
			}
			viewport = { size: [width, height], rect: [x, y, w, h], clip: [left, top, right, bottom] };
			pixelRatio = d;
			viewRevision = ++nextRevision;
			lastBackdrop = backdrop;
			if (!mounted) {
				phase = 'renderer';
				loading = true;
				error = '';
			}
			const rebind = androidSurface && mounted;
			mounted = true;
			viewBusy = true;
			lastQuality = quality;
			void send(rebind ? 'rebind' : 'view', {
				view: viewport,
				viewRevision,
				backdrop,
				quality,
				renderer: fallback ? 'cpu' : renderer
			}).finally(() => {
				viewBusy = false;
			});
		}
		/** Regroupe les mesures par trame et borne les requêtes simultanées. @param {number} now Temps navigateur. @returns {void} */
		function tick(now: number): void {
			if (lastRenderer !== renderer) {
				lastRenderer = renderer;
				fallback = false;
				if (mounted) retry?.();
			}
			if (restoreViewportAt !== undefined && now >= restoreViewportAt) {
				restoreViewportAt = Infinity;
				surfaceChanged();
			} else if (
				(!viewRevision && !previewCovered) ||
				dialogs.length ||
				lastBackdrop ||
				previewDrag ||
				now - lastMeasure >= 100
			)
				update();
			if (previewCovered) {
				raf = requestAnimationFrame(tick);
				return;
			}
			if (mounted && quality !== lastQuality) {
				lastQuality = quality;
				void send('quality', { quality });
			}
			syncScene(now);
			flushSeek();
			const drawingHover =
				canvas &&
				(hover ||
					effectPreview.value ||
					screenPreview.held ||
					screenPreview.preset ||
					screenPreview.effect);
			const interval =
				(!packBlocked && (starting || drawingHover || (!current && !error))) || status?.playing
					? 28
					: 500;
			const dragging =
				!packBlocked && (previewDrag || editingAt !== undefined) && status?.presented !== revision;
			if (mounted && viewRevision && !busy && (dragging || now - lastPoll >= interval)) {
				busy = true;
				lastPoll = now;
				void send('status').finally(() => {
					busy = false;
				});
			}
			raf = requestAnimationFrame(tick);
		}
		/** Redessine la scène déjà chargée sur le nouveau SurfaceHolder Android. @returns {void} */
		function rebindSurface(): void {
			androidSurface = true;
			viewRevision = 0;
			update();
		}
		/** Recharge l'aperçu après recréation de la surface ou installation des outils. @returns {void} */
		function surfaceChanged(): void {
			// Conserver le lecteur monté jusqu'à l'envoi de stop lors de la fermeture.
			if (!globalState.currentProject) return;
			if (calligraphy !== 'loading') {
				calligraphy = 'idle';
				afterPack = undefined;
				queuedSeek = undefined;
				seeking = false;
			}
			generation++;
			sentPilot = undefined;
			mounted = false;
			ready = false;
			revision = 0;
			invalidateGeometry();
			submitted = '';
			submittedSources = '';
			viewRevision = 0;
			update();
		}
		retry = () => {
			error = '';
			status = undefined;
			starting = false;
			if (globalState.currentProject) globalState.getVideoPreviewState.isPlaying = false;
			void send('stop', isAndroid ? { retry: true } : {});
			restoreViewportAt = undefined;
			surfaceChanged();
		};
		window.addEventListener('qc-android-surface', rebindSurface);
		window.addEventListener('qc-surface', surfaceChanged);
		window.addEventListener('qc-media-tools', surfaceChanged);
		window.addEventListener('scroll', update, true);
		window.addEventListener('resize', update);
		const observer = new ResizeObserver(update);
		observer.observe(preview);
		observer.observe(preview.parentElement!);
		observer.observe(preview.parentElement!.parentElement!);
		document.addEventListener('visibilitychange', update);
		raf = requestAnimationFrame(tick);
		return () => {
			canvas?.remove();
			canvas = undefined;
			ios?.canvas.remove();
			cancelAnimationFrame(raf);
			generation++;
			queuedSeek = undefined;
			observer.disconnect();
			window.removeEventListener('qc-android-surface', rebindSurface);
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

<span
	bind:this={marker}
	class:native={!ios}
	class:ready={ready && !previewCovered && import.meta.env.TAURI_ENV_PLATFORM !== 'linux'}
	hidden
></span>
{#if packBlocked && calligraphy === 'failed'}
	<output>
		{$LL.settings.resources.failure()}
		<button class="pointer-events-auto ms-2 underline" onclick={loadCalligraphy}
			>{$previewLabels.retry()}</button
		>
	</output>
{:else if error === 'PREVIEW_PROCESS_EXIT'}
	<output class="interrupted">
		<p>{$previewLabels.processStopped()}</p>
		<button onclick={retry}>{$previewLabels.retry()}</button>
		{#if compatibilityAvailable}
			<button onclick={retryCompatible}>{$previewLabels.enableCompatibility()}</button>
		{/if}
	</output>
{:else if error}
	<output>
		{formatTimelineError(
			error.startsWith('Render panic:') || error.includes('\nGraphics {')
				? error.split('\n')[0]
				: error,
			$touchTimeline
		)}
		<button class="pointer-events-auto ms-2 underline" onclick={retry}
			>{$previewLabels.retry()}</button
		>
	</output>
{:else if loading || starting || packBlocked}
	{@const label = ready ? $previewLabels.updating() : $previewLabels[phase]()}
	<div
		class="pointer-events-none absolute inset-0 z-50 flex items-center justify-center"
		role="status"
		dir="auto"
		in:fade={{ delay: 200, duration: 100 }}
	>
		<div
			class="flex w-[90%] max-w-60 min-w-0 flex-col gap-1.5 rounded-lg bg-black/70 px-[min(5%,1rem)] py-1 text-center text-xs leading-tight wrap-anywhere text-white"
		>
			<span>{label}</span>
			<progress
				aria-label={label}
				max={stages.length}
				value={ready ? undefined : stages.indexOf(phase)}
			></progress>
		</div>
	</div>
{/if}

<style>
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
	progress {
		width: 100%;
		height: 5px;
		border: none;
		border-radius: 4px;
		overflow: hidden;
		background: #ffffff36;
		accent-color: #64b5ff;
	}
	progress::-webkit-progress-bar {
		background: transparent;
	}
	progress::-webkit-progress-value {
		background: #64b5ff;
		transition: width 150ms;
	}
	@media (prefers-reduced-motion: no-preference) {
		progress {
			background: linear-gradient(90deg, transparent, #9bd5ff80, transparent) 100% 0 / 45% 100%
				no-repeat #ffffff36;
			animation: preparing 1.5s linear infinite;
		}
	}
	@keyframes preparing {
		from {
			background-position: -85% 0;
		}
		to {
			background-position: 185% 0;
		}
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
	output.interrupted {
		inset: 0;
		margin: auto;
		height: fit-content;
		max-height: 100%;
		overflow: auto;
		pointer-events: auto;
		text-align: center;
		border-radius: 8px;
		padding: 12px;
	}
	.interrupted button {
		min-height: 44px;
		padding-inline: 8px;
		color: #9bd5ff;
		text-decoration: underline;
	}
</style>
