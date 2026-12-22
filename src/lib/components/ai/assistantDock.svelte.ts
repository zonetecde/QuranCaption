import { display } from '$lib/runes/display.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { tick } from 'svelte';

/** @param {() => boolean} visible Conversation ouverte. @returns {object} Position temporaire dans la colonne visible de l'éditeur. */
export function assistantDock(visible: () => boolean) {
	let full = $state(false);
	let split = $state<boolean>();
	let ratio = $state(Number(localStorage.getItem('qc.chat.ratio')) || 45);
	let bounds = $state({ left: 0, top: 0, width: 0, height: 0 });
	let tools = $state(false);
	let collapsed = $state<HTMLButtonElement>();
	let shared = $state(false);
	const tab = $derived(globalState.currentProject?.projectEditorState.currentTab);
	$effect(() => {
		localStorage.setItem('qc.chat.ratio', String(ratio));
	});
	$effect(() => {
		if (!tab || display.compact || !visible()) return;
		split = undefined;
	});
	$effect(() => {
		if (!visible() || display.compact) {
			shared = false;
			return;
		}
		const project = globalState.currentProject;
		const active = tab;
		const expanded = full;
		const preference = split;
		const percent = ratio;
		let previous: HTMLElement | undefined;
		let frame = 0;
		/** @returns {void} Restaure les dimensions sans écrire les préférences de montage. */
		function reset() {
			if (previous) {
				previous.style.removeProperty('--chat-height');
				previous.classList.remove('qc-docked', 'qc-covered');
			}
		}
		/** @returns {void} Mesure le panneau, y compris les onglets où la timeline s'arrête avant lui. */
		function measure() {
			const bar =
				document.querySelector('header.bg-titlebar')?.getBoundingClientRect().bottom ?? 48;
			const panel =
				project && active
					? Array.from(
							document.querySelectorAll<HTMLElement>(
								'.panel-end:not(button), .export-desk aside.right, aside.inspector'
							)
						).find((el) => el.offsetWidth > 150 && el.offsetHeight > 100)
					: undefined;
			collapsed = project
				? (document.querySelector<HTMLButtonElement>('button.panel-end') ?? undefined)
				: undefined;
			const rect = panel?.getBoundingClientRect();
			const timeline = document.querySelector('.timeline-bottom')?.getBoundingClientRect();
			const top = expanded ? bar : (rect?.top ?? bar);
			const bottom = expanded
				? innerHeight
				: (rect?.bottom ?? (project && timeline ? timeline.top : innerHeight));
			const height = Math.max(0, bottom - top);
			const width = expanded ? innerWidth : (rect?.width ?? Math.min(410, innerWidth));
			const left = expanded ? 0 : (rect?.left ?? (document.dir === 'rtl' ? 0 : innerWidth - width));
			tools = !!panel;
			shared =
				!expanded &&
				!!panel &&
				(preference ?? (height >= 455 && (!timeline || bottom > timeline.top + 60)));
			const size = shared
				? height < 410
					? 44
					: Math.max(220, Math.min(height - 180, (height * percent) / 100))
				: height;
			if (previous !== panel) reset();
			previous = panel;
			if (panel) {
				panel.classList.toggle('qc-docked', shared);
				panel.classList.toggle('qc-covered', !expanded && !shared);
				if (shared && panel.style.getPropertyValue('--chat-height') !== size + 'px')
					panel.style.setProperty('--chat-height', size + 'px');
			}
			const y = bottom - size;
			if (
				bounds.left !== left ||
				bounds.top !== y ||
				bounds.width !== width ||
				bounds.height !== size
			)
				bounds = { left, top: y, width, height: size };
			frame = requestAnimationFrame(measure);
		}
		void tick().then(() => {
			if (!stopped) frame = requestAnimationFrame(measure);
		});
		let stopped = false;
		return () => {
			stopped = true;
			cancelAnimationFrame(frame);
			reset();
		};
	});
	return {
		get style() {
			return display.compact
				? ''
				: 'left:' +
						bounds.left +
						'px;top:' +
						bounds.top +
						'px;width:' +
						bounds.width +
						'px;height:' +
						bounds.height +
						'px';
		},
		get full() {
			return full;
		},
		set full(value: boolean) {
			full = value;
		},
		get folded() {
			return shared && bounds.height === 44;
		},
		get shared() {
			return shared;
		},
		get tools() {
			return tools || !!collapsed;
		},
		get ratio() {
			return ratio;
		},
		set ratio(value: number) {
			ratio = value;
		},
		get height() {
			return shared ? (bounds.height * 100) / ratio : bounds.height;
		},
		/** @returns {void} Déploie seulement l'inspecteur demandé. */
		toggle() {
			if (!tools) collapsed?.click();
			split = !shared;
		},
		/** @returns {Promise<void>} Attend le changement d'onglet volontaire. */
		async reveal() {
			full = false;
			await tick();
			split = true;
		}
	};
}
