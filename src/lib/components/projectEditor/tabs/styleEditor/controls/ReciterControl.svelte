<script lang="ts">
	import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
	import SpeakersManager from '$lib/classes/project/Speaker';
	import RecitersManager from '$lib/classes/quran/Reciter';
	import EditableText from '$lib/components/shared/EditableText.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectService } from '$lib/services/project/ProjectService';

	const speech = $derived(globalState.currentProject?.kind === 'speech');
	const reciter = $derived(
		speech
			? SpeakersManager.getSpeakerObject(globalState.currentProject!.detail.speaker)
			: RecitersManager.getReciterObject(globalState.currentProject!.detail.reciter)
	);
</script>

<div class="flex flex-col gap-x-2">
	<EditableText
		text={speech ? $LL.editor.speaker() : 'Enter project reciter'}
		historyLabel={speech ? 'change speaker' : 'change reciter'}
		bind:value={globalState.currentProject!.detail.reciter}
		maxLength={ProjectDetail.RECITER_MAX_LENGTH}
		placeholder={globalState.currentProject!.detail.reciter}
		textClasses="font-semibold"
		action={async () => {
			await ProjectService.saveDetail(globalState.currentProject!.detail);
		}}
		inputType={speech ? 'speakers' : 'reciters'}
	/>

	{#if reciter.number !== -1}
		<p
			class:speakers-font={speech}
			class:reciters-font={!speech}
			class="-me-3 text-center text-3xl"
		>
			{reciter.number}
		</p>
	{:else}
		<p class="mt-2 text-sm text-yellow-500">
			<span class="material-icons text-[18px]! align-middle">block</span>
			{$LL.editor.arabicCalligraphyUnavailable()}
		</p>
	{/if}
</div>
