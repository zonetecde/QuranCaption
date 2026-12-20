<script lang="ts">
	import { VersionService } from '$lib/services/app/VersionService.svelte';
	import { onMount } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';

	let version = $state('');
	onMount(async () => {
		version = await VersionService.getAppVersion();
	});
</script>

<div class="space-y-4">
	<h3 class="text-lg font-medium text-primary">{$LL.settings.about()}</h3>
	<p>{$LL.settings.aboutDescription()}</p>

	<p>{$LL.settings.versionLabel({ version })}</p>
</div>
