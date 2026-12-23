<script lang="ts">
	import { desktopShortcuts } from '$lib/platform/capabilities';
	let {
		id,
		partId,
		value,
		quotation = false,
		placeholder,
		onConvert,
		convertLabel,
		onInput,
		onKeydown
	}: {
		id?: string;
		partId: string;
		value: string;
		quotation?: boolean;
		placeholder?: string;
		onConvert?: () => void;
		convertLabel?: string;
		onInput: (value: string) => void;
		onKeydown: (event: KeyboardEvent) => void;
	} = $props();
</script>

<div class="field" class:blank={!quotation && !value && !placeholder} class:quotation>
	{#if !quotation}
		<button
			class="material-icons-outlined"
			disabled={!value.trim()}
			title={convertLabel}
			aria-label={value.trim() ? convertLabel : undefined}
			onclick={onConvert}>notes</button
		>
	{/if}
	<textarea
		{id}
		data-part={partId}
		{value}
		dir="auto"
		class="transcript-part-input"
		class:transcript-quotation-input={quotation}
		rows="1"
		{placeholder}
		oninput={(event) => onInput(event.currentTarget.value)}
		onkeydown={desktopShortcuts ? onKeydown : undefined}
	></textarea>
</div>

<style>
	.field {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 4px 10px;
		min-width: 0;
		border-radius: 6px;
	}
	.field:not(.quotation):focus-within {
		background: var(--bg-accent);
		box-shadow: inset 2px 0 var(--accent-primary);
	}
	button {
		color: var(--text-thirdly);
		font-size: 17px;
	}
	button:enabled:hover {
		color: var(--accent-primary);
	}
	textarea {
		display: block;
		width: 100%;
		field-sizing: content;
		background: none;
		border: 0;
		box-shadow: none;
		padding: 2px 0;
		resize: none;
		font: inherit;
		line-height: 1.55;
		min-height: 1.55em;
		outline: none;
		scroll-margin-block: 65px;
		color: var(--text-primary);
	}
	.quotation {
		flex: 1;
		padding: 0;
	}
	.quotation textarea {
		font-style: italic;
	}
	.blank:not(:focus-within) {
		height: 5px;
		padding: 0;
		margin-block: -3px;
		overflow: hidden;
		opacity: 0;
	}
	.blank:not(:focus-within) textarea {
		cursor: text;
	}
	@container (max-width:680px) {
		.field {
			gap: 7px;
			padding-inline: 3px;
		}
		.quotation {
			font-size: calc(15px * var(--zoom));
			padding: 0;
		}
	}
</style>
