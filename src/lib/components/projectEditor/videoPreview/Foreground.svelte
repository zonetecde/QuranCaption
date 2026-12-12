<script lang="ts">
	import { globalState } from '$lib/runes/main.svelte';
	import { AssetType } from '$lib/classes';
	import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';
	import LL from '$lib/i18n/i18n-svelte';

	const project = $derived(globalState.currentProject!.content);
	const candidates = $derived(
		project.assets.filter((a) => a.type === AssetType.Video || a.type === AssetType.Image)
	);
	const front = $derived(project.foreground);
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

	/** Remplace l'élément du premier plan sans recopier son fichier.
	 * @param {string} id Identifiant dans la médiathèque ou chaîne vide.
	 * @returns {void}
	 */
	function select(id: string): void {
		ProjectHistoryManager.track('foreground', () => {
			project.foreground = id
				? {
						...(front ?? {
							enabled: true,
							color: '#00ff00',
							values: [0.28, 0.12, 0.6, 1, 1, 0, 0]
						}),
						assetId: Number(id)
					}
				: undefined;
		});
	}
</script>

{#if candidates.length}
	<button
		type="button"
		class="preview-control-btn"
		class:text-accent={front}
		title={copy.front()}
		aria-label={copy.front()}
		popovertarget="foreground-settings"
		><span class="material-icons-outlined text-sm">layers</span></button
	>
	<div
		id="foreground-settings"
		popover="auto"
		class="rounded-xl bg-primary p-4 text-primary shadow-xl border border-color"
	>
		<label
			>{copy.front()}<select
				value={front?.assetId ?? ''}
				onchange={(e) => select(e.currentTarget.value)}
			>
				<option value="">—</option>
				{#each candidates as asset}<option value={asset.id}>{asset.fileName}</option>{/each}
			</select></label
		>
		{#if front}
			<label
				>{copy.key()}<input
					type="checkbox"
					checked={front.enabled}
					onchange={() =>
						ProjectHistoryManager.track('chroma key', () => {
							front.enabled = !front.enabled;
						})}
				/></label
			>
			{#if front.enabled}
				<input
					type="color"
					aria-label={copy.key()}
					value={front.color}
					oninput={(e) => {
						const v = e.currentTarget.value;
						ProjectHistoryManager.track('chroma color', () => {
							front.color = v;
						});
					}}
				/>
			{/if}
			{#each labels as name, i}
				{#if front.enabled || i >= 3}
					<label
						>{name}<input
							type="range"
							min={i >= 5 ? -1 : i === 4 ? 0.05 : 0}
							max={i === 4 ? 3 : 1}
							step="0.01"
							value={front.values[i]}
							onpointerdown={() => ProjectHistoryManager.begin('foreground')}
							onpointerup={() => ProjectHistoryManager.commit()}
							onpointercancel={() => ProjectHistoryManager.commit()}
							oninput={(e) => {
								const v = e.currentTarget.valueAsNumber;
								ProjectHistoryManager.track('foreground', () => {
									front.values[i] = v;
								});
							}}
						/>{front.values[i].toFixed(2)}</label
					>
				{/if}
			{/each}
		{/if}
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
