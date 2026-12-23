<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import { closePublishForm } from '../actions/publishActions';
	import PresetDraft from './PresetDraft.svelte';
</script>

{#if globalState.presetLibrary.publication}
	<PresetDraft
		source={globalState.presetLibrary.publication}
		mode="publish"
		close={closePublishForm}
	/>
{/if}
