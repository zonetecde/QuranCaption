<script lang="ts" module>
	// Une seule file entre les onglets, pour que le démontage précédent ne ferme pas la nouvelle surface.
	let pending = Promise.resolve();
</script>

<script lang="ts">
	import { invoke } from '@tauri-apps/api/core';
	import { nativeCaptions } from './nativeCaptions';
	import { nativeMedia, nativeSettings } from './nativeProject';
	import { onMount, untrack } from 'svelte';
	import { globalState } from '$lib/runes/main.svelte';
	let { speed }: { speed: number } = $props();
	let status = $state({ error: '', playing: false, duration: 0, time: 0 });
	let error = $state('');
	let mounted = false;
	let captionData = $derived(JSON.stringify(nativeCaptions()));
	let projectMedia = $derived(JSON.stringify(nativeMedia()));
	let settings = $derived(nativeSettings());

	$effect(() => {
		const media = JSON.parse(projectMedia);
		if (mounted)
			void send('load', {
				media,
				time: untrack(() => globalState.getTimelineState.cursorPosition / 1000)
			});
	});
	$effect(() => {
		const snapshot = captionData;
		if (mounted) void send('captions', { captions: JSON.parse(snapshot) });
	});
	$effect(() => {
		const value = speed;
		if (mounted) void send('speed', { speed: value });
	});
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
			void send('seek', { time }).finally(() => {
				if (version === seekVersion) seeking = false;
			});
		}, 90);
	}

	$effect(() => {
		const position = globalState.getTimelineState.movePreviewTo;
		if (position !== undefined) seek(position / 1000);
	});

	$effect(() => {
		const snapshot = $state.snapshot(settings);
		if (mounted) void send('settings', { settings: snapshot });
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
					if (!seeking && status.duration)
						globalState.getTimelineState.cursorPosition = Math.max(
							1,
							Math.round(status.time * 1000)
						);
					globalState.getVideoPreviewState.isPlaying = status.playing;
				}
			} catch (e) {
				error = String(e);
			}
		});
		return pending;
	}

	/** Durée commune des deux sources. @returns {number} Durée en millisecondes. */
	export function durationMs(): number {
		return Math.round(status.duration * 1000);
	}

	/** Bascule la lecture depuis la barre V3. @returns {void} */
	export function toggle(): void {
		if (!mounted) return;
		if (seeking) {
			clearTimeout(queued);
			seeking = false;
			void send('seek', { time: globalState.getTimelineState.cursorPosition / 1000 });
		}
		void send('toggle');
	}

	onMount(() => {
		const preview = document.getElementById('preview')!;
		let previous = '',
			raf = 0,
			next = 0,
			busy = false;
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
				if (mounted) {
					void send('stop');
					if (globalState.currentProject) globalState.getVideoPreviewState.isPlaying = false;
				}
				mounted = false;
				previous = '';
				return;
			}
			const view = {
				size: [innerWidth, innerHeight].map((x) => Math.round(x * d)),
				rect: [r.left, r.top, r.width, r.height].map((x) => Math.round(x * d)),
				clip
			};
			const key = JSON.stringify(view);
			if (key !== previous) {
				previous = key;
				const first = !mounted;
				mounted = true;
				void send('view', { view, settings: $state.snapshot(settings) });
				if (first)
					void send('load', {
						speed,
						media: JSON.parse(projectMedia),
						time: globalState.getTimelineState.cursorPosition / 1000,
						captions: JSON.parse(captionData)
					});
			}
		}
		/** Regroupe les mesures par trame et borne les requêtes simultanées. @param {number} now Temps navigateur. @returns {void} */
		function tick(now: number): void {
			update();
			if (mounted && !busy && now >= next) {
				busy = true;
				next = now + (status.playing ? 28 : 120);
				void send('status').finally(() => {
					busy = false;
				});
			}
			raf = requestAnimationFrame(tick);
		}
		/** Recalcule la zone après recréation de la Surface Android. @returns {void} */
		function surfaceChanged(): void {
			mounted = false;
			previous = '';
			update();
		}
		window.addEventListener('qc-surface', surfaceChanged);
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

<span class="native glyphs" hidden></span>
{#if error}<output>{error}</output>{/if}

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
	:global(html:has(.native)),
	:global(body:has(.native)),
	:global(body *:has(.native)),
	:global(#preview-container:has(.native) #preview),
	:global(body:has(.native) #fullscreen-background) {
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
