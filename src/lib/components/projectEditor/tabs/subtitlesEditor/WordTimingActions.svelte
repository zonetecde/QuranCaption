<script lang="ts">
	import { listen } from '@tauri-apps/api/event';
	import { onMount } from 'svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import {
		SubtitleClip,
		type PredefinedSubtitleClip
	} from '$lib/classes/timeline/clips/Clip.svelte';
	import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import {
		localWordTimingReady,
		supportsLocalWordTiming
	} from '$lib/services/segmentation/local-word-timing';
	import {
		computeWbwTimestampsForClips,
		computeMissingWbwTimestamps,
		getSubtitleClipsWithoutWbwTimestamps,
		isWbwTimestampClip
	} from '$lib/services/segmentation/review';
	import {
		isWbwComputeBusy,
		runWbwCompute
	} from '$lib/services/translations/WbwComputeStore.svelte';
	import { cancelWbwRealign } from '$lib/services/segmentation/auto-realign.svelte';
	import Icon from '$lib/components/shared/Icon.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import LL from '$lib/i18n/i18n-svelte';
	import { localTimingLabels } from '$lib/i18n/localTiming';
	import toast from 'svelte-5-french-toast';

	let {
		clip,
		onApplied,
		compact = false,
		disabled = false
	}: {
		clip?: SubtitleClip | PredefinedSubtitleClip | SpeechClip;
		onApplied?: () => void;
		compact?: boolean;
		disabled?: boolean;
	} = $props();

	const project = $derived(globalState.currentProject);
	const missing = $derived(
		project?.kind === 'recitation' ? getSubtitleClipsWithoutWbwTimestamps(project) : []
	);
	const hasCloud = $derived(
		project?.content.segmentationContext.source === 'api' &&
			!!project.content.segmentationContext.audioId &&
			!!project.content.segmentationContext.mix
	);
	const eligible = $derived(
		!clip || clip instanceof SubtitleClip || (hasCloud && isWbwTimestampClip(clip))
	);
	const supported = $derived(!!project && supportsLocalWordTiming(project));
	let engineReady = $state(false);
	const canFetch = $derived(
		hasCloud || (engineReady && supported && (!clip || clip instanceof SubtitleClip))
	);
	let setup = $state(false);
	let request = $state.raw<AbortController>();
	const busy = $derived(!!request || isWbwComputeBusy(project?.detail.id ?? -1));

	onMount(() => {
		let mounted = true;
		/** @returns {Promise<void>} Disponibilité du moteur pour le panneau ouvert. */
		async function refresh(): Promise<void> {
			const ready = await localWordTimingReady();
			if (mounted) engineReady = ready;
		}
		void refresh();
		const off = listen('qrtt-status', refresh);
		return () => {
			mounted = false;
			request?.abort();
			void off.then(
				(destroy) => destroy(),
				() => {}
			);
		};
	});

	/** @returns {void} Ouvre la configuration commune du moteur local. */
	function showSetup(): void {
		if (!project || setup) return;
		setup = true;
		void ModalManager.localWordTimingSetup(project).finally(() => (setup = false));
	}
	/** @returns {Promise<void>} Récupère les repères exacts ou ouvre la configuration. */
	export async function compute(): Promise<void> {
		if (project?.kind !== 'recitation' || !eligible || disabled || busy) return;
		const doc = project;
		if (!canFetch) {
			showSetup();
			return;
		}
		const target = clip;
		if (!target) {
			await runWbwCompute({
				projectId: doc.detail.id,
				errorTitle: $LL.editor.failedToComputeWbwTimestamps(),
				run: async () => {
					const { enriched, total } = await computeMissingWbwTimestamps(doc);
					return {
						title: $LL.editor.computeTimestamps(),
						body: enriched
							? $LL.editor.wbwTimestampsComputed({ enriched, total })
							: $LL.editor.noWbwTimestampsComputed(),
						level: enriched ? 'success' : 'error'
					};
				}
			});
			return;
		}
		if (!isWbwTimestampClip(target)) return;
		if (
			target instanceof SubtitleClip &&
			target.wbwTimestampsManuallyEdited &&
			!(await ModalManager.confirmModal($localTimingLabels.localTimingReplace()))
		)
			return;
		if (disabled || clip !== target || project !== doc) return;
		if (target instanceof SubtitleClip) cancelWbwRealign([target]);
		const abort = new AbortController();
		request = abort;
		try {
			const { enriched } = await computeWbwTimestampsForClips([target], {
				signal: abort.signal,
				replaceManual: true,
				shouldCommit: () => clip === target && !disabled && project === doc
			});
			if (abort.signal.aborted || clip !== target || project !== doc) return;
			if (enriched) {
				onApplied?.();
				toast.success($LL.editor.wordTimingsReady());
			} else if (target instanceof SubtitleClip && !engineReady && supported) showSetup();
			else toast.error($LL.editor.failedToComputeWbwTimestamps());
		} catch {
			if (!abort.signal.aborted) toast.error($LL.editor.failedToComputeWbwTimestamps());
		} finally {
			request = undefined;
		}
	}
</script>

{#if project?.kind === 'recitation' && eligible}
	<div class="flex items-center gap-1" class:flex-col={!clip} class:items-stretch={!clip}>
		{#if clip || (missing.length && canFetch)}
			<button
				type="button"
				class="btn flex min-h-8 items-center justify-center gap-1.5 px-2 py-1 text-xs"
				onclick={compute}
				disabled={disabled || busy}
			>
				{#if busy}
					<div
						aria-hidden="true"
						class="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
					></div>
				{:else}
					<Icon name={canFetch ? 'WandSparkles' : 'Settings'} size={16} />
				{/if}
				<span
					>{busy
						? $LL.editor.computingWordTimings()
						: canFetch
							? compact && clip
								? $localTimingLabels.localTimingFetch()
								: $LL.editor.computeTimestamps()
							: $localTimingLabels.localTimingTitle()}</span
				>
			</button>
		{/if}
		{#if !clip || engineReady || hasCloud}
			<button
				type="button"
				class={clip
					? 'btn min-h-8 px-2'
					: 'btn flex min-h-10 flex-1 items-center justify-center gap-2 px-2'}
				title={$localTimingLabels.localTimingTitle()}
				aria-label={$localTimingLabels.localTimingTitle()}
				onclick={showSetup}
			>
				<Icon name="Settings" size={16} />
				{#if !clip}{$localTimingLabels.localTimingTitle()}{/if}
			</button>
		{/if}
	</div>
	{#if !compact && !clip && missing.length}
		<p class="text-xs text-thirdly">{$LL.editor.wbwTimestampsMissing({ count: missing.length })}</p>
	{/if}
{/if}
