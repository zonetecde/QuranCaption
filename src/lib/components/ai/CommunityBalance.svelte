<script lang="ts">
	import LL, { locale } from '$lib/i18n/i18n-svelte';
	import { installation, usageRevision } from '$lib/services/ai/community';

	type Balance = {
		scope: 'chat' | 'action' | 'tools' | 'individual';
		period: 'day' | 'week';
		unit: 'requests' | 'calls' | 'tokens';
		used: number;
		amount: number;
		reset: number;
	};
	let { action }: { action: string } = $props();
	const id = $props.id();
	const copy = $derived($LL.editor.manualAi.budget);
	let balances = $state<Balance[]>([]);
	const numbers = $derived(new Intl.NumberFormat($locale));
	const dates = $derived(
		new Intl.DateTimeFormat($locale, { dateStyle: 'medium', timeStyle: 'short' })
	);
	let now = $state(Date.now());

	const visible = $derived.by(() => {
		const tightest = new Map<string, Balance>();
		for (const row of balances) {
			const other = tightest.get(row.unit);
			if (!other || row.amount - row.used < other.amount - other.used) tightest.set(row.unit, row);
		}
		return [...tightest.values()];
	});

	$effect(() => {
		$usageRevision;
		const url =
			'https://api.qurancaption.com/community/limits?action=' + encodeURIComponent(action);
		const controller = new AbortController();
		let timer: ReturnType<typeof setTimeout>;
		/** @returns {Promise<void>} Lit uniquement les plafonds de cette installation, sans génération. */
		async function refresh() {
			try {
				const response = await fetch(url, {
					headers: { Authorization: 'Bearer ' + installation() },
					signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)])
				});
				const rows: Balance[] = response.ok ? await response.json() : [];
				if (controller.signal.aborted) return;
				balances = Array.isArray(rows)
					? rows.filter((r) => r.amount > 0 && Number.isFinite(r.used) && r.reset > Date.now())
					: [];
				const reset = Math.min(...balances.map((r) => r.reset));
				if (Number.isFinite(reset))
					timer = setTimeout(refresh, Math.max(1000, reset - Date.now() + 500));
			} catch {
				if (!controller.signal.aborted) balances = [];
			}
		}
		void refresh();
		return () => {
			controller.abort();
			clearTimeout(timer);
		};
	});

	$effect(() => {
		if (!balances.some((r) => r.used >= r.amount)) return;
		now = Date.now();
		const clock = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(clock);
	});
</script>

{#if balances.length}
	<button type="button" class="balance" class:tool={action !== 'chat'} popovertarget={id} aria-label={copy.remaining()}>
		{#each visible as row}
			<span
				>{copy.remaining()}
				<b dir="ltr"
					>{numbers.format(Math.max(0, row.amount - row.used))}/{numbers.format(row.amount)}</b
				>

				{row.unit === 'requests' ? '' : copy[row.unit]()}
				{row.period === 'week' ? copy.week() : copy.day()}</span
			>
		{/each}
		<span class="material-icons-outlined" aria-hidden="true">info</span>
	</button>
	<div {id} popover="auto" class="modal-surface p-4 text-sm">
		<strong>{copy.remaining()}</strong>
		{#each balances as row}
			{@const seconds = Math.max(0, Math.ceil((row.reset - now) / 1000))}
			<div class="my-3">
				{copy[row.scope]()} —
				<b dir="ltr"
					>{numbers.format(Math.max(0, row.amount - row.used))}/{numbers.format(row.amount)}</b
				>
				{row.scope === 'chat' ? copy.messages() : copy[row.unit]()}
				<div class="text-xs text-secondary">
					{row.period === 'week' ? copy.week() : copy.day()} &#183; {copy.resets()} &#183; {dates.format(
						row.reset
					)}
				</div>
				{#if row.used >= row.amount}
					<b dir="ltr"
						>{Math.floor(seconds / 3600)}:{String(Math.floor(seconds / 60) % 60).padStart(
							2,
							'0'
						)}:{String(seconds % 60).padStart(2, '0')}</b
					>
				{/if}
			</div>
		{/each}
		<p class="text-secondary">{copy.limitHint()}</p>
	</div>
{/if}

<style>
	.balance {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 4px 8px;
		margin-inline-start: auto;
		flex-shrink: 0;
		max-width: 100%;
		padding: 5px 3px;
		color: var(--text-secondary);
		font-size: 12px;
		font-variant-numeric: tabular-nums;
	}
	.balance.tool {
		margin-top: 6px;
	}
	.balance b,
	.material-icons-outlined {
		color: var(--accent-primary);
	}
	.material-icons-outlined {
		font-size: 16px;
	}
	[popover] {
		margin: auto;
		width: min(92vw, 24rem);
		max-height: 80dvh;
		overflow: auto;
	}
</style>
