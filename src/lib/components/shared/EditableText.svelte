<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import { ProjectHistoryManager } from '$lib/services/project/ProjectHistoryManager';
	import LL from '$lib/i18n/i18n-svelte';
	import { get } from 'svelte/store';
	import ModalManager from '../modals/ModalManager';

	let {
		text = get(LL).editor.inputText(),
		value = $bindable(),
		maxLength = 50,
		placeholder = get(LL).common.enterTextHere(),
		action = () => {},
		parentClasses = '',
		textClasses = '',
		historyLabel = '',
		inputType = 'text',
		disabled = false
	}: {
		text?: string;
		value?: string;
		maxLength?: number;
		placeholder?: string;
		action?: () => void;
		parentClasses?: string;
		textClasses?: string;
		historyLabel?: string;
		inputType?: 'text' | 'reciters' | 'speakers';
		disabled?: boolean;
	} = $props();

	async function textClicked() {
		const project = globalState.currentProject;
		const newName = await ModalManager.inputModal(text, value, maxLength, placeholder, inputType);
		if (newName && newName.trim() !== '') {
			if (historyLabel) {
				if (project !== globalState.currentProject) return;
				ProjectHistoryManager.track(historyLabel, () => (value = newName.trim()));
			} else value = newName.trim();
			action();
		}
	}
</script>

<button
	onclick={textClicked}
	{disabled}
	class={'text-start text-nowrap group/name flex items-center cursor-pointer ' + parentClasses}
>
	<h4 dir="auto" class={'group-hover/name:underline ' + textClasses}>{value}</h4>
	<span
		class="material-icons-outlined text-lg! pt-0.5 ms-2 opacity-0 group-hover/name:opacity-100 transition-opacity duration-100"
		>edit</span
	>
</button>
