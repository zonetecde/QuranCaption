<script lang="ts">
	import Icon from '$lib/components/shared/Icon.svelte';
	import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
	import { placeLayer } from '$lib/services/styles/OverlayLayerService';
	import ShortcutService from '$lib/services/shortcuts/ShortcutService';
	import { display } from '$lib/runes/display.svelte';
	import { desktopShortcuts, isAndroid, isMobile } from '$lib/platform/capabilities';
	import { shortcutTitle } from '$lib/i18n/shortcutKey';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import Item from '$lib/components/shared/MenuItem.svelte';
	import NormalizeAudioMenu from './NormalizeAudioMenu.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { touchTimeline as labels } from '$lib/i18n/touchTimeline';
	import { TrackType } from '$lib/classes/enums';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { getProjectSession, projectChanged } from '$lib/editor/session/projectSession';
	import {
		getTimelineCustomClips,
		GlobalTimedOverlayTimelineClip
	} from './track/timelineCustomClip';
	import { deleteTimelineTrack } from '$lib/editor/timeline/timelineEdits';
	import { projectTask } from '$lib/services/providers/projectTask';
	import ModalManager from '$lib/components/modals/ModalManager';
	import {
		addFreeText,
		laneName,
		inheritedLockLabel,
		explainInheritedLock,
		type Lane
	} from './timelineLanes';
	import { createTimelineDrag } from './timelineDrag';
	import toast from 'svelte-5-french-toast';

	let {
		readOnly = false,
		lane,
		resizable,
		lanes,
		selected,
		select,
		onTrackSelect,
		compact,
		provisional
	}: {
		readOnly?: boolean;
		lane: Lane;
		resizable: boolean;
		lanes: Lane[];
		selected: boolean;
		select: (key: string) => void;
		onTrackSelect?: (lane: Lane) => void;
		compact: boolean;
		provisional: boolean;
	} = $props();
	const mobile = $derived(isMobile || display.compact);
	const project = $derived(globalState.currentProject!);
	const timeline = $derived(project.content.timeline);
	const track = $derived(lane.track);
	const flags = $derived(lane.flags);
	const audio = $derived(track.type === TrackType.Audio);
	const video = $derived(track.type === TrackType.Video);
	const group = $derived(
		lanes.filter((other) =>
			lane.edition
				? other.edition
				: !other.edition &&
					other.track.type === track.type &&
					other.track.freeSubtitle === track.freeSubtitle &&
					(track.footnoteEdition ? other.track === track : !other.track.footnoteEdition)
		)
	);
	const index = $derived(group.indexOf(lane));
	const removable = $derived(
		track.freeSubtitle ||
			((audio || video) && group.length > 1) ||
			(track.type === TrackType.CustomClip &&
				!track.footnoteEdition &&
				timeline.tracks.some(
					(other) =>
						other !== track &&
						other.type === TrackType.CustomClip &&
						!other.freeSubtitle &&
						!other.footnoteEdition
				))
	);
	const primary = $derived(
		(audio || video) && timeline.getMediaTrack(audio ? TrackType.Audio : TrackType.Video) === track
	);
	const visibility = $derived(
		audio
			? flags.hidden
				? $labels.unmute()
				: $labels.mute()
			: flags.hidden
				? $labels.show()
				: $labels.hide()
	);
	const icon = $derived(
		audio
			? flags.hidden
				? 'volume_off'
				: 'volume_up'
			: flags.hidden
				? 'visibility_off'
				: 'visibility'
	);
	const inherited = $derived(
		!flags.locked && track.type === TrackType.Subtitle
			? inheritedLockLabel(project, lane.edition?.name ?? 'arabic', $labels)
			: ''
	);
	const lock = $derived(inherited || (flags.locked ? $labels.unlock() : $labels.lock()));

	/** @returns {void} Indique la dépendance ou bascule uniquement le verrou explicite. */
	function toggleLock(): void {
		if (inherited) explainInheritedLock(inherited);
		else change({ locked: !flags.locked });
	}
	const fold = $derived(flags.collapsed ? $labels.expand() : $labels.collapse());
	let menu: ReturnType<typeof ContextMenu> | undefined = $state();
	const drag = createTimelineDrag();

	/** Enregistre uniquement les préférences d’une traduction, sans copier sa source.
	 * @param {Lane['flags']} patch Propriétés de la ligne.
	 * @returns {void} */
	function change(patch: Lane['flags']): void {
		getProjectSession(project).history.track('timeline track', () => {
			if (lane.edition) timeline.translations[lane.edition.name] = { ...flags, ...patch };
			else Object.assign(track, patch);
		});
		projectChanged(project, 'clips');
		globalState.updateVideoPreviewUI();
	}

	/** @param {number} direction Ligne voisine dans le groupe. @returns {void} */
	function move(direction: number): void {
		const next = group[index + direction];
		if (!next || flags.locked || next.flags.locked) return;
		if (video || lane.edition) {
			placeLayer(
				project.content,
				lane.edition?.name ?? 'track:' + track.id,
				next.edition?.name ?? 'track:' + next.track.id,
				direction < 0
			);
		} else
			getProjectSession(project).history.track('reorder timeline', () => {
				const a = timeline.tracks.indexOf(track),
					b = timeline.tracks.indexOf(next.track);
				[timeline.tracks[a], timeline.tracks[b]] = [next.track, track];
			});
		projectChanged(project, 'clips');
		globalState.updateVideoPreviewUI();
		select(lane.key);
	}

	/** @returns {void} Mémorise la source choisie indépendamment de son rang. */
	function choose(): void {
		getProjectSession(project).history.track('select media source', () => {
			if (audio) timeline.analysisTrackId = track.id;
			else timeline.videoTrackId = track.id;
		});
		projectChanged(project, 'clips');
	}

	/** @returns {Promise<void>} Saisit le nom de la piste active. */
	async function rename(): Promise<void> {
		const current = projectTask(project);
		const name = (await ModalManager.inputModal($labels.rename(), laneName(lane)))?.trim();
		if (!current() || name === undefined || name === laneName(lane)) return;
		if (
			name &&
			lanes.some(
				(row) => row.key !== lane.key && laneName(row).toLowerCase() === name.toLowerCase()
			)
		) {
			toast.error($labels.blocked());
			return;
		}
		change({ name });
	}

	/** @returns {Promise<void>} Confirme le retrait d’une ligne alimentée. */
	async function remove(): Promise<void> {
		const current = projectTask(project);
		const overlays =
			track === timeline.getCustomClipTrack()
				? getTimelineCustomClips(track).filter(
						(clip) => clip instanceof GlobalTimedOverlayTimelineClip
					)
				: [];
		if (
			!removable ||
			flags.locked ||
			((track.clips.length || overlays.length) &&
				!(await ModalManager.confirmModal($labels.deleteTrack() + ' · ' + laneName(lane)))) ||
			!current()
		)
			return;
		const removed = deleteTimelineTrack(project, track, () => {
			for (const overlay of overlays) overlay.disableOverlay();
		});
		if (removed) {
			select('');
			globalState.updateVideoPreviewUI();
		} else toast.error($labels.blocked());
	}

	/** @param {PointerEvent} event Appui sur la limite basse. @returns {void} */
	function resize(event: PointerEvent): void {
		const row = (event.currentTarget as HTMLElement).closest<HTMLElement>('[data-lane]')!;
		const start = row.offsetHeight;
		const next = row.nextElementSibling;
		const emptyVideo =
			next instanceof HTMLElement && next.classList.contains('emptyVideo') ? next : null;
		const minimum = isAndroid ? parseFloat(getComputedStyle(row).minHeight) : 32;
		let maximum = Infinity;
		if (isAndroid) {
			// Réserver la hauteur minimale des autres pistes pour éviter un débordement au relâchement.
			const content = row.parentElement!;
			maximum = content.clientHeight;
			for (const sibling of content.querySelectorAll(':scope > [data-lane]')) {
				if (sibling !== row) maximum -= parseFloat(getComputedStyle(sibling).minHeight);
			}
			maximum = Math.max(start, maximum);
		}
		let height = start;
		/** @returns {void} Rétablit la répartition des hauteurs après le geste. */
		function resetSize(): void {
			row.style.removeProperty('--sizing');
			row.style.removeProperty('flex-grow');
			emptyVideo?.style.removeProperty('flex-grow');
		}
		drag(event, {
			keepCursor: true,
			vertical: true,
			start: () => {
				row.style.flexGrow = '0';
				// La vidéo vide doit absorber la place libérée avant l'enregistrement de la hauteur.
				if (emptyVideo) emptyVideo.style.flexGrow = 'var(--grow)';
			},
			cancel: resetSize,
			move: (point) => {
				height = Math.round(
					Math.max(minimum, Math.min(maximum, start + point.clientY - event.clientY))
				);
				row.style.setProperty('--sizing', height + 'px');
			},
			end: () => {
				// Exprimer la hauteur dans la même unité que les autres poids de la zone.
				let pixels = 0;
				let weight = 0;
				for (const sibling of row.parentElement!.querySelectorAll<HTMLElement>(
					':scope > [data-lane]'
				)) {
					if (sibling === row) continue;
					const grow = Number(getComputedStyle(sibling).flexGrow);
					if (!grow) continue;
					pixels += sibling.getBoundingClientRect().height;
					weight += grow;
				}
				const size = pixels ? (row.getBoundingClientRect().height * weight) / pixels : height;
				resetSize();
				change({ height: size, collapsed: false });
			}
		});
	}

	let header: HTMLElement;
	const keys = $derived(globalState.settings?.shortcuts.MONTAGE);
	$effect(() => {
		if (readOnly || !desktopShortcuts || !keys) return;
		const trackFocus = {
			enabled: (event: KeyboardEvent) =>
				selected ||
				(event.target instanceof Node &&
					header.contains(event.target) &&
					!header.closest('[data-selected-lane]:not([data-selected-lane=""])'))
		};
		return ShortcutService.registerShortcuts([
			{ ...trackFocus, key: keys.RENAME_TRACK, onKeyDown: rename },
			{ ...trackFocus, key: keys.REMOVE_TRACK, onKeyDown: remove },
			{ ...trackFocus, key: keys.TRACK_UP, repeat: true, onKeyDown: () => move(-1) },
			{ ...trackFocus, key: keys.TRACK_DOWN, repeat: true, onKeyDown: () => move(1) },
			{ ...trackFocus, key: keys.HIDE_TRACK, onKeyDown: () => change({ hidden: !flags.hidden }) }
		]);
	});

	/** @param {MouseEvent} event Appui court sur le nom ou le bord de la piste.
	 * @returns {void} Sélectionne la piste sans ouvrir son menu. */
	function activate(event: MouseEvent): void {
		select(selected && !onTrackSelect ? '' : lane.key);
		onTrackSelect?.(lane);
		if (selected && event.currentTarget instanceof HTMLElement) event.currentTarget.blur();
	}

	/** @param {MouseEvent} e Menu de la piste. @returns {void} */
	function open(e: MouseEvent): void {
		e.preventDefault();
		e.stopPropagation();
		if (!mobile) select(lane.key);
		menu?.show(e);
	}
</script>

<div
	class="track-left-part"
	data-timeline-menu
	class:selected
	class:mobile
	class:resizable
	class:compact
	class:provisional
	role="group"
	aria-label={laneName(lane)}
	oncontextmenu={open}
	bind:this={header}
>
	<button
		class="title"
		title={laneName(lane)}
		aria-pressed={selected}
		data-timeline-menu={mobile && !readOnly ? '' : undefined}
		aria-haspopup={mobile && !readOnly ? 'menu' : undefined}
		onclick={activate}
		ondblclick={readOnly || mobile ? undefined : rename}
	>
		{#if lane.edition && !compact}
			<img
				width="15"
				alt={lane.edition.language}
				src={translationCatalog.getTranslationMetadata(lane.edition.language).flag}
			/>
		{:else}<span class="track-icon"
				><Icon
					size={15}
					name={lane.edition
						? 'Languages'
						: audio
							? 'AudioLines'
							: video
								? 'Video'
								: track.type === TrackType.Subtitle
									? 'BookOpen'
									: lane.key === 'animations'
										? 'WandSparkles'
										: 'Type'}
				/></span
			>{/if}
		{#if primary}<b>●</b>{/if}
		<div class="min-w-0">
			<strong class="block truncate" dir="auto">{laneName(lane)}</strong>
		</div>
	</button>
	{#if !readOnly}
		{#if !compact || flags.locked || inherited}
			<button
				class="material-icons-outlined"
				class:on={!!flags.locked || !!inherited}
				class:inherited={!!inherited}
				aria-label={lock}
				title={lock}
				onclick={toggleLock}>{flags.locked || inherited ? 'lock' : 'lock_open'}</button
			>
		{/if}
		{#if !compact || flags.hidden}
			<button
				class="material-icons-outlined"
				class:on={flags.hidden}
				title={shortcutTitle(visibility, keys?.HIDE_TRACK.keys)}
				onclick={() => change({ hidden: !flags.hidden })}>{icon}</button
			>
		{/if}
		{#if !mobile}
			<button
				class="material-icons-outlined"
				aria-label={$labels.tracks()}
				title={$labels.tracks()}
				aria-haspopup="menu"
				onclick={open}>more_horiz</button
			>
		{/if}
		{#if resizable}
			<button
				class="size touch-none"
				data-timeline-menu={mobile ? '' : undefined}
				onclick={mobile ? activate : undefined}
				aria-label={fold}
				onpointerdown={resize}
				ondblclick={() => change({ height: 0, collapsed: false })}
			></button>
		{/if}
	{/if}
</div>
{#if !readOnly}<ContextMenu bind:this={menu}>
		<Item shortcut={keys?.HIDE_TRACK.keys} onclick={() => change({ hidden: !flags.hidden })}
			><div class="btn-icon">
				<span class="material-icons-outlined">{icon}</span>{visibility}
			</div></Item
		>
		<Item onclick={toggleLock}><div class="btn-icon">{lock}</div></Item>
		<Item onclick={() => change({ collapsed: !flags.collapsed })}
			><div class="btn-icon">{fold}</div></Item
		>
		<Item shortcut={keys?.RENAME_TRACK.keys} onclick={rename}
			><div class="btn-icon">{$labels.rename()}</div></Item
		>
		{#if audio || video}
			<Item onclick={choose}
				><div class="btn-icon">{primary ? '✓ ' : ''}{$labels.analysis()}</div></Item
			>
		{/if}
		{#if audio}
			<NormalizeAudioMenu {track} />
			<Item
				onclick={() =>
					(globalState.settings!.persistentUiState.showWaveforms =
						!globalState.settings!.persistentUiState.showWaveforms)}
				><div class="btn-icon">
					{globalState.settings!.persistentUiState.showWaveforms
						? '✓ '
						: ''}{$LL.editor.showWaveforms()}
				</div></Item
			>
		{:else if video}
			<Item
				onclick={() =>
					(globalState.uiState.showVideoPreview = !globalState.uiState.showVideoPreview)}
				><div class="btn-icon">
					{globalState.uiState.showVideoPreview ? '✓ ' : ''}{$LL.editor.showVideoPreview()}
				</div></Item
			>
		{:else if track.freeSubtitle && !flags.locked}
			<Item onclick={() => addFreeText(project, track, globalState.getTimelineState.cursorPosition)}
				><div class="btn-icon">+ {$LL.editor.customText()}</div></Item
			>
		{/if}
		{#if !flags.locked}
			{#if index > 0 && !group[index - 1].flags.locked}<Item
					shortcut={keys?.TRACK_UP.keys}
					onclick={() => move(-1)}><div class="btn-icon">{$LL.editor.moveTrackUp()}</div></Item
				>{/if}
			{#if index < group.length - 1 && !group[index + 1].flags.locked}<Item
					shortcut={keys?.TRACK_DOWN.keys}
					onclick={() => move(1)}><div class="btn-icon">{$LL.editor.moveTrackDown()}</div></Item
				>{/if}
			{#if removable}<Item shortcut={keys?.REMOVE_TRACK.keys} onclick={remove}
					><div class="btn-icon">{$labels.deleteTrack()}</div></Item
				>{/if}
		{/if}
	</ContextMenu>{/if}

<style>
	.track-left-part {
		position: sticky;
		left: 0;
		display: flex;
		align-items: center;
		gap: 2px;
		height: 100%;
		width: calc(var(--timeline-header) - var(--export-grip, 0px));
		z-index: 25;
		background: var(--bg-secondary);
		border-right: 1px solid var(--timeline-track-border);

		padding: 0 7px;
		color: var(--text-secondary);
	}
	.track-left-part.resizable {
		height: calc(100% + 1px);
		border-bottom: 1px solid var(--timeline-track-border);
	}
	.selected:not(.mobile) {
		box-shadow: inset 0 0 0 1px #58a6ff;
		background: var(--bg-secondary);
	}
	.provisional {
		pointer-events: none;
	}
	button {
		cursor: pointer;
		min-width: 22px;
		height: 90%;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.title {
		flex: 1;
		min-width: 0;
		justify-content: start;
		gap: 8px;
		text-align: start;
		font-size: 12px;
		color: var(--text-primary);
	}
	.material-icons-outlined {
		font-size: 16px !important;
	}
	@media (hover: hover) {
		button.material-icons-outlined {
			max-height: 22px;
			border-radius: 4px;
		}
	}

	.compact b {
		display: none;
	}
	.compact {
		gap: 0;
		padding: 0;
	}
	.compact button {
		min-width: 15px;
	}
	.compact .title {
		font-size: 10px;
		overflow: hidden;
		flex-direction: column;
		justify-content: center;
		gap: 2px;
	}
	.on {
		color: #eda95a;
	}
	b {
		font-size: 8px;
		color: #58a6ff;
	}
	@media (hover: hover) {
		button:hover {
			color: var(--text-primary);
			background: #58a6ff26;
		}
	}
	.size {
		position: absolute;
		left: 0;
		bottom: -1px;
		height: 7px;
		width: 100%;
		cursor: ns-resize !important;
	}
	:global(.android) .size {
		height: min(18px, 35%);
	}
	:global(.android) .size:active {
		box-shadow: inset 0 -3px #58a6ff;
	}
	.size:hover,
	.size:active {
		background: transparent;
		box-shadow: inset 0 -1px #58a6ff;
	}

	strong {
		font-weight: 500;
		max-width: 100%;
	}
	.track-icon {
		color: var(--lane-color);
	}
	.compact .title div {
		max-width: 100%;
	}
	.compact .title {
		width: 100%;
	}
	.title[aria-haspopup] {
		height: 100%;
	}
	.compact button[aria-haspopup]:not(.title) {
		position: absolute;
		inset: 0;
		width: 100%;
		font-size: 0 !important;
	}
	button.inherited {
		opacity: 0.55;
		cursor: help;
	}
	.compact button.on {
		position: absolute;
		top: 0;
		right: 0;
		height: 18px;
		z-index: 1;
	}
	.compact button.on + button.on {
		left: 0;
		right: auto;
	}
</style>
