<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import './mediaSources.css';
	import {
		getListen2QuranRecitations,
		getListen2QuranSegments,
		type Recitation
	} from '$lib/services/quran/Listen2Quran';
	import { importAsset } from './importAsset';
	import toast from 'svelte-5-french-toast';
	import { exists, stat, rename, remove } from '@tauri-apps/plugin-fs';
	import { invoke } from '@tauri-apps/api/core';
	import { openUrl } from '@tauri-apps/plugin-opener';
	import { onMount } from 'svelte';
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';

	import { SourceType } from '$lib/classes/enums';
	import { Quran, type Surah } from '$lib/classes/quran/Quran';

	import SearchableSelect from '$lib/components/shared/SearchableSelect.svelte';
	import DownloadButton from './DownloadButton.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { display } from '$lib/runes/display.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import { editorSignal } from '$lib/editor/session/projectSession';
	import type { Project } from '$lib/classes/project/Project';
	import { normalizeSegmentationRiwayah } from '$lib/services/segmentation/riwayah';
	import { type SegmentationRiwayah } from '$lib/services/segmentation/types';
	import { bytesToMb, downloadFileWithProgress } from '$lib/services/media/DownloadWithProgress';
	import {
		getAudioDownload,
		runAudioDownload,
		type AudioDownloadContext,
		type AudioDownloadDone
	} from '$lib/services/media/AudioDownloadStore.svelte';
	import { quaCacheRelKey, resolveQuaCachePath } from '$lib/services/quran/QuaAudioCache';
	import { QuranicUniversalAudioService } from '$lib/services/quran/QuranicUniversalAudioService';

	const CONTRIBUTE_URL = 'https://huggingface.co/spaces/QUD-Technologies/quranic-universal-audio';

	type Mode = 'audio_segments' | 'audio_only';
	const preferences = $derived(globalState.currentProject?.projectEditorState);
	let listen = $derived(preferences?.listen2Quran ?? false);
	let mode = $state<Mode>('audio_segments');
	let recitations: Recitation[] = $state([]);
	let extraAudio = $state.raw<Recitation[]>([]);
	let loadingAudio = $state(false);
	let requestId = 0;
	let surahsList: Surah[] = $state([]);
	let selectedSlug = $state('');
	// La clé string pilote le SearchableSelect ; l'id numérique en est dérivé.
	let selectedSurahKey = $state('');
	let ayahFrom = $state(1);
	let ayahTo = $state(1);
	let isLoadingRecitations = $state(true);

	// État de téléchargement hébergé hors composant (store de module) : survit au
	// démontage du Video Editor lors d'une bascule d'onglet/fenêtre dans QC, donc
	// le bouton retrouve sa progression et son état occupé au remontage.
	const projectId = $derived(globalState.currentProject?.detail.id ?? -1);
	const download = $derived(getAudioDownload(projectId, 'qua'));
	const isDownloading = $derived(download.busy);

	// Options de segmentation : mêmes bornes et gestion des silences que l'aligneur cloud.
	const segDefaults = globalState.settings?.autoSegmentationSettings;
	let padLeftMs = $state(segDefaults?.padLeftMs ?? 100);
	let padRightMs = $state(segDefaults?.padRightMs ?? 200);

	// Récitation choisie et ses chapitres disponibles.
	const audioSelection = $derived(
		selectedSlug ? extraAudio.find((item) => item.slug === selectedSlug) : undefined
	);
	const selectedRecitation = $derived(
		selectedSlug
			? (audioSelection ?? recitations.find((item) => item.slug === selectedSlug) ?? null)
			: null
	);
	const availableChapters = $derived<number[]>(selectedRecitation?.chapters ?? []);

	// Options du select de récitation (recherche par label dans le catalogue).
	const recitationOptions = $derived.by(() => {
		const options = recitations.map(({ slug, label }) => ({ value: slug, label }));
		if (!extraAudio.length) return options;
		return [
			...options,
			{
				value: '\0audio',
				label: (Reflect.get($LL.editor, 'quaTryAudioOnly') as () => string)(),
				disabled: true,
				separator: true
			},
			...extraAudio.map(({ slug, label }) => ({ value: slug, label }))
		];
	});

	// Sourate sélectionnée : id numérique dérivé de la clé string du select.
	const selectedSurahId = $derived(selectedSurahKey ? Number.parseInt(selectedSurahKey, 10) : -1);

	// Sourates proposées = uniquement celles couvertes par la récitation choisie.
	const availableSurahs = $derived(
		surahsList
			.filter((surah) => availableChapters.includes(surah.id))
			.map((surah) => ({
				id: surah.id,
				name: `${surah.id}. ${surah.name} (${surah.translation})`,
				totalAyah: surah.totalAyah
			}))
	);

	// Options du select de sourate (recherche par nom).
	const surahSelectOptions = $derived(
		availableSurahs.map((surah) => ({ value: String(surah.id), label: surah.name }))
	);

	const unavailable = $derived(
		listen && selectedSurahId > 0 && !selectedRecitation?.timedChapters?.includes(selectedSurahId)
	);
	const effectiveMode = $derived(unavailable || audioSelection ? 'audio_only' : mode);
	const maxAyah = $derived(selectedSurahId > 0 ? Quran.getVerseCount(selectedSurahId) : 1);

	onMount(async () => {
		await Quran.load();
		surahsList = Quran.getSurahs();
		await loadRecitations();
	});

	/** Ignore une réponse tardive si la source a changé entre-temps. */
	async function loadRecitations(): Promise<void> {
		const id = ++requestId;
		isLoadingRecitations = true;
		loadingAudio = !listen && mode === 'audio_segments';
		recitations = [];
		extraAudio = [];
		try {
			const items = listen
				? await getListen2QuranRecitations()
				: mode === 'audio_only'
					? await QuranicUniversalAudioService.getAudioRecitations()
					: await QuranicUniversalAudioService.getRecitations();
			if (id === requestId) recitations = items;
		} catch (error) {
			if (id !== requestId) return;
			console.error('Error fetching recitations:', error);
			toast.error(get(LL).editor.failedToLoadReciters());
		} finally {
			if (id === requestId) isLoadingRecitations = false;
		}

		// Le catalogue audio ne doit pas retarder ni bloquer les récitations sous-titrées.
		if (id !== requestId || !loadingAudio) return;
		try {
			const audio = await QuranicUniversalAudioService.getAudioRecitations();
			if (id !== requestId) return;
			const published = new Set(recitations.map((item) => item.slug));
			extraAudio = audio.filter((item) => !published.has(item.slug));
		} catch (error) {
			if (id === requestId) console.warn('Error fetching audio-only recitations:', error);
		} finally {
			if (id === requestId) loadingAudio = false;
		}
	}

	/** Bascule de mode : réinitialise la sélection puis recharge le catalogue. */
	function setMode(next: Mode, useListen = listen): void {
		if (isDownloading || (mode === next && listen === useListen && !audioSelection)) return;
		mode = next;
		if (listen && useListen) return;
		if (preferences) preferences.listen2Quran = useListen;
		else listen = useListen;
		selectedSlug = '';
		selectedSurahKey = '';
		ayahFrom = 1;
		ayahTo = 1;
		void loadRecitations();
	}

	/** Réinitialise la sélection de sourate/versets quand la récitation change. */
	function onRecitationChange(): void {
		selectedSurahKey = '';
		ayahFrom = 1;
		ayahTo = 1;
	}

	/** Cale la plage de versets sur 1 → dernier verset de la sourate choisie. */
	function onSurahChange(): void {
		if (selectedSurahId > 0) {
			ayahFrom = 1;
			ayahTo = Quran.getVerseCount(selectedSurahId);
		} else {
			ayahFrom = 1;
			ayahTo = 1;
		}
	}

	/** Borne les compteurs AYA dans [1, maxAyah] et garde from ≤ to. */
	function clampAyahRange(): void {
		const max = maxAyah;
		ayahFrom = Math.min(Math.max(1, Math.round(ayahFrom || 1)), max);
		ayahTo = Math.min(Math.max(1, Math.round(ayahTo || 1)), max);
		if (ayahFrom > ayahTo) {
			[ayahFrom, ayahTo] = [ayahTo, ayahFrom];
		}
	}

	/** Noms d'affichage (récitateur + sourate) de la sélection courante. */
	function currentNames(): { reciterName: string; surahName: string } {
		const surah = availableSurahs.find((item) => item.id === selectedSurahId);
		const surahName = surah?.name.split('. ')[1]?.split(' (')[0] ?? `Surah ${selectedSurahId}`;
		const reciterName =
			selectedRecitation?.reciter?.name_en ?? selectedRecitation?.label ?? 'Reciter';
		return { reciterName, surahName };
	}

	/**
	 * Télécharge l’audio du chapitre (ou le réutilise depuis le cache partagé),
	 * puis l’ajoute aux médias du projet ciblé. `cacheKey`
	 * identifie de façon déterministe l'audio (récitateur + sourate + plage) : un
	 * fichier déjà présent est réutilisé tel quel, sans re-téléchargement ni copie par
	 * projet — l'`Asset.filePath` pointe directement sur le fichier du cache.
	 *
	 * `project` est capturé au lancement : le travail est détaché du composant, donc on
	 * ne relit jamais `globalState.currentProject` (l'utilisateur peut avoir changé de
	 * projet entre-temps).
	 */
	async function importChapterAudio(
		project: Project,
		report: AudioDownloadContext['report'],
		audioUrl: string,
		assetMeta: Record<string, unknown>,
		cacheKey: string,
		sourceType: SourceType = SourceType.QuranicUniversalAudio,
		downloadUrl: string | { startMs: number; endMs: number; fullKey: string } = audioUrl
	): Promise<{ bytes: number; fromCache: boolean }> {
		const cachePath = await resolveQuaCachePath(cacheKey);

		// Cache hit → aucun HTTP : on lit juste la taille. Sinon on télécharge la
		// fenêtre audio choisie (`downloadUrl`), en gardant l'URL serveur d'origine
		// (`audioUrl`) comme provenance de l'asset.
		let bytes: number;
		let fromCache = false;
		if (await exists(cachePath)) {
			fromCache = true;
			bytes = (await stat(cachePath)).size;
		} else if (typeof downloadUrl !== 'string') {
			const { startMs, endMs, fullKey } = downloadUrl;
			const fullPath = await resolveQuaCachePath(fullKey);
			const outputPath = cachePath.replace(/\.(m4a|flac)$/, '.part.$1');
			const cached = await exists(fullPath);
			try {
				try {
					await invoke('cut_audio', {
						sourcePath: cached ? fullPath : audioUrl,
						startMs,
						endMs,
						outputPath
					});
				} catch (error) {
					if (cached) throw error;
					// Certaines versions mobiles de FFmpeg ne lisent pas les flux HTTPS.
					await downloadFileWithProgress(audioUrl, fullPath, report);
					await invoke('cut_audio', { sourcePath: fullPath, startMs, endMs, outputPath });
				}
				bytes = (await stat(outputPath)).size;
				if (!bytes) throw new Error(get(LL).editor.audioUnavailable());
				await rename(outputPath, cachePath);
			} catch (error) {
				await remove(outputPath).catch(() => {});
				throw error;
			}
		} else {
			bytes = await downloadFileWithProgress(downloadUrl, cachePath, report);
		}
		report(null);

		const asset = importAsset(project.content, cachePath, audioUrl, sourceType, assetMeta);
		if (!asset) {
			throw new Error(get(LL).editor.addAudioFailed());
		}
		await asset.ensureDurationLoaded();
		const state = project.projectEditorState;
		if (
			isAndroid &&
			display.compact &&
			editorSignal(project) &&
			state.mediaSource === 'recitation'
		) {
			if (state.assetFilter !== asset.type) state.assetFilter = '';
			state.mediaSource = 'project';
		}
		return { bytes, fromCache };
	}

	/** Sélection figée au lancement du téléchargement (détachée des `$state` réactifs). */
	type QuaSelection = {
		slug: string;
		surahId: number;
		surahName: string;
		from: number;
		to: number;
		max: number;
		padLeftMs: number;
		padRightMs: number;
		riwayah: SegmentationRiwayah | null;
	};

	/** Construit le résumé de fin (titre + taille téléchargée) pour la notification. */
	function downloadDone(surahName: string, bytes: number, fromCache: boolean): AudioDownloadDone {
		return {
			title: get(LL).editor.downloadSuccessful(),
			body: `${surahName} (${Number(bytesToMb(bytes)).toLocaleString($locale, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 })})${fromCache ? ' (cached)' : ''}`
		};
	}

	/** Audio + segments : conserve les sous-titres avec le chapitre jusqu’à son insertion. */
	async function downloadWithSubtitles(
		project: Project,
		ctx: AudioDownloadContext,
		sel: QuaSelection
	): Promise<AudioDownloadDone> {
		const payload = await QuranicUniversalAudioService.getSegments(
			sel.slug,
			sel.surahId,
			sel.from,
			sel.to
		);
		const audioUrl = payload.audio_url ?? '';
		if (!audioUrl) {
			throw new Error(get(LL).editor.audioUnavailable());
		}
		if (!payload.segments || payload.segments.length === 0) {
			throw new Error(get(LL).editor.segmentsUnavailable());
		}

		// Les timestamps Preload sont RELATIFS au début de la fenêtre de clip
		// (0 = start_ms). Plutôt que jeter l'audio hors de la plage, on élargit la
		// fenêtre téléchargée aux frontières « spéciales » de la sourate — isti'adha
		// /basmala de tête quand le verset 1 est inclus, clôture de fin quand le
		// dernier verset l'est — puis on réaligne les sous-titres via un décalage.
		const window = computeAudioWindow(audioUrl, sel);

		const { bytes, fromCache } = await importChapterAudio(
			project,
			ctx.report,
			audioUrl,
			{
				recitationSubtitles: {
					segments: payload.segments,
					timeOffsetMs: window.timeOffsetMs,
					padLeftMs: sel.padLeftMs,
					padRightMs: sel.padRightMs
				},
				quranicUniversalAudio: {
					recitation: sel.slug,
					riwayah: sel.riwayah,
					surah: sel.surahId,
					verseFrom: sel.from,
					verseTo: sel.to
				}
			},
			window.cacheKey,
			SourceType.QuranicUniversalAudio,
			window.downloadUrl
		);

		return downloadDone(sel.surahName, bytes, fromCache);
	}

	/** Borne haute « fin de fichier » : ffmpeg tronque à l'EOF réel (24 h en ms). */
	const AUDIO_END_SENTINEL_MS = 24 * 60 * 60 * 1000;

	/**
	 * Élargit la fenêtre de clip Preload aux frontières de sourate demandées, sans
	 * jamais tronquer l'audio « spécial » : garde l'intro (isti'adha/basmala) quand
	 * le verset 1 est dans la plage, et la clôture quand le dernier verset l'est.
	 *
	 * @param audioUrl URL de clip renvoyée par le serveur (`?start_ms=&end_ms=`).
	 * @returns URL à télécharger, clé de cache et décalage temporel des sous-titres.
	 */
	function computeAudioWindow(
		audioUrl: string,
		sel: QuaSelection
	): {
		downloadUrl: string;
		cacheKey: string;
		timeOffsetMs: number;
	} {
		const base = audioUrl.split('?')[0];
		const params = new URL(audioUrl).searchParams;
		const origStart = Number.parseInt(params.get('start_ms') ?? '0', 10) || 0;
		const origEnd = Number.parseInt(params.get('end_ms') ?? '0', 10) || 0;

		const keepIntro = sel.from === 1; // le verset 1 amène l'isti'adha/basmala de tête.
		const keepOutro = sel.to === sel.max; // le dernier verset amène la clôture de fin.
		const audioStart = keepIntro ? 0 : origStart;
		const isFullSurah = keepIntro && keepOutro;

		// Sourate entière → fichier chapitre complet non tronqué (mêmes octets que le
		// mode audio seul → clé partagée `<slug>/<surah>.mp3`).
		const downloadUrl = isFullSurah
			? base
			: `${base}?start_ms=${audioStart}&end_ms=${keepOutro ? AUDIO_END_SENTINEL_MS : origEnd}`;

		const cacheKey = isFullSurah
			? quaCacheRelKey({ slug: sel.slug, surah: sel.surahId })
			: quaCacheRelKey({
					slug: sel.slug,
					surah: sel.surahId,
					verseFrom: sel.from,
					verseTo: sel.to
				});

		// Position d'un segment dans la fenêtre = temps relatif + (origStart − audioStart).
		return { downloadUrl, cacheKey, timeOffsetMs: origStart - audioStart };
	}

	/** Audio seul : télécharge le chapitre complet, sans aucun segment. */
	async function downloadAudioOnly(
		project: Project,
		ctx: AudioDownloadContext,
		sel: QuaSelection
	): Promise<AudioDownloadDone> {
		const payload = await QuranicUniversalAudioService.getAudioUrl(sel.slug, sel.surahId);
		const audioUrl = payload.audio_url ?? '';
		if (!audioUrl) {
			throw new Error(get(LL).editor.audioUnavailable());
		}

		const { bytes, fromCache } = await importChapterAudio(
			project,
			ctx.report,
			audioUrl,
			{
				quranicUniversalAudio: {
					recitation: sel.slug,
					riwayah: sel.riwayah,
					surah: sel.surahId
				}
			},
			// Fichier chapitre complet : clé sans plage de versets.
			quaCacheRelKey({ slug: sel.slug, surah: sel.surahId })
		);

		return downloadDone(sel.surahName, bytes, fromCache);
	}

	/**
	 * Point d'entrée du bouton. Fige la sélection et le projet ciblé, puis délègue au
	 * store de téléchargement (détaché du composant) : la bascule d'onglet/fenêtre dans
	 * QC n'interrompt plus le téléchargement, et une notification annonce la fin.
	 */
	function onDownload(): void {
		const project = globalState.currentProject;
		if (!project || !selectedSlug || selectedSurahId === -1 || isDownloading) return;

		clampAyahRange();
		const { reciterName, surahName } = currentNames();
		const currentMode = effectiveMode;
		const isListen = listen;
		const hasM4a = selectedRecitation?.m4aChapters?.includes(selectedSurahId);
		const sel: QuaSelection = {
			slug: selectedSlug,
			surahId: selectedSurahId,
			surahName,
			from: ayahFrom,
			to: ayahTo,
			max: maxAyah,
			riwayah: normalizeSegmentationRiwayah(selectedRecitation?.riwayah),
			padLeftMs: Math.max(0, Math.min(1000, Math.round(padLeftMs || 0))),
			padRightMs: Math.max(0, Math.min(1000, Math.round(padRightMs || 0)))
		};

		void runAudioDownload({
			projectId: project.detail.id,
			section: 'qua',
			label: get(LL).editor.downloadingSurah({ surah: surahName, reciter: reciterName }),
			errorTitle: get(LL).editor.downloadFailed(),
			run: async (ctx) => {
				if (isListen) {
					const partial = sel.from !== 1 || sel.to !== sel.max;
					const segments =
						currentMode === 'audio_segments' || partial
							? await getListen2QuranSegments(sel.slug, sel.surahId, sel.from, sel.to)
							: null;
					if (segments && !segments.length) throw new Error(get(LL).editor.segmentsUnavailable());
					// Les sourates sans version compressée restent disponibles en FLAC.
					const number = String(sel.surahId).padStart(3, '0');
					const url = `https://listen2quraan.pages.dev/audio/${hasM4a ? '' : 'flac/'}${sel.slug}/${number}`;
					const base = `listen2quran-${sel.slug}/${number}`;
					const ext = hasM4a ? 'm4a' : 'flac';
					const fullKey = `${base}.${ext}`;
					const startMs = sel.from === 1 ? 0 : Math.round(segments![0].time_from! * 1000);
					const endMs =
						sel.to === sel.max
							? AUDIO_END_SENTINEL_MS
							: Math.round(segments!.at(-1)!.time_to! * 1000);
					const key = partial ? `${base}-${sel.from}-${sel.to}.${ext}` : fullKey;
					const { bytes, fromCache } = await importChapterAudio(
						project,
						ctx.report,
						url,
						{
							listen2quran: {
								recitation: sel.slug,
								surah: sel.surahId,
								verseFrom: sel.from,
								verseTo: sel.to
							},
							...(segments && currentMode === 'audio_segments'
								? {
										recitationSubtitles: {
											segments,
											timeOffsetMs: startMs ? -startMs : 0,
											padLeftMs: sel.padLeftMs,
											padRightMs: sel.padRightMs
										}
									}
								: {})
						},
						key,
						SourceType.Listen2Quran,
						partial ? { startMs, endMs, fullKey } : url
					);
					return downloadDone(sel.surahName, bytes, fromCache);
				}
				return currentMode === 'audio_only'
					? downloadAudioOnly(project, ctx, sel)
					: downloadWithSubtitles(project, ctx, sel);
			}
		});
	}
</script>

<div class="recitation-form space-y-3">
	<div class="media-sources">
		<button
			type="button"
			aria-pressed={!listen}
			disabled={isDownloading}
			onclick={() => setMode(mode, false)}>Quranic Universal Audio</button
		>
		<button
			type="button"
			aria-pressed={listen}
			disabled={isDownloading}
			onclick={() => setMode(mode, true)}>Listen2Quran</button
		>
	</div>
	{#if !listen}
		<!-- Callout : message dépendant du mode + lien de contribution. -->
		{#if effectiveMode === 'audio_only'}
			<div
				class="flex items-start gap-2 rounded-lg border border-blue-500/20 bg-blue-500/5 px-3 py-2"
			>
				<span class="material-icons text-base text-blue-500">public</span>
				<p class="text-[11px] leading-relaxed text-secondary/90">
					{$LL.editor.quaCalloutAudioOnly()}
					<button
						type="button"
						class="font-semibold text-[var(--accent-primary)] underline hover:opacity-80"
						onclick={() => void openUrl(CONTRIBUTE_URL)}
					>
						{$LL.editor.quaContribute()}
					</button>
				</p>
			</div>
		{:else}
			<div
				class="flex items-start gap-2 rounded-lg border border-green-500/20 bg-green-500/5 px-3 py-2"
			>
				<span class="material-icons text-base text-green-500">verified</span>
				<p class="text-[11px] leading-relaxed text-secondary/90">
					{$LL.editor.quaCalloutSegments()}
					<button
						type="button"
						class="font-semibold text-[var(--accent-primary)] underline hover:opacity-80"
						onclick={() => void openUrl(CONTRIBUTE_URL)}
					>
						{$LL.editor.quaContribute()}
					</button>
				</p>
			</div>
		{/if}
	{/if}
	<div class="space-y-2">
		<div class="flex flex-wrap items-center justify-between gap-1">
			<label for="qua-recitation-select" class="text-sm font-medium text-secondary">
				Recitation
			</label>
			<Select
				label={$LL.common.type()}
				disabled={isDownloading}
				class="max-w-full"
				value={effectiveMode}
				onChange={setMode}
				options={[
					{
						value: 'audio_segments',
						label: $LL.editor.quaModeAudioSegments(),
						disabled: unavailable
					},
					{ value: 'audio_only', label: $LL.editor.quaModeAudioOnly() }
				] as const}
			/>
		</div>
		<SearchableSelect
			id="qua-recitation-select"
			bind:value={selectedSlug}
			options={recitationOptions}
			placeholder={isLoadingRecitations ? $LL.editor.loadingReciters() : $LL.editor.selectReciter()}
			searchPlaceholder={$LL.common.searchRecitersPlaceholder()}
			emptyMessage={isLoadingRecitations || loadingAudio
				? $LL.editor.loadingReciters()
				: $LL.common.noRecitersFound()}
			maxHeightClass="max-h-72"
			disabled={isLoadingRecitations && (listen || mode !== 'audio_only')}
			onChange={onRecitationChange}
		/>
	</div>

	<div class="space-y-2">
		<label for="qua-surah-select" class="text-sm font-medium text-secondary">
			{$LL.editor.surah()}
		</label>
		<SearchableSelect
			id="qua-surah-select"
			bind:value={selectedSurahKey}
			options={surahSelectOptions}
			placeholder={$LL.editor.selectSurah()}
			searchPlaceholder={$LL.common.searchSurahPlaceholder()}
			emptyMessage={$LL.common.noSurahFound()}
			maxHeightClass="max-h-72"
			disabled={!selectedRecitation}
			onChange={onSurahChange}
		/>
	</div>

	{#if unavailable}
		<p class="text-xs text-secondary">{$LL.editor.segmentsUnavailable()}</p>
	{/if}
	{#if selectedSurahId > 0 && (effectiveMode === 'audio_segments' || (listen && !unavailable))}
		<div class="grid grid-cols-2 gap-2">
			<div class="space-y-2">
				<label for="qua-ayah-from" class="text-sm font-medium text-secondary"
					>{$LL.common.fromAyah()}</label
				>
				<input
					id="qua-ayah-from"
					type="number"
					min="1"
					max={maxAyah}
					step="1"
					class="w-full rounded-lg border border-color bg-secondary px-3 py-3 text-sm text-primary focus:border-transparent focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-50"
					bind:value={ayahFrom}
					onchange={clampAyahRange}
				/>
			</div>
			<div class="space-y-2">
				<label for="qua-ayah-to" class="text-sm font-medium text-secondary"
					>{$LL.common.toAyah()}</label
				>
				<input
					id="qua-ayah-to"
					type="number"
					min="1"
					max={maxAyah}
					step="1"
					class="w-full rounded-lg border border-color bg-secondary px-3 py-3 text-sm text-primary focus:border-transparent focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)] disabled:cursor-not-allowed disabled:opacity-50"
					bind:value={ayahTo}
					onchange={clampAyahRange}
				/>
			</div>
		</div>
	{/if}
	{#if effectiveMode === 'audio_segments'}
		<!-- Options sous-titres (compactes — panneau latéral étroit), comme l'aligneur cloud. -->
		<div class="space-y-2 rounded-lg border border-color px-3 py-2.5 text-xs">
			<div class="text-[11px] uppercase text-thirdly">{$LL.editor.segmentBoundaries()}</div>
			<div class="grid grid-cols-2 gap-2">
				<label class="space-y-1 text-thirdly">
					<span>{$LL.editor.startEarlier()}</span>
					<div class="flex items-center gap-1">
						<input
							type="number"
							min="0"
							max="1000"
							step="10"
							bind:value={padLeftMs}
							class="min-w-0 flex-1 rounded border border-color bg-primary px-2 py-1 text-xs text-primary"
						/>
						<span>ms</span>
					</div>
				</label>
				<label class="space-y-1 text-thirdly">
					<span>{$LL.editor.endLater()}</span>
					<div class="flex items-center gap-1">
						<input
							type="number"
							min="0"
							max="1000"
							step="10"
							bind:value={padRightMs}
							class="min-w-0 flex-1 rounded border border-color bg-primary px-2 py-1 text-xs text-primary"
						/>
						<span>ms</span>
					</div>
				</label>
			</div>
		</div>
	{/if}

	<DownloadButton
		idleLabel={$LL.editor.downloadAudio()}
		busyLabel={download.label || $LL.editor.downloadingLabel()}
		busy={isDownloading}
		disabled={!selectedSlug || selectedSurahId === -1 || isDownloading}
		progress={download.progress}
		onclick={onDownload}
	/>
</div>
