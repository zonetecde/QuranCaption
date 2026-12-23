<script lang="ts">
	import { wordLabels as copy } from './wordLabels';
</script>

<div class="py-3 space-y-1.5 text-xs leading-relaxed text-secondary">
	<p>{$copy.hint()}</p>
	<p>{$copy.brushHint()}</p>
	<p>{$copy.toolsHint()}</p>
	<p>{$copy.viewsHint()}</p>
</div>
