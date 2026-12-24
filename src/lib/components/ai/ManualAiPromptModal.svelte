<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { background, type ToolTask } from '../modals/background.svelte';
	import type { Project } from '$lib/classes/project/Project';
	import AiWaiting from './AiWaiting.svelte';
	import type { ManualAiSession } from '$lib/services/ai/ManualAiSession.svelte';
	import TranslationsEditorModalShell from '$lib/components/projectEditor/tabs/translationsEditor/modal/shared/TranslationsEditorModalShell.svelte';
	import ManualAiWorkflow from './ManualAiWorkflow.svelte';

	let {
		session,
		title,
		project,
		run,
		close
	}: {
		session: ManualAiSession;
		title: string;
		project: Project;
		run: (task: ToolTask, fallback: (message: string) => void) => Promise<void>;
		close: () => void;
	} = $props();
	const task = background();
	const startedAt = Date.now();
	let error = $state('');

	/** @returns {Promise<void>} Conserve la session jusqu’à l’application ou l’annulation du traitement. */
	async function start(): Promise<void> {
		if (!task.start({ project, title, session })) {
			await tick();
			return close();
		}
		try {
			await run(task, (message) => {
				error = message;
				session.selectMethod('manual');
			});
		} catch (cause) {
			if (!task.stopped) task.error = cause instanceof Error ? cause.message : String(cause);
		} finally {
			session.cancel();
			close();
			await task.finish();
		}
	}
	onMount(() => void start());
</script>

<TranslationsEditorModalShell
	{title}
	{close}
	icon={session.method === 'manual' ? 'content_paste' : 'auto_awesome'}
	shellClass="w-[720px] max-w-[94vw] max-h-[88vh]"
	bodyClass="min-h-0 overflow-y-auto"
>
	{#if error}<p role="alert" class="px-5 pt-5 text-sm text-red-400">{error}</p>{/if}
	{#if session.method === 'personal'}
		<div class="p-5"><AiWaiting {startedAt} /></div>
	{:else}
		<ManualAiWorkflow {session} />
	{/if}
</TranslationsEditorModalShell>
