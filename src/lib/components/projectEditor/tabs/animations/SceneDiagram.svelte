<script lang="ts">
	let { variant: i }: { variant: number } = $props();
	const tint = $derived(['#8bceff', '#79dece', '#b4acff', '#f2ca8b'][i % 4]);
	const dots = [
		[26, 34],
		[49, 19],
		[96, 23],
		[111, 52],
		[70, 64],
		[37, 58]
	];
	const spiral = Array.from({ length: 111 }, (_, j) => [
		70 + j * 0.45 * Math.cos(j / 10),
		42 + j * 0.288 * Math.sin(j / 10)
	]);
</script>

{#snippet tile(x: number, y: number, s = 1, a = 0)}
	<g transform="translate({x} {y}) rotate({a}) scale({s})" opacity={Math.min(s, 1)}>
		<rect x="-10" y="-5" width="20" height="10" rx="2.5" fill="#192a3e" />
		<path d="M-7 -1.5h14 M-4 1.8h8" stroke-width="1.7" />
	</g>
{/snippet}

<svg class="diagram" viewBox="0 0 140 84" aria-hidden="true" fill="none" stroke={tint}>
	{#if [0, 10, 13].includes(i)}
		{@const angle = i === 0 ? -14 : i === 10 ? 0 : 15}
		<g transform="rotate({angle} 70 42)">
			<ellipse cx="70" cy="42" rx="46" ry="19" stroke-dasharray="3 2" />
			{#each [0, 1, 2, 3, 4, 5] as j (j)}
				{@const a = (j * Math.PI) / 3 + 0.4}
				{@render tile(70 + 46 * Math.cos(a), 42 + 19 * Math.sin(a), 0.85 + 0.4 * Math.sin(a))}
			{/each}</g
		>
	{:else if [1, 15, 18, 24].includes(i)}
		{#each [0, 1, 2, 3] as j (j)}
			<g transform="rotate({i === 24 ? j * 16 : 0} 70 42) translate(70 42) scale({0.55 ** j})">
				<rect x="-50" y="-32" width="100" height="64" rx="3" vector-effect="non-scaling-stroke" />
			</g>
		{/each}
		<path d="M20 10L61 37 M120 10L79 37 M20 74L61 47 M120 74L79 47" />
		{#if i === 18}<path d="M51 31l-6 -10 M51 31l-12 -1" />{:else if i === 15}<path
				d="M19 11l13 1 M19 11l2 11"
			/>{/if}
		{@render tile(i === 15 ? 70 : 96, i === 15 ? 42 : 25, i === 15 ? 1.5 : 0.85)}
	{:else if i === 2}
		<polyline points={spiral.join(' ')} />
		{#each [10, 30, 50, 70, 90, 110] as j (j)}{@render tile(
				spiral[j][0],
				spiral[j][1],
				0.4 + j / 120,
				-10
			)}{/each}
	{:else if [3, 6, 22, 23].includes(i)}
		{#each dots as [x, y] (x)}
			{#if i !== 3}<path d="M70 42L{x} {y}" />{/if}
			{@render tile(x, y, i === 6 ? 0.45 : i === 22 ? 0.64 : 0.8)}
		{/each}
		{@render tile(70, 42, i === 23 ? 0.7 : 1.42)}
	{:else if [4, 9, 12, 14].includes(i)}
		{#each [-1, 0, 1] as j (j)}{#each [-1, 0, 1] as n (n)}
				{@render tile(
					70 + j * 34,
					42 + n * 18 + (i === 9 ? Math.abs(j) * 8 : 0),
					j || n ? 0.86 : 1.6,
					i === 9 ? j * 14 : i === 12 ? -12 : 0
				)}
			{/each}{/each}
		{#if i === 14}<rect x="53" y="32" width="34" height="20" rx="3" />{/if}
	{:else if i === 5 || i === 25}
		<path d="M21 71H42V60H63V49H84V38H105V27H124" />
		{#each [0, 1, 2, 3, 4] as j (j)}{@render tile(
				28 + j * 21,
				64 - j * 11,
				i === 5 ? 1 : 0.52 + j * 0.24
			)}{/each}
	{:else if i === 8}
		<path d="M16 9L63 36 M16 75L63 48 M124 9L77 36 M124 75L77 48" />
		{#each [-1, 1] as d (d)}{#each [0, 1, 2] as j (j)}{@render tile(
					70 + d * (48 - 14 * j),
					42,
					1.1 - 0.29 * j,
					d * 60
				)}{/each}{/each}
	{:else if i === 16 || i === 17}
		{@const d = i === 16 ? -1 : 1}
		<path d="M{70 - 54 * d} 32L{70 + 54 * d} 14 M{70 - 54 * d} 52L{70 + 54 * d} 70" />
		{#each [-2, -1, 0, 1, 2] as j (j)}{@render tile(70 + j * 22, 42, 1 + d * j * 0.29)}{/each}
	{:else if i === 19}
		<path d="M40 31 Q68 4 100 31 l-11 -1 M100 31 l-3 -10 M100 53 Q72 80 40 53 l11 1 M40 53 l3 10" />
		{@render tile(40, 42, 1.2)}{@render tile(100, 42, 1.2)}
	{:else if i === 20}
		{#each Array(20) as _, j (j)}
			{@const a = (j * Math.PI) / 10}
			<path
				d="M{70 + 17 * Math.cos(a)} {42 + 11 * Math.sin(a)}L{70 + 53 * Math.cos(a)} {42 +
					32 * Math.sin(a)}"
			/>
		{/each}
		{@render tile(70, 42, 1.1)}
	{:else if i === 26}
		{#each [1, 2, 3] as j (j)}<ellipse
				cx="70"
				cy="42"
				rx={16 * j}
				ry={10 * j}
				opacity={1 - j * 0.2}
			/>{/each}
		{@render tile(70, 42, 1.2)}
	{:else}
		<path d={i === 7 ? 'M18 60 Q82 -10 120 48' : 'M14 42 Q42 -4 70 42 T126 42'} />
		{#each [0, 1, 2, 3, 4] as j (j)}{@render tile(
				17 + 26 * j,
				i === 7 ? [60, 38, 28, 30, 44][j] : 42 - 22 * Math.sin((j * Math.PI) / 2),
				i === 21 ? 0.5 + j * 0.25 : j === 2 ? 1.36 : 0.77
			)}{/each}
	{/if}
</svg>

<style>
	.diagram {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		background: radial-gradient(ellipse at 38% 30%, #24394e, #121d2b);
		pointer-events: none;
	}
</style>
