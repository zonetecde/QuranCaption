<script lang="ts">
	import { timeToPixels } from '$lib/editor/timeline/timelineGeometry';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { Duration } from '$lib/classes/timeline/Duration';
	import { ProjectEditorTabs } from '$lib/classes/enums';
	import type { Style, Category } from '$lib/classes/styles';
	import { AssetClip, CustomTextClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { getCustomStyleClips } from '$lib/services/styles/ProjectStyleContentService';
	import {
		inspector,
		textSelection,
		timelineAssetSelection,
		transitionSelection
	} from '$lib/editor/selection/textSelection.svelte';
	import { selectTimelineClip } from './timelineAssetClipboard.svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { editionLabel } from '$lib/i18n/languageOptions';
	import { styleLabelId } from '../tabs/styleEditor/styleDependencies';
	import LL from '$lib/i18n/i18n-svelte';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import MenuItem from '$lib/components/shared/MenuItem.svelte';
	import { upperBound } from '$lib/core/keyframes';
	import { touchTimeline as copy } from '$lib/i18n/touchTimeline';
	import type { ClipParameter } from '$lib/core/clipParameters';
	import { tick } from 'svelte';
	import { effectGroups } from '$lib/editor/styles/styleEffects';
	import { normalizeTimeMs } from '$lib/core/time';

	let {
		times,
		zoom,
		offset,
		media
	}: {
		times: number[];
		zoom: number;
		offset: number;
		media?: { clip: AssetClip; start: number; name: string };
	} = $props();
	type Entry = {
		layer: string;
		label: string;
		property: string;
		category: string;
		id: string;
		parent?: string;
		clipId?: number;
	};
	let menu: ReturnType<typeof ContextMenu>;
	let entries = $state.raw<Entry[]>([]);
	let instant = $state(0);

	/** Retrouve les courbes à la demande, sans parcourir le projet pendant la lecture.
	 * @param {MouseEvent} event Clic sur le losange.
	 * @param {number} time Temps exact en millisecondes.
	 * @returns {void}
	 */
	function show(event: MouseEvent, time: number): void {
		event.stopPropagation();
		const project = globalState.currentProject!;
		const content = project.content;
		const speech = project.kind === 'speech';
		const found: Entry[] = [];
		instant = time;
		if (media) {
			instant = normalizeTimeMs(time + media.start);
			const labels = {
				x: $copy.position() + ' X',
				y: $copy.position() + ' Y',
				zoomX: $LL.editor.styleName['media-scale']() + ' X',
				zoomY: $LL.editor.styleName['media-scale']() + ' Y',
				anchorX: $copy.anchor() + ' X',
				anchorY: $copy.anchor() + ' Y',
				rotation: $LL.editor.styleName['media-rotation'](),
				balance: $copy.balance(),
				opacity: $LL.editor.nativePreview.opacity(),
				blur: $LL.editor.nativePreview.blur(),
				exposure: $LL.editor.nativePreview.exposure(),
				contrast: $LL.editor.nativePreview.contrast(),
				shadows: $LL.editor.nativePreview.shadows(),
				highlights: $LL.editor.nativePreview.highlights(),
				saturation: $LL.editor.nativePreview.saturation(),
				temperature: $LL.editor.nativePreview.temperature(),
				tint: $LL.editor.nativePreview.tint(),
				hue: $LL.editor.nativePreview.hue(),
				tolerance: $LL.editor.nativePreview.tolerance(),
				softness: $LL.editor.nativePreview.softness(),
				spill: $LL.editor.nativePreview.spill(),
				left: $copy.left(),
				right: $copy.right(),
				top: $copy.top(),
				bottom: $copy.bottom(),
				volumePercent: $LL.editor.volumeLabel()
			};
			for (const [id, keys] of Object.entries(media.clip.curves)) {
				if (keys[upperBound(keys, time) - 1]?.time !== time) continue;
				found.push({
					category: '',
					layer: '',
					label: media.name,
					property: labels[id as ClipParameter],
					id,
					clipId: media.clip.id
				});
			}
			entries = found;
			menu.show(event);
			return;
		}

		/** @param {Category} category Catégorie source.
		 * @param {string} layer Calque à sélectionner.
		 * @param {string} label Nom affiché.
		 * @param {Style[]} styles Propriétés du groupe.
		 * @param {string} [parent] Propriété composite.
		 * @param {number} [clipId] Clip personnalisé.
		 * @returns {void}
		 */
		function collect(
			category: Category,
			layer: string,
			label: string,
			styles: Style[],
			parent?: string,
			clipId?: number
		): void {
			for (const style of styles) {
				if (style.keyframes[upperBound(style.keyframes, time) - 1]?.time === time) {
					const property = getStyleName(styleLabelId(style.id, speech), $LL);
					found.push({
						category: category.id,
						layer,
						label,
						property,
						id: style.id,
						parent,
						clipId
					});
				}
				if (style.valueType === 'composite' && Array.isArray(style.value))
					collect(category, layer, label, style.value as Style[], style.id, clipId);
			}
		}

		for (const { target, categories, overrideKeyframes } of content.videoStyle.styles) {
			const edition = content.projectTranslation.addedTranslationEditions.find(
				(e) => e.name === target
			);
			const name =
				target === 'arabic'
					? speech
						? $LL.editor.normalText()
						: $LL.editor.arabic()
					: edition
						? editionLabel(edition.language, edition.author)
						: target;
			for (const category of categories) {
				const layer =
					target !== 'global'
						? target
						: category.ui?.panel.id === 'on-screen'
							? category.id
							: 'global';
				const label =
					target === 'global' ? getStyleName(styleLabelId(category.id, speech), $LL) : name;
				collect(category, layer, label, category.styles);
			}
			for (const [clip, curves] of Object.entries(overrideKeyframes)) {
				for (const [id, keys] of Object.entries(curves)) {
					if (!keys || keys[upperBound(keys, time) - 1]?.time !== time) continue;
					const category = categories.find((c) => c.styles.some((s) => s.id === id));
					if (!category) continue;
					const clipId = Number(clip);
					const item = content.timeline.tracks
						.find((t) => t.getClipById(clipId))
						?.getClipById(clipId);
					const label =
						item instanceof AssetClip
							? (content.getAssetById(item.assetId)?.fileName ?? name)
							: name;
					found.push({
						category: category.id,
						layer: target === 'global' ? 'overlay' : target,
						label: label + ' #' + clip,
						property: getStyleName(styleLabelId(id, speech), $LL),
						id,
						clipId
					});
				}
			}
		}
		for (const clip of getCustomStyleClips(content)) {
			if (!clip.category) continue;
			const label =
				((clip instanceof CustomTextClip && clip.getText()) || $LL.editor.customText()) +
				' #' +
				clip.id;
			collect(clip.category, 'custom:' + clip.id, label, clip.category.styles, undefined, clip.id);
		}
		entries = found;
		if (found.length) menu.show(event);
	}

	/** @param {Entry} entry Propriété à modifier à l'instant du losange.
	 * @returns {void}
	 */
	function reveal(entry: Entry): void {
		const project = globalState.currentProject!;
		const editor = project.projectEditorState;
		const styles = editor.stylesEditor;
		editor.timeline.movePreviewTo = editor.timeline.cursorPosition = instant;
		editor.currentTab = media ? ProjectEditorTabs.VideoEditor : ProjectEditorTabs.Style;
		editor.videoPreview.showLayers = false;
		inspector.open = true;
		transitionSelection.current = undefined;
		timelineAssetSelection.current = null;
		styles.selectedSubtitles = [];
		styles.selectedVideos = [];
		const selection = textSelection(project);
		selection.compositionId = undefined;
		if (entry.clipId !== undefined) {
			const track = project.content.timeline.tracks.find((t) => t.getClipById(entry.clipId!));
			if (track) selectTimelineClip(track, entry.clipId, false, false, entry.layer);
		}
		if (media) {
			editor.browseMedia = false;
			inspector.keyframe = { id: entry.id };
			const id = ['x', 'y'].includes(entry.id)
				? 'position'
				: entry.id.startsWith('zoom')
					? 'zoom'
					: entry.id;
			void tick().then(() => {
				inspector.keyframe = undefined;
				const row = document.querySelector<HTMLElement>(`.inspector [data-property="${id}"]`);
				const section = row?.closest('details');
				if (section) section.open = true;
				row?.scrollIntoView({ block: 'center' });
				const axis = entry.id === 'y' || entry.id === 'zoomY' ? 1 : 0;
				row
					?.querySelectorAll<HTMLInputElement>('input[type=number]')
					[axis]?.focus({ preventScroll: true });
			});
			return;
		}
		styles.compactStyleTimeline = false;
		styles.compactStyleInspector = true;
		styles.searchQuery = '';
		if (styles.effectCategory === 'word-by-word-highlight') styles.effectCategory = '';
		selection.layer = entry.layer;
		selection.local = entry.clipId !== undefined;
		if (entry.layer.startsWith('custom:')) selection.localText = true;
		// Les effets ont leurs propres contrôles dans la bibliothèque.
		const effect = effectGroups.find((group) => group.keys.some((id) => id === entry.id));
		if (effect) {
			inspector.libraryOpen = true;
			styles.currentPanel = 'effect';
			styles.libraryTab = 'effects';
			styles.effectCategory = effect.category;
			void tick().then(() => {
				inspector.effectKey = effect.keys.find((id) => id === entry.id);
			});
			return;
		}
		inspector.keyframe = { id: entry.id, parent: entry.parent };
		styles.scrollAndHighlight = entry.category;
	}
</script>

{#each times as time (time)}
	<button
		type="button"
		class="keyframe-marker"
		class:clip={!!media}
		data-keyframe-marker
		style:left={`${timeToPixels(time, zoom, offset)}px`}
		aria-label={new Duration(time + (media?.start ?? 0)).getFormattedTime(false, true)}
		aria-haspopup="menu"
		onpointerdown={(e) => e.stopPropagation()}
		onmousedown={(e) => e.stopPropagation()}
		onclick={(e) => show(e, time)}
	></button>
{/each}

<ContextMenu bind:this={menu}>
	<li class="px-3 py-1 text-xs tabular-nums text-secondary">
		{new Duration(instant).getFormattedTime(false, true)}
	</li>
	{#each entries as entry (entry)}
		<MenuItem onclick={() => reveal(entry)}>
			<span class="max-w-40 truncate text-secondary" dir="auto">{entry.label}</span>
			<span class="material-icons-outlined text-sm rtl:rotate-180">chevron_right</span>
			<span>{entry.property}</span>
		</MenuItem>
	{/each}
</ContextMenu>

<style>
	.keyframe-marker {
		position: absolute;
		top: 14px;
		width: 14px;
		height: 14px;
		transform: translate(-50%, -50%);
		cursor: pointer;
		padding: 0;
		display: grid;
		place-items: center;
		z-index: 12;
	}
	.keyframe-marker.clip {
		top: 18px;
		z-index: 36;
		height: 10px;
	}
	.keyframe-marker::before {
		content: '';
		width: 6px;
		height: 6px;
		border: 1px solid color-mix(in srgb, var(--accent-primary) 70%, white);
		background: var(--accent-primary);
		box-shadow: 0 0 4px color-mix(in srgb, var(--accent-primary) 55%, transparent);
		transform: rotate(45deg);
	}
	.keyframe-marker:is(:hover, :focus-visible, :global([aria-expanded='true']))::before {
		transform: rotate(45deg) scale(1.35);
		border-color: white;
	}
</style>
