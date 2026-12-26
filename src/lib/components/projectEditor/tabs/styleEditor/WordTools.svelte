<script lang="ts">
	import { touchTimeline } from '$lib/i18n/touchTimeline';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { wordEditor, wordGesture } from '$lib/editor/styles/wordStyles.svelte';
	import { wordLabels as copy } from './wordLabels';
	import { onDestroy } from 'svelte';
	const project = globalState.currentProject!;
	const editor = wordEditor(project);
	let { listKey = 'wordList' }: { listKey?: 'compactWordList' | 'wordList' } = $props();
	const styles = project.projectEditorState.stylesEditor;
	const tools = ['select', 'brush', 'eraser'] as const;
	const views = ['video', 'list'] as const;
	let gesture: { pointer: number; keys: Set<string>; add: boolean } | undefined;
	editor.active = true;
	onDestroy(() => {
		editor.active = false;
		editor.multiple = false;
		editor.selected = [];
	});

	/** @param {PointerEvent} e Événement écran. @returns {string|undefined} Mot réellement survolé, même en capture tactile. */
	function hit(e: PointerEvent): string | undefined {
		return document
			.elementFromPoint(e.clientX, e.clientY)
			?.closest<HTMLElement>('[data-word]:not(:disabled)')?.dataset.word;
	}
	/** @param {PointerEvent} e Début du tracé. @returns {void} */
	function start(e: PointerEvent): void {
		if (!e.isPrimary || e.button !== 0) return;
		const key = hit(e);
		if (!key) return;
		e.preventDefault();
		gesture = {
			pointer: e.pointerId,
			keys: new Set([key]),
			add: (editor.multiple && editor.tool === 'select') || e.ctrlKey || e.metaKey || e.shiftKey
		};
	}
	/** @param {PointerEvent} e Trajet. @returns {void} */
	function move(e: PointerEvent): void {
		if (gesture?.pointer !== e.pointerId) return;
		const points = e.getCoalescedEvents?.();
		for (const point of points?.length ? points : [e]) {
			const key = hit(point);
			if (key) gesture.keys.add(key);
		}
	}
	/** @param {PointerEvent} e Fin du tracé. @returns {void} */
	function finish(e: PointerEvent): void {
		if (gesture?.pointer !== e.pointerId) return;
		move(e);
		wordGesture(project, [...gesture.keys], gesture.add);
		gesture = undefined;
	}
</script>

<svelte:window
	onpointerdowncapture={start}
	onpointermove={move}
	onpointerup={finish}
	onpointercancel={() => (gesture = undefined)}
	onblur={() => (gesture = undefined)}
/>
<nav
	class="flex shrink-0 justify-center gap-3 text-primary"
	class:bottom={!styles[listKey] && editor.toolsBottom}
	data-word-tools
>
	<div use:choiceKeys>
		{#each tools as tool, i}
			<button
				type="button"
				aria-label={$copy[tool]()}
				title={$copy[tool]()}
				aria-pressed={editor.tool === tool}
				onclick={() => {
					editor.tool = tool;
					if (tool !== 'select') {
						editor.selected = [];
						editor.multiple = false;
					}
				}}
			>
				<span class="material-icons-outlined">{['touch_app', 'brush', 'auto_fix_normal'][i]}</span
				><span>{$copy[tool]()}</span></button
			>
		{/each}
	</div>
	{#if editor.tool === 'select'}<div>
			<button
				type="button"
				class="multiple"
				title={$touchTimeline.multipleSelection()}
				aria-label={$touchTimeline.multipleSelection()}
				aria-pressed={editor.multiple}
				onclick={() => (editor.multiple = !editor.multiple)}
				><span class="material-icons-outlined" aria-hidden="true">checklist</span
				>{#if editor.selected.length}<bdi>{editor.selected.length}</bdi>{/if}</button
			>
		</div>{/if}
	<div use:choiceKeys>
		{#each views as view, i}
			<button
				type="button"
				aria-label={$copy[view]()}
				title={$copy[view]()}
				aria-pressed={styles[listKey] === !!i}
				onclick={() => (styles[listKey] = !!i)}
			>
				<span class="material-icons-outlined">{i ? 'view_list' : 'ondemand_video'}</span><span
					>{$copy[view]()}</span
				></button
			>
		{/each}
		{#if !styles[listKey]}
			{@const move = editor.toolsBottom ? $copy.moveUp() : $copy.moveDown()}
			<button
				type="button"
				class="move"
				title={move}
				aria-label={move}
				onclick={() => (editor.toolsBottom = !editor.toolsBottom)}
			>
				<span class="material-icons-outlined"
					>{editor.toolsBottom ? 'keyboard_arrow_up' : 'keyboard_arrow_down'}</span
				>
			</button>
		{/if}
	</div>
</nav>

<style>
	nav {
		container-type: inline-size;
		padding-block: 10px;
		pointer-events: none;
	}
	.bottom {
		margin-top: auto;
	}
	.move {
		padding-inline: 3px;
		color: var(--text-secondary);
	}
	div {
		display: flex;
		gap: 2px;
		pointer-events: auto;
		padding: 3px;
		border-radius: 12px;
		background: color-mix(in srgb, var(--bg-secondary) 90%, transparent);
		backdrop-filter: blur(12px);
		border: 1px solid var(--border-color);
		box-shadow: 0 3px 12px rgb(0 0 0 / 18%);
	}
	button {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 5px 8px;
		border-radius: 8px;
		white-space: nowrap;
		font-size: 12px;
	}
	button span:first-child {
		font-size: 18px;
	}
	button:hover {
		background: var(--bg-primary);
	}
	button[aria-pressed='true'] {
		background: var(--bg-accent);
		color: var(--accent-primary);
	}
	@media (any-pointer: coarse) {
		button {
			min-height: 44px;
			min-width: 36px;
			justify-content: center;
		}
	}
	@container (width < 390px) {
		button {
			padding-inline: 3px;
			min-width: 30px;
		}
		div {
			padding-inline: 1px;
		}
	}
	@container (width < 660px) {
		button span + span {
			display: none;
		}
	}
</style>
