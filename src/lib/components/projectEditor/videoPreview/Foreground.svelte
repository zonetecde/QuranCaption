<script lang="ts">
	import { inputHistory } from '../inputHistory';
	import { globalState } from '$lib/runes/main.svelte';
	import { AssetClip, TrackType, Duration } from '$lib/classes';
	import {
		timelineAssetSelection,
		selectTimelineClip
	} from '../timeline/timelineAssetClipboard.svelte';
	import { touchTimeline as labelsText } from '$lib/i18n/touchTimeline';
	import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
	import LL from '$lib/i18n/i18n-svelte';

	const project = $derived(globalState.currentProject!.content);
	const candidates = $derived(
		project.timeline.tracks
			.filter((t) => t.type === TrackType.Video)
			.flatMap((track) =>
				track.clips
					.filter((c): c is AssetClip => c instanceof AssetClip)
					.map((clip) => ({ track, clip }))
			)
	);
	const selected = $derived(
		candidates.find((c) => c.clip.id === timelineAssetSelection.current?.clipId) ??
			candidates.find(
				(c) =>
					c.clip.startTime <= globalState.getTimelineState.cursorPosition &&
					c.clip.endTime > globalState.getTimelineState.cursorPosition
			) ??
			candidates[0]
	);
	const front = $derived(
		selected?.clip.composition ?? {
			enabled: false,
			color: '#00ff00',
			values: [0.28, 0.12, 0.6, 1, 1, 0, 0]
		}
	);
	const copy = $derived(
		($LL.editor as unknown as { nativePreview: Record<string, () => string> }).nativePreview
	);
	const labels = $derived([
		copy.tolerance(),
		copy.softness(),
		copy.spill(),
		copy.opacity(),
		copy.scale(),
		'X',
		'Y'
	]);

	/** Initialise le réglage sur la seule occurrence visée pendant la transaction du contrôle.
	 * @returns {void} Demande le rafraîchissement du lecteur.
	 */
	function update(): void {
		if (!selected || selected.track.locked) return;
		selected.clip.composition ??= { ...front, values: [...front.values] };
		globalState.updateVideoPreviewUI();
	}
</script>

{#if candidates.length}
	<button
		type="button"
		class="preview-control-btn"
		class:text-accent={front.enabled}
		title={$labelsText.composition()}
		aria-label={$labelsText.composition()}
		popovertarget="foreground-settings"
		><span class="material-icons-outlined text-sm">layers</span></button
	>
	<div
		id="foreground-settings"
		popover="auto"
		class="rounded-xl bg-primary p-4 text-primary shadow-xl border border-color"
	>
		<label
			>{$labelsText.composition()}<select
				value={selected.clip.id}
				onchange={(e) => {
					const entry = candidates.find((c) => c.clip.id === Number(e.currentTarget.value));
					if (entry) selectTimelineClip(entry.track, entry.clip.id);
				}}
			>
				{#each candidates as { clip, track } (clip.id)}<option value={clip.id}
						>{track.name ||
							'V' +
								(project.timeline.tracks
									.filter((t) => t.type === TrackType.Video)
									.reverse()
									.indexOf(track) +
									1)} · {project.getAssetById(clip.assetId).fileName} · {new Duration(
							clip.startTime
						).getFormattedTime(false, true)}</option
					>{/each}
			</select></label
		>
		<fieldset disabled={selected.track.locked}>
			<label
				>{copy.key()}<input
					type="checkbox"
					checked={front.enabled}
					onchange={() =>
						ProjectHistoryManager.track('chroma key', () => {
							update();
							selected.clip.composition!.enabled = !front.enabled;
						})}
				/></label
			>
			{#if front.enabled}
				<input
					type="color"
					aria-label={copy.key()}
					value={front.color}
					use:inputHistory={'chroma color'}
					oninput={(e) => {
						update();
						selected.clip.composition!.color = e.currentTarget.value;
					}}
				/>
			{/if}
			{#each labels as name, i (i)}
				{#if front.enabled || i >= 3}
					<label
						>{name}<input
							type="range"
							min={i >= 5 ? -1 : i === 4 ? 0.05 : 0}
							max={i === 4 ? 3 : 1}
							step="0.01"
							value={front.values[i]}
							use:inputHistory={'foreground'}
							oninput={(e) => {
								update();
								selected.clip.composition!.values[i] = e.currentTarget.valueAsNumber;
							}}
						/>{front.values[i].toFixed(2)}</label
					>
				{/if}
			{/each}
		</fieldset>
	</div>
{/if}

<style>
	[popover] {
		margin: auto;
		width: min(23rem, 92vw);
		max-height: 85vh;
		overflow: auto;
		background: var(--background-primary, #171c24);
		color: var(--text-primary, #eee);
	}
	label {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		justify-content: space-between;
		font-size: 0.85rem;
		padding-block: 0.4rem;
	}
	select,
	input {
		min-width: 0;
		max-width: 60%;
		color: inherit;
		background: inherit;
	}
</style>
