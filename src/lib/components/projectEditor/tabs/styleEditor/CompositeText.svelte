<script lang="ts">
	import { globalState } from '$lib/runes/globalState.svelte';
	import type { Style } from '$lib/classes/styles';
	import type { Snippet } from 'svelte';
	import NativeTextEffects from '../../videoPreview/NativeTextEffects.svelte';

	let {
		compositeStyle,
		children
	}: {
		compositeStyle: Style;
		children: Snippet;
	} = $props();

	let getCss = $derived(() => {
		return compositeStyle.generateCSSForComposite(
			globalState.getTimelineState.cursorPosition,
			Number(globalState.getStyleValue('global', 'fade-duration'))
		);
	});
</script>

<p class="whitespace-pre-line" style={getCss()}>
	<NativeTextEffects css={getCss()}>{@render children()}</NativeTextEffects>
</p>
