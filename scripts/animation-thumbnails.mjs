// Start the Windows dev build with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9421.
import { chromium } from 'playwright';
import { writeFile, mkdir } from 'node:fs/promises';

const browser = await chromium.connectOverCDP('http://127.0.0.1:' + (process.argv[2] || 9421));
try {
	const page = browser
		.contexts()[0]
		.pages()
		.find(
			(p) =>
				p.url().startsWith('http://localhost:5173/') ||
				p.url().startsWith('http://tauri.localhost/')
		);
	const images = await page.evaluate(async (presetsOnly) => {
		const {
			animationCategories,
			defaultAnimation,
			combinations,
			cameraCombinations,
			variantCount,
			orientCombination
		} = await import('/src/lib/editor/styles/animations.ts');
		const { effectGroups } = await import('/src/lib/editor/styles/styleEffects.ts');
		const { renderThumbnail } = await import(
			'/src/lib/components/projectEditor/tabs/styleEditor/effectThumbnail.ts'
		);
		const images = {};
		const frames = Array.from({ length: 20 }, (_, i) => i * 50);
		/** @param {string} id Catalogue key. @param {object} combo Authored motion and appearance. @param {boolean} arabic Sample script. @returns {Promise<void>} Render a one-second native strip. */
		async function sample(id, combo, arabic) {
			if (id === '11-20' && !arabic) return;
			const values = {};
			for (const [slot, animation] of Object.entries(combo.animations)) {
				const group = effectGroups.find((g) => g.category === animationCategories[slot]);
				// Keep the 20 samples in sync with the inspector, including the marker travel time.
				if (animation.design || id === '11-20') {
					const words = arabic
						? ['فَإِنَّ ', 'مَعَ ', 'ٱلۡعُسۡرِ ', 'يُسۡرًا']
						: ['With ', 'hardship ', 'comes ', 'ease'];
					const jpeg = await window.__TAURI_INTERNALS__.invoke('render_preset_preview', {
						media: { duration: 3, videos: [], audios: [] },
						timeMs: 1250,
						frameTimes: frames.map((t) => t * 3 + 50),
						caption: {
							start: 0,
							end: 3000,
							size: [420, 252],
							output: [160, 96],
							rows: [
								{
									id: 'global',
									styles: {
										'overlay-enable': 1,
										'overlay-color': '#1c3446',
										'overlay-opacity': 1,
										'background-overlay-mode': 'fade-top-left',
										'background-overlay-fade-coverage': 1,
										'background-overlay-fade-intensity': 0.55
									}
								},
								{
									id: arabic ? 'arabic' : 'sample',
									subtitle: true,
									z: 1,
									styles: {
										'font-family': arabic ? 'Hafs' : 'Georgia',
										'font-size': arabic ? 56 : 28,
										'text-color': '#fff9eb',
										'horizontal-text-alignment': 'center',
										'vertical-position': 0,
										width: 88,
										'line-height': 1.85,
										'fit-text-to-box': false,
										[group.toggle]: true,
										['animation-' + slot]: JSON.stringify(animation)
									},
									times: [
										[0, 650],
										[650, 1220],
										[1220, 2140],
										[2140, 3000]
									],
									runs:
										id === '11-20'
											? [
													{
														text: 'ٱلضَّآلِّينَ',
														words: [0],
														madds: [
															[3, 0, 1520],
															[6, 1850, 2750]
														]
													}
												]
											: words.map((text, i) => ({ text, words: [i] })),
									ranges: [[0, 3000]],
									background: []
								}
							]
						}
					});
					let binary = '';
					for (const byte of new Uint8Array(jpeg)) binary += String.fromCharCode(byte);
					images[id + (arabic ? '-ar' : '')] = 'data:image/jpeg;base64,' + btoa(binary);
					return;
				}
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
					...(+slot < 2 ? { duration: 900 } : {})
				});
			}
			images[id + (arabic ? '-ar' : '')] = await renderThumbnail(
				{ ...values, ...combo.look },
				frames,
				arabic
			);
		}
		if (!presetsOnly)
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
			}
		{
			const { invoke } = window.__TAURI_INTERNALS__;
			const { nativeEnvironment } = await import('/src/lib/core/cameraMotion.ts');
			const { screenCatalogue } = await import('/src/lib/core/screenEffects.ts');
			const { subtitleEchoLayers } = await import('/src/lib/render/subtitleEcho.ts');
			/** @param {object} combo Authored layer. @param {boolean} arabic Lead script.
			 * @param {boolean} paired Include both rows. @returns {object} Timed sample for the native renderer. */
			function row(combo, arabic, paired) {
				const styles = {
					'font-family': arabic ? 'Hafs' : 'Georgia',
					'font-size': arabic ? (paired ? 49 : 55) : paired ? 32 : 47,
					'text-color': arabic ? '#ffffff' : '#f1f5ff',
					'horizontal-text-alignment': 'center',
					'vertical-position': paired ? (arabic ? -24 : 53) : 0,
					width: 96,
					'fit-text-to-box': false,
					...combo.look
				};
				for (const [slot, animation] of Object.entries(
					orientCombination(combo, arabic).animations
				)) {
					const group = effectGroups.find((g) => g.category === animationCategories[slot]);
					if (group) styles[group.toggle] = true;
					styles['animation-' + slot] = JSON.stringify(
						+slot === 11
							? {
									...animation,
									appearance: { ...animation.appearance, color: combo.look['wbw-color'] }
								}
							: animation
					);
				}
				return {
					id: arabic ? 'arabic' : 'sample',
					subtitle: true,
					z: arabic ? 1 : 2,
					styles,
					runs: (arabic
						? ['فَإِنَّ ', 'مَعَ ', 'الْعُسْرِ ', 'يُسْرًا']
						: ['With ', 'hardship ', 'comes ', 'ease']
					).map((text, i) => ({ text, words: [i] })),
					times: [
						[0, 460],
						[460, 780],
						[780, 1420],
						[1420, 2000]
					],
					background: [],
					ranges: [[0, 2000]]
				};
			}
			const presets = [
				...combinations.map((combo, i) => ['mix-' + i, combo]),
				...Object.entries(cameraCombinations).map(([key, combo]) => ['camera-' + key, combo])
			];
			for (const [id, combo] of presets) {
				const environment = combo.camera && nativeEnvironment(combo.camera.environment);
				const fx = combo.screen,
					def = screenCatalogue[fx.kind];
				const knobs = Array(8).fill(0);
				Object.keys(def.controls).forEach((key, j) => (knobs[j] = fx.controls[key] / 100));
				const screen = [
					{
						z: 3,
						code: def.code,
						start: 0,
						end: 2000,
						fadeIn: 0,
						fadeOut: 0,
						speed: fx.speed / 100,
						seed: fx.seed,
						opacity: 1,
						intensity: fx.intensity / 100,
						tint: [1, 3, 5].map((j) => parseInt((fx.tint || '#ffffff').slice(j, j + 2), 16) / 255),
						protection: fx.protect ? fx.strength / 100 : 0,
						margin: fx.margin,
						blend: fx.blend,
						knobs
					}
				];
				for (const suffix of ['-ar', '-pair', '']) {
					const rows = [
						{
							id: 'global',
							styles: {
								'overlay-enable': environment ? 0 : 1,
								'overlay-color': '#142438',
								'overlay-opacity': 1
							}
						}
					];
					const lead = row(combo, !!suffix, suffix === '-pair');
					if (environment) lead.styles['font-size'] = suffix ? (suffix === '-pair' ? 54 : 60) : 32;
					rows.push(...subtitleEchoLayers(lead), lead);
					if (suffix === '-pair') rows.push(row(combo.translation, false, true));
					const jpeg = await invoke('render_preset_preview', {
						media: { duration: 2, videos: [], audios: [], screen },
						timeMs: 800,
						frameTimes: frames.map((t) => t * 2 + 40),
						caption: {
							start: 0,
							end: 2000,
							size: [420, 252],
							output: [160, 96],
							rows,
							environment: environment && { ...environment, pilot: lead.id }
						}
					});
					const bytes = new Uint8Array(jpeg);
					let binary = '';
					for (let j = 0; j < bytes.length; j += 32768)
						binary += String.fromCharCode(...bytes.subarray(j, j + 32768));
					images[id + suffix] = 'data:image/jpeg;base64,' + btoa(binary);
				}
			}
		}
		return images;
	}, process.argv.includes('--presets'));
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
