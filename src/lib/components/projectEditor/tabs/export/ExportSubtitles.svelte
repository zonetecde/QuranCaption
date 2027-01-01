<script lang="ts">
	import { display } from '$lib/runes/display.svelte';
	import { AnalyticsService } from '$lib/services/app/AnalyticsService';
	import Select from '$lib/components/shared/Select.svelte';
	import { choiceKeys } from '$lib/components/shared/choiceKeys';
	import Exporter from '$lib/services/export/Exporter';
	import Settings from '$lib/classes/settings/Settings.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { onMount } from 'svelte';

	import ExportFolderPicker from './ExportFolderPicker.svelte';
	import LL from '$lib/i18n/i18n-svelte';

	const speech = globalState.currentProject!.kind === 'speech';

	const subtitleExportTargets = $derived([
		'arabic',
		...globalState.getProjectTranslation.addedTranslationEditions.map((e) => e.name)
	]);

	onMount(() => {
		const settings = globalState.settings!.subtitleExportSettings;

		for (const target of subtitleExportTargets) {
			if (!(target in settings.exportVerseNumbers)) {
				settings.exportVerseNumbers[target] = target === 'arabic';
			}
			if (!(target in settings.includedTarget)) {
				settings.includedTarget[target] = true;
			}
		}
		void Settings.save();
	});

	import { generateSubtitles } from '$lib/services/export/subtitleContent';
	import SubtitleFileContentGenerator from '$lib/classes/export/SubtitleFileContentGenerator';
	import QPC, { mushafNames } from '$lib/services/styles/FontProvider';
	import { SpeechClip, isTimedSubtitle } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import { SubtitleClip, PredefinedSubtitleClip } from '$lib/classes/timeline/clips/Clip.svelte';
	import { formatTranscriptReferencesForExport } from '$lib/services/speech/TranscriptReferenceService';
	import toast from 'svelte-5-french-toast';
	const opts = $derived(globalState.settings!.subtitleExportSettings);
	const project = $derived(globalState.currentProject!);
	const hasVerse = $derived(
		!speech || globalState.getSpeechClips.some((c) => c.parts.some((p) => p.type === 'quran'))
	);
	const qpc = $derived(hasVerse && opts.includedTarget.arabic && opts.arabicTextFormat !== 'Plain');
	const d = $derived($LL.export.desk);
	let retry = $state(0);
	let busy = $state(false);
	let error = $state('');
	const timestamp = $derived(
		opts.subtitleFormat === 'SRT'
			? SubtitleFileContentGenerator.formatSRTTime
			: SubtitleFileContentGenerator.formatVTTTime
	);
	const pageSize = 50;
	let page = $state(0);
	const timedClips = $derived(
		project.content.timeline
			.getSubtitleTrack()
			.clips.filter((c) => isTimedSubtitle(c) || c instanceof PredefinedSubtitleClip)
	);
	const lastPage = $derived(Math.max(0, Math.ceil(timedClips.length / pageSize) - 1));
	const offset = $derived(Math.min(page, lastPage) * pageSize);
	let preview = $state<
		{ startTimeMs: number; endTimeMs: number; runs: { text: string; font: string }[] }[]
	>([]);
	$effect(() => {
		void retry;
		// Seul le séparateur des millisecondes change avec le format.
		const settings = $state.snapshot({
			includedTarget: opts.includedTarget,
			exportVerseNumbers: opts.exportVerseNumbers,
			exportArabicAyahParentheses: opts.exportArabicAyahParentheses,
			arabicTextFormat: opts.arabicTextFormat,
			subtitleFormat: 'SRT' as const,
			customFileName: ''
		});
		const version = settings.arabicTextFormat === 'V1' ? '1' : '2';
		const usePages = qpc;
		const source = project;
		const start = offset;
		const clips = timedClips.slice(start, start + pageSize);
		let active = true;
		busy = true;
		error = '';
		const timer = setTimeout(async () => {
			try {
				const result = await generateSubtitles(source, settings, { start, size: pageSize });
				if (!active) return;
				const fonts = new Set<string>();
				const cues = await Promise.all(
					result.subtitles.map(async (cue, i) => {
						const clip = clips[i];
						const runs: { text: string; font: string }[] = [];
						let text = cue.text;
						if (hasVerse && settings.includedTarget.arabic && clip instanceof SpeechClip) {
							for (const part of clip.parts) {
								if (part.type !== 'quran') continue;
								const str = await formatTranscriptReferencesForExport(
									[part],
									settings.arabicTextFormat,
									!!settings.exportVerseNumbers.arabic,
									!!settings.exportArabicAyahParentheses
								);
								const at = text.indexOf(str);
								if (at < 0) continue;
								const font = usePages
									? QPC.getFontNameForVerse(part.reference.surah, part.reference.verse, version)
									: 'Hafs';
								if (usePages) fonts.add(font);
								runs.push({ text: text.slice(0, at), font: '' }, { text: str, font });
								text = text.slice(at + str.length);
							}
						} else if (
							settings.includedTarget.arabic &&
							(clip instanceof SubtitleClip || clip instanceof PredefinedSubtitleClip)
						) {
							const start = result.settings.includedTargets.indexOf('arabic');
							const lines = text.split('\n');
							const arabic = lines[start];
							if (arabic) {
								let font = 'Hafs';
								if (usePages && clip instanceof SubtitleClip) {
									font = QPC.getFontNameForVerse(clip.surah, clip.verse, version);
									fonts.add(font);
								} else if (clip instanceof PredefinedSubtitleClip) {
									// Les formules prédéfinies ont leur propre police, indépendante de la page.
									if (
										usePages &&
										(arabic === QPC.getBasmalaGlyph(version) ||
											arabic === QPC.getIstiadhahGlyph(version))
									)
										font = 'QPC' + version + 'BSML';
									else if (usePages && arabic === QPC.getSadaqaGlyph()) font = 'QPC2BSML';
									else if (clip.predefinedSubtitleType === 'Basmala' && arabic !== clip.text)
										font = 'Basmalah';
									else if (clip.predefinedSubtitleType === "Isti'adha" && arabic !== clip.text)
										font = 'Elgharib-istieadha';
								}
								if (start > 0)
									runs.push({ text: lines.slice(0, start).join('\n') + '\n', font: '' });
								runs.push({ text: arabic, font });
								text = lines.length > start + 1 ? '\n' + lines.slice(start + 1).join('\n') : '';
							}
						}
						runs.push({ text, font: '' });
						return { startTimeMs: cue.startTimeMs, endTimeMs: cue.endTimeMs, runs };
					})
				);
				if (!active) return;
				for (const family of fonts) {
					if (!active) return;
					QPC.loadEditorPages(family);
					await QPC.fontLoadPromises.get(family);
					if (!QPC.loadedFonts.has(family)) throw new Error(family);
				}
				if (active) preview = cues;
			} catch (reason) {
				if (active) {
					AnalyticsService.diagnose('subtitles_export', 'render', reason);
					error = String(reason);
				}
			} finally {
				if (active) busy = false;
			}
		}, 100);
		return () => {
			active = false;
			clearTimeout(timer);
		};
	});
</script>

<aside class="left">
	<h2>{$LL.export.subtitlesExportOption()}</h2>
	<section>
		<strong>{$LL.export.formatColumn()}</strong>
		<div class="seg" use:choiceKeys>
			{#each ['SRT', 'VTT'] as format}<button
					aria-pressed={opts.subtitleFormat === format}
					onclick={() => {
						opts.subtitleFormat = format as 'SRT' | 'VTT';
						void Settings.save();
					}}>{format === 'VTT' ? 'WebVTT' : format}</button
				>{/each}
		</div>
	</section>
	<section>
		<strong>{$LL.export.contentSelection()}</strong>
		{#each subtitleExportTargets as target}
			<label class="pair"
				>{target === 'arabic'
					? speech
						? $LL.editor.transcription()
						: $LL.export.arabicText()
					: $LL.export.translationAuthor({
							author: globalState.getProjectTranslation.getEditionFromName(target).author
						})}<input
					type="checkbox"
					id="include-{target}"
					bind:checked={opts.includedTarget[target]}
					onchange={() => void Settings.save()}
				/></label
			>
			{#if opts.includedTarget[target] && hasVerse}
				<label class="pair ms-3"
					>{$LL.export.includeVerseNumbers()}<input
						type="checkbox"
						role="switch"
						bind:checked={opts.exportVerseNumbers[target]}
						onchange={() => void Settings.save()}
					/></label
				>
			{/if}
		{/each}
		{#if hasVerse && speech}<label class="pair"
				>{$LL.editor.styleName['show-decorative-brackets']()} ﴿ ﴾<input
					type="checkbox"
					role="switch"
					bind:checked={opts.exportArabicAyahParentheses}
					onchange={() => void Settings.save()}
				/></label
			>{/if}
		{#if hasVerse && opts.includedTarget.arabic}<label
				>{$LL.export.arabicTextFormat()}<Select
					class="w-full"
					value={opts.arabicTextFormat}
					onChange={(value) => {
						opts.arabicTextFormat = value;
						void Settings.save();
					}}
					options={[
						{ value: 'Plain', label: $LL.export.simpleText() },
						{ value: 'V1', label: mushafNames.qpc1 },
						{ value: 'V2', label: mushafNames.qpc2 }
					] as const}
				/></label
			>{/if}
		{#if qpc}<p>{d.qpc()}</p>{/if}
	</section>
	{#if display.compact}{@render outputSettings()}{/if}
</aside>
<div class="center copy">
	{#if lastPage > 0}
		<nav class="flex items-center justify-center gap-3" dir="ltr">
			<button disabled={!offset || busy} onclick={() => (page = offset / pageSize - 1)}
				>‹ {offset ? Math.max(1, offset - pageSize + 1) + '–' + offset : ''}</button
			>
			<bdi>{offset / pageSize + 1} / {lastPage + 1}</bdi>
			<button disabled={page >= lastPage || busy} onclick={() => page++}
				>{page < lastPage
					? offset + pageSize + 1 + '–' + Math.min(timedClips.length, offset + 2 * pageSize)
					: ''} ›</button
			>
		</nav>
	{/if}
	{#if busy && !preview.length}<p>{$LL.common.loading()}</p>
	{:else if error}<p role="alert">{error}</p>
		<button onclick={() => retry++}>{$LL.common.retry()}</button>
	{:else}{#each preview as cue, i}<section>
				<bdi dir="ltr"
					>{#if opts.subtitleFormat === 'SRT'}{offset + i + 1}{'  '}{/if}{timestamp(
						cue.startTimeMs
					)} --> {timestamp(cue.endTimeMs)}</bdi
				>
				<div dir={cue.runs[0]?.font ? 'rtl' : 'auto'}>
					{#each cue.runs as run}
						<!-- Les symboles de QPC1BSML sont déjà encodés dans l'ordre visuel. -->
						<span
							dir={run.font === 'QPC1BSML' ? 'ltr' : undefined}
							style:font-family={run.font}
							class:glyph={!!run.font}>{run.text}</span
						>{/each}
				</div>
			</section>{/each}{/if}
</div>
{#snippet outputSettings()}
	<aside class="right">
		<h2>{d.settings()}</h2>
		<section>
			<label
				>{$LL.export.exportFileName()}<input
					placeholder={'qurancaption_subtitles_' +
						project.detail.name +
						'.' +
						opts.subtitleFormat.toLowerCase()}
					bind:value={opts.customFileName}
					onchange={() => void Settings.save()}
				/></label
			><ExportFolderPicker />
		</section>
	</aside>
{/snippet}
{#if !display.compact}{@render outputSettings()}{/if}
<footer>
	<div class="pair">{d.output()}<strong>{opts.subtitleFormat}</strong></div>
	<button
		class="primary"
		disabled={busy ||
			!!error ||
			!preview.length ||
			!subtitleExportTargets.some((t) => opts.includedTarget[t])}
		onclick={() =>
			Exporter.exportSubtitles(project, opts).catch((reason) => {
				AnalyticsService.diagnose('subtitles_export', 'write', reason);
				toast.error(String(reason));
			})}>{$LL.export.exportSubtitlesHeading()}</button
	>
</footer>

<style>
	.copy section div {
		white-space: pre-wrap;
		font-size: 16px;
		line-height: 1.9;
	}
	.copy section div[dir='auto'] {
		unicode-bidi: plaintext;
	}
	.glyph {
		font-size: 26px;
	}
	.copy bdi,
	.copy button {
		font-size: var(--ui-meta);
		color: var(--blue);
	}
</style>
