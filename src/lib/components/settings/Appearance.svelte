<script lang="ts">
	import Select from '$lib/components/shared/Select.svelte';
	import { workspaceMedia } from '$lib/i18n/touchTimeline';
	import { display } from '$lib/runes/display.svelte';
	import { isAndroid } from '$lib/platform/capabilities';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import LanguageSwitcher from '../shared/LanguageSwitcher.svelte';
	import ThemeButton, { type ThemeConfig } from './ThemeButton.svelte';
	const lightThemes: ThemeConfig[] = $derived([
		{
			id: 'polar-ice',
			name: $LL.settings.themeLightIce(),
			mockBg: '#f3f6f9',
			mockTitlebar: '#ffffff',
			mockAccent: '#6366f1',
			mockDots: 'rgba(0,0,0,0.1)',
			mockText: 'rgba(0,0,0,0.1)'
		},
		{
			id: 'minimal-zen',
			name: $LL.settings.themeLightMinimal(),
			mockBg: '#f9f9f9',
			mockAccent: '#111827',
			mockDots: 'rgba(0,0,0,0.1)',
			mockText: 'rgba(0,0,0,0.1)'
		}
	]);

	let modalBackdropCopy = $derived(
		$LL.settings as unknown as {
			dimmedModalBackdrop: () => string;
			dimmedModalBackdropDescription: () => string;
		}
	);
	const sepiaThemes: ThemeConfig[] = $derived([
		{
			id: 'desert-gold',
			name: $LL.settings.themeSepiaGold(),
			mockBg: '#f4ecd8',
			mockTitlebar: '#e4d8b9',
			mockAccent: '#d4a017',
			mockDots: 'rgba(0,0,0,0.2)',
			mockText: 'rgba(0,0,0,0.2)'
		},
		{
			id: 'vintage-paper',
			name: $LL.settings.themeSepiaPaper(),
			mockBg: '#f4ecd8',
			mockTitlebar: '#e4d8b9',
			mockAccent: '#8b4513',
			mockDots: 'rgba(0,0,0,0.2)',
			mockText: 'rgba(0,0,0,0.2)'
		}
	]);

	const darkThemes: ThemeConfig[] = $derived([
		{
			id: 'default',
			name: $LL.settings.themeDarkBlue(),
			mockBg: '#0d1117',
			mockTitlebar: '#161b22',
			mockAccent: '#58a6ff',
			mockDots: 'rgba(255,255,255,0.3)'
		},
		{
			id: 'emerald-forest',
			name: $LL.settings.themeDarkGreen(),
			mockBg: '#060908',
			mockTitlebar: '#0c120e',
			mockAccent: '#10b981'
		},
		{
			id: 'oled-stealth',
			name: $LL.settings.themeDarkNeon(),
			mockBg: '#000000',
			mockAccent: '#00ff41',
			mockDots: 'rgba(255,255,255,0.2)'
		},
		{
			id: 'ethereal-glass',
			name: $LL.settings.themeDarkGlass(),
			mockBg: 'rgba(15, 23, 42, 0.8)',
			mockAccent: '#ec4899',
			mockDots: 'rgba(255,255,255,0.2)',
			specialStyle: 'backdrop-filter: blur(16px);'
		},
		{
			id: 'inverted-minimal-zen',
			name: $LL.settings.themeDarkWhite(),
			mockBg: '#111827',
			mockAccent: '#ffffff',
			mockDots: 'rgba(255,255,255,0.2)',
			mockText: 'rgba(255,255,255,0.1)'
		}
	]);
	const sizeKey = isAndroid ? 'editorPanelScalePercent' : 'desktopScalePercent';
	const sizes = isAndroid
		? [100, 95, 90, 85, 80, 75, 70, 65, 60, 55, 50, 45, 40]
		: [125, 120, 115, 110, 105, 100, 95, 90, 85, 80, 75];
</script>

<div class="space-y-4">
	<h3>{$LL.settings.userInterface()}</h3>
	<div data-setting="language" class="language"><LanguageSwitcher /></div>
	{#if globalState.settings}
		<label
			class="flex items-center justify-between gap-4 text-[13px] font-semibold"
			data-setting="ui-size"
		>
			{$LL.settings.editorPanelScale()}
			<Select
				class="min-w-[145px]"
				value={globalState.settings!.persistentUiState[sizeKey]}
				onChange={(value) => {
					globalState.settings!.persistentUiState[sizeKey] = value;
					void Settings.save();
				}}
				options={sizes.map((size) => ({ value: size - 100, label: size + '%' }))}
			/>
		</label>
	{/if}
	{#if !isAndroid && globalState.settings}
		<label class="flex items-center justify-between gap-4" data-setting="notifications">
			<span
				><b>{$LL.settings.desktopNotifications()}</b><small class="block text-thirdly text-xs mt-1"
					>{$LL.settings.showOsNotifications()} {$LL.settings.taskbarAttention()}</small
				></span
			>
			<input
				type="checkbox"
				role="switch"
				bind:checked={globalState.settings.persistentUiState.desktopNotificationsEnabled}
				onchange={() => Settings.save()}
			/>
		</label>
	{/if}
	<h3>{$LL.settings.theme()}</h3>
	<div class="grid grid-cols-2 sm:grid-cols-3 gap-3" data-setting="themes">
		{#each [...darkThemes, ...lightThemes, ...sepiaThemes] as theme (theme.id)}<ThemeButton
				{theme}
			/>{/each}
	</div>
	<div data-setting="intensity">
		<div class="flex flex-wrap gap-2 items-center justify-between">
			<p class="text-sm text-thirdly">{$LL.settings.selectTheme()}</p>

			{#if globalState.settings}
				<div class="flex items-center gap-3">
					<span class="text-xs text-thirdly uppercase font-mono tracking-wider"
						>{$LL.settings.intensity()}</span
					>
					<div class="flex items-center gap-2 bg-secondary border border-color rounded-lg p-1">
						<span class="material-icons text-white/50 text-sm">contrast</span>
						<input
							type="range"
							min="20"
							max="100"
							class="w-24 h-1.5 accent-accent-primary"
							bind:value={globalState.settings.persistentUiState.themeIntensity}
							onchange={() => Settings.save()}
						/>
						<span class="text-xs w-8 text-end font-mono"
							>{globalState.settings.persistentUiState.themeIntensity}%</span
						>
					</div>
				</div>
			{/if}
		</div>

		{#if globalState.settings}
			<div data-setting="backdrop" class="rounded-xl border border-color bg-primary p-4 mt-3">
				<label class="flex items-center justify-between gap-4">
					<div>
						<p class="text-sm font-medium text-primary">
							{modalBackdropCopy.dimmedModalBackdrop()}
						</p>
						<p class="mt-1 text-xs text-thirdly">
							{modalBackdropCopy.dimmedModalBackdropDescription()}
						</p>
					</div>
					<input
						type="checkbox"
						role="switch"
						class="h-5 w-5 accent-accent-primary"
						bind:checked={globalState.settings.persistentUiState.dimmedModalBackdrop}
						onchange={() => Settings.save()}
					/>
				</label>
			</div>
		{/if}
	</div>
	{#if display.compact}<div data-setting="density">
			{#if globalState.settings}
				<label class="flex items-center justify-between gap-2 p-3 text-sm text-primary">
					{$workspaceMedia.density()}
					<Select
						value={globalState.settings!.persistentUiState.comfortableEditor}
						onChange={(value) => {
							globalState.settings!.persistentUiState.comfortableEditor = value;
							void Settings.save();
						}}
						options={[
							{ value: false, label: $workspaceMedia.compact() },
							{ value: true, label: $workspaceMedia.comfortable() }
						] as const}
					/></label
				>
			{/if}
		</div>{/if}
</div>

<style>
	h3 {
		font-size: 15px;
		font-weight: 650;
	}
	h3:not(:first-child) {
		padding-top: 16px;
	}
	.language {
		padding: 10px 0 15px;
		border-bottom: 1px solid var(--border-color);
	}
	.language :global(.flex) {
		flex-direction: row;
		align-items: center;
		justify-content: space-between;
	}
	.language :global(label) {
		color: var(--text-primary);
		font-weight: 600;
		font-size: 13px;
	}
	.language :global(.panel-select) {
		min-width: 145px;
		background: var(--bg-primary);
	}
</style>
