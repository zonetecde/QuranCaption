<script module lang="ts">
	import type Settings from '$lib/classes/settings/Settings.svelte';
	import type { PredefinedSubtitleType } from '$lib/classes/timeline/clips/Clip.svelte';

	type SpecialPreset = Exclude<PredefinedSubtitleType, 'Other'>;
	export const presets: Array<{
		label: SpecialPreset;
		action: keyof Settings['shortcuts']['PREDEFINED_SUBTITLES'];
	}> = [
		{ label: "Isti'adha", action: 'ADD_ISTIADHAH' },
		{ label: 'Basmala', action: 'ADD_BASMALA' },
		{ label: 'Amin', action: 'ADD_AMIN' },
		{ label: 'Takbir', action: 'ADD_TAKBIR' },
		{ label: 'Tahmeed', action: 'ADD_TAHMEED' },
		{ label: 'Tasleem', action: 'ADD_TASLEEM' },
		{ label: 'Sadaqa', action: 'ADD_SADAQA' }
	];
</script>

<script lang="ts">
	import ModalHeader from '$lib/components/shared/ModalHeader.svelte';
	import { shortcutLabel } from '$lib/i18n/shortcutKey';
	import { addSubtitlePreset, applySubtitlePreset } from '$lib/services/subtitles/SubtitleActions';
	import {
		PredefinedSubtitleClip,
		SubtitleClip,
		canonicalizePredefinedSubtitleType,
		getPredefinedArabicText
	} from '$lib/classes/timeline/clips/Clip.svelte';
	import LL from '$lib/i18n/i18n-svelte';
	import { globalState } from '$lib/runes/globalState.svelte';

	let {
		mobile = false,
		preselectBasmala = false,
		onClose,
		onChoose,
		current,
		onAddQuranSubtitle
	}: {
		mobile?: boolean;
		preselectBasmala?: boolean;
		onClose: () => void;
		onChoose?: (value: SpecialPreset | null) => void;
		current?: PredefinedSubtitleType | null;
		onAddQuranSubtitle: () => Promise<void> | undefined;
	} = $props();
	let selectedPreset = $state<SpecialPreset | 'Quran' | null>(null);
	let editedSubtitle = $derived(globalState.getSubtitlesEditorState.editSubtitle);
	let isEditing = $derived(
		editedSubtitle instanceof SubtitleClip || editedSubtitle instanceof PredefinedSubtitleClip
	);

	const actions = $derived($LL.settings.shortcutAction);
	const desk = $derived(
		$LL.editor.captionDesk as typeof $LL.editor.captionDesk & {
			phraseNames: Record<(typeof presets)[number]['action'], () => string>;
		}
	);

	$effect(() => {
		if (onChoose) {
			selectedPreset = current === 'Other' ? null : (current ?? 'Quran');
		} else if (editedSubtitle instanceof PredefinedSubtitleClip) {
			const type = canonicalizePredefinedSubtitleType(editedSubtitle.predefinedSubtitleType);
			selectedPreset = type === 'Other' ? null : type;
		} else if (editedSubtitle instanceof SubtitleClip) {
			selectedPreset = 'Quran';
		} else if (mobile || preselectBasmala) {
			selectedPreset = 'Basmala';
		}
	});

	/**
	 * Ajoute le preset choisi à la piste de sous-titres.
	 *
	 * @param {SpecialPreset} preset Preset à ajouter.
	 * @returns {void}
	 */
	function addPreset(preset: SpecialPreset): void {
		if (addSubtitlePreset(preset)) onClose();
	}

	/**
	 * Applique le type choisi au sous-titre sélectionné.
	 *
	 * @param {SpecialPreset} preset Nouveau type du sous-titre.
	 * @returns {void}
	 */
	function editPreset(preset: SpecialPreset): void {
		const subtitle = editedSubtitle;
		if (!(subtitle instanceof SubtitleClip || subtitle instanceof PredefinedSubtitleClip)) return;

		applySubtitlePreset(subtitle, preset);
		onClose();
	}

	/**
	 * Valide le choix courant en mode ajout ou modification.
	 *
	 * @returns {void}
	 */
	function applyPreset(): void {
		if (!selectedPreset) return;

		if (onChoose) {
			onChoose(selectedPreset === 'Quran' ? null : selectedPreset);
			onClose();
			return;
		}
		if (selectedPreset === 'Quran') {
			void onAddQuranSubtitle();
			onClose();
			return;
		}

		if (isEditing) {
			editPreset(selectedPreset);
			return;
		}

		addPreset(selectedPreset);
	}

	/**
	 * Ferme le sélecteur et annule l'édition éventuelle.
	 *
	 * @returns {void}
	 */
	function cancel(): void {
		if (isEditing && !onChoose) {
			globalState.getSubtitlesEditorState.editSubtitle = null;
			globalState.getSubtitlesEditorState.pendingSplitEditNextId = null;
		}
		onClose();
	}
</script>

{#snippet buttons()}
	<div class="preset-picker-actions">
		<button class="preset-action-button" type="button" onclick={cancel}>
			{$LL.common.cancel()}
		</button>
		<button
			class="preset-action-button preset-action-button-primary"
			type="button"
			disabled={!selectedPreset}
			onclick={applyPreset}
		>
			{mobile && !isEditing ? $LL.editor.captionDesk.add() : $LL.common.apply()}
		</button>
	</div>
{/snippet}

<div class="preset-picker" class:mobile role="dialog" aria-label={desk.preset()}>
	{#if mobile}
		<ModalHeader icon="format_quote" title={desk.preset()} close={onClose} />
	{:else}
		<header class="preset-picker-header">
			<div class="preset-picker-title">
				<span class="material-icons text-accent">format_quote</span>
				<h3>{$LL.editor.predefinedLabel()}</h3>
			</div>
			{@render buttons()}
		</header>
	{/if}

	<div class="preset-grid">
		{#if isEditing}
			<button
				class="preset-button"
				class:selected={selectedPreset === 'Quran'}
				aria-pressed={mobile ? selectedPreset === 'Quran' : undefined}
				type="button"
				onclick={() => (selectedPreset = 'Quran')}
			>
				<span class="material-icons">menu_book</span>
				<span>{mobile ? $LL.editor.touchTimeline.quran() : $LL.editor.verseLabel()}</span>
			</button>
		{/if}

		{#each presets as preset (preset.label)}
			<button
				class="preset-button"
				class:selected={selectedPreset === preset.label}
				aria-pressed={mobile ? selectedPreset === preset.label : undefined}
				title={shortcutLabel(
					globalState.settings?.shortcuts.PREDEFINED_SUBTITLES[preset.action].keys
				) || undefined}
				type="button"
				onclick={() => (selectedPreset = preset.label)}
			>
				{#if mobile}
					<span>{desk.phraseNames[preset.action]()}</span>
					<span class="arabic" lang="ar"
						><bdi dir="rtl">{getPredefinedArabicText(preset.label)}</bdi></span
					>
				{:else}
					<span
						aria-hidden="true"
						dir="rtl"
						lang="ar"
						class="text-accent-primary text-base leading-7"
						>{getPredefinedArabicText(preset.label).split(' ')[0]}</span
					>
					<span>{actions[preset.action]()}</span>
				{/if}
			</button>
		{/each}
	</div>
	{#if mobile}{@render buttons()}{/if}
</div>

<style>
	.preset-picker {
		display: flex;
		height: 100%;
		min-height: 0;
		flex-direction: column;
		gap: 0.5rem;
		padding: 0.65rem;
		background: var(--bg-primary);
	}

	.preset-picker-header,
	.preset-picker-title,
	.preset-picker-actions {
		display: flex;
		align-items: center;
	}

	.preset-picker-header {
		flex-shrink: 0;
		justify-content: space-between;
		gap: 0.5rem;
		color: var(--text-primary);
		font-size: 0.8rem;
		font-weight: 600;
	}

	.preset-picker-title {
		gap: 0.4rem;
	}

	.preset-grid {
		display: grid;
		min-height: 0;
		flex: 1;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.4rem;
		overflow-y: auto;
	}

	.preset-button {
		display: flex;
		flex-direction: column;
		min-height: 3.25rem;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		border: 1px solid var(--border-color);
		border-radius: 0.65rem;
		background: var(--bg-secondary);
		color: var(--text-secondary);
		font-size: 0.7rem;
	}

	.preset-button .material-icons {
		font-size: 1rem;
	}

	.preset-button.selected {
		border-color: var(--accent-primary);
		background: color-mix(in srgb, var(--accent-primary) 15%, var(--bg-secondary));
		color: var(--text-primary);
	}

	.preset-picker-actions {
		flex-shrink: 0;
		justify-content: flex-end;
		gap: 0.5rem;
	}

	.preset-action-button {
		border: 1px solid var(--border-color);
		border-radius: 0.5rem;
		padding: 0.4rem 0.8rem;
		color: var(--text-secondary);
		font-size: 0.72rem;
	}

	.preset-action-button-primary {
		border-color: transparent;
		background: var(--accent-primary);
		color: var(--text-on-accent);
	}

	.preset-action-button:disabled {
		opacity: 0.45;
	}
	@media (width < 64rem) {
		.preset-picker-header {
			flex-wrap: wrap;
		}
		.preset-button {
			overflow-wrap: anywhere;
			line-height: 1.2;
		}
		.preset-action-button {
			min-height: 40px;
		}
	}
	.mobile {
		background: var(--bg-secondary);
		height: auto;
		gap: 0;
		padding: 0;
	}
	.mobile :global(header) {
		touch-action: none;
	}
	.mobile .preset-grid {
		display: flex;
		flex-direction: column;
		padding: 10px 12px;
		gap: 4px;
	}
	.mobile .preset-button {
		flex: none;
		flex-direction: row;
		justify-content: start;
		gap: 10px;
		padding: 8px 12px;
		font-size: 14px;
		font-weight: 500;
		color: var(--text-primary);
		text-align: start;
	}
	.mobile .preset-button:not(.selected) {
		border-color: transparent;
	}
	.mobile .preset-button::before {
		content: '';
		width: 17px;
		height: 17px;
		border: 1.5px solid var(--text-secondary);
		border-radius: 50%;
		flex: none;
	}
	.mobile .selected::before {
		border: 5px solid var(--accent-primary);
	}
	.mobile .arabic {
		margin-inline-start: auto;
		font-size: 21px;
		font-weight: 400;
		line-height: 1.6;
		color: var(--text-secondary);
	}
	.mobile .selected .arabic {
		color: var(--accent-primary);
	}
	.mobile .preset-picker-actions {
		padding: 12px 16px;
		border-top: 1px solid var(--border-color);
	}
	.mobile .preset-action-button {
		flex: 1;
		font-size: 14px;
		font-weight: 600;
		min-height: 44px;
	}
</style>
