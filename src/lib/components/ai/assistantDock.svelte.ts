import { ProjectEditorTabs } from '$lib/classes/enums';
import { workspaceWidths } from '$lib/constants/projectEditor';
import { display } from '$lib/runes/display.svelte';
import { globalState } from '$lib/runes/globalState.svelte';
import { tick } from 'svelte';

/** @param {() => boolean} visible Conversation ouverte. @returns {object} Position temporaire dans la colonne visible de l'éditeur. */
export function assistantDock(visible: () => boolean) {
	let full = $state(false);
	let mode = $state<'beside' | 'shared' | 'cover'>('beside');
	let preferred = $state(Number(localStorage.getItem('qc.chat.width')));
	let draft = $state<number>();
	let ratio = $state(Number(localStorage.getItem('qc.chat.ratio')) || 45);
	let bounds = $state({ left: 0, top: 0, width: 0, height: 0 });
	let tools = $state(false);
	let collapsed = $state<HTMLButtonElement>();
	let shared = $state(false);
	let extendChat = $state(false);
	const tab = $derived(globalState.currentProject?.projectEditorState.currentTab);
	const sideBySide = $derived(!full && (!tab || mode === 'beside'));
	const maxWidth = $derived.by(() => {
		const layout = globalState.settings?.persistentUiState.projectEditorLayout;
		if (!tab || !layout) return Math.max(250, Math.min(560, display.width - 640));
		const grid = workspaceWidths(layout, display.width);
		return Math.max(250, Math.min(560, display.width - grid.left - grid.right - 320));
	});
	const sideWidth = $derived(Math.min(maxWidth, draft ?? (preferred || (tab ? 350 : 410))));
	$effect(() => {
		localStorage.setItem('qc.chat.ratio', String(ratio));
	});
	$effect(() => {
		if (!visible() || display.compact) {
			full = false;
			mode = 'beside';
			shared = false;
			extendChat = false;
			return;
		}
		const project = globalState.currentProject;
		const active = tab;
		const expanded = full;
		const preference = mode === 'shared';
		const percent = ratio;
		const beside = sideBySide;
		const main = document.querySelector<HTMLElement>('[data-display] > main');
		let previous: HTMLElement | undefined;
		let frame = 0;
		/** @returns {void} Restaure les dimensions sans écrire les préférences de montage. */
		function reset() {
			if (previous) {
				previous.style.removeProperty('--chat-height');
				if (previous.matches('button.panel-end')) previous.style.removeProperty('width');
				previous.classList.remove('qc-docked', 'qc-covered', 'qc-above-timeline');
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
				? (document.querySelector<HTMLButtonElement>('button.panel-end:not(.ai-dock *)') ??
					undefined)
				: undefined;
			const slot = panel ?? collapsed;
			if (previous !== slot) reset();
			previous = slot;
			if (slot && slot === collapsed && !expanded && !beside) {
				const layout = globalState.settings!.persistentUiState.projectEditorLayout;
				const width = workspaceWidths(layout, display.width).right + 'px';
				if (slot.style.width !== width) slot.style.width = width;
			}
			const rect = slot?.getBoundingClientRect();
			const timeline = document.querySelector('.timeline-bottom')?.getBoundingClientRect();
			const top = expanded || beside ? bar : (rect?.top ?? bar);
			const bottom =
				expanded || beside
					? innerHeight
					: (rect?.bottom ?? (project && timeline ? timeline.top : innerHeight));
			extendChat =
				active === ProjectEditorTabs.SubtitlesEditor && !!timeline && bottom <= timeline.top;
			const height = Math.max(0, bottom - top);
			const width = expanded
				? innerWidth
				: beside
					? sideWidth
					: (rect?.width ?? Math.min(410, innerWidth));
			if (main && beside && main.style.marginInlineEnd !== width + 'px')
				main.style.marginInlineEnd = width + 'px';
			const left = expanded
				? 0
				: !beside && rect
					? rect.left
					: document.dir === 'rtl'
						? 0
						: innerWidth - width;
			tools = !!panel;
			shared = !expanded && !!panel && preference;
			const size = shared
				? height < 410
					? 44
					: Math.max(220, Math.min(height - 180, (height * percent) / 100))
				: height;
			if (slot) {
				slot.classList.toggle('qc-above-timeline', extendChat);
				slot.classList.toggle('qc-docked', shared);
				slot.classList.toggle('qc-covered', !expanded && !shared && !beside);
				if (shared && slot.style.getPropertyValue('--chat-height') !== size + 'px')
					slot.style.setProperty('--chat-height', size + 'px');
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
			if (beside && main) main.style.removeProperty('margin-inline-end');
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
		/** @returns {string | undefined} Prolonge seulement le chat sous la limite de l’inspecteur. */
		get chatHeight() {
			return extendChat ? 'calc(100dvh - ' + bounds.top + 'px)' : undefined;
		},
		get full() {
			return full;
		},
		set full(value: boolean) {
			full = value;
		},
		get folded() {
			return shared && !extendChat && bounds.height === 44;
		},
		get beside() {
			return sideBySide;
		},
		get maxWidth() {
			return maxWidth;
		},
		get width() {
			return sideWidth;
		},
		set width(value: number) {
			draft = value;
		},
		get reducing() {
			return draft !== undefined && draft < 250;
		},
		/** @param {boolean} cancelled Geste interrompu. @returns {void} Conserve la dernière largeur déployée. */
		finishResize(cancelled: boolean) {
			if (!cancelled && draft !== undefined && !this.reducing) {
				preferred = draft;
				localStorage.setItem('qc.chat.width', String(preferred));
			}
			draft = undefined;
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
		openInspector() {
			if (!tools) collapsed?.click();
			mode = 'beside';
		},
		/** @returns {void} Bascule entre le partage de la colonne et la conversation seule. */
		toggle() {
			if (!tools) collapsed?.click();
			mode = shared ? 'cover' : 'shared';
		},
		/** @returns {Promise<void>} Attend le changement d'onglet volontaire. */
		async reveal() {
			await tick();
			if (!sideBySide) this.openInspector();
		}
	};
}
