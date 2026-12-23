<script lang="ts">
	import { isAndroid } from '$lib/platform/capabilities';
	import LL from '$lib/i18n/i18n-svelte';
	import type { ProjectKind } from '$lib/classes/project/Project';
	import Icon from '../shared/Icon.svelte';

	let {
		create,
		importProject,
		migrate,
		openHome
	}: {
		create: (kind: ProjectKind) => void;
		importProject: () => Promise<void>;
		migrate: () => void;
		openHome: () => void;
	} = $props();
	const kinds = ['recitation', 'speech'] as const;
	let seed = 7;
	/** Reproduit les étoiles et l'onde fixes de l'illustration.
	 * @returns {number} Fraction pseudo-aléatoire entre 0 et 1.
	 */
	function random(): number {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	}
	const stars = Array.from({ length: 210 }, () => [
		random() * 1100,
		random() * 260,
		random() * 1.1 + 0.25,
		random()
	]);
	const bars = Array.from(
		{ length: 174 },
		(_, i) => (4 + random() ** 2 * 54) * Math.sin(i * 0.056) ** 2
	);
</script>

<div class="welcome">
	<svg
		aria-hidden="true"
		class="art"
		viewBox="0 0 1100 338"
		fill="none"
		xmlns="http://www.w3.org/2000/svg"
		><defs
			><radialGradient id="sky" cx="50%" cy="70%" r="52%"
				><stop stop-color="#719cf4" /><stop offset=".32" stop-color="#254d94" /><stop
					offset=".71"
					stop-color="#132846"
				/><stop offset="1" stop-color="var(--bg-primary)" /></radialGradient
			><linearGradient id="fog" x2="0" y2="1"
				><stop stop-color="var(--bg-primary)" stop-opacity="0" /><stop
					offset="1"
					stop-color="var(--bg-primary)"
				/></linearGradient
			><path id="min" d="M-5 0v-88l-4-7h5v-37l4-29 4 29v37h5l-4 7V0Z" /><path
				id="dome"
				d="M-51 0v-14q-7-28 33-43L-1-71l1-12 1 12 17 14q40 15 33 43V0Z"
			/></defs
		><path
			fill="url(#sky)"
			d="M0 0H1100V338H0Z"
		/>{#each stars as [cx, cy, r, opacity], i (i)}<circle
				{cx}
				{cy}
				{r}
				fill="white"
				{opacity}
			/>{/each}<path d="M580 90a37 37 0 1 1-52-43 34 34 0 0 0 52 43" fill="#dbedff" /><path
			d="M0 132 83 180 145 179 208 212 330 173 412 201 508 211 689 224 824 156 920 205 1100 142V338H0"
			fill="#163360"
		/><path
			d="M0 134 147 187 237 223 335 205 445 243 572 222 689 244 825 190 931 200 1100 116V338H0"
			fill="#11253f"
		/><g fill="#72b3ff" opacity=".8"
			>{#each bars as height, i (i)}<rect
					x={i * 5 + 115}
					y={214 - height}
					rx="1.4"
					width="2.8"
					height={height * 2 + 2}
				/>{/each}</g
		><g fill="var(--bg-primary)"
			><use href="#dome" transform="translate(550 216)" /><use
				href="#dome"
				transform="translate(486 224) scale(.49)"
			/><use href="#dome" transform="translate(614 224) scale(.49)" /><use
				href="#min"
				transform="translate(453 247) scale(.94)"
			/><use href="#min" transform="translate(647 247) scale(.94)" /><use
				href="#min"
				transform="translate(419 251) scale(.6)"
			/><use href="#min" transform="translate(681 251) scale(.6)" /><path
				d="M0 197 160 245 320 260 400 246 450 246V220H500V209H600V220H650V246L745 256 932 237 1100 194V339H0Z"
			/></g
		><g fill="#3275bf"
			>{#each [473, 489, 513, 529, 571, 587, 611, 627] as x (x)}<path
					transform="translate({x} 231)"
					d="M-3 10V0Q0-8 3 0V10Z"
				/>{/each}</g
		><rect y="224" width="1100" height="92" fill="url(#fog)" /></svg
	>
	<section class:android={isAndroid}>
		<h1>{$LL.home.welcomeBack()}</h1>
		<p>{$LL.home.letsCreate()}</p>
		<div class="choices">
			{#each kinds as kind (kind)}
				<button onclick={() => create(kind)}>
					<span class="bigicon"
						><Icon name={kind === 'speech' ? 'Mic' : 'BookOpen'} size={24} /></span
					>
					<strong>{$LL.home[kind]()}</strong>
					<span>{kind === 'speech' ? $LL.home.speechHint() : $LL.home.recitationHint()}</span>
					<span class="arrow material-icons-outlined rtl-mirror">arrow_forward</span>
				</button>
			{/each}
		</div>
		<button
			class="inline-flex items-center gap-2 text-accent-primary font-medium h-9"
			onclick={migrate}><Icon name="Copy" size={16} />{$LL.home.migration.entry()}</button
		>
		<button
			class="inline-flex items-center gap-2 text-accent-primary font-medium h-9"
			onclick={importProject}
			><Icon name="Upload" size={16} />{$LL.home.library.importExisting()}</button
		>
		<button
			type="button"
			class="mx-auto flex h-10 items-center gap-2 text-secondary hover:underline"
			onclick={openHome}
		>
			<Icon name="LayoutGrid" size={15} />{$LL.home.library.openHome()}
		</button>
	</section>
</div>

<style>
	.welcome {
		font-size: 13px;
		letter-spacing: -0.24px;
		line-height: 1.45;
	}
	h1 {
		font-weight: 700;
	}
	button {
		cursor: pointer;
	}
	.android > button {
		display: flex;
		justify-content: center;
		margin-inline: auto;
		min-height: 44px;
		height: auto;
	}
	.choices {
		max-width: 590px;
	}
	.choices button {
		display: flex;
		gap: 7px;
		text-align: start;
	}
	.arrow {
		font-size: 18px;
	}
	.art {
		max-width: none;
	}
	.welcome {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		min-height: 100%;
		justify-content: center;
		position: relative;
		overflow: hidden;
		padding-bottom: 50px;
	}
	.art {
		width: min(1060px, 105%);
		flex: none;
		mask-image: linear-gradient(90deg, transparent, #000 22%, #000 78%, transparent);
	}
	.welcome section {
		margin-top: -54px;
		position: relative;
	}
	.welcome h1 {
		font-size: clamp(28px, 2.7vw, 46px);
		letter-spacing: -1.6px;
	}
	.welcome p {
		font-size: 15px;
		color: var(--text-secondary);
		margin: 7px auto 28px;
	}
	.choices {
		display: flex;
		gap: 14px;
		margin: 12px auto 24px;
	}
	.choices button {
		height: auto;
		flex: 1;
		background: linear-gradient(
			110deg,
			color-mix(in srgb, var(--accent-primary) 12%, var(--bg-secondary)),
			var(--bg-secondary)
		);
		border: 1px solid var(--border-color);
		padding: 23px;
		align-items: flex-start;
		flex-direction: column;
		color: var(--text-secondary);
		position: relative;
		border-radius: 14px;
		min-width: 288px;
		font-weight: 400;
	}
	.choices button + button {
		background: linear-gradient(
			110deg,
			color-mix(in srgb, #9e75ff 12%, var(--bg-secondary)),
			var(--bg-secondary)
		);
		border-color: var(--border-color);
	}
	.choices button:hover {
		border-color: var(--accent-primary);
	}
	.choices strong {
		font-size: 17px;
		color: var(--text-primary);
		font-weight: 600;
		letter-spacing: -0.4px;
	}
	.arrow {
		position: absolute;
		inset-inline-end: 20px;
		top: 24px;
		color: var(--text-secondary);
	}
	.bigicon {
		display: grid;
		place-items: center;
		background: #234165;
		border-radius: 10px;
		width: 44px;
		height: 44px;
		color: #75bcff;
		margin-bottom: 12px;
	}
	.choices button + button .bigicon {
		color: #bcadff;
		background: #333050;
	}
	@media (max-width: 760px) {
		.welcome {
			padding-bottom: 26px;
		}
		.art {
			width: max(155vw, 560px);
			margin-bottom: 15px;
		}
		.welcome section {
			width: 100%;
			padding: 0 20px;
			max-width: 440px;
			margin-top: -36px;
		}
		.welcome h1 {
			font-size: clamp(20px, 6.35vw, 27px);
			letter-spacing: -1px;
		}
		.welcome p {
			font-size: 13px;
			max-width: 260px;
			margin: 8px auto 23px;
		}
		.choices {
			flex-direction: column;
			gap: 10px;
			margin-bottom: 14px;
		}
		.choices button {
			display: grid;
			grid-template-columns: 40px 1fr 15px;
			grid-template-rows: auto auto;
			gap: 3px 14px;
			padding: 16px;
			min-width: 0;
			align-items: center;
			white-space: normal;
			font-size: 11.5px;
		}
		.choices .bigicon {
			grid-row: 1/3;
			height: 40px;
			width: 40px;
			margin: 0;
		}
		.choices strong {
			font-size: 14px;
			align-self: end;
		}
		.choices span:nth-child(3) {
			align-self: start;
			grid-column: 2;
		}
		.arrow {
			grid-column: 3;
			grid-row: 1/3;
			position: static;
			width: 16px;
		}
	}
</style>
