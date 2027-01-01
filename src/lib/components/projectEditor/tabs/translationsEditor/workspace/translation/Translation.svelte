<script lang="ts">
	import { hafsSmartWords } from '$lib/services/quran/hafsSmart';
	import { writable as canEdit } from '$lib/editor/session/taskLocks';
	import { taskMessages } from '$lib/i18n/tasks';
	import { translationLock, reviewTranslation } from '$lib/editor/translations/translationEdits';
	import { tick } from 'svelte';
	import { display } from '$lib/runes/display.svelte';
	import { translationCatalog } from '$lib/services/translations/translationCatalog.svelte';
	import {
		SubtitleClip,
		type PredefinedSubtitleClip
	} from '$lib/classes/timeline/clips/Clip.svelte';
	import type { Edition } from '$lib/classes/translations/Edition';
	import {
		getTranslationTrimUnits,
		sliceTranslationTrimUnits,
		type TranslationWbwRange,
		VerseTranslation
	} from '$lib/classes/translations/Translation.svelte';
	import { globalState } from '$lib/runes/globalState.svelte';
	import { getProjectSession } from '$lib/editor/session/projectSession';
	import LL from '$lib/i18n/i18n-svelte';
	import toast from 'svelte-5-french-toast';
	import { reportTrim } from '$lib/services/ai/trimCache';
	import Icon from '$lib/components/shared/Icon.svelte';
	import StyleInfo from '../../../styleEditor/StyleInfo.svelte';
	import TranslationWordSelector from './TranslationWordSelector.svelte';
	import type { Issues } from '../../navigation.svelte';
	import { labels, statuses } from '../../labels';

	let {
		edition,
		subtitle,
		issues,
		highlight,
		meaning,
		active: activeWord = $bindable(),
		previousSubtitle
	}: {
		edition: Edition;
		subtitle: SubtitleClip | PredefinedSubtitleClip;
		issues?: Issues;
		highlight?: boolean;
		meaning?: string;
		active?: number;
		previousSubtitle?: SubtitleClip;
	} = $props();
	const project = globalState.currentProject!;
	const { projectTranslation } = project.content;
	const locked = $derived(
		canEdit(project, edition.name, false, true)
			? translationLock(project, [edition.name])
			: taskMessages($LL.editor).taskLocked()
	);
	const t = $derived(subtitle.getTranslation(edition));
	let showIssues = $state(false);
	const reasons = $derived(
		issues
			? [...new Set(issues.values())].map((kind) =>
					kind === 'ai error' ? $LL.editor.aiError() : $labels[kind]()
				)
			: []
	);
	/** @returns {void} Ignore les alertes de cette édition sans modifier son statut. */
	function ignoreIssues(): void {
		if (!issues || locked) return;
		const keys = [...issues.keys()];
		edit('ignore translation issue', () => {
			t.ignoredIssues = [...(t.ignoredIssues ?? []), ...keys];
		});
		showIssues = false;
	}
	const verse = $derived(t instanceof VerseTranslation ? t : null);
	const source = $derived(
		subtitle instanceof SubtitleClip
			? (projectTranslation.versesTranslations[edition.name]?.[subtitle.getVerseKey()] ?? '')
			: ''
	);
	const currentPublication = $derived.by(() => {
		const ref = verse?.publication;
		if (
			!ref ||
			!verse ||
			!(subtitle instanceof SubtitleClip) ||
			edition.personal ||
			verse.manuallyEdited ||
			!['community', 'ai trimmed'].includes(verse.status)
		)
			return;
		if (
			ref.start !== verse.startWordIndex ||
			ref.end !== verse.endWordIndex ||
			ref.arabicStart !== subtitle.startWordIndex ||
			ref.arabicEnd !== subtitle.endWordIndex ||
			verse.text !== sliceTranslationTrimUnits(source, ref.start, ref.end)
		)
			return;
		return ref;
	});
	// La carte seule garde le lien vers la réponse IA initiale après une correction.
	let originalAi = $state.raw<{
		target: VerseTranslation;
		ref: NonNullable<VerseTranslation['publication']>;
		source: string;
	}>();
	$effect.pre(() => {
		if (verse?.status === 'ai trimmed' && currentPublication)
			originalAi = { target: verse, ref: currentPublication, source };
		else if (!verse || !['reviewed', 'to review'].includes(verse.status)) originalAi = undefined;
	});
	const previousAi = $derived(
		originalAi &&
			originalAi.target === verse &&
			originalAi.source === source &&
			!edition.personal &&
			subtitle instanceof SubtitleClip &&
			originalAi.ref.arabicStart === subtitle.startWordIndex &&
			originalAi.ref.arabicEnd === subtitle.endWordIndex
			? originalAi.ref
			: undefined
	);
	const publication = $derived(
		currentPublication ?? (t.status === 'reviewed' ? previousAi : undefined)
	);
	let notified = '';
	let reporting = $state(false);
	let sent = $state('');
	const reportKey = $derived(
		publication && [publication.id, publication.updated, publication.segment].join(':')
	);
	const reported = $derived(
		!!publication &&
			(publication.reported ||
				sent === reportKey ||
				localStorage.getItem('qc.report.' + reportKey) === '1')
	);

	/** @returns {Promise<void>} Signale la version affichée sans modifier le projet. */
	async function report() {
		if (!publication || !reportKey || reporting || reported) return;
		const key = reportKey;
		reporting = true;
		try {
			const status = await reportTrim(publication);
			if (status === 409) return void toast.error($labels.reportStale());
			if (status !== 200) throw new Error();
			sent = key;
			localStorage.setItem('qc.report.' + key, '1');
			toast.success($labels.reportSent());
		} catch {
			toast.error($labels.reportFailed());
		} finally {
			reporting = false;
		}
	}
	const mapping = $derived(
		!!verse && project.projectEditorState.translationsEditor.isTranslationWbwMappingMode
	);
	const words = $derived(
		getTranslationTrimUnits(mapping ? t.text : source).map((u, wordIndex) => ({
			text: u.text,
			wordIndex
		}))
	);

	const direction = $derived(edition.direction === 'rtl' ? 'rtl' : 'ltr');
	const flag = $derived(translationCatalog.getTranslationMetadata(edition.language)?.flag);
	const author = $derived(edition.author || edition.title || edition.name);
	const previous = $derived(
		previousSubtitle &&
			subtitle instanceof SubtitleClip &&
			previousSubtitle.getVerseKey() === subtitle.getVerseKey()
			? previousSubtitle.translations[edition.name]
			: null
	);
	const repeated = $derived(
		previousSubtitle &&
			subtitle instanceof SubtitleClip &&
			previousSubtitle.startWordIndex === subtitle.startWordIndex &&
			previousSubtitle.endWordIndex === subtitle.endWordIndex
			? previous
			: null
	);
	const used = $derived(
		!mapping &&
			previous instanceof VerseTranslation &&
			(previous.isBruteForce ||
				previous.startWordIndex !== 0 ||
				previous.endWordIndex !== words.length - 1)
			? previous
			: null
	);
	const smart = $derived(
		subtitle instanceof SubtitleClip ? hafsSmartWords('Hafs', subtitle) : undefined
	);
	const arabicWords = $derived(subtitle.text.split(/\s+/).filter(Boolean));
	const active = $derived(activeWord ?? 0);
	const ranges = $derived(mapping ? verse!.getNormalizedWbwRanges(arabicWords.length) : []);
	const links = $derived(ranges.filter((r) => r.arabicWordIndex === active));
	const priorLinks = $derived(ranges.filter((r) => r.arabicWordIndex === active - 1));
	let input = $state<HTMLInputElement | HTMLTextAreaElement>();
	let editing = $derived(!!verse?.isBruteForce);
	let last = -1;

	/** @param {string} title Libellé de la commande. @param {() => void} apply Modification locale. @returns {void} */
	function edit(title: string, apply: () => void): void {
		if (locked) return;
		const ref = t.status !== 'community' && !reported ? publication : undefined;
		const key = reportKey;
		const text = t.text,
			start = verse?.startWordIndex,
			end = verse?.endWordIndex;
		getProjectSession(project).history.track(title, apply);
		if (
			!ref ||
			!key ||
			notified === key ||
			!verse ||
			(text === t.text && start === verse.startWordIndex && end === verse.endWordIndex)
		)
			return;
		// Une seule notification par segment, même en saisie libre. Le texte reste local.
		notified = key;
		void reportTrim(ref, 'edit').catch(() => {
			if (notified === key) notified = '';
		});
	}
	/** @param {TranslationWbwRange} r Lien existant. @param {number} start Début du tracé.
	 * @param {number} end Fin du tracé. @returns {boolean} Lien conservé pendant et après le geste. */
	function keepLink(r: TranslationWbwRange, start: number, end: number): boolean {
		return r.arabicWordIndex !== active || r.endUnitIndex < start || r.startUnitIndex > end;
	}
	/** @param {number} index Position dans la traduction. @param {number} [start] Début du tracé.
	 * @param {number} [end] Fin du tracé. @returns {boolean} Mot sélectionné hors du tracé. */
	function selected(index: number, start = -1, end = -1): boolean {
		return mapping
			? links.some(
					(r) => r.startUnitIndex <= index && r.endUnitIndex >= index && keepLink(r, start, end)
				)
			: !!verse?.text &&
					!verse.isBruteForce &&
					index >= verse.startWordIndex &&
					index <= verse.endWordIndex;
	}
	/** @param {number} index Mot pressé. @returns {number} Début de la plage affichée puis validée au clic. */
	function clickStart(index: number): number {
		if (verse?.isBruteForce) return 0;
		if (
			!verse?.text ||
			index < verse.startWordIndex ||
			(index <= verse.endWordIndex && last === index)
		)
			return index;
		return verse.startWordIndex;
	}
	/** @param {number} start Début du geste. @param {number} end Fin du geste. @returns {void} */
	function select(start: number, end: number): void {
		if (!verse || locked) return;
		const target = verse;
		if (mapping) {
			edit('set translation wbw mapping', () => {
				if (start === end) target.setWbwUnitRangeSelection(active, start, end, !selected(start));
				else {
					// Redessiner seulement les passages touchés, sans perdre les liens discontinus.
					target.wbwRanges = target.wbwRanges.filter((r) => keepLink(r, start, end));
					target.addWbwRange(active, start, end);
				}
			});
			return;
		}
		if (start === end) {
			start = clickStart(end);
			last = end;
		} else last = -1;
		edit('trim translation', () => {
			target.selectRange(source, start, end);
			target.manuallyEdited = true;
			reviewTranslation(project, subtitle, edition);
		});
	}
	/** @returns {void} Ouvre le champ sans modifier le document. */
	function manual(): void {
		if (!verse || locked) return;
		editing = !editing;
		if (editing) void tick().then(() => input?.focus());
	}
	/** @param {string} value Texte saisi, avec sauts de ligne échappés. @returns {void} */
	function update(value: string): void {
		const text = verse ? value : value.replace(/\\n/g, '\n');
		if (text === t.text) return;
		edit('edit translation text', () => {
			if (verse) verse.isBruteForce = true;
			t.manuallyEdited = true;
			t.setTextAndClearInlineStyles(text);
			if (t.text.trim()) reviewTranslation(project, subtitle, edition);
			else t.updateStatus('to review', edition, project);
		});
	}
	/** @returns {void} Copie explicitement une reprise identique, annotations comprises. */
	function repeat(): void {
		if (!verse || !(repeated instanceof VerseTranslation)) return;
		const prev = repeated,
			target = verse;
		edit('copy repeated translation', () => {
			target.copySelectionFrom(prev);
			if (prev.status === 'reviewed') reviewTranslation(project, subtitle, edition);
			else target.updateStatus(prev.status, edition, project);
		});
	}
</script>

{#if locked}<p class="text-xs text-secondary py-1">{locked}</p>{/if}

{#snippet pencil()}
	{#if verse}
		<button
			class="manual"
			aria-pressed={editing}
			aria-label={$LL.editor.manuallyEdit()}
			title={$LL.editor.manuallyEdit()}
			disabled={!!locked || (!source && editing)}
			onclick={manual}><span class="material-icons-outlined">edit</span></button
		>
	{/if}
{/snippet}

<div class="card" class:reviewed={t.status === 'reviewed' && !highlight}>
	<header>
		{#if flag}<img src={flag} alt="" class="w-5 h-3.5 rounded-xs" />{/if}
		<b class="truncate min-w-0" class:me-auto={!issues} title={author}
			>{edition.language}{#if projectTranslation?.addedTranslationEditions.filter((e) => e.language === edition.language).length > 1}
				<span class="font-normal text-secondary">({author})</span>{/if}</b
		>
		{#if issues}
			{#if display.compact}
				<button
					class="issue me-auto justify-center min-w-9"
					aria-label={$labels.issues()}
					aria-expanded={showIssues}
					onclick={() => (showIssues = !showIssues)}
				>
					<span class="material-icons-outlined text-lg! leading-none!" aria-hidden="true"
						>warning_amber</span
					>
				</button>
			{:else}
				{@const hint = [...reasons, locked].filter(Boolean).join('\n')}
				<span class="me-auto flex">
					<StyleInfo description={hint} icon="" action={locked ? undefined : $labels.ignoreIssue()}>
						{#snippet children(id)}
							<button
								class="issue"
								aria-label={locked || $labels.ignoreIssue()}
								aria-describedby={id}
								disabled={!!locked}
								onclick={ignoreIssues}
							>
								<span class="material-icons-outlined text-base! leading-none!" aria-hidden="true"
									>warning_amber</span
								>
							</button>
						{/snippet}
					</StyleInfo>
				</span>
			{/if}
		{/if}
		{#if verse && !mapping}
			{#if repeated instanceof VerseTranslation}<button
					title={$labels.repeat()}
					aria-label={$labels.repeat()}
					disabled={!!locked}
					onclick={repeat}><Icon name="Copy" size={15} /></button
				>{/if}
			{#if editing || !source}{@render pencil()}{/if}
		{/if}
		<button
			class="status"
			class:complete={t.isStatusComplete()}
			title={t.reviewReason ||
				(t.status === 'reviewed' ? $LL.editor.toReview() : $LL.translations.markAsReviewed())}
			disabled={!!locked || !t.text.trim()}
			onclick={() =>
				edit('review translation', () =>
					t.status === 'reviewed'
						? t.updateStatus('to review', edition, project)
						: reviewTranslation(project, subtitle, edition)
				)}
		>
			<Icon name={t.isStatusComplete() ? 'Check' : 'Flag'} size={14} />{$statuses[t.status]}</button
		>
		{#if publication}
			{@const hint = reported ? $labels.reportSent() : $labels.reportIssue()}
			<button
				class="report"
				class:complete={reported}
				title={hint}
				aria-label={hint}
				aria-busy={reporting}
				disabled={reported || reporting}
				onclick={report}
			>
				<Icon name={reported ? 'Check' : 'Flag'} size={15} />
			</button>
		{/if}
	</header>
	{#if display.compact && issues && showIssues}
		<div class="issue-details" role="status">
			<div class="flex items-start gap-2">
				<div class="flex-1 py-1">
					{#each reasons as reason}<p>{reason}</p>{/each}
				</div>
				<button aria-label={$LL.common.close()} onclick={() => (showIssues = false)}
					><Icon name="X" /></button
				>
			</div>
			{#if !locked}<button onclick={ignoreIssues}>{$labels.dismissIssue()}</button>{/if}
		</div>
	{/if}
	{#if t.reviewReason}<p class="text-xs text-secondary mb-2" dir="auto">{t.reviewReason}</p>{/if}
	{#if verse && (mapping || (!editing && source))}
		{#if mapping}
			<div class="link-controls flex flex-wrap gap-2 text-xs mb-2 items-center">
				<span class="flex items-center gap-2" dir="ltr" aria-live="polite">
					<span class="tabular-nums text-secondary">{active + 1} / {arabicWords.length}</span>
					<b class="arabic text-lg" dir="rtl">{smart?.[active] ?? arabicWords[active]}</b>
					{#if meaning}<bdi class="text-secondary">{meaning}</bdi>{/if}
				</span>
				<div class="word-nav flex gap-1">
					<button disabled={active === 0} onclick={() => (activeWord = active - 1)}>
						<span class="rtl-mirror"><Icon name="ChevronLeft" size={16} /></span>
						{$labels.previousWord()}
					</button>
					<button
						class="btn-accent px-2"
						disabled={active + 1 >= arabicWords.length}
						onclick={() => (activeWord = active + 1)}
					>
						{$labels.nextWord()}
						<span class="rtl-mirror"><Icon name="ChevronRight" size={16} /></span>
					</button>
				</div>
				<div class="clear-links flex gap-1 ms-auto">
					<button
						disabled={!!locked || !links.length}
						onclick={() =>
							edit('clear translation wbw mapping', () => verse?.clearWbwRange(active))}
					>
						<Icon name="X" size={15} />{$LL.editor.clearCurrentWbwMapping()}
					</button>
					<button
						disabled={!!locked || !verse.wbwRanges.length}
						onclick={() =>
							edit('clear all translation wbw mappings', () => verse?.clearWbwRanges())}
					>
						<Icon name="Trash2" size={15} />{$LL.editor.clearAllWbwMappings()}
					</button>
				</div>
			</div>
		{/if}
		<TranslationWordSelector
			{words}
			{direction}
			{mapping}
			disabled={!!locked}
			clickStart={mapping ? undefined : clickStart}
			isWordSelected={selected}
			isPrevious={(index) =>
				mapping
					? priorLinks.some((r) => r.startUnitIndex <= index && r.endUnitIndex >= index)
					: !!used && index >= used.startWordIndex && index <= used.endWordIndex}
			onSelection={select}
			trailing={mapping ? undefined : pencil}
		/>
	{:else if verse && !editing}
		<button class="plain" dir={direction} disabled={!!locked} onclick={manual}
			>{t.text || $LL.translations.enterTranslationHere()}</button
		>
	{:else if verse}
		<textarea
			rows="2"
			bind:this={input}
			readonly={!!locked}
			value={t.text}
			oninput={(event) => update(event.currentTarget.value)}
			dir={direction}
			placeholder={$LL.translations.enterTranslationHere()}
			aria-label={$LL.translations.manualTranslation()}
		></textarea>
		{#if t.status === 'ai error' && source}
			<button
				type="button"
				class="btn-accent px-3 py-2 w-full justify-center text-sm font-medium"
				disabled={!!locked}
				onclick={manual}
			>
				{$LL.editor.backToWordSelection()}
			</button>
		{/if}
	{:else}
		<input
			bind:this={input}
			readonly={!!locked}
			type="text"
			value={t.text.replace(/\r?\n/g, '\\n')}
			oninput={(event) => update(event.currentTarget.value)}
			dir={direction}
			placeholder={$LL.translations.enterTranslationHere()}
			aria-label={$LL.translations.manualTranslation()}
		/>
	{/if}
</div>

<style>
	.card {
		padding: 10px 13px 13px;
		border: 1px solid var(--border-color);
		border-radius: 11px;
		background: var(--bg-secondary);
		min-width: 0;
	}
	header,
	button {
		display: flex;
		align-items: center;
		gap: 7px;
	}
	header {
		margin-bottom: 6px;
		font-size: 14px;
	}
	button:where(:not(.btn-accent)) {
		background: var(--bg-accent);
		color: var(--text-secondary);
		border-radius: 6px;
		min-height: 28px;
		padding: 4px 7px;
	}
	.link-controls button {
		min-height: 32px;
		gap: 4px;
	}
	.clear-links button {
		background: transparent;
	}
	.clear-links button:hover:enabled {
		color: var(--danger-color);
	}
	.issue-details {
		margin-bottom: 8px;
		padding: 6px 10px 10px;
		border-radius: 8px;
		background: color-mix(in srgb, var(--danger-color) 9%, transparent);
		font-size: var(--ui-label);
	}
	.issue-details button {
		background: transparent;
	}
	.issue-details > button {
		color: var(--danger-color);
		font-weight: 600;
	}
	.issue {
		background: transparent;
		color: var(--danger-color);
		padding-inline: 3px;
	}
	button:not(.status, .manual, .issue, .btn-accent):hover:not(:disabled),
	button[aria-pressed='true'] {
		color: var(--accent-primary);
	}
	.manual {
		background: none;
		color: var(--text-thirdly);
		opacity: 0.5;
	}
	.manual:hover:not(:disabled),
	.manual:focus-visible {
		opacity: 1;
	}
	.manual span {
		font-size: 15px;
	}
	.report {
		background: transparent;
		padding: 5px;
	}
	.report:enabled:hover {
		color: var(--accent-primary);
		background: var(--bg-accent);
	}
	.status {
		background: none;
		color: var(--translation-warning);
		font-size: 12px;
		font-weight: 600;
		line-height: 1.25;
		gap: 5px;
		padding-inline: 5px;
	}
	.status:hover:not(:disabled) {
		background: var(--bg-accent);
	}
	.complete {
		color: var(--translation-done);
	}
	.plain {
		width: 100%;
		text-align: start;
		font-size: 1rem;
		white-space: pre-line;
		overflow-wrap: anywhere;
		justify-content: start;
	}
	textarea:has(+ .btn-accent) {
		display: block;
		border-radius: 6px 6px 0 0;
		border-bottom: 0;
	}
	textarea + .btn-accent {
		border-radius: 0 0 6px 6px;
		border: 0;
	}
	textarea {
		resize: vertical;
		field-sizing: content;
		min-height: 3.6em;
	}
	textarea,
	input {
		font-size: 1rem;
		background: var(--bg-primary);
		padding: 8px;
		width: 100%;
		border: 1px solid var(--border-color);
		border-radius: 6px;
	}
	@media (hover: hover) and (pointer: fine) {
		.card :global(.translation-style-flow:not(.mapping)) {
			transition: opacity 0.3s;
		}
		.card.reviewed:not(:hover, :active, :has(:global(:focus-visible)))
			:global(.translation-style-flow:not(.mapping)) {
			opacity: 0.3;
		}
	}
	@media (max-width: 1023px), (pointer: coarse) {
		.card {
			padding: 6px 10px 10px;
		}
		button {
			min-height: 34px;
		}
		.link-controls {
			row-gap: 4px;
		}
		.word-nav {
			width: 100%;
		}
		.word-nav button {
			flex: 1;
			justify-content: center;
		}
		.link-controls button {
			min-height: 44px;
		}
		header {
			font-size: 13px;
			margin-bottom: 3px;
		}
	}
</style>
