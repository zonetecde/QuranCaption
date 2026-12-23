<script lang="ts">
	import Icon from '$lib/components/shared/Icon.svelte';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import LL, { locale, setLocale } from '$lib/i18n/i18n-svelte';
	import { languageOptions } from '$lib/i18n/languageOptions';
	import { globalState } from '$lib/runes/globalState.svelte';

	let { confirm }: { confirm: () => void } = $props();

	/** Enregistre la langue initiale.
	 * @returns {Promise<void>} Fin de la sauvegarde.
	 */
	async function confirmLanguage(): Promise<void> {
		const settings = globalState.settings;
		if (!settings) return;

		settings.persistentUiState.language = $locale;
		settings.persistentUiState.hasSelectedLanguage = true;
		await Settings.save();
		confirm();
	}
</script>

<main class="welcome fixed inset-0 overflow-y-auto bg-primary text-primary">
	<div class="mx-auto flex min-h-full max-w-md flex-col px-6 py-6">
		<header class="my-auto flex flex-col items-center gap-5 py-5 text-center">
			<img src="/favicon.png" alt="" class="size-20 rounded-[22%] shadow-lg" />
			<h1 class="text-balance text-3xl font-bold leading-tight tracking-tight">
				{$LL.home.welcomeBack()}
			</h1>
		</header>

		<div role="group" aria-labelledby="first-launch-language-title" class="grid gap-3 py-5">
			<h2 id="first-launch-language-title" class="text-sm font-semibold text-secondary">
				{$LL.common.language()}
			</h2>
			{#each languageOptions as option (option.value)}
				<button
					type="button"
					class="choice flex min-h-16 items-center gap-4 rounded-xl border border-color bg-secondary px-4 py-3 text-base font-semibold transition-colors"
					aria-pressed={$locale === option.value}
					onclick={() => setLocale(option.value)}
				>
					<span class="text-2xl leading-none" aria-hidden="true">{option.flag}</span>
					<bdi lang={option.value}>{option.label}</bdi>
					<span
						class="mark ms-auto grid size-5 shrink-0 place-items-center rounded-full border border-color"
						aria-hidden="true"
					>
						{#if $locale === option.value}<Icon name="Check" size={14} />{/if}
					</span>
				</button>
			{/each}
		</div>

		<button
			class="btn-accent mt-auto flex min-h-13 w-full items-center justify-center gap-2 rounded-xl text-base font-semibold"
			onclick={() => void confirmLanguage()}
		>
			{$LL.home.continue()}
			<span class="rtl-mirror"><Icon name="ChevronRight" size={18} /></span>
		</button>
	</div>
</main>

<style>
	.welcome {
		padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom)
			env(safe-area-inset-left);
		background-image: radial-gradient(
			ellipse 85% 50% at 50% 0%,
			color-mix(in srgb, var(--accent-primary) 20%, transparent),
			transparent
		);
	}
	.choice[aria-pressed='true'] {
		border-color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 14%, var(--bg-secondary));
	}
	.choice[aria-pressed='true'] .mark {
		background: var(--accent-primary);
		border-color: transparent;
		color: var(--bg-primary);
	}
</style>
