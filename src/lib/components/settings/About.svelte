<script lang="ts">
	import { VersionService } from '$lib/services/app/VersionService.svelte';
	import { onMount } from 'svelte';
	import ProjectOrganizer from '$lib/services/project/ProjectOrganizer';
	import LL from '$lib/i18n/i18n-svelte';

	let version = $state('');
	let isOrganizingProjects = $state(false);
	onMount(async () => {
		version = await VersionService.getAppVersion();
	});
</script>

<div class="space-y-4">
	<h3 class="text-lg font-medium text-primary">{$LL.settings.about()}</h3>
	<p>{$LL.settings.aboutDescription()}</p>

	<p>{$LL.settings.versionLabel({ version })}</p>

	<div class="mt-2 flex flex-wrap gap-3">
		<button
			class="flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-60"
			style="background: var(--bg-accent); color: var(--text-secondary);"
			disabled={isOrganizingProjects}
			onclick={async () => {
				if (isOrganizingProjects) return;
				isOrganizingProjects = true;
				try {
					await ProjectOrganizer.organizeExistingProjectsIntoSubCategories();
				} finally {
					isOrganizingProjects = false;
				}
			}}
		>
			<span class="material-icons text-base">auto_awesome</span>
			{isOrganizingProjects
				? $LL.settings.organizingProjects()
				: $LL.settings.organizeProjectFolders()}
		</button>
	</div>
</div>
