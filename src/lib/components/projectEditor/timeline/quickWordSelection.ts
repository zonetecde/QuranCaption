type WordSelection = {
	start: (index: number, event: MouseEvent) => void;
	extend: (index: number) => void;
	finish: () => void;
};

/**
 * Étend une sélection dans l'éditeur rapide malgré la capture implicite du doigt par le premier mot.
 * Le défilement vertical reste natif et n'engage pas d'édition.
 * @param {HTMLElement} node Groupe de mots d'un même texte.
 * @param {WordSelection} selection Commandes du sélecteur.
 * @returns {{destroy:()=>void}|undefined} Nettoyage des contacts de l'éditeur rapide.
 */
export function quickWordSelection(node: HTMLElement, selection: WordSelection) {
	if (!node.closest('[data-quick-editor]')) return;
	const events = new AbortController();
	const options = { signal: events.signal };
	let press: PointerEvent | undefined;
	let first = 0;
	let last = 0;
	let active = false;

	node.addEventListener(
		'pointerdown',
		(event) => {
			if (event.pointerType !== 'touch' || !event.isPrimary || !(event.target instanceof Element))
				return;
			const word = event.target.closest<HTMLElement>('[data-word-index]');
			if (!word) return;
			event.preventDefault();
			press = event;
			first = last = Number(word.dataset.wordIndex);
		},
		options
	);
	node.addEventListener(
		'pointermove',
		(event) => {
			if (!press || press.pointerId !== event.pointerId) return;
			// Un début de balayage vertical doit pouvoir faire défiler le texte.
			if (!active && Math.abs(event.clientX - press.clientX) < 6) return;
			const word = document
				.elementFromPoint(event.clientX, event.clientY)
				?.closest<HTMLElement>('[data-word-index]');
			if (!word || !node.contains(word)) return;
			const index = Number(word.dataset.wordIndex);
			if (index === last) return;
			if (!active) selection.start(first, press);
			active = true;
			last = index;
			selection.extend(index);
		},
		options
	);
	/** Valide une plage glissée ou un simple appui, une seule fois.
	 * @param {PointerEvent} event Fin ou annulation du contact.
	 * @returns {void}
	 */
	function finish(event: PointerEvent): void {
		if (!press || press.pointerId !== event.pointerId) return;
		if (!active && event.type === 'pointerup') selection.start(first, press);
		if (active || event.type === 'pointerup') selection.finish();
		active = false;
		press = undefined;
	}
	node.addEventListener('pointerup', finish, options);
	node.addEventListener('pointercancel', finish, options);
	return {
		/** Libère les écouteurs en quittant l'éditeur. @returns {void} */
		destroy() {
			events.abort();
			if (active) selection.finish();
		}
	};
}
