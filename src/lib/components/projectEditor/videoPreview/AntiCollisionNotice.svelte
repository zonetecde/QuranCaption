<script lang="ts">
	import LL from '$lib/i18n/i18n-svelte';
	import { getStyleName } from '$lib/i18n/styleMapper';
	import { get } from 'svelte/store';

	type NoticeCopy = {
		antiCollisionNotice(): string;
		antiCollisionNoticeHelpEnabled(): string;
		disableAntiCollision(): string;
		antiCollisionNoticeHelpAlternative(): string;
		antiCollisionNoticeHelpAnd(): string;
		antiCollisionNoticeHelpTargets(): string;
	};

	let {
		copy,
		onDisable,
		onDismiss
	}: {
		copy: NoticeCopy;
		onDisable: () => void;
		onDismiss: () => void;
	} = $props();
</script>

<div class="@container pointer-events-none absolute inset-x-6 top-6 z-30">
	<div
		class="pointer-events-auto inline-flex max-w-full items-center gap-4 rounded-lg border border-amber-500/45 bg-slate-900/85 px-5 py-3 text-[28px] leading-tight text-white/90 shadow-md backdrop-blur-sm"
	>
		<span class="material-icons-outlined text-4xl text-amber-500" aria-hidden="true">
			warning_amber
		</span>
		<span>{copy.antiCollisionNotice()}</span>
		<span class="group -my-3 flex items-center self-stretch py-3">
			<button
				type="button"
				class="flex h-10 w-10 items-center justify-center rounded-full text-[28px] text-white/70 hover:bg-white/10 hover:text-white focus-visible:bg-white/10 focus-visible:text-white border-2 border-amber-500/70"
				aria-label={get(LL).common.question()}
				aria-controls="anti-collision-help"
				onclick={(event) => event.currentTarget.focus()}
			>
				?
			</button>
			<span
				id="anti-collision-help"
				class="absolute left-0 top-full hidden w-[min(840px,100cqw)] pt-3 group-hover:block group-focus-within:block"
			>
				<span
					dir="auto"
					class="block rounded-lg border border-white/15 bg-slate-900/95 px-6 py-5 text-[26px] leading-relaxed text-white shadow-lg"
				>
					<span class="font-mono font-semibold text-amber-300">{$LL.editor.style()}</span>
					→
					<span class="font-mono font-semibold text-amber-300"
						>{$LL.style.studio.composition()}</span
					>
					→
					<span class="font-mono font-semibold text-amber-300">
						{getStyleName('general', $LL)}
					</span>
					→
					<span class="font-mono font-semibold text-amber-300">
						{getStyleName('anti-collision', $LL)}
					</span>
					{copy.antiCollisionNoticeHelpEnabled()}
					<button
						type="button"
						class="my-5 block rounded-lg bg-amber-400 px-5 py-2 font-semibold text-slate-950 hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-white"
						onclick={onDisable}
					>
						{copy.disableAntiCollision()}
					</button>
					{copy.antiCollisionNoticeHelpAlternative()}
					<span class="font-mono font-semibold text-amber-300">
						{getStyleName('max-height', $LL)}
					</span>
					{copy.antiCollisionNoticeHelpAnd()}
					<span class="font-mono font-semibold text-amber-300">
						{getStyleName('vertical-text-alignment', $LL)}
					</span>
					{copy.antiCollisionNoticeHelpTargets()}
				</span>
			</span>
		</span>
		<button
			type="button"
			class="flex h-10 w-10 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white focus-visible:bg-white/10 focus-visible:text-white"
			onclick={onDismiss}
			aria-label={get(LL).common.dismiss()}
			title={get(LL).common.dismiss()}
		>
			<span class="material-icons-outlined text-3xl" aria-hidden="true">close</span>
		</button>
	</div>
</div>
