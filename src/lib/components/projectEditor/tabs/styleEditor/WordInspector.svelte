<script lang="ts">
	import Settings from '$lib/classes/settings/Settings.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
	import MenuItem from '$lib/components/shared/MenuItem.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { paintWords, readWord, wordEditor } from '$lib/editor/styles/wordStyles.svelte';
	import type { TranslationInlineStyleFlags as Flags } from '$lib/classes/translations/Translation.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { createTimelineDrag } from '../../timeline/timelineDrag';
	import { wordLabels as copy } from './wordLabels';
	import WordAppearance from './WordAppearance.svelte';
	import StudioHeading from '../StudioHeading.svelte';

	let { layer }: { layer: string } = $props();
	const drag = createTimelineDrag();
	let moving = $state<number>();
	let destination = $state<number>();
	const settings = $derived(globalState.settings!);
	let menu = $state<ReturnType<typeof ContextMenu>>();
	let menuPreset: Settings['wordPresets'][number];
	const project = $derived(globalState.currentProject!);
	const editor = $derived(wordEditor(project));
	const selection = $derived(editor.tool === 'select' ? editor.selected : []);
	const flags = $derived((selection.length && readWord(project, selection[0])) || editor.brush);

	/** @returns {Promise<void>} Enregistre les réglages affichés dans les préréglages globaux. */
	async function savePreset(): Promise<void> {
		const snapshot = $state.snapshot(flags);
		const name = (await ModalManager.inputModal($LL.style.presetName(), '', 56))?.trim();
		if (!name) return;
		settings.wordPresets.push({ name, flags: snapshot });
		await Settings.save();
	}

	/** @param {PointerEvent} event Appui sur un préréglage. @param {number} from Position initiale.
	 * @returns {void} Enregistre le nouvel ordre uniquement au relâchement. */
	function movePreset(event: PointerEvent, from: number): void {
		drag(event, {
			keepCursor: true,
			bothAxes: true,
			start: () => (moving = from),
			move: (e) => {
				const target = document
					.elementFromPoint(e.clientX, e.clientY)
					?.closest<HTMLElement>('[data-word-preset]');
				destination = target ? Number(target.dataset.wordPreset) : undefined;
			},
			cancel: () => (moving = destination = undefined),
			end: () => {
				const to = destination;
				moving = destination = undefined;
				if (to === undefined || from === to) return;
				const presets = settings.wordPresets;
				presets.splice(to, 0, ...presets.splice(from, 1));
				void Settings.save();
			}
		});
	}

	/** @param {Partial<Flags>} patch Propriétés du pinceau ou des mots sélectionnés. @returns {void} */
	function edit(patch: Partial<Flags>): void {
		if (selection.length) paintWords(project, selection, patch);
		else
			editor.brush = {
				...flags,
				...patch,
				appearance: { ...flags.appearance, ...patch.appearance }
			};
	}
</script>

<section class="pb-4 text-primary" data-word-inspector>
	<StudioHeading
		{layer}
		preview={false}
		title={editor.tool === 'eraser'
			? $copy.eraser()
			: selection.length
				? $copy.title() + ' (' + selection.length + ')'
				: $copy.brush()}
	>
		{#if selection.length}
			<button
				type="button"
				class="material-icons-outlined"
				title={$copy.pick()}
				onclick={() => {
					editor.brush = flags;
					editor.tool = 'brush';
					editor.selected = [];
				}}>colorize</button
			>
			<button
				type="button"
				class="material-icons-outlined"
				title={$copy.clear()}
				onclick={() => (editor.selected = [])}>close</button
			>
		{/if}
	</StudioHeading>
	{#if editor.tool !== 'eraser'}
		{#if !selection.length}
			<div class="flex rounded-lg bg-primary p-1 gap-1" data-brush-mode>
				{#each ['replace', 'toggle'] as const as mode (mode)}
					<button
						type="button"
						class="flex-1 rounded-md py-1.5 text-xs"
						class:bg-accent={editor.brushMode === mode}
						class:text-accent-primary={editor.brushMode === mode}
						aria-pressed={editor.brushMode === mode}
						onclick={() => (editor.brushMode = mode)}
						>{mode === 'toggle' ? $copy.toggle() : $copy.replace()}</button
					>
				{/each}
			</div>
			<p class="text-secondary text-xs mt-2">
				{editor.brushMode === 'toggle' ? $copy.toggleHelp() : $copy.replaceHelp()}
			</p>
		{/if}
		<WordAppearance
			brush={!selection.length}
			{flags}
			look={flags.appearance}
			{edit}
			change={(appearance) => edit({ appearance })}
		/>
		<div class="flex flex-wrap gap-1.5 mt-3 text-xs" data-word-presets>
			{#each settings.wordPresets as preset, i (preset)}
				<button
					type="button"
					class="btn max-w-full relative px-2 py-1.5 select-none touch-none"
					data-word-preset={i}
					class:opacity-50={moving === i}
					class:before-drop={destination === i && moving !== undefined && moving > i}
					class:after-drop={destination === i && moving !== undefined && moving < i}
					onpointerdown={(event) => movePreset(event, i)}
					title={preset.name}
					onclick={() => {
						if (selection.length) paintWords(project, selection, preset.flags, 'replace');
						else {
							editor.brush = $state.snapshot(preset.flags);
							editor.tool = 'brush';
						}
					}}
					oncontextmenu={(event) => {
						menuPreset = preset;
						menu?.show(event);
					}}><span class="block truncate">{preset.name}</span></button
				>
			{/each}
		</div>
		<ContextMenu bind:this={menu}>
			<MenuItem
				onclick={async () => {
					settings.wordPresets = settings.wordPresets.filter((preset) => preset !== menuPreset);
					await Settings.save();
				}}>{$LL.common.delete()}</MenuItem
			>
		</ContextMenu>
		<div class="grid grid-cols-2 gap-2 mt-3 text-xs" data-word-actions>
			<button
				type="button"
				class="btn flex items-center justify-center gap-1 px-2 py-2"
				onclick={savePreset}
			>
				<span class="material-icons-outlined text-base" aria-hidden="true">add</span>
				{$LL.style.savePreset()}
			</button>
			<button
				type="button"
				class="btn px-2 py-2"
				onclick={() => {
					if (selection.length) paintWords(project, selection, {}, 'replace');
					else editor.brush = { bold: false, italic: false, underline: false };
				}}>{$copy.reset()}</button
			>
		</div>
	{/if}
</section>

<style>
	[data-word-preset]::after {
		content: '';
		position: absolute;
		inset: 0 -4px;
	}
	.before-drop::after {
		border-inline-start: 2px solid var(--accent-primary);
	}
	.after-drop::after {
		border-inline-end: 2px solid var(--accent-primary);
	}
</style>
