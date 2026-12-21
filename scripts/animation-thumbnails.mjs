// Start the Windows dev build with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9421.
import { chromium } from 'playwright';
import { writeFile, mkdir } from 'node:fs/promises';

const browser = await chromium.connectOverCDP('http://127.0.0.1:' + (process.argv[2] || 9421));
try {
	const page = browser
		.contexts()[0]
		.pages()
		.find((p) => p.url().startsWith('http://localhost:5173/'));
	const images = await page.evaluate(async () => {
		const { animationCategories, defaultAnimation, combinations, variantCount, orientCombination } =
			await import('/src/lib/editor/styles/animations.ts');
		const { effectGroups } = await import('/src/lib/editor/styles/styleEffects.ts');
		const { renderThumbnail } = await import(
			'/src/lib/components/projectEditor/tabs/styleEditor/effectThumbnail.ts'
		);
		const images = {};
		const frames = Array.from({ length: 20 }, (_, i) => i * 50);
		/** @param {string} id Catalogue key. @param {object} combo Authored motion and appearance. @param {boolean} arabic Sample script. @returns {Promise<void>} Render a one-second native strip. */
		async function sample(id, combo, arabic) {
			if (id.startsWith('mix')) combo = orientCombination(combo, arabic);
			const values = {};
			for (const [slot, animation] of Object.entries(combo.animations)) {
				const group = effectGroups.find((g) => g.category === animationCategories[slot]);
				if (+slot === 10)
					Object.assign(values, {
						'effects-enable': true,
						'text-color': animation.variant === 7 ? '#ffc03e' : '#f3f8ff'
					});
				else if (+slot === 11)
					Object.assign(values, { 'wbw-enable': true, 'wbw-color': '#75f5e4' });
				else if (group)
					Object.assign(values, group.presets[[3, 4, 7, 8].includes(+slot) ? 1 : 0].values);
				values['animation-' + slot] = JSON.stringify({
					...animation,
					...(+slot < 2 && !id.startsWith('mix') ? { duration: 900 } : {})
				});
			}
			images[id + (arabic ? '-ar' : '')] = await renderThumbnail(
				{ ...values, ...combo.look },
				frames,
				arabic
			);
		}
		for (const arabic of [false, true]) {
			for (const family of animationCategories.keys())
				for (let variant = 0; variant < variantCount(family); variant++)
					await sample(
						family + '-' + variant,
						{
							animations: { [family]: defaultAnimation(family, variant) }
						},
						arabic
					);
			for (const [index, combo] of combinations.entries())
				await sample('mix-' + index, combo, arabic);
		}
		return images;
	});
	await mkdir('static/styles/animations', { recursive: true });
	for (const [name, url] of Object.entries(images))
		await writeFile(
			'static/styles/animations/' + name + '.jpg',
			Buffer.from(url.split(',')[1], 'base64')
		);
	console.log(Object.keys(images).length);
} finally {
	await browser.close();
}
