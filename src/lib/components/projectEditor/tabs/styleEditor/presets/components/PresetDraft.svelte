<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import { matchesKey } from '$lib/services/shortcuts/shortcutKeys';
	import { desktopShortcuts } from '$lib/platform/capabilities';
	import { onDestroy, untrack } from 'svelte';
	import { convertFileSrc } from '@tauri-apps/api/core';
	import { stat } from '@tauri-apps/plugin-fs';
	import LL from '$lib/i18n/i18n-svelte';
	import { studioPresets as copy } from '$lib/i18n/studioPresets';
	import { globalState } from '$lib/runes/globalState.svelte';
	import type { VideoStyleFileData, DimensionValue } from '$lib/classes/styles/types';
	import { editionInfo } from '$lib/classes/styles/VideoStylePresetSerializer';
	import {
		autoMatch,
		importStylePreset,
		presetInterval,
		incompatible
	} from '$lib/services/styles/StylePresetApplicationService';
	import {
		prune,
		pruneLocal,
		packPreset,
		personal,
		globals,
		resolution
	} from '$lib/services/styles/presetFiles';
	import {
		presetScene,
		presetHoverTime,
		coverImage,
		presetCoverTimes,
		type Variant
	} from '$lib/services/styles/presetScene';
	import {
		presetEvent,
		type CommunityStylePreset
	} from '$lib/services/styles/StylePresetLibraryService';
	import { projectTask } from '$lib/services/providers/projectTask';
	import { library } from '$lib/services/translations/translationCatalog.svelte';
	import {
		savePreset,
		saveThumbnail,
		exportPortable,
		persistPresets,
		discardThumbnail
	} from '../actions/localActions';
	import { publishPreset } from '../actions/publishActions';
	import {
		getDefaultPresetName,
		getCurrentResolution,
		prepareSelection
	} from '../actions/presetUtils';
	import { layerFlags } from '$lib/services/styles/OverlayLayerService';
	import toast from 'svelte-5-french-toast';

	let {
		source: input,
		mode,
		name: initialName = '',
		localId = null,
		community,
		close
	}: {
		source: VideoStyleFileData;
		mode: 'apply' | 'publish' | 'save' | 'export' | 'hover' | 'thumbnail';
		name?: string;
		localId?: number | null;
		community?: CommunityStylePreset;
		close: () => void;
	} = $props();
	const keys = globalState.settings?.shortcuts.EDITING.SAVE_STYLE_PRESET.keys;
	const project = globalState.currentProject!;
	const ui = globalState.presetLibrary;
	const source = untrack(() => input);
	const creating = $derived(mode === 'publish' || mode === 'save' || mode === 'export');
	const publish = $derived(mode === 'publish');
	const applying = $derived(mode === 'apply');
	const dims = resolution(source);
	const original = getCurrentResolution();
	const duration = project.content.timeline.getLongestTrackDuration().ms;
	const tracks = project.content.projectTranslation.addedTranslationEditions.map(editionInfo);
	const items = [...source.customClips, ...(source.imageClips ?? [])];
	const banner = globals(source)['ayah-container-image'];
	const overlays = ['surah-name', 'reciter-name', 'ayah-container'].filter(
		(id) => globals(source)['show-' + id]
	);
	const timingOptions = $derived(
		(['entire', 'original', 'relative'] as const).map((value) => ({ value, label: $copy[value]() }))
	);
	const overlayTiming = $state<Record<string, string>>(
		Object.fromEntries(
			overlays.map((id) => {
				const values = globals(source);
				const always = values[id === 'ayah-container' ? 'always-show' : id + '-always-show'];
				const ranges = values[id + '-time-ranges'] as {
					startTime: number;
					endTime: number;
					timing?: string;
				}[];
				const entire =
					always ||
					(ranges?.length === 1 &&
						ranges[0].startTime === 0 &&
						ranges[0].endTime >= source.duration);
				return [id, entire ? 'entire' : (ranges?.[0]?.timing ?? 'original')];
			})
		)
	);
	const steps = ['details', 'content', 'review'] as const;
	let title = $state(untrack(() => initialName || getDefaultPresetName()));
	let step = $state(0);
	let mapping = $state(autoMatch(project.content, source));
	let groups = $state([...source.groups]);
	let included = $state<number[]>(untrack(() => (creating ? [] : items.map((i) => Number(i.id)))));
	let timings = $state<Record<string, string>>(
		Object.fromEntries(items.map((item) => [String(item.id), String(item.timing)]))
	);
	let includeBanner = $state(untrack(() => !creating));
	let rights = $state(false);
	let fallback = $state(false);
	let comparing = $state(false);
	let variant = $state<Variant>();
	let retry = $state(0);
	const initialTime = globalState.getTimelineState.cursorPosition;
	const first = project.content.timeline.getSubtitleTrack().clips[0];
	const coverTimes = untrack(() =>
		mode === 'save' || mode === 'publish' ? presetCoverTimes(project) : []
	);
	let time = $state(
		coverTimes[0] ??
			(first && initialTime < first.startTime ? (first.startTime + first.endTime) / 2 : initialTime)
	);
	let busy = $state(false),
		loading = $state(true),
		error = $state(''),
		missing = $state<string[]>([]);
	let cover = $state('');
	let prepared = $state.raw<{
		data: VideoStyleFileData;
		image?: Blob;
		bundle?: Awaited<ReturnType<typeof packPreset>>;
		current: () => boolean;
	}>();
	const controller = new AbortController();
	let scroll = $state<HTMLDivElement>();
	$effect(() => {
		void step;
		if (scroll) scroll.scrollTop = 0;
	});
	const readingTarget = project.kind === 'speech' ? 'arabic-quran' : 'arabic';
	const reading = project.content.videoStyle
		.getStylesOfTarget(readingTarget)
		.findStyle('riwayah')?.value;
	const locked =
		project.content.timeline.tracks.some((t) => t.locked) ||
		tracks.some((t) => layerFlags(project.content, t.name).locked);
	const currentFormat = $derived(orientation(original));
	const presetFormat = $derived(orientation(dims));
	const selection = $derived.by(() => {
		const data: VideoStyleFileData = JSON.parse(JSON.stringify(source));
		data.groups = [...groups];
		data.customClips = data.customClips.filter((c) => included.includes(Number(c.id)));
		data.imageClips = data.imageClips?.filter((c) => included.includes(Number(c.id)));
		for (const item of [...data.customClips, ...(data.imageClips ?? [])])
			item.timing = timings[String(item.id)];
		for (const id of overlays) {
			const values = globals(data);
			const timing = overlayTiming[id];
			const always = id === 'ayah-container' ? 'always-show' : id + '-always-show';
			const key = id + '-time-ranges';
			const ranges = values[key] as Record<string, unknown>[];
			values[always] = timing === 'entire';
			values[key] = ranges?.map((range) => ({ ...range, timing })) ?? [];
		}
		if (personal(banner) && !includeBanner) {
			delete globals(data)['always-show'];
			data.overlayLayerOrder = data.overlayLayerOrder?.filter((id) => id !== 'ayah-container');
			for (const k of Object.keys(globals(data)))
				if (k.includes('ayah-container')) delete globals(data)[k];
			const global = (
				data.videoStyle.styles as { target: string; curves?: Record<string, unknown> }[]
			).find((s) => s.target === 'global');
			for (const k of Object.keys(global?.curves ?? {}))
				if (k.includes('ayah-container')) delete global!.curves![k];
		}
		const omitted = new Set<string>();
		const filter = !creating && localId !== null ? pruneLocal : prune;
		return { data: filter(data, omitted), omitted: [...omitted] };
	});
	const choices = $derived(selection.data);
	const readingFont = $derived(
		(choices.videoStyle.styles as { target: string; values: Record<string, unknown> }[]).find(
			(row) => row.target === readingTarget
		)?.values['font-family']
	);
	const keepReadingFont = $derived(
		!!readingFont &&
			incompatible(readingFont, reading) &&
			!layerFlags(project.content, 'arabic').locked
	);

	const fonts = $derived([
		...new Set(
			Array.from(JSON.stringify(choices).matchAll(/"font-family":"([^"]+)"/g), (m) => m[1])
		)
	]);
	/** @param {DimensionValue} dim Format. @returns {string} Orientation localisée. */
	function orientation(dim: DimensionValue) {
		return dim.width === dim.height
			? $LL.style.orientationSquare()
			: dim.width > dim.height
				? $LL.style.orientationLandscape()
				: $LL.style.orientationPortrait();
	}
	/** @param {Record<string,unknown>} item Élément coché. @returns {string} Texte ou nom visible. */
	function label(item: Record<string, unknown>) {
		const values = (item.category as { values?: Record<string, unknown> })?.values;
		return String(values?.text || item.name || item.id);
	}
	/** @returns {void} Sélectionne une autre image du montage. */
	function changeCover() {
		if (coverTimes.length === 1) retry++;
		else if (coverTimes.length)
			time = coverTimes[(coverTimes.indexOf(time) + 1) % coverTimes.length];
		else time = Math.round(Math.random() * duration);
	}
	/** @param {AbortSignal} signal Annulation. @returns {Promise<void>} Prépare le rendu et le paquet exact de la sélection courante. */
	async function prepare(signal: AbortSignal) {
		const current = projectTask(project);
		try {
			const { data, bundle, absent } = await prepareSelection(choices, creating, fallback, signal);
			signal.throwIfAborted();
			missing = absent;
			const { project: scene, temporary } = await presetScene(
				project,
				data,
				mapping,
				signal,
				creating,
				variant,
				time,
				$copy.sample()
			);
			if (signal.aborted) return;
			if (!current()) throw Error($LL.style.regeneratePreviewWarning());
			if (mode === 'thumbnail' && localId != null) {
				const previous = globalState.settings!.savedVideoStylePresets;
				const at = presetHoverTime(scene, initialTime) ?? initialTime;
				const thumbnail = await saveThumbnail(await coverImage(scene, at, signal));
				try {
					if (signal.aborted || !current()) return;
					await persistPresets(
						previous,
						previous.map((item) => (item.id === localId ? { ...item, thumbnail } : item))
					);
					toast.success($LL.style.stylePresetSaved());
				} finally {
					await discardThumbnail(thumbnail);
				}
				return;
			}
			ui.preview = scene;
			ui.previewLabel = temporary ? $copy.sample() : publish ? $copy.cover() : title;
			const image =
				creating && mode !== 'export' ? await coverImage(scene, time, signal) : undefined;
			if (signal.aborted) return;
			if (!current()) throw Error($LL.style.regeneratePreviewWarning());
			if (image) cover = URL.createObjectURL(image);
			prepared = { data, image, bundle, current };
		} catch (e) {
			if (!signal.aborted) error = String(e);
		} finally {
			if (!signal.aborted) loading = false;
			if (!signal.aborted && mode === 'thumbnail') {
				if (error) toast.error(error);
				close();
			}
		}
	}

	$effect(() => {
		void choices;
		void retry;
		void fallback;
		void time;
		void variant;
		void JSON.stringify(mapping);
		const c = new AbortController();
		untrack(() => {
			loading = true;
			prepared = undefined;
			error = '';
			rights = false;
			if (cover) URL.revokeObjectURL(cover);
			ui.preview = undefined;
			cover = '';
		});
		const timer = setTimeout(() => void prepare(c.signal), creating ? 100 : 0);
		return () => {
			clearTimeout(timer);
			c.abort();
		};
	});
	$effect(() => {
		ui.previewMode = mode === 'hover' || mode === 'apply' ? mode : undefined;
		ui.previewHint =
			mode === 'hover' &&
			tracks.length > 0 &&
			source.translations.length > 0 &&
			(tracks.length > 1 || source.translations.length > 1)
				? $copy.matchTranslations()
				: undefined;
	});
	let scene = $state.raw<typeof ui.preview>();
	$effect(() => {
		if (comparing) {
			scene = untrack(() => ui.preview);
			ui.preview = undefined;
		} else if (scene) {
			ui.preview = scene;
			scene = undefined;
		}
	});
	onDestroy(() => {
		controller.abort();
		ui.previewMode = undefined;
		ui.previewHint = undefined;
		if (cover) URL.revokeObjectURL(cover);
		ui.preview = undefined;
	});

	/** @returns {Promise<void>} Confirme la sélection après préparation, sans modifier la copie privée lors de la publication. */
	async function confirm() {
		if (!prepared?.current() || busy || loading) {
			retry++;
			return;
		}
		const { data, image, bundle } = prepared;
		busy = true;
		try {
			if (publish) {
				if (rights && image && bundle)
					await publishPreset(bundle.data, bundle.files, image, controller.signal);
				return;
			}
			if (mode === 'save') {
				const path = image ? await saveThumbnail(image) : undefined;
				if (
					!prepared.current() ||
					controller.signal.aborted ||
					!(await savePreset(title, new Set(included), data, path))
				)
					return;
				ui.mine = true;
				ui.localSearchQuery = '';
				ui.selectedOrientation = 'all';
			} else if (mode === 'export') await exportPortable(title, data);
			else {
				if (
					!(await importStylePreset(project, data, {
						presetId: localId,
						signal: controller.signal,
						translationAssignments: mapping
					}))
				)
					return;
				if (community) void presetEvent(community, 'acquire').catch(console.warn);
				toast.success($LL.style.stylePresetApplied());
			}
			close();
		} catch (e) {
			error = String(e);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (desktopShortcuts && keys && (mode === 'save' || mode === 'export') && matchesKey(keys, e)) {
			e.preventDefault();
			e.stopPropagation();
			if (!e.repeat && title.trim() && prepared && !error) void confirm();
		}
	}}
	onpointerup={() => (comparing = false)}
	onpointercancel={() => (comparing = false)}
	onblur={() => (comparing = false)}
/>
{#if mode !== 'hover' && mode !== 'thumbnail'}
	<div class="draft bg-secondary text-primary">
		<header>
			<button aria-label={$LL.common.back()} onclick={close}
				><span class="material-icons-outlined rtl-mirror">arrow_back</span></button
			>
			<strong
				>{publish
					? $LL.style.publishPresetHeading()
					: applying
						? $copy.apply()
						: mode === 'save'
							? $copy.local()
							: $LL.style.exportFile()}</strong
			>
			{#if applying}<button
					class="pill"
					disabled={!prepared}
					onpointerdown={() => (comparing = true)}
					onkeydown={(e) => {
						if (e.key === ' ' || e.key === 'Enter') comparing = true;
					}}
					onkeyup={() => (comparing = false)}
					onblur={() => (comparing = false)}>{$copy.compare()}</button
				>{:else if publish}<small>{step + 1} / 3</small>{/if}
		</header>
		{#if publish}
			<nav>
				{#each steps as key, i}<button
						class:active={step === i}
						disabled={i > step}
						onclick={() => (step = i)}>{$copy[key]()}</button
					>{/each}
			</nav>
		{/if}
		<div class="scroll" bind:this={scroll}>
			{#if applying}
				<section>
					<strong class="name">{title}</strong>
					{#if community}<p>{community.authorName} {community.description}</p>{/if}
					{#if original.width !== dims.width || original.height !== dims.height}
						<p class="warning">
							{$copy.warning({
								preset: presetFormat.toLocaleLowerCase(),
								project: currentFormat.toLocaleLowerCase()
							})}
						</p>
						<p dir="ltr">{original.width} × {original.height} → {dims.width} × {dims.height}</p>
					{/if}
					{#if project.kind === 'speech'}<nav>
							{#each ['text', 'quran', 'citation'] as role}<button
									class:active={variant === role}
									onclick={() => (variant = variant === role ? undefined : (role as Variant))}
									>{$copy[role as Variant]()}</button
								>{/each}
						</nav>{/if}
				</section>
			{:else if step === 0}
				<section>
					<label
						>{$LL.style.presetName()}{#if publish}<input
								maxlength="120"
								bind:value={ui.publishName}
							/>{:else}<input maxlength="120" bind:value={title} />{/if}</label
					>
					{#if publish}
						<label
							>{$LL.editor.authorLabel()}<input
								maxlength="120"
								bind:value={ui.publishAuthorName}
							/></label
						>
						<label
							>{$LL.style.descriptionOptional()}<textarea
								maxlength="600"
								bind:value={ui.publishDescription}
							></textarea></label
						>
						<label>{$LL.style.tagsOptional()}<input bind:value={ui.publishTags} /></label>
					{/if}
				</section>
			{/if}
			{#if creating && mode !== 'export' && step !== 1}
				<section>
					<div class="line">
						<strong>{publish ? $copy.cover() : $copy.private()}</strong><button
							class="link"
							onclick={changeCover}>{$LL.style.regeneratePreview()}</button
						>
					</div>
					{#if cover}<img
							class="cover"
							src={cover}
							alt={$LL.style.communityPresetPreviewAlt()}
						/>{/if}
				</section>
			{/if}
			{#if applying && tracks.length}
				<section>
					<div class="line">
						<strong>{$copy.translations()}</strong><button
							class="link"
							onclick={() => (mapping = autoMatch(project.content, source))}>{$copy.auto()}</button
						>
					</div>
					<div class="line caps"><small>{$copy.project()}</small><small>{$copy.from()}</small></div>
					{#each tracks as track}
						<label class="mapping"
							><span>{track.language || track.name}<small>{track.label}</small></span>
							<i
								style:background={String(
									(
										source.videoStyle.styles as {
											target: string;
											values: Record<string, unknown>;
										}[]
									).find((r) => r.target === mapping[track.name])?.values['text-color'] ?? 'gray'
								)}
							></i>
							<Select
								class="w-full"
								value={mapping[track.name]}
								disabled={!!layerFlags(project.content, track.name).locked}
								options={[
									{ value: '', label: $copy.keep() },
									...source.translations.map((from) => ({
										value: from.name,
										label: from.language + ' ' + from.label
									}))
								]}
								onChange={(value) => (mapping[track.name] = value)}
							/></label
						>
					{/each}
				</section>
			{/if}
			{#if !publish || step !== 0}
				{#if items.length || personal(banner)}
					<section>
						<strong>{$copy.personal()}</strong>
						{#if personal(banner)}
							<label class="row"
								><input
									type="checkbox"
									disabled={step === 2 || !groups.includes('elements')}
									bind:checked={includeBanner}
								/>
								<img src={convertFileSrc(String(banner))} alt="" />{$copy.banner()}
								{#await stat(String(banner)) then file}<small
										>{Math.ceil(file.size / 1024)} KB</small
									>{/await}</label
							>
						{/if}
						{#each items as item}
							{@const id = Number(item.id)}
							{@const range = presetInterval(
								{ ...item, timing: timings[id] },
								source.duration,
								creating ? source.duration : duration
							)}
							<label class="row"
								><input type="checkbox" disabled={step === 2} value={id} bind:group={included} />
								{#if item.filePath}<img src={convertFileSrc(String(item.filePath))} alt="" />{/if}
								<span>{label(item)}</span>
								{#if item.filePath}{#await stat(String(item.filePath)) then file}<small
											>{Math.ceil(file.size / 1024)} KB</small
										>{/await}{/if}
								<small dir="ltr"
									>{(range[0] / 1000).toFixed(1)}–{(range[1] / 1000).toFixed(1)} s</small
								></label
							>
							{#if included.includes(id)}<Select
									class="w-full"
									label={label(item)}
									disabled={step === 2}
									value={timings[id]}
									options={timingOptions}
									onChange={(value) => (timings[id] = value)}
								/>{/if}
						{/each}
					</section>
				{/if}
				<section>
					{#if step === 2}<strong>{ui.publishName} {ui.publishAuthorName}</strong>
						<p>{ui.publishDescription}</p>
						<p>{ui.publishTags}</p>{/if}
					<div class="line">
						<strong>{$copy.content()}</strong>{#if step !== 2}<button
								class="link"
								onclick={() => (groups = groups.length ? [] : [...source.groups])}
								>{groups.length ? $LL.common.deselectAll() : $LL.common.selectAll()}</button
							>{/if}
					</div>
					<div class="row">
						<span class="material-icons-outlined" aria-hidden="true">lock</span><span
							>{$copy.format()}</span
						><small dir="ltr">{dims.width} × {dims.height}</small>
					</div>
					{#each source.groups as group}
						<label class="row"
							><input
								disabled={step === 2}
								type="checkbox"
								value={group}
								bind:group={groups}
							/>{$copy[group]()}</label
						>
					{/each}
					{#if groups.includes('elements')}
						{#each overlays as id}
							{#if id !== 'ayah-container' || includeBanner || !personal(banner)}
								<label
									>{id === 'ayah-container'
										? $copy.banner()
										: id === 'surah-name'
											? $copy.surah()
											: $copy.reciter()}
									<Select
										class="w-full"
										disabled={step === 2}
										value={overlayTiming[id]}
										options={timingOptions}
										onChange={(value) => (overlayTiming[id] = value)}
									/></label
								>
								>
							{/if}
						{/each}
					{/if}
					{#if locked && applying}<p>{$copy.locked()}</p>{/if}
				</section>
				<section>
					<strong>{$copy.fonts()}</strong>
					{#each fonts as font}
						{@const replaced =
							(!creating && missing.includes(font)) || (fallback && font.startsWith('QCImported-'))}
						<p class:warning={replaced || (keepReadingFont && font === readingFont)}>
							{font}{replaced ? ' → Scheherazade New' : ''}
						</p>
					{/each}
					{#if creating && fonts.some((font) => font.startsWith('QCImported-'))}<label class="row"
							><input
								type="checkbox"
								disabled={step === 2}
								bind:checked={fallback}
							/>{$copy.replace()}</label
						>{/if}
					{#if keepReadingFont}<p class="warning">{$copy.reading()}</p>{/if}
					{#if selection.omitted.length}
						<p class="warning">{$copy.cssOmitted()} <bdi>{selection.omitted.join(', ')}</bdi></p>
					{/if}
					{#if prepared?.bundle}
						{#each [...prepared.bundle.files] as [key, bytes]}<p>
								{key.slice(-9)}
								{Math.ceil(bytes.length / 1024)} KB
							</p>{/each}
						<p>
							Σ {Math.ceil(
								([...prepared.bundle.files.values()].reduce((s, b) => s + b.length, 0) +
									(prepared.image?.size ?? 0) +
									new Blob([JSON.stringify(prepared.bundle.data)]).size) /
									1024
							)} KB
						</p>
					{/if}
					{#if publish && step === 2}<label class="row"
							><input type="checkbox" bind:checked={rights} />{$copy.rights()}</label
						>{/if}
					{#if community}<button
							class="link"
							onclick={() =>
								community &&
								presetEvent(community, 'report')
									.then(() => toast.success($copy.reported()))
									.catch(() => toast.error($LL.common.unexpectedError()))}>{$copy.report()}</button
						>{/if}
				</section>
			{/if}
		</div>
		{#if loading}<p class="notice">
				{$LL.common.loading()}
				{#each Object.entries(library.progress) as [id, n]}{id} {n}%{/each}
			</p>
		{:else if error}<div class="notice" role="alert">
				{$copy.failed()} <small>{error}</small><button class="link" onclick={() => retry++}
					>{$LL.common.retry()}</button
				>
			</div>{/if}
		<footer>
			<button class="pill" onclick={() => (publish && step && !busy ? step-- : close())}
				>{publish && step && !busy ? $LL.common.back() : $LL.common.cancel()}</button
			>
			<button
				class="primary"
				title={mode === 'save' || mode === 'export'
					? shortcutTitle(mode === 'save' ? $copy.local() : $LL.common.export(), keys)
					: undefined}
				disabled={busy ||
					(publish
						? !ui.publishName.trim() || !ui.publishAuthorName.trim() || (step === 2 && !rights)
						: !title.trim()) ||
					(!(publish && step < 2) && (!prepared || loading || !!error))}
				onclick={() => (publish && step < 2 ? step++ : confirm())}
			>
				{busy
					? $LL.common.processing()
					: publish
						? step === 2
							? $copy.publish()
							: $LL.common.next()
						: applying
							? $copy.apply()
							: mode === 'save'
								? $copy.local()
								: $LL.common.export()}</button
			>
		</footer>
	</div>
{/if}

<style>
	.draft {
		height: 100%;
		display: flex;
		flex-direction: column;
		min-height: 0;
		font-size: 12px;
		line-height: 1.45;
		overflow-wrap: anywhere;
		--blue: var(--accent-primary, #60aaff);
		--line: color-mix(in srgb, currentColor 11%, transparent);
	}
	header,
	footer,
	.line,
	.row,
	nav {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	header,
	footer {
		padding: 10px 12px;
		flex-shrink: 0;
	}
	header,
	section,
	nav {
		border-bottom: 1px solid var(--line);
	}
	header strong,
	.row span:not(.material-icons-outlined),
	.primary {
		flex: 1;
	}
	strong {
		font-size: 13px;
		font-weight: 650;
	}
	.name {
		font-size: 16px;
	}
	.scroll {
		overflow: auto;
		min-height: 0;
		flex: 1;
	}
	section {
		display: grid;
		gap: 10px;
		padding: 15px;
		grid-template-columns: minmax(0, 1fr);
	}
	.line {
		justify-content: space-between;
	}
	.caps {
		text-transform: uppercase;
		letter-spacing: 1px;
	}
	small,
	p {
		font-size: 11px;
		opacity: 0.82;
	}
	small {
		display: block;
	}
	.row small {
		margin-inline-start: auto;
	}
	.row img {
		width: 38px;
		height: 26px;
		object-fit: contain;
		background: #10151c;
		border-radius: 4px;
	}
	.cover {
		width: 100%;
		max-height: 150px;
		object-fit: contain;
		border-radius: 6px;
		background: #0d1219;
	}
	input:not([type='checkbox']),
	textarea {
		width: 100%;
		padding: 7px;
		background: var(--background-primary, #10161e);
		color: inherit;
		border: 1px solid var(--line);
		border-radius: 6px;
		margin-top: 4px;
		font-size: 12px;
	}

	.row .material-icons-outlined,
	input[type='checkbox'] {
		flex: none;
		width: 15px;
		height: 15px;
		accent-color: var(--blue);
	}
	.mapping {
		display: grid;
		grid-template-columns: 1fr 7px minmax(0, 1.15fr);
		align-items: center;
		gap: 7px;
	}
	i {
		width: 7px;
		height: 7px;
		border-radius: 50%;
	}
	nav button {
		flex: 1;
		padding: 9px 3px;
		border-bottom: 2px solid transparent;
	}
	.link,
	.active {
		color: var(--blue);
	}
	.active {
		border-color: currentColor;
	}
	.pill,
	.primary {
		padding: 8px 10px;
		background: var(--line);
		border-radius: 6px;
		font-weight: 600;
	}
	.primary {
		background: var(--blue);
		color: #091422;
	}
	.notice {
		padding: 8px 14px;
		max-height: 90px;
		overflow: auto;
	}
	.warning,
	[role='alert'] {
		color: #e8ad55;
	}
	footer {
		border-top: 1px solid var(--line);
	}
	button:disabled {
		opacity: 0.5;
	}
	.material-icons-outlined {
		font-size: 16px;
	}
</style>
