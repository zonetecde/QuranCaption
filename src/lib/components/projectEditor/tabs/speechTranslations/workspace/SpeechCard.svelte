<script lang="ts">
	import { Duration } from '$lib/classes/timeline/Duration';
	import type { SpeechClip } from '$lib/classes/timeline/clips/SpeechClip.svelte';
	import type { Edition } from '$lib/classes/translations/Edition';
	import Icon from '$lib/components/shared/Icon.svelte';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import { translationLock } from '$lib/editor/translations/translationEdits';
	import LL from '$lib/i18n/i18n-svelte';
	import { translatedParts } from '$lib/render/transcriptReferences';
	import { speechWaveform } from '$lib/services/speech/waveform';
	import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
	import { labels, statuses } from '../../translationsEditor/labels';
	import type { Navigation } from '../../translationsEditor/navigation.svelte';
	import ArabicText from './ArabicText.svelte';
	import Translation from './translation/Translation.svelte';
	import type { recitationPlan } from '$lib/services/segmentation/audio';

	let {
		nav,
		subtitle,
		reference,
		playing,
		play,
		preview,
		names,
		audios
	}: {
		nav: Navigation;
		subtitle: SpeechClip;
		reference: string;
		playing: boolean;
		play: () => void;
		preview: boolean;
		names: { transliteration: string }[];
		audios: ReturnType<typeof recitationPlan>['audios'];
	} = $props();
	const history = $derived(getProjectSession(nav.project).history);
	const editions = $derived(nav.visible.filter((e) => subtitle.translations[e.name]));
	const multiple = $derived(editions.length > 1);
	let optional = $state<string[]>([]);
	let header = $state<HTMLElement>();
	let visible = $state(false);
	$effect(() => {
		if (!header) return;
		const observer = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
		observer.observe(header);
		return () => observer.disconnect();
	});
	const wave = $derived.by(() => {
		if (!visible) return '';
		return speechWaveform(subtitle.startTime, subtitle.endTime, audios);
	});
</script>

{#snippet language(edition: Edition)}
	{@const flag = translationCatalog.getTranslationMetadata(edition.language)?.flag}
	{@const author = edition.quranEdition?.author || edition.quranEdition?.name}
	<span class="language" title={author}>
		{#if flag}<img src={flag} alt="" class="h-3 w-4 rounded-xs" />{/if}
		<bdi>{edition.language}</bdi>
	</span>
{/snippet}
{#snippet review(edition: Edition)}
	{@const tr = subtitle.getTranslation(edition)}
	{@const status = nav.status(subtitle, edition)}
	{@const reviewed = status === 'reviewed'}
	{@const locked = translationLock(nav.project, [edition.name])}
	<span class="status" class:done={status !== 'to translate' && tr.isStatusComplete()}
		>{#if reviewed}<Icon name="Check" size={14} />{:else}●{/if}
		{$statuses[status]}</span
	>
	<button
		class="review"
		class:reviewed
		disabled={!!locked || !nav.catalog.hasSpeechTranslation(edition, subtitle, tr)}
		onclick={() =>
			history.track('review translation', () =>
				tr.updateStatus(reviewed ? 'to review' : 'reviewed', edition, nav.project)
			)}
	>
		<Icon name={reviewed ? 'Undo2' : 'Check'} size={14} />{reviewed
			? $labels.reopen()
			: $labels.mark()}</button
	>
{/snippet}

<header bind:this={header}>
	<button
		class="play"
		class:playing
		aria-pressed={playing}
		aria-label={$LL.settings.shortcutAction.PLAY_PAUSE()}
		data-translation-playback-clip-id={subtitle.id}
		onclick={play}><Icon name={playing ? 'Pause' : 'Play'} size={16} /></button
	>
	<strong dir="ltr">{reference}</strong>
	<small dir="ltr"
		>{new Duration(subtitle.startTime).getFormattedTime(false, true)} → {new Duration(
			subtitle.endTime
		).getFormattedTime(false, true)}</small
	>
	{#if wave}<svg class="wave" viewBox="0 0 252 28" aria-hidden="true"
			><path d={wave} stroke="currentColor" stroke-width="1.6" /></svg
		>{/if}
	{#if editions.length}
		{#if !multiple}{@render review(editions[0])}{/if}
		<div class="columns">
			{#if !preview}<span class="original"><Icon name="Mic" size={15} />{$labels.original()}</span
				>{/if}
			{#if multiple}
				<div class="reviews">
					{#each editions as edition (edition.name)}
						<div class="extra">
							{@render language(edition)}
							{@render review(edition)}
						</div>
					{/each}
				</div>
			{:else}
				{@render language(editions[0])}
			{/if}
		</div>
	{/if}
</header>

{#each editions as edition (edition.name)}
	{@const tr = subtitle.getTranslation(edition)}
	{@const lock = translationLock(nav.project, [edition.name])}
	{#if multiple && (preview || lock || (tr.status === 'to review' && tr.reviewReason))}
		<div class="px-5 pt-3">{@render language(edition)}</div>
	{/if}
	{#if lock}<p class="notice">{lock}</p>{/if}
	{#if tr.status === 'to review' && tr.reviewReason}<p class="notice" dir="auto">
			{tr.reviewReason}
		</p>{/if}
	{#if preview}
		<div class="reading" dir={edition.direction === 'rtl' ? 'rtl' : 'ltr'}>
			{#each translatedParts(nav.catalog, subtitle, edition.name, tr) as part, i (part.id)}{@const source =
					subtitle.parts[
						i
					]}{#if part.text.trim() || (source.type === 'text' && !source.text.trim())}<span
						class:verse={part.isQuran}
						class:quote={part.isCitation}>{part.text}</span
					>{:else}<mark>{$labels.missing()}</mark>{/if}{/each}
		</div>
	{/if}
{/each}
{#if !preview}
	{#each subtitle.parts as anchor (anchor.id)}
		{@const slot = anchor.type === 'text' && !anchor.text.trim() && subtitle.parts.length > 1}
		{@const expanded =
			!slot ||
			optional.includes(anchor.id) ||
			editions.some((e) => subtitle.getTranslation(e).textPart(anchor.id).text)}
		{#if !expanded}
			{#if editions.some((e) => !translationLock(nav.project, [e.name]))}
				<div
					class="insert"
					class:edge={anchor === subtitle.parts[0] || anchor === subtitle.parts.at(-1)}
				>
					<button onclick={() => (optional = [...optional, anchor.id])}
						><Icon name="Plus" size={13} />{$labels.addText()}</button
					>
				</div>
			{/if}
		{:else}
			<div
				class="portion"
				class:verse={anchor.type === 'quran'}
				class:quote={anchor.type === 'citation'}
			>
				<div class="source">
					{#if anchor.type === 'quran'}
						{@const ref = anchor.reference}
						<div class="tag">
							<Icon name="BookOpen" size={14} />{$LL.translations.quranPassage()}
							<bdi dir="ltr">{ref.surah}:{ref.verse}</bdi>
							<span class="text-thirdly font-normal">· {names[ref.surah - 1]?.transliteration}</span
							>
							{#if ref.startWord !== null}<span
									>{$LL.translations.wordsRange({
										start: ref.startWord,
										end: ref.endWord ?? ref.startWord
									})}</span
								>{/if}
						</div>
						<ArabicText {anchor} />
					{:else if anchor.type === 'citation'}
						<div class="tag">
							<span class="material-icons text-sm!">format_quote</span
							>{$LL.translations.quotationBlock()}
						</div>
						<q dir="auto">{anchor.text}</q>
					{:else if slot}
						<div class="tag"><Icon name="Plus" size={14} />{$labels.addText()}</div>
					{:else}
						<div class="tag speech"><Icon name="Mic" size={14} />{$labels.speech()}</div>
						<div dir="auto">{anchor.text}</div>
					{/if}
				</div>
				<div
					class="targets"
					role="group"
					onfocusin={() => {
						// Garder le champ ouvert si le dernier caractère est effacé après réouverture.
						if (slot && !optional.includes(anchor.id)) optional = [...optional, anchor.id];
					}}
				>
					{#each editions as edition (edition.name)}
						<div>
							{#if multiple}{@render language(edition)}{/if}
							<Translation
								{edition}
								{subtitle}
								{anchor}
								optional={slot}
								remove={() => (optional = optional.filter((id) => id !== anchor.id))}
							/>
						</div>
					{/each}
				</div>
			</div>
		{/if}
	{/each}
{/if}

<style>
	header,
	.extra,
	.columns,
	.language,
	.original,
	.tag,
	button,
	.status {
		display: flex;
		align-items: center;
		gap: 7px;
	}
	header {
		flex-wrap: wrap;
		font-size: 13px;
		gap: 0 14px;
		padding: 0 21px;
		background: color-mix(in srgb, var(--accent-primary) 4%, var(--bg-secondary));
		color: var(--text-secondary);
		padding-top: 15px;
	}
	.reviews {
		flex: 1;
		min-width: 0;
	}
	.extra {
		padding: 7px 22px;
		font-weight: 400;
		flex-wrap: wrap;
	}
	.extra + .extra {
		border-top: 1px solid var(--border-color);
	}
	strong,
	.play,
	.review {
		color: var(--accent-primary);
	}
	strong {
		font-size: 14px;
	}
	small,
	.status,
	.review,
	.tag,
	.notice {
		font-size: 12px;
	}
	.wave {
		width: 26%;
		height: 28px;
		opacity: 0.5;
	}
	.status,
	.notice {
		color: var(--translation-warning);
	}
	.status {
		margin-inline-start: auto;
		gap: 5px;
	}
	.done,
	.verse,
	.verse .tag {
		color: var(--translation-done);
	}
	button {
		justify-content: center;
	}
	.review,
	.play {
		border-radius: 6px;
		min-height: 32px;
		padding: 0 12px;
		background: color-mix(in srgb, var(--accent-primary) 13%, transparent);
	}
	.reviewed {
		background: transparent;
		color: var(--text-primary);
	}
	.play {
		border-radius: 50%;
		width: 33px;
		height: 33px;
		padding: 0;
	}
	button:hover,
	.playing {
		background: var(--bg-accent);
	}
	button:disabled {
		opacity: 0.5;
	}
	.columns {
		order: 4;
		flex: 0 0 calc(100% + 42px);
		margin: 15px -21px 0;
		background: var(--bg-secondary);
		border-top: 1px solid var(--border-color);
		font-weight: 600;
		gap: 0;
	}
	.columns > .language,
	.original {
		padding: 13px 22px;
	}
	.original {
		width: 45%;
		align-self: stretch;
		border-inline-end: 1px solid var(--border-color);
	}
	.language {
		font-size: 13px;
		font-weight: 600;
		color: var(--text-primary);
		max-width: 100%;
		width: fit-content;
	}
	.notice {
		padding: 6px 20px;
	}
	.portion,
	.reading {
		font-size: calc(16px * var(--reading-scale, 1));
		line-height: 1.55;
		border-top: 1px solid var(--border-color);
		color: var(--text-primary);
	}
	.portion {
		display: grid;
		grid-template-columns: 45% minmax(0, 1fr);
	}
	.source,
	.targets {
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 9px;
		padding: 18px 22px;
		min-width: 0;
	}
	.source {
		position: relative;
		border-inline-end: 1px solid var(--border-color);
		color: var(--text-secondary);
		white-space: pre-wrap;
	}
	.targets .language {
		margin-bottom: 5px;
	}
	.tag {
		font-size: 12px;
		font-weight: 600;
		flex-wrap: wrap;
		white-space: normal;
	}
	.speech {
		display: none;
	}
	.quote .tag {
		color: var(--translation-warning);
	}
	.verse .source,
	.quote .source {
		color: var(--text-primary);
	}
	.verse .source:before,
	.quote .source:before {
		content: '';
		position: absolute;
		inset-inline-start: 0;
		inset-block: 16px;
		width: 3px;
		border-radius: 4px;
		background: var(--translation-done);
	}
	.quote .source:before {
		background: var(--translation-warning);
	}
	q,
	.reading .quote {
		font-style: italic;
	}
	.reading {
		white-space: pre-wrap;
		padding: 22px;
		line-height: 1.85;
	}
	.reading .quote {
		color: var(--translation-warning);
	}
	mark {
		font-size: 0.8em;
		margin-inline: 4px;
		color: var(--translation-warning);
		background: var(--bg-accent);
	}
	.insert {
		width: 90%;
		display: flex;
		justify-content: center;
		align-items: center;
		height: 0;
		position: relative;
		z-index: 1;
	}
	.insert button {
		font-size: 11px;
		padding: 2px 9px;
		border-radius: 20px;
		border: 1px solid var(--border-color);
		background: var(--bg-accent);
		color: var(--text-secondary);
		gap: 3px;
	}
	.insert.edge {
		height: 28px;
	}
	@container (max-width:680px) {
		.insert {
			width: 100%;
		}
		.extra {
			padding: 5px 0;
		}
		.extra .review {
			margin-inline-start: 0;
		}
		header {
			padding: 10px 12px;
			gap: 8px;
			font-size: 12px;
		}
		.wave,
		.original {
			display: none;
		}
		.play {
			width: 31px;
			height: 31px;
		}
		strong {
			font-size: 13px;
		}
		small,
		.status,
		.review {
			font-size: 11px;
		}
		.review {
			order: 4;
			padding: 0 8px;
			margin-inline-start: auto;
		}
		.columns {
			order: 3;
			flex: 1 1 auto;
			margin: 0;
			border: 0;
			background: transparent;
		}
		.columns > .language {
			padding: 0;
			min-height: 32px;
		}
		header > .status {
			order: 2;
		}
		header:has(.columns)::after {
			content: '';
			order: 2;
			flex-basis: 100%;
			height: 0;
			margin-block: -8px;
		}
		.portion {
			display: block;
			font-size: calc(14px * var(--reading-scale, 1));
		}
		.source,
		.targets {
			padding: 14px 13px 0;
			gap: 6px;
			border: 0;
		}
		.targets {
			padding-block: 8px 14px;
			font-size: calc(15px * var(--reading-scale, 1));
		}
		.speech {
			display: flex;
			color: var(--text-thirdly);
		}
		.verse .source:before,
		.quote .source:before {
			bottom: 0;
			width: 2px;
		}
		.reading {
			padding: 14px;
		}
	}
	@media (pointer: coarse) {
		.insert button {
			position: relative;
		}
		.insert button::before,
		.play::before,
		.review::before {
			content: '';
			position: absolute;
			inset: -6px 0;
		}
		.play,
		.review {
			position: relative;
		}
	}
</style>
