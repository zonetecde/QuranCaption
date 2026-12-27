<script lang="ts">
	import { summaryText } from '../ai/AiWaiting.svelte';
	import { taskMessages } from '$lib/i18n/tasks';

	import toast from 'svelte-5-french-toast';
	import ModalManager from './ModalManager';
	import { tasks, type ToolTask } from './background.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { saveForLeave } from '$lib/editor/session/saveBeforeLeave';
	import { openProject } from '$lib/editor/session/openProject';
	import { isAndroid } from '$lib/platform/capabilities';
	import { ProjectEditorTabs } from '$lib/classes/enums';

	let width = $state(0),
		height = $state(0),
		viewport = $state(0),
		screenHeight = $state(0);
	let x = $state(12);
	// Au premier affichage, laisser aussi les onglets de l'éditeur accessibles sur Android.
	let bottom = $state(isAndroid ? 72 : 16);
	let drag: { id: number; x: number; y: number; scale: number } | undefined;
	let moved = false;
	const left = $derived(Math.max(4, Math.min(x, viewport - width - 4)));
	const offset = $derived(Math.max(4, Math.min(bottom, screenHeight - height - 4)));
	const icons = {
		running: 'auto_awesome',
		manual: 'content_paste',
		review: 'fact_check',
		queued: 'schedule',
		done: 'check_circle',
		partial: 'warning_amber',
		failed: 'error_outline',
		cancelled: 'block'
	};
	const copy = $derived($LL.editor);
	const t = $derived(taskMessages(copy));
	const visible = $derived(tasks.items.filter((task) => task.minimized));
	let confirming = $state(false);

	/** @param {ToolTask} task Traitement ciblé. @returns {Promise<void>} Annule uniquement le lancement confirmé. */
	async function confirmStop(task: ToolTask): Promise<void> {
		if (confirming || task.stopped) return;
		const signal = task.signal;
		const { title, project } = task.options;
		confirming = true;
		try {
			const question = t.taskCancelConfirm() + '\n' + title + ' · ' + project.detail.name;
			if ((await ModalManager.confirmModal(question, true)) && signal === task.signal) task.stop();
		} finally {
			confirming = false;
		}
	}

	/** @param {PointerEvent} event Début du déplacement tactile ou souris. @returns {void} */
	function start(event: PointerEvent) {
		if (!event.isPrimary || event.button !== 0) return;
		moved = false;
		const button = event.currentTarget as HTMLElement;
		// Les coordonnées du pointeur sont indépendantes du zoom de l'interface.
		const scale = button.getBoundingClientRect().width / button.offsetWidth || 1;
		drag = {
			id: event.pointerId,
			x: event.clientX / scale - left,
			y: event.clientY / scale + offset,
			scale
		};
		button.setPointerCapture(event.pointerId);
	}

	/** @param {PointerEvent} event Position du pointeur capturé. @returns {void} */
	function move(event: PointerEvent) {
		if (!drag || drag.id !== event.pointerId) return;
		const nextX = event.clientX / drag.scale - drag.x;
		const nextBottom = drag.y - event.clientY / drag.scale;
		if (!moved && Math.hypot(nextX - left, nextBottom - offset) < 5) return;
		moved = true;
		x = nextX;
		bottom = nextBottom;
	}

	/** @param {ToolTask} task Fenêtre à retrouver. @returns {Promise<void>} Sauvegarde avant toute navigation explicite. */
	async function open(task: ToolTask) {
		if (!task.minimized) return;
		if (task.error) toast.error(task.error);
		if (task.stopped) {
			task.remove();
			return;
		}
		const { project, editions, reveal } = task.options;
		for (const other of tasks.items) if (other !== task && !other.minimized) other.hide();
		const active = globalState.currentProject;
		if (active !== project) {
			if (active && !(await saveForLeave(active))?.()) return;
			if (!(await openProject(project.detail.id))) return;
		}
		const current = globalState.currentProject;
		if (!current || current.detail.id !== project.detail.id) return;
		const action = task.options.session?.action;
		current.projectEditorState.currentTab =
			task.options.tab ??
			(action === 'meaning_export' || action === 'suggest_meaning_export_ranges'
				? ProjectEditorTabs.Export
				: action === 'translation_bold'
					? ProjectEditorTabs.Style
					: editions
						? ProjectEditorTabs.Translations
						: ProjectEditorTabs.SubtitlesEditor);
		if (!task.active) reveal?.(current);
		if (task.closed || current !== project) task.remove();
		else task.show();
	}
</script>

{#if tasks.items.length}
	<div
		class="safe-area"
		hidden={confirming}
		bind:clientWidth={viewport}
		bind:clientHeight={screenHeight}
	>
		<div
			class="tray"
			bind:clientWidth={width}
			bind:clientHeight={height}
			style:left={left + 'px'}
			style:bottom={offset + 'px'}
		>
			{#each visible as task (task)}
				{@const partial = task.partial || task.options.session?.partial}
				{@const state = task.stopped
					? 'cancelled'
					: task.active
						? task.queued
							? 'queued'
							: task.reviewing
								? partial
									? 'partial'
									: 'review'
								: task.options.session?.method === 'manual'
									? 'manual'
									: 'running'
						: partial
							? 'partial'
							: task.error
								? 'failed'
								: 'done'}
				{@const progress = state === 'running' ? task.options.progress?.() : undefined}
				{@const position = task.options.session?.activity.position}
				{@const summary =
					state === 'running' && position
						? copy.manualAi.queuePosition({ position: String(position) })
						: state === 'running'
							? summaryText(task.options.session?.activity.summary)
							: undefined}
				{@const labels = {
					running: t.taskRunning(),
					manual: t.taskWaitingReply(),
					queued: t.taskQueued(),
					review: t.taskReview(),
					done: t.taskDone(),
					partial: t.taskPartial(),
					cancelled: t.taskCancelled(),
					failed: t.taskFailed()
				}}
				<div class="pill" data-state={state} bind:this={task.pill}>
					<button
						class="body"
						title={task.error || task.options.title + ' · ' + task.options.project.detail.name}
						onpointerdown={start}
						onpointermove={move}
						onlostpointercapture={() => (drag = undefined)}
						onclick={(e) => {
							if (!moved || !e.detail) void open(task);
							moved = false;
						}}
					>
						<span class="material-icons" aria-hidden="true">{icons[state]}</span>
						<span class="text">
							<strong>{task.options.title}</strong>
							<span class="line"
								><bdi>{summary || task.options.project.detail.name}</bdi>
								<span aria-live="polite"
									>{labels[state]}{progress != null ? ' ' + Math.round(progress) + '%' : ''}</span
								></span
							>
						</span>
					</button>
					<button
						class="action"
						class:loading={state === 'running'}
						disabled={task.active && task.stopped}
						aria-label={task.active ? copy.manualAi.stop() : $LL.common.close()}
						onclick={() => (task.active ? confirmStop(task) : task.remove())}
					>
						<span class="material-icons" aria-hidden="true">{task.active ? 'stop' : 'close'}</span>
					</button>
				</div>
			{/each}
		</div>
	</div>
{/if}

<style>
	.safe-area {
		position: fixed;
		z-index: 2147483000;
		pointer-events: none;
		inset: calc(env(safe-area-inset-top, 0px) / var(--ui-scale, 1))
			calc(env(safe-area-inset-right, 0px) / var(--ui-scale, 1))
			calc(env(safe-area-inset-bottom, 0px) / var(--ui-scale, 1))
			calc(env(safe-area-inset-left, 0px) / var(--ui-scale, 1));
	}
	.tray {
		position: absolute;
		pointer-events: auto;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 7px;
		max-height: min(45%, 350px);
		overflow: auto;
		scrollbar-width: thin;
		width: min(330px, calc(100% - 24px));
		filter: drop-shadow(0 5px 12px #0004);
	}
	.pill {
		--tone: var(--accent-primary);
		display: flex;
		align-items: center;
		color: var(--text-primary);
		background: var(--bg-secondary);
		border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border-color));
		border-radius: 24px;
		padding: 4px 6px;
	}
	[data-state='done'] {
		--tone: #30b67a;
	}
	[data-state='failed'] {
		--tone: #ed6060;
	}
	[data-state='review'],
	[data-state='partial'] {
		--tone: #da9d27;
	}
	[data-state='cancelled'] {
		--tone: var(--text-secondary);
	}
	button {
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		min-height: 42px;
	}
	.body {
		flex: 1;
		min-width: 0;
		gap: 9px;
		touch-action: none;
		cursor: grab;
		user-select: none;
		text-align: start;
		padding-inline: 6px;
	}
	.body:active {
		cursor: grabbing;
	}
	.body > .material-icons,
	.line span {
		color: var(--tone);
	}
	.action {
		width: 40px;
		border-radius: 50%;
		color: var(--text-secondary);
	}
	.loading {
		position: relative;
		color: var(--tone);
	}
	.loading::after {
		content: '';
		position: absolute;
		width: 27px;
		height: 27px;
		border: 2px solid color-mix(in srgb, currentColor 25%, transparent);
		border-top-color: currentColor;
		border-inline-end-color: currentColor;
		border-radius: 50%;
	}
	.action:hover {
		background: var(--bg-primary);
	}
	.text {
		flex: 1;
		min-width: 0;
	}
	strong,
	bdi {
		display: block;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	strong {
		font-size: 13px;
		text-overflow: ellipsis;
	}
	.line span {
		flex: none;
	}
	.line {
		display: flex;
		justify-content: space-between;
		gap: 6px;
		color: var(--text-secondary);
		font-size: 11px;
		white-space: nowrap;
	}
	@media (max-width: 600px) {
		.tray {
			width: min(280px, calc(100% - 24px));
		}
	}
	@media (prefers-reduced-motion: no-preference) {
		.pill {
			animation: enter 0.24s ease-out;
		}
		.loading::after {
			animation: rotate 0.9s linear infinite;
		}
	}
	@keyframes rotate {
		to {
			transform: rotate(360deg);
		}
	}
	@keyframes enter {
		from {
			opacity: 0;
		}
	}
</style>
