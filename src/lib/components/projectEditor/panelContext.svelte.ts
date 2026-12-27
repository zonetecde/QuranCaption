import { untrack } from 'svelte';

/** État temporaire propre au projet, hors historique et sérialisation. */
const panels = new WeakMap<object, Map<string, PanelContext>>();
type PanelContext = {
	dragCamera?: import('$lib/core/cameraMotion').CameraMotion;
	query: string;
	hover: boolean;
	favorites: boolean;
	grid: boolean;
	scroll: number;
	criteria?: string;
	/** true pour le catalogue, false pour les réglages, indéfini pour le choix automatique. */
	gallery?: boolean;
	limit?: number;
	selected: number[];
	follow: boolean;
	collapsed?: boolean;
	sizes?: number[];
};
/** @param {object} owner Projet ou état de l’éditeur. @param {string} key Vue. @returns {PanelContext} Contexte de la vue. */
export function panelContext(owner: object, key: string): PanelContext {
	let contexts = panels.get(owner);
	if (!contexts) {
		contexts = new Map();
		panels.set(owner, contexts);
	}
	const existing = contexts.get(key);
	if (existing) return existing;
	const context = $state<PanelContext>({
		query: '',
		hover: true,
		favorites: false,
		grid: false,
		scroll: 0,
		selected: [],
		follow: true
	});
	contexts.set(key, context);
	return context;
}
/**
 * @param {() => PanelContext} memory Contexte du projet courant.
 * @param {() => readonly {id: number}[]} results Passages filtrés.
 * @param {() => HTMLElement | null} container Liste montée.
 * @param {() => string} filters Critères de la liste.
 * @param {() => boolean} [fromEnd] Position de départ du discours sur ordinateur.
 * @returns {{readonly limit: number, center: (id:number|null)=>void|(()=>void), more: (event:Event)=>void}} Fenêtre paginée commune.
 */
export function passageWindow(
	memory: () => PanelContext,
	results: () => readonly { id: number }[],
	container: () => HTMLElement | null,
	filters: () => string,
	fromEnd?: () => boolean
) {
	const page = 80;
	let last: number | null = null;
	let centeredAt = 0;
	$effect(() => {
		const state = memory();
		const node = container();
		const criteria = filters();
		if (!node || state.criteria === criteria) return;
		const initial = state.criteria === undefined;
		last = null;
		state.criteria = criteria;
		state.limit = page;
		state.scroll = initial && fromEnd?.() ? node.scrollHeight : 0;
		node.scrollTop = state.scroll;
	});
	return {
		/** @returns {number} Nombre maximal de lignes affichées. */
		get limit() {
			return memory().limit ?? page;
		},
		/** @param {number|null} id Passage en lecture, ou sélection à l’arrêt.
		 * @returns {void|(()=>void)} Annule le centrage si le curseur avance ou si le suivi s’arrête. */
		center(id: number | null) {
			const node = container();
			if (!memory().follow || !node || id === null) {
				last = null;
				centeredAt = 0;
				return;
			}
			if (last === id) return;
			untrack(() => {
				const rows = results();
				const index = rows.findIndex((clip) => clip.id === id);
				const state = memory();
				if (index >= (state.limit ?? page)) state.limit = Math.min(rows.length, index + page);
			});
			const timer = setTimeout(
				() => {
					const target = node.querySelector<HTMLElement>(
						`[data-subtitle-id="${id}"],[data-transcript-id="${id}"]`
					);
					if (!target) return;
					last = id;
					centeredAt = Date.now();
					const distance = target.offsetTop - node.scrollTop - node.clientHeight / 2;
					target.scrollIntoView({
						block: 'center',
						behavior: Math.abs(distance) < 500 ? 'smooth' : 'instant'
					});
				},
				Math.max(0, 250 - (Date.now() - centeredAt))
			);
			return () => clearTimeout(timer);
		},
		/** @param {Event} event Défilement à proximité de la fin de liste. @returns {void} */
		more(event: Event) {
			const node = event.currentTarget as HTMLElement;
			if (node.scrollTop + node.clientHeight < node.scrollHeight - 600) return;
			const state = memory();
			const current = state.limit ?? page;
			const length = results().length;
			if (current < length) state.limit = Math.min(current + page, length);
		}
	};
}

/** @param {HTMLElement} node Zone défilante. @param {PanelContext} context Vue. @returns {{update:(next:PanelContext)=>void,destroy:()=>void}} Restaure la position lors du retour dans une vue. */
export function rememberScroll(node: HTMLElement, context: PanelContext) {
	let frame = 0;
	/** @returns {void} Attend que la liste soit rendue. */
	function restore() {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(() => {
			node.scrollTop = context.scroll;
			frame = 0;
		});
	}
	restore();
	/** @returns {void} Enregistre la position avant que le DOM soit masqué ou retiré. */
	function remember(): void {
		if (!frame && node.isConnected && node.clientHeight) context.scroll = node.scrollTop;
	}
	node.addEventListener('scroll', remember, { passive: true });
	return {
		update(next: PanelContext) {
			if (next === context) return;
			remember();
			context = next;
			restore();
		},
		destroy() {
			node.removeEventListener('scroll', remember);
			remember();
			cancelAnimationFrame(frame);
		}
	};
}
