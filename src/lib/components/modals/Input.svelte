<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import { androidBackButton } from '$lib/platform/android/back';
	import LL from '$lib/i18n/i18n-svelte';
	import { onMount, untrack } from 'svelte';
	import { fade } from 'svelte/transition';
	import AutocompleteInput from '../shared/AutocompleteInput.svelte';
	import SpeakersManager from '$lib/classes/project/Speaker';
	import RecitersManager from '$lib/classes/quran/Reciter';
	import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';

	let input: HTMLInputElement | HTMLTextAreaElement | undefined = $state(undefined);

	onMount(() => {
		if (input) {
			input.focus();
			input.select();
		}
	});

	let {
		text,
		defaultText = '',
		maxlength = 100,
		placeholder = undefined,
		inputType = 'text',
		resolve
	}: {
		text: string;
		defaultText?: string;
		maxlength?: number;
		placeholder?: string;
		inputType?: 'text' | 'reciters' | 'speakers' | 'multiline' | string[];
		resolve: (result: string) => void;
	} = $props();

	let inputValue: string = $state(untrack(() => defaultText));

	function handleConfirm() {
		resolve(inputValue.trim());
	}

	function handleCancel() {
		resolve(defaultText);
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && inputType !== 'multiline' && !Array.isArray(inputType)) {
			handleConfirm();
		} else if (event.key === 'Escape') {
			handleCancel();
		}
	}
</script>

<div
	use:androidBackButton={handleCancel}
	class="bg-secondary border border-color rounded-2xl w-[500px] max-w-[90vw] p-6 shadow-2xl shadow-black/50 flex flex-col relative backdrop-blur-sm"
	transition:fade
>
	<!-- Header with icon -->
	<div class="flex items-center gap-3 mb-6">
		<div class="flex items-center justify-center w-10 h-10 bg-accent rounded-full">
			<span class="material-icons text-lg text-accent">edit</span>
		</div>
		<h2 class="text-lg font-semibold text-primary">{text}</h2>
	</div>

	<!-- Content -->
	<div class="mb-6">
		<!-- Input field with enhanced styling -->
		<div class="relative">
			{#if Array.isArray(inputType)}
				<select
					aria-label={text}
					bind:value={inputValue}
					class="w-full bg-primary text-primary rounded-lg border border-color p-3"
					onkeydown={handleKeydown}
				>
					<option disabled value="">{placeholder}</option>
					{#each inputType as option}<option value={option}>{option}</option>{/each}
				</select>
			{:else if inputType === 'text'}
				<input
					bind:this={input}
					bind:value={inputValue}
					type="text"
					{maxlength}
					class="w-full"
					placeholder={placeholder || $LL.common.enterTextHere()}
					onkeydown={handleKeydown}
					autocomplete="off"
				/>
				<!-- Character counter in input -->
				<div class="absolute end-3 top-1/2 transform -translate-y-1/2">
					<span class="text-xs text-thirdly font-mono bg-secondary px-2 py-1 rounded-md">
						{inputValue.length}/{maxlength}
					</span>
				</div>
			{:else if inputType === 'multiline'}
				<textarea
					bind:this={input}
					bind:value={inputValue}
					aria-label={text}
					dir="auto"
					rows="4"
					class="w-full bg-primary text-primary rounded-lg border border-color p-3 text-base leading-relaxed"
					placeholder={placeholder || $LL.common.enterTextHere()}
					onkeydown={handleKeydown}
				></textarea>
			{:else if inputType === 'reciters' || inputType === 'speakers'}
				<AutocompleteInput
					bind:value={inputValue}
					suggestions={inputType === 'speakers'
						? SpeakersManager.getSpeakersWithCustomOnes(globalState.userProjectsDetails).map(
								(r) => r.label
							)
						: RecitersManager.reciters.map((r) => r.latin)}
					placeholder={inputType === 'speakers'
						? $LL.home.searchSpeakers()
						: $LL.home.searchReciters()}
					maxlength={ProjectDetail.RECITER_MAX_LENGTH}
					icon="person"
					labelIcon="record_voice_over"
					label={inputType === 'speakers' ? $LL.editor.speaker() : $LL.home.reciter()}
					onEnterPress={handleConfirm}
					focusOnMount={true}
				/>
			{/if}
		</div>

		{#if inputType !== 'multiline' && !Array.isArray(inputType)}
			<div class="mt-3 flex items-center gap-2 text-xs text-thirdly">
				<span class="material-icons text-sm">info</span>
				<span>{$LL.common.pressEnterToConfirm()}</span>
			</div>{/if}
	</div>

	<!-- Action buttons -->
	<div class="flex justify-end gap-3">
		<button
			class="btn px-6 py-2.5 text-sm font-medium transition-all duration-200 hover:scale-105"
			onclick={handleCancel}
		>
			{$LL.common.cancel()}
		</button>
		<button
			class="btn-accent px-6 py-2.5 text-sm font-medium transition-all duration-200 hover:scale-105
			       shadow-lg hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed
			       disabled:hover:scale-100"
			onclick={handleConfirm}
			disabled={!inputValue.trim()}
		>
			{$LL.common.confirm()}
		</button>
	</div>
</div>
