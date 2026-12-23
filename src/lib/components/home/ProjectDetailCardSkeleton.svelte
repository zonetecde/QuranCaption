<script lang="ts">
	let { isListView, count }: { isListView: boolean; count: number } = $props();
</script>

{#each Array(count) as _, index (index)}
	<div class="skeleton-block min-w-0" class:list={isListView}>
		<div class="thumb aspect-video rounded-[10px] bg-current/10"></div>
		<div class="details flex-1 flex flex-col justify-center gap-2.5">
			<div class="flex justify-between">
				<div class="h-3.5 w-3/5 rounded bg-current/10"></div>
				<div class="h-2 w-5 rounded bg-current/10"></div>
			</div>
			<div class="h-3 w-2/5 rounded bg-current/10"></div>
			<div class="h-2.5 w-1/2 rounded bg-current/10"></div>
		</div>
	</div>
{/each}

<style>
	.list {
		display: flex;
		align-items: center;
		gap: 16px;
	}
	.list .thumb {
		width: 140px;
	}
	.details {
		height: 78px;
	}
	@media (max-width: 760px) {
		.list {
			gap: 10px;
		}
		.list .thumb {
			width: 105px;
		}
		.details {
			height: 70px;
		}
		.list .details {
			height: 65px;
		}
	}
</style>
