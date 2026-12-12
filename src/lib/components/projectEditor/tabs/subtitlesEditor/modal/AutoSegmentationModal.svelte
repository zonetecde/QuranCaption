<script lang="ts">
	import { androidBackButton } from '$lib/platform/android/back';
	import { onDestroy, onMount, tick } from 'svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import ResultPanel from './autoSegmentation/ResultPanel.svelte';
	import { setSharedWizard } from './autoSegmentation/sharedWizard';
	import { useAutoSegmentationWizard } from './autoSegmentation/useAutoSegmentationWizard.svelte';
	import WizardFooter from './autoSegmentation/WizardFooter.svelte';
	import WizardHeader from './autoSegmentation/WizardHeader.svelte';
	import WizardSidebar from './autoSegmentation/WizardSidebar.svelte';
	import StepModels from './autoSegmentation/steps/StepModels.svelte';
	import StepImportJson from './autoSegmentation/steps/StepImportJson.svelte';
	import StepReview from './autoSegmentation/steps/StepReview.svelte';
	import StepRuntime from './autoSegmentation/steps/StepRuntime.svelte';
	import StepSettings from './autoSegmentation/steps/StepSettings.svelte';
	import StepExistingSubtitles from './autoSegmentation/steps/StepExistingSubtitles.svelte';
	import StepVersion from './autoSegmentation/steps/StepVersion.svelte';

	let { close }: { close: () => void } = $props();
	const wizard = useAutoSegmentationWizard();
	let activeView = $state<'wizard' | 'import'>('wizard');
	let importResultVisible = $state(false);
	let stepBody: HTMLDivElement | undefined = $state();

	/** Return to the current step before dismissing the assistant. @returns {void} */
	function goBack(): void {
		if (wizard.isRunning) return;
		if (activeView === 'import') returnToWizard();
		else if (wizard.currentStep && !wizard.result) wizard.goBack();
		else close();
	}

	$effect(() => {
		void wizard.currentStepKey;
		if (stepBody) stepBody.scrollTop = 0;
	});
	setSharedWizard(wizard);

	/** Runs the separate JSON import flow and keeps its feedback visible in the import view. */
	async function startImportedJsonFlow(): Promise<void> {
		importResultVisible = true;
		await wizard.startImportedJsonSegmentation();
	}

	/** Returns to the main wizard from the JSON import view. */
	function returnToWizard(): void {
		if (wizard.subtitleApplicationMode === 'append') wizard.setSubtitleApplicationMode('replace');
		activeView = 'wizard';
	}

	/**
	 * Closes the segmentation wizard before opening the Ayah range crop tool.
	 * @returns {Promise<void>} Resolution after the crop modal is closed.
	 */
	async function openVerseRangeCrop(): Promise<void> {
		close();
		await tick();
		await ModalManager.verseRangeCropModal();
	}

	/** Initializes non-blocking local status checks when opening the wizard. */
	function initializeModal(): void {
		void wizard.refreshLocalStatus();
	}

	/** Clears shared wizard state when the modal is destroyed. */
	function disposeModal(): void {
		setSharedWizard(null);
	}

	onMount(initializeModal);
	onDestroy(disposeModal);
</script>

<div
	use:androidBackButton={goBack}
	class="segmentation-wizard flex max-lg:h-full max-lg:w-full max-lg:max-w-full max-lg:rounded-none h-[92vh] xl:h-[80vh] w-[clamp(1200px,96vw,1700px)] max-w-[90vw] xl:max-w-[66vw] flex-col overflow-hidden rounded-2xl border border-color bg-secondary shadow-2xl shadow-black"
>
	<WizardHeader onClose={close} />

	<div class="flex min-h-0 flex-1 max-lg:flex-col">
		{#if activeView === 'wizard'}
			<WizardSidebar />
			<section class="flex min-h-0 min-w-0 flex-1 flex-col">
				<div bind:this={stepBody} class="min-h-0 flex-1 overflow-y-auto p-3 lg:p-6">
					<div class="mx-auto flex lg:h-full min-h-0 max-w-4xl flex-col gap-3 lg:gap-6">
						{#if wizard.currentStepKey === 'version'}
							<StepVersion bind:activeView />
						{:else if wizard.currentStepKey === 'setup'}
							<StepRuntime />
						{:else if wizard.currentStepKey === 'models'}
							<StepModels />
						{:else if wizard.currentStepKey === 'settings'}
							<StepSettings />
						{:else if wizard.currentStepKey === 'existing-subtitles'}
							<StepExistingSubtitles />
						{:else}
							<StepReview />
						{/if}
						<ResultPanel />
					</div>
				</div>
				<WizardFooter onClose={close} onOpenVerseRangeCrop={openVerseRangeCrop} />
			</section>
		{:else}
			<section class="flex min-h-0 min-w-0 flex-1 flex-col">
				<div class="min-h-0 flex-1 overflow-y-auto p-3 lg:p-6">
					<div class="mx-auto max-w-4xl space-y-6">
						{#if wizard.hasExistingSubtitles}
							<StepExistingSubtitles isImport />
						{/if}
						<StepImportJson />
						{#if importResultVisible || wizard.isRunning || wizard.importedJsonParseError}
							<ResultPanel isImportMode />
						{/if}
					</div>
				</div>
				<footer class="shrink-0 border-t border-color bg-primary p-2 lg:px-6 lg:py-4">
					<div class="flex items-center justify-between gap-4">
						<p class="max-lg:hidden text-xs text-thirdly">
							{$LL.editor.importJsonDescription()}
						</p>
						<div class="flex items-center gap-2 max-lg:w-full max-lg:flex-wrap max-lg:justify-end">
							{#if wizard.result?.status === 'completed'}
								<button class="btn px-4 py-2 text-sm" onclick={returnToWizard}
									>{$LL.common.back()}</button
								>
								<button
									type="button"
									class="btn inline-flex items-center gap-1.5 px-4 py-2 text-sm"
									onclick={() => void openVerseRangeCrop()}
								>
									<span class="material-icons text-base leading-none">crop</span>
									{$LL.tools.selectAyahRange()}
								</button>
								<button class="btn-accent px-4 py-2 text-sm" onclick={close}
									>{$LL.common.finish()}</button
								>
							{:else}
								<button class="btn px-4 py-2 text-sm max-lg:hidden" onclick={close}>{$LL.common.close()}</button>
								<button class="btn px-4 py-2 text-sm" onclick={returnToWizard}
									>{$LL.common.back()}</button
								>
								<button
									type="button"
									class="btn-accent inline-flex items-center gap-1.5 px-4 py-2 text-sm disabled:opacity-50"
									onclick={() => void startImportedJsonFlow()}
									disabled={!wizard.hasAudio() ||
										!wizard.importedJsonRaw.trim() ||
										(wizard.showExistingSubtitlesStep && !wizard.subtitleApplicationMode) ||
										wizard.isRunning}
								>
									<span class="material-icons text-base leading-none">note_add</span>
									{$LL.editor.applySegments()}
								</button>
							{/if}
						</div>
					</div>
				</footer>
			</section>
		{/if}
	</div>
</div>
