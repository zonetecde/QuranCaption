import { MediaQuery } from 'svelte/reactivity';
import { innerHeight, innerWidth } from 'svelte/reactivity/window';

class Display {
	// Même seuil que lg dans Tailwind, indépendamment du périphérique d'entrée.
	private readonly narrowViewport = new MediaQuery('(width < 64rem)');
	private readonly coarsePointer = new MediaQuery('(any-pointer: coarse)');
	width = $derived(innerWidth.current ?? 0);
	height = $derived(innerHeight.current ?? 0);
	defaultLeftPanelWidth = $derived(
		this.width <= 1080 ? 224 : this.width <= 1250 ? 242 : Math.min(390, this.width * 0.21)
	);
	// Le clavier réduit la zone visible sans devoir remplacer le layout de l'éditeur.
	compact = $derived(this.narrowViewport.current);
	mode = $derived<'compact' | 'expanded'>(this.compact ? 'compact' : 'expanded');
	orientation = $derived<'landscape' | 'portrait'>(
		this.width > this.height ? 'landscape' : 'portrait'
	);
	hasTouch = $derived(this.coarsePointer.current);
	// Les cibles tactiles restent disponibles sur une tablette avec souris.
	touchControls = $derived(this.compact || this.hasTouch);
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
