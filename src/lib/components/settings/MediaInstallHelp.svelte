<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import { copyExportText } from '../export/monitor';

	let { manager }: { manager?: string | null } = $props();
	const commands: Record<string, string> = {
		winget: 'winget install --id Gyan.FFmpeg --exact',
		brew: 'brew install ffmpeg',
		'apt-get': 'sudo apt-get install ffmpeg',
		pacman: 'sudo pacman -S ffmpeg',
		dnf: 'sudo dnf install ffmpeg-free',
		zypper: 'sudo zypper install ffmpeg',
		apk: 'sudo apk add ffmpeg'
	};
	const command = $derived(manager && Object.hasOwn(commands, manager) ? commands[manager] : '');
	const copy = $derived(
		(
			$LL.settings.mediaDependencies as typeof $LL.settings.mediaDependencies & {
				manual: Record<'title' | 'windows' | 'macos' | 'linux' | 'other', () => string> & {
					after: (args: { button: string }) => string;
				};
			}
		).manual
	);
</script>

<div class="mt-3 space-y-2 rounded-lg border border-color bg-primary p-3 text-sm text-primary">
	<strong>{copy.title()}</strong>
	{#if command}
		<p>
			{manager === 'winget' ? copy.windows() : manager === 'brew' ? copy.macos() : copy.linux()}
		</p>
		<div class="flex flex-wrap items-center gap-2 rounded-md bg-secondary p-2">
			<code dir="ltr" class="min-w-0 flex-1 select-text break-words text-xs">{command}</code>
			<button
				type="button"
				class="text-accent-primary underline underline-offset-2"
				onclick={() => copyExportText(command)}>{$LL.common.copy()}</button
			>
		</div>
	{:else}
		<p>{copy.other()}</p>
	{/if}
	<p>
		{copy.after({
			button: manager === 'winget' ? $LL.settings.mediaDependencies.recheck() : $LL.common.retry()
		})}
	</p>
</div>
