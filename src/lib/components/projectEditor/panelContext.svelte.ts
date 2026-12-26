/** État temporaire propre au projet, hors historique et sérialisation. */
const panels = new WeakMap<object, Map<string, PanelContext>>();
type PanelContext = {
	query: string;
	hover: boolean;
	favorites: boolean;
	grid: boolean;
	scroll: number;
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
