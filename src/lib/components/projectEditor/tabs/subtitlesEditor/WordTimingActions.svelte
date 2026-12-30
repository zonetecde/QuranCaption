<script lang="ts">
	import { listen } from '@tauri-apps/api/event';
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
		hasCloudTimingSession,
		getSubtitleClipsWithoutWbwTimestamps,
		isWbwTimestampClip
	} from '$lib/services/segmentation/review';
	import {
		isWbwComputeBusy,
		runWbwCompute
	} from '$lib/services/translations/WbwComputeStore.svelte';

	import Icon from '$lib/components/shared/Icon.svelte';
	import ModalManager from '$lib/components/modals/ModalManager';
	import LL from '$lib/i18n/i18n-svelte';
	import { localTimingLabels } from '$lib/i18n/localTiming';
	import { canRequestWordTimings, requestWordTimings, timingRequests } from './requestWordTimings';

	let {
		clip,
		onApplied,
		compact = false,
		inline = false,
		disabled = false
	}: {
		clip?: SubtitleClip | PredefinedSubtitleClip | SpeechClip;
		onApplied?: () => void;
		compact?: boolean;
		inline?: boolean;
		disabled?: boolean;
	} = $props();

	const project = $derived(globalState.currentProject);
	const missing = $derived(
		project?.kind === 'recitation' ? getSubtitleClipsWithoutWbwTimestamps(project) : []
	);
	const supported = $derived(
		!!project &&
			(clip instanceof SubtitleClip
				? supportsLocalWordTiming(project, clip)
				: missing.some(
						(item) => item instanceof SubtitleClip && supportsLocalWordTiming(project, item)
					))
	);
	const localTargets = $derived(
		inline && supported && project
			? missing.filter(
					(item) => item instanceof SubtitleClip && supportsLocalWordTiming(project!, item)
				)
			: null
	);
	const hasCloud = $derived(
		!!project &&
			(isWbwTimestampClip(clip)
				? hasCloudTimingSession(project, clip)
				: missing.some((item) => hasCloudTimingSession(project, item)))
	);
	const eligible = $derived(!clip || (!!project && canRequestWordTimings(project, clip)));
	let engineReady = $state(false);
	const canFetch = $derived(
		hasCloud || (engineReady && supported && (!clip || clip instanceof SubtitleClip))
	);
	let setup = $state(false);
	const localModel = $derived(globalState.settings?.autoSegmentationSettings.wordTimingModel);
	let mounted = true;
	const busy = $derived(
		(isWbwTimestampClip(clip) && timingRequests.has(clip)) ||
			isWbwComputeBusy(project?.detail.id ?? -1)
	);

	$effect(() => {
		if (inline) return;
		mounted = true;
		const model = localModel;
		engineReady = false;

		/** @returns {Promise<void>} Disponibilité du moteur pour le panneau ouvert. */
		async function refresh(): Promise<void> {
			const ready = await localWordTimingReady(model);
			if (mounted && model === localModel) engineReady = ready;
		}
		void refresh();
		const off = listen(model === 'Tilawa' ? 'tilawa-status' : 'qrtt-status', refresh);
		return () => {
			mounted = false;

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
		if (setup) return;
		const target = clip;
		if (target) {
			if (
				isWbwTimestampClip(target) &&
				(await requestWordTimings(doc, target, () => mounted && clip === target && !disabled))
			)
				onApplied?.();
			return;
		}
		if (localTargets) {
			setup = true;
			try {
				if (!(await localWordTimingReady(localModel))) {
					if (
						globalState.currentProject !== doc ||
						!(await ModalManager.localWordTimingSetup(doc, true))
					)
						return;
				}
			} finally {
				setup = false;
			}
			if (
				globalState.currentProject !== doc ||
				doc.content.timeline.getRecitationTrack().isLocked() ||
				!localTargets?.length
			)
				return;
		} else if (!canFetch) {
			showSetup();
			return;
		}

		await runWbwCompute({
			projectId: doc.detail.id,
			errorTitle: $LL.editor.failedToComputeWbwTimestamps(),
			run: async () => {
				const { enriched, total } = localTargets
					? await computeWbwTimestampsForClips(localTargets, { localOnly: true, localModel })
					: await computeMissingWbwTimestamps(doc, localModel);
				return {
					title: $LL.editor.computeTimestamps(),
					body: enriched
						? $LL.editor.wbwTimestampsComputed({ enriched, total })
						: $LL.editor.noWbwTimestampsComputed(),
					level: enriched ? 'success' : 'error'
				};
			}
		});
	}
</script>

{#if inline}
	{#if localTargets ? localTargets.length : hasCloud && missing.length}
		<button
			type="button"
			class="text-accent-primary hover:underline disabled:opacity-50"
			onclick={compute}
			disabled={disabled || busy || setup}
		>
			{busy ? $LL.editor.computingWordTimings() : $localTimingLabels.computeMissingTimings()}
		</button>
	{:else if missing.length}
		<p class="text-thirdly">{$LL.editor.wbwManualDescription()}</p>
	{/if}
{:else if project?.kind === 'recitation' && eligible}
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
