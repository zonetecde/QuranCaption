<script lang="ts">
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { preferences as t } from '$lib/i18n/preferences';
	import { localModels } from '$lib/services/segmentation/types';
	import Select from '../shared/Select.svelte';
	import LocalEngineStatus from '../LocalEngineStatus.svelte';
	import { openUrl } from '@tauri-apps/plugin-opener';

	const settings = $derived(globalState.settings!.autoSegmentationSettings);
	let qrtt = $state(false),
		tilawa = $state(false);
	const options = $derived(
		localModels.map((model) => ({ ...model, disabled: model.value === 'Tilawa' ? !tilawa : !qrtt }))
	);
</script>

<div class="space-y-4">
	<p class="pref-desc">{$t.localModelsHelp()}</p>
	{#each ['wordTimingModel', 'maddModel'] as const as key (key)}
		{@const label = key === 'wordTimingModel' ? $t.localWords() : 'Madd Stretch'}
		<label class="block space-y-2" data-setting={key}>
			<span>{label}</span>
			<Select
				{label}
				class="w-full"
				{options}
				value={settings[key] ?? 'QuranReciteToText'}
				onChange={(value) => {
					settings[key] = value;
					void Settings.save();
				}}
			/>
		</label>
	{/each}
	<section class="space-y-2 rounded-xl border border-color p-4">
		<strong>QuranReciteToText</strong>
		<LocalEngineStatus bind:ready={qrtt} />
		<div class="flex flex-wrap gap-3 text-xs text-accent">
			{#each ['Iam-Muslim/QuranReciteToText', 'hussein12347/qrtt-rust'] as repo (repo)}
				<button type="button" onclick={() => openUrl('https://github.com/' + repo)}>{repo}</button>
			{/each}
			<button
				type="button"
				onclick={() =>
					openUrl(
						'https://github.com/hussein12347/qrtt-rust/blob/6e1d2186f58a39ba60324d2027f706375e977ecb/LICENSE'
					)}>LICENSE</button
			>
		</div>
	</section>
	<section class="space-y-2 rounded-xl border border-color p-4">
		<strong>Tilawa v6</strong>
		<LocalEngineStatus tilawa bind:ready={tilawa} />
		<div class="flex flex-wrap gap-3 text-xs text-accent">
			<button onclick={() => openUrl('https://github.com/yazinsai/tilawa')}>Tilawa</button>
			<button onclick={() => openUrl('https://tanzil.net')}>Tanzil Project</button>
			<a href="/tilawa-notices.txt" target="_blank" rel="noreferrer">MIT / CC BY 3.0</a>
		</div>
	</section>
</div>
