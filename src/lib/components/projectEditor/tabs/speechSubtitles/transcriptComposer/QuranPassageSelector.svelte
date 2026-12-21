<script lang="ts">
	import { androidBackButton } from '$lib/platform/android/back';
	import { Quran, type Verse, type Surah } from '$lib/classes/quran/Quran';
	import Icon from '$lib/components/shared/Icon.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import type { QuranTranscriptReference } from '$lib/core/speechParts';
	import { onMount, untrack, tick } from 'svelte';
	import TranslationWordSelector from '../../translationsEditor/workspace/translation/TranslationWordSelector.svelte';
	import { speech } from '../labels';

	let {
		reference,
		title,
		editing,
		onCancel,
		onApply
	}: {
		reference: QuranTranscriptReference;
		title: string;
		editing: boolean;
		onCancel: () => void;
		onApply: (ref: QuranTranscriptReference) => void;
	} = $props();
	const initial = untrack(() => ({ ...reference }));
	let dialog: HTMLDialogElement;
	let surahs = $state.raw<Surah[]>([]);
	let surah = $state(initial.surah);
	let number = $state(String(initial.verse));
	let verse = $state.raw<Verse>();
	let failed = $state(false);
	let query = $state<string | null>(null);
	let cursor = $state(0);
	let first = $state<number | null>(null);
	let start = $state(0),
		end = $state(0);
	let words: HTMLDivElement;
	const verseNumber = $derived(Number(number) || 0);
	const max = $derived(Quran.getVerseCount(surah));
	const current = $derived(surahs.find((item) => item.id === surah));
	const direct = $derived(
		digits(query ?? '')
			.trim()
			.match(/^(\d+)\s*:\s*(\d+)$/)
	);
	const results = $derived(
		surahs.filter((item) =>
			direct
				? item.id === Number(direct[1]) &&
					Number(direct[2]) >= 1 &&
					Number(direct[2]) <= Quran.getVerseCount(item.id)
				: item.id.toString().startsWith(digits(query ?? '').trim()) ||
					normalize(item.name + item.arabic).includes(normalize(query ?? ''))
		)
	);
	/** @param {string} value Saisie numérique. @returns {string} Chiffres latins. */
	function digits(value: string): string {
		return value.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) % 16));
	}
	/** @param {string} value Nom recherché. @returns {string} Nom sans accents ni séparateurs. */
	function normalize(value: string): string {
		return digits(value)
			.normalize('NFD')
			.toLowerCase()
			.replace(/[\p{M}\s’'-]/gu, '')
			.replace(/ٱ/g, 'ا');
	}
	onMount(() => {
		dialog.showModal();
		void Quran.load()
			.then(() => (surahs = Quran.getSurahs()))
			.catch(() => (failed = true));
	});
	let initialRange = true;
	$effect(() => {
		const id = surah,
			index = Number(number);
		verse = undefined;
		first = null;
		if (!surahs.length) return;
		failed = !/^\d+$/.test(number) || !Number.isInteger(index) || index < 1 || index > max;
		if (failed) return;
		let active = true;
		void Quran.getVerse(id, index)
			.then((data) => {
				if (!active) return;
				if (!data?.words.length) {
					failed = true;
					return;
				}
				initialRange = initialRange && id === initial.surah && index === initial.verse;
				start = initialRange ? (initial.startWord ?? 1) - 1 : 0;
				end = initialRange ? (initial.endWord ?? data.words.length) - 1 : data.words.length - 1;
				initialRange = false;
				verse = data;
				void tick().then(() => {
					if (active && words) {
						words.scrollTop = 0;
						if (start) words.querySelector('.chosen')?.scrollIntoView({ block: 'nearest' });
					}
				});
			})
			.catch(() => {
				if (active) failed = true;
			});
		return () => {
			active = false;
		};
	});
	/** @param {Surah} item Sourate choisie. @returns {void} */
	function choose(item: Surah): void {
		const next = direct ? String(Number(direct[2])) : '1';
		query = null;
		if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
		surah = item.id;
		number = next;
	}
	/** @param {KeyboardEvent} event Navigation des suggestions. @returns {void} */
	function searchKey(event: KeyboardEvent): void {
		if (event.key === 'Enter' && query?.trim() && results[cursor]) {
			event.preventDefault();
			choose(results[cursor]);
			return;
		}
		if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
		event.preventDefault();
		cursor = Math.max(
			0,
			Math.min(results.length - 1, cursor + (event.key === 'ArrowDown' ? 1 : -1))
		);
		void tick().then(() =>
			dialog.querySelector('.highlight')?.scrollIntoView({ block: 'nearest' })
		);
	}
	/** @param {number} a Premier mot du geste. @param {number} b Dernier mot du geste. @returns {void} */
	function select(a: number, b: number): void {
		if (a === b && first !== null) {
			start = Math.min(first, a);
			end = Math.max(first, a);
			first = null;
		} else {
			start = a;
			end = b;
			first = a === b ? a : null;
		}
	}
	/** @returns {void} Conserve les bornes inclusives en base 1 et les versets entiers sans bornes. */
	function apply(): void {
		if (!verse || query !== null || !dialog.open) return;
		const full = start === 0 && end === verse.words.length - 1;
		dialog.close();
		onApply({
			surah,
			verse: verse.id,
			startWord: full ? null : start + 1,
			endWord: full ? null : end + 1
		});
	}
</script>

<dialog
	bind:this={dialog}
	data-shortcut-capture
	data-quran-passage-selector
	use:androidBackButton={onCancel}
	aria-label={title}
	oncancel={onCancel}
>
	<header>
		<Icon name="BookOpen" />{title}<button
			class="ms-auto"
			aria-label={$LL.common.close()}
			onclick={onCancel}><Icon name="X" /></button
		>
	</header>
	<div class="body">
		<div class="find">
			<div class="relative min-w-0 flex-1">
				<label
					>{$LL.editor.surahLabel()}
					<input
						placeholder={$LL.editor.searchSurah()}
						value={query ??
							(current ? current.id + '. ' + current.name + ' · ' + current.arabic : '')}
						onfocus={(event) => {
							event.currentTarget.select();
							cursor = 0;
							if (query === null) query = '';
						}}
						oninput={(event) => {
							query = event.currentTarget.value;
							cursor = 0;
						}}
						onkeydown={searchKey}
						onblur={() => {
							if (query?.trim() && direct && results.length) choose(results[0]);
							else if (!query?.trim()) query = null;
						}}
					/>
				</label>
				{#if query !== null}
					<div
						class="suggestions"
						role="listbox"
						tabindex="-1"
						aria-label={$LL.editor.searchSurah()}
						onmousedown={(event) => event.preventDefault()}
					>
						{#each results as item, i (item.id)}
							<button
								role="option"
								aria-selected={i === cursor}
								class:highlight={i === cursor}
								tabindex="-1"
								onclick={() => choose(item)}
								>{item.id}. {item.name} · {item.arabic}{direct ? ' ' + direct[0] : ''}</button
							>
						{:else}<p class="p-3">{$speech.none()}</p>{/each}
					</div>
				{/if}
			</div>
			<div>
				<label for="speech-verse">{$LL.editor.verseLabel()}</label>
				<div class="flex items-center" dir="ltr">
					<button
						disabled={verseNumber <= 1}
						aria-label={$LL.common.back()}
						onclick={() => (number = String(Math.min(max, verseNumber - 1)))}
						><Icon name="ChevronLeft" /></button
					>
					<input
						id="speech-verse"
						inputmode="numeric"
						value={number}
						onfocus={(event) => event.currentTarget.select()}
						oninput={(event) => (number = digits(event.currentTarget.value))}
						onkeydown={(event) => {
							if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
								event.preventDefault();
								number = String(
									Math.max(1, Math.min(max, verseNumber + (event.key === 'ArrowUp' ? 1 : -1)))
								);
							}
							if (event.key === 'Enter') event.currentTarget.blur();
						}}
					/>
					<button
						disabled={verseNumber >= max}
						aria-label={$LL.common.next()}
						onclick={() => (number = String(Math.max(1, verseNumber + 1)))}
						><Icon name="ChevronRight" /></button
					>
				</div>
			</div>
		</div>
		<div class="flex items-center justify-between gap-2">
			<strong>{current?.name} <bdi dir="ltr">{surah}:{number}</bdi></strong>
			<button
				class="restore"
				disabled={!verse}
				onclick={() => {
					first = null;
					start = 0;
					end = (verse?.words.length ?? 1) - 1;
				}}><Icon name="RotateCcw" size={14} />{$LL.translations.fullVerse()}</button
			>
		</div>
		<div class="words" bind:this={words}>
			{#if verse}
				{#key verse}
					<TranslationWordSelector
						direction="rtl"
						words={verse.words.map((word, wordIndex) => ({ text: word.arabic, wordIndex }))}
						isWordSelected={(i) => i >= start && i <= end}
						onSelection={select}
					/>
				{/key}
			{:else}{failed
					? $LL.editor.quranReferenceInvalid({ reference: surah + ':' + number })
					: $LL.common.loading()}{/if}
		</div>
		<small>{$speech.hint()}</small>
	</div>
	<footer>
		{#if verse}<small
				>{$LL.translations.wordsRange({ start: start + 1, end: end + 1 })} / {verse.words
					.length}</small
			>{/if}
		<button class="ms-auto" onclick={onCancel}>{$LL.common.cancel()}</button>
		<button class="confirm" disabled={!verse || query !== null} onclick={apply}
			><Icon name="Check" size={15} />{editing
				? $LL.common.apply()
				: $LL.editor.insertVerse()}</button
		>
	</footer>
</dialog>

<style>
	dialog {
		position: fixed;
		inset: 0;
		margin: auto;
		width: min(710px, 96vw);
		max-width: 100vw;
		max-height: calc(100dvh - 40px);
		padding: 0;
		background: var(--bg-secondary);
		color: var(--text-primary);
		border: 1px solid var(--border-color);
		border-radius: 14px;
		overflow: hidden;
		--green: var(--speech-green);
	}
	dialog[open] {
		display: flex;
		flex-direction: column;
	}
	dialog::backdrop {
		background: #020811ad;
		backdrop-filter: blur(4px);
	}
	header,
	footer,
	.find,
	button {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	header,
	footer {
		padding: 14px 20px;
		flex: none;
	}
	header {
		border-bottom: 1px solid var(--border-color);
		font-weight: 600;
	}
	footer {
		border-top: 1px solid var(--border-color);
	}
	.body {
		padding: 18px 21px;
		display: flex;
		min-height: 0;
		flex-direction: column;
		gap: 11px;
		overflow: auto;
	}
	.find {
		font-size: 12px;
		align-items: end;
		gap: 12px;
		margin-bottom: 7px;
	}
	label,
	small {
		font-size: 12px;
		color: var(--text-secondary);
	}
	input,
	.words,
	.suggestions {
		background: color-mix(in srgb, var(--bg-primary) 75%, var(--bg-secondary));
		border-radius: 7px;
	}
	input {
		display: block;
		width: 100%;
		margin-top: 5px;
		height: 40px;
		padding: 0 10px;
		border: 1px solid var(--border-color);
		font-size: 13px;
		color: var(--text-primary);
	}
	#speech-verse {
		width: 60px;
		text-align: center;
		font-size: 15px;
	}
	button {
		font-size: 13px;
		justify-content: center;
		min-height: 34px;
		padding: 0 9px;
		border-radius: 6px;
		gap: 6px;
		color: var(--text-secondary);
	}
	button:disabled {
		opacity: 0.42;
	}
	.confirm:enabled:hover {
		background: var(--accent-primary);
		filter: brightness(1.08);
	}
	button:enabled:hover,
	.highlight {
		background: var(--bg-accent);
	}
	.suggestions {
		position: absolute;
		inset-inline: 0;
		top: 100%;
		z-index: 2;
		max-height: min(230px, 35dvh);
		overflow: auto;
		border: 1px solid var(--border-color);
	}
	.suggestions button {
		justify-content: start;
		width: 100%;
		text-align: start;
	}
	strong {
		font-size: 14px;
		color: var(--green);
	}
	.restore {
		background: color-mix(in srgb, var(--accent-primary) 13%, transparent);
		color: var(--accent-primary);
	}
	.confirm {
		background: var(--accent-primary);
		color: var(--bg-primary);
		font-weight: 600;
		padding: 0 14px;
	}
	.words {
		min-height: 88px;
		padding: 15px 20px;
		overflow: auto;
		--word-size: 30px;
		--selected-word-bg: color-mix(in srgb, var(--green) 18%, transparent);
		--text-on-selected-word: var(--text-primary);
	}
	.words :global(.translation-style-flow) {
		justify-content: center;
		--selection: var(--green);
		font-family: Hafs, serif;
	}
	.words :global(button.translation-word) {
		font-family: Hafs, serif;
		padding: 0 6px;
		line-height: 1.65;
	}
	.words :global(button.chosen:hover:not(:disabled)) {
		background: var(--selected-word-bg);
	}
	@media (max-width: 680px) {
		dialog {
			width: 100%;
			margin: auto 0 0;
			max-height: calc(100dvh - 20px);
			border-radius: 14px 14px 0 0;
		}
		header,
		footer {
			padding: 10px 12px;
		}
		footer {
			padding-bottom: max(10px, env(safe-area-inset-bottom));
		}
		.body {
			padding: 13px;
		}
		.words {
			--word-size: 25px;
			padding: 10px 6px;
		}
		.find {
			gap: 4px;
		}
		#speech-verse {
			width: 46px;
		}
		button {
			padding: 0 6px;
			min-height: 38px;
		}
	}
</style>
