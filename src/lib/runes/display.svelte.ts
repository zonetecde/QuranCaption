import { MediaQuery } from 'svelte/reactivity';
import { innerHeight, innerWidth } from 'svelte/reactivity/window';

class Display {
	private readonly coarsePointer = new MediaQuery('(pointer: coarse)');
	width = $derived(innerWidth.current ?? 0);
	height = $derived(innerHeight.current ?? 0);
	// Le clavier réduit la zone visible sans devoir remplacer le layout de l'éditeur.
	mode = $derived<'compact' | 'expanded'>(this.width < 1024 ? 'compact' : 'expanded');
	orientation = $derived<'landscape' | 'portrait'>(
		this.width > this.height ? 'landscape' : 'portrait'
	);
	touchControls = $derived(this.coarsePointer.current || this.mode === 'compact');
	visibleHeight = $state<number>();

	/**
	 * Suit la zone réellement visible de la fenêtre principale.
	 * @returns {() => void} Désabonnement à la fermeture de la page.
	 */
	observeViewport(): () => void {
		const viewport = window.visualViewport;
		/** Actualise la hauteur utile après ouverture du clavier. @returns {void} */
		const update = () => {
			this.visibleHeight = viewport ? Math.round(viewport.height) : undefined;
		};
		update();
		viewport?.addEventListener('resize', update);
		return () => viewport?.removeEventListener('resize', update);
	}
}

export const display = new Display();
