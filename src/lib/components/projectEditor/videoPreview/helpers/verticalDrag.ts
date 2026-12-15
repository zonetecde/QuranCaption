import type { StyleName } from '$lib/classes/styles';
import {
	editorSignal,
	getProjectSession,
	projectChanged
} from '$lib/editor/session/projectSession';
import type { Project } from '$lib/classes/project/Project';
import type { PreviewGeometry } from './previewGeometry';
import { getSubtitleCollisionElements } from './antiCollision';

export interface VerticalDragOptions {
	project: Project;
	// Mode simple : fonction manuelle
	getInitialVertical?: () => number;
	getInitialHorizontal?: () => number;
	applyVertical?: (value: number) => void;
	applyHorizontal?: (value: number) => void;
	verticalMin?: number;
	verticalMax?: number;
	horizontalMin?: number;
	horizontalMax?: number;
	round?: boolean;
	classWhileDragging?: string;

	// Mode automatique
	target?: string;
	verticalStyleId?: StyleName;
	horizontalStyleId?: StyleName;
}

/**
 * Mesure uniquement le contenu réellement visible d'un élément draggable.
 * @param {HTMLElement} element Élément dont le contenu doit être mesuré.
 * @returns {DOMRect} Rectangle englobant les textes et médias visibles.
 */
function getVisibleContentRect(element: HTMLElement): DOMRect {
	const visibleRects: DOMRect[] = [];
	const elements = [element, ...Array.from(element.querySelectorAll<HTMLElement>('*'))];

	for (const current of elements) {
		let visibilityNode: HTMLElement | null = current;
		let hidden = false;
		while (visibilityNode) {
			const style = getComputedStyle(visibilityNode);
			if (
				style.display === 'none' ||
				style.visibility === 'hidden' ||
				Number(style.opacity) === 0
			) {
				hidden = true;
				break;
			}
			if (visibilityNode === element) break;
			visibilityNode = visibilityNode.parentElement;
		}
		if (hidden) continue;
		for (const child of current.childNodes) {
			if (child.nodeType !== Node.TEXT_NODE || !child.textContent?.trim()) continue;
			const range = document.createRange();
			range.selectNodeContents(child);
			const rect = range.getBoundingClientRect();
			if (rect.width > 0 && rect.height > 0) visibleRects.push(rect);
		}
		if (current.matches('img, svg, canvas, video')) {
			const rect = current.getBoundingClientRect();
			if (rect.width > 0 && rect.height > 0) visibleRects.push(rect);
		}
	}

	if (visibleRects.length === 0) return element.getBoundingClientRect();
	const left = Math.min(...visibleRects.map((rect) => rect.left));
	const top = Math.min(...visibleRects.map((rect) => rect.top));
	const right = Math.max(...visibleRects.map((rect) => rect.right));
	const bottom = Math.max(...visibleRects.map((rect) => rect.bottom));
	return new DOMRect(left, top, right - left, bottom - top);
}

/**
 * Déplace un élément de l'aperçu à la souris ou au toucher.
 * @param {HTMLElement} node Élément rendu dans l'aperçu.
 * @param {VerticalDragOptions} options Propriétés de position à modifier.
 * @returns {{update:(options:VerticalDragOptions)=>void,destroy:()=>void}} Cycle de vie de l'action.
 */
export function mouseDrag(node: HTMLElement, options: VerticalDragOptions) {
	let project: Project;
	let selectedIds: number[] = [];
	let cursor = 0;
	let startY = 0;
	let startX = 0;
	let originVertical = 0;
	let originHorizontal = 0;
	let dragging = false;
	let opts = options;
	let dragStartRect: DOMRect | null = null;
	let snapTargetRects: DOMRect[] = [];
	let previewScaleX = 1;
	let previewScaleY = 1;
	let subtitlePositionDragContainer: HTMLElement | null = null;
	let collisionFrameId: number | null = null;
	let runtimeVerticalOffset = 0;
	let lastVerticalValue = 0;
	let hasMoved = false;
	let isStuckToZero = false; // Pour le sticky behavior horizontal
	const HORIZONTAL_STICK_RANGE = 50; // Zone de stick autour de 0 (-50 à +50)
	const ELEMENT_SNAP_RANGE = 8;

	/**
	 * Affiche les guides correspondant aux axes actuellement accrochés.
	 * @param {number | null} x Position horizontale dans le viewport.
	 * @param {number | null} y Position verticale dans le viewport.
	 * @returns {void}
	 */
	function updateSnapGuides(x: number | null, y: number | null): void {
		const overlay = node.closest<HTMLElement>('#overlay');
		const verticalGuide = document.getElementById('preview-element-snap-x');
		const horizontalGuide = document.getElementById('preview-element-snap-y');
		if (!overlay || !verticalGuide || !horizontalGuide) return;

		const overlayRect = overlay.getBoundingClientRect();
		verticalGuide.style.display = x === null ? 'none' : 'block';
		horizontalGuide.style.display = y === null ? 'none' : 'block';
		if (x !== null) verticalGuide.style.left = `${(x - overlayRect.left) / previewScaleX}px`;
		if (y !== null) horizontalGuide.style.top = `${(y - overlayRect.top) / previewScaleY}px`;
	}

	/**
	 * Retire l'indication visuelle de collision du drag courant.
	 * @returns {void}
	 */
	function clearSubtitleCollisionPreview(): void {
		if (collisionFrameId !== null) cancelAnimationFrame(collisionFrameId);
		collisionFrameId = null;
		subtitlePositionDragContainer
			?.querySelectorAll('.position-drag-collision')
			.forEach((element) => element.classList.remove('position-drag-collision'));
		if (subtitlePositionDragContainer) {
			delete subtitlePositionDragContainer.dataset.positionDragCollision;
		}
	}

	/**
	 * Planifie la détection visuelle après la mise à jour du layout par Svelte.
	 * @returns {void}
	 */
	function scheduleSubtitleCollisionPreview(): void {
		if (!subtitlePositionDragContainer) return;
		if (collisionFrameId !== null) cancelAnimationFrame(collisionFrameId);
		collisionFrameId = requestAnimationFrame(() => {
			collisionFrameId = null;
			clearSubtitleCollisionPreview();
			if (
				!project.content.videoStyle.getStylesOfTarget('global').getEffectiveValue('anti-collision')
			)
				return;

			const spacing =
				Number(
					project.content.videoStyle.getStylesOfTarget('global').getEffectiveValue('spacing')
				) || 0;
			const elements = getSubtitleCollisionElements(subtitlePositionDragContainer!, node, spacing);
			for (const element of elements) element.classList.add('position-drag-collision');
			if (elements.length > 0) {
				subtitlePositionDragContainer!.dataset.positionDragCollision = 'true';
			}
		});
	}

	/**
	 * Applique une valeur au même ensemble de clips pendant tout le geste.
	 * @param {StyleName} style Identifiant de position.
	 * @param {number} value Coordonnée dans la vidéo.
	 * @returns {void}
	 */
	function applyPosition(style: StyleName, value: number): void {
		const styles = project.content.videoStyle.getStylesOfTarget(opts.target!);
		if (styles.getKeyframeTimes(style, selectedIds).length > 0)
			styles.setKeyframe(style, cursor, value, selectedIds);
		else if (selectedIds.length) styles.setStyleForClips(selectedIds, style, value);
		else styles.setStyle(style, value);
	}

	let down: PointerEvent | undefined;
	let frame: ReturnType<PreviewGeometry>;
	const touchTarget = node.closest<HTMLElement>('#overlay') ?? node;

	/** Utilise le même instant pour la sélection et les guides du déplacement.
	 * @param {Event} event Appui transmis par la couche d'interaction.
	 * @returns {void}
	 */
	function previewPress(event: Event): void {
		const detail = (
			event as CustomEvent<{ event: PointerEvent; frame: ReturnType<PreviewGeometry> }>
		).detail;
		if (down) return;
		frame = detail.frame;
		press(detail.event);
		if (!down) frame = undefined;
	}
	let hold: ReturnType<typeof setTimeout> | undefined;
	let lastTap: PointerEvent | undefined;
	let suppressTouchClick = false;
	const originalTouchAction = node.style.touchAction;

	/** Distingue l'appui long du déplacement et laisse la priorité aux poignées.
	 * @param {PointerEvent} event Appui initial.
	 * @returns {void}
	 */
	function press(event: PointerEvent): void {
		if (
			event.button !== 0 ||
			(event.pointerType === 'touch' && !event.isPrimary) ||
			down ||
			(event.target instanceof Element &&
				event.target.closest('.subtitle-resize-handle, .subtitle-resize-edge'))
		)
			return;
		if (!opts.project || !editorSignal(opts.project)) return;
		project = opts.project;
		editorSignal(project)?.addEventListener('abort', cancel, { once: true });
		down = event;
		suppressTouchClick = false;
		document.addEventListener('pointermove', move);
		document.addEventListener('pointerup', release);
		document.addEventListener('pointercancel', release);
		window.addEventListener('blur', cancel);
		if (event.pointerType !== 'touch') {
			event.preventDefault();
			begin(event);
			return;
		}
		hold = setTimeout(() => {
			suppressTouchClick = true;
			finish();
			lastTap = undefined;
			node.dispatchEvent(
				new MouseEvent('contextmenu', {
					bubbles: true,
					cancelable: true,
					clientX: event.clientX,
					clientY: event.clientY
				})
			);
		}, 450);
	}

	/** Évite de rouvrir le menu quand Android émet son propre clic droit.
	 * @param {MouseEvent} event Menu natif.
	 * @returns {void}
	 */
	function preventNativeHold(event: MouseEvent): void {
		if (event instanceof PointerEvent && event.pointerType === 'touch') {
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	}

	/** Empêche le clic de compatibilité de refermer aussitôt le menu ou de doubler l'édition.
	 * @param {TouchEvent} event Relâchement du doigt.
	 * @returns {void}
	 */
	function endTouch(event: TouchEvent): void {
		if (suppressTouchClick && event.cancelable) event.preventDefault();
		suppressTouchClick = false;
	}

	/** Termine le geste propriétaire ou affiche les poignées si le texte a été touché.
	 * @param {PointerEvent} event Fin ou annulation du contact.
	 * @returns {void}
	 */
	function release(event: PointerEvent): void {
		if (event.pointerId !== down?.pointerId) return;
		if (!dragging && event.type === 'pointerup' && event.pointerType === 'touch') {
			node.dataset.touchSelected = 'true';
			document.addEventListener('pointerdown', deselect, true);
			if (
				lastTap &&
				event.timeStamp - lastTap.timeStamp < 350 &&
				Math.hypot(event.clientX - lastTap.clientX, event.clientY - lastTap.clientY) < 24
			) {
				lastTap = undefined;
				suppressTouchClick = true;
				node.dispatchEvent(
					new MouseEvent('dblclick', {
						bubbles: true,
						cancelable: true,
						clientX: event.clientX,
						clientY: event.clientY
					})
				);
			} else lastTap = event;
		} else lastTap = undefined;
		finish(event.type === 'pointercancel');
	}

	/** Garde les poignées visibles jusqu'à un appui hors de la sélection.
	 * @param {PointerEvent} event Nouvel appui.
	 * @returns {void}
	 */
	function deselect(event: PointerEvent): void {
		if (node.contains(event.target as Node)) return;
		delete node.dataset.touchSelected;
		document.removeEventListener('pointerdown', deselect, true);
	}

	/** Démarre une seule transaction à partir des coordonnées de l'appui.
	 * @param {PointerEvent} e Appui initial.
	 * @returns {void}
	 */
	function begin(e: PointerEvent): void {
		getProjectSession(project).history.begin('drag style position');
		selectedIds = project.projectEditorState.stylesEditor.selectedSubtitles.map((s) => s.id);
		cursor = project.projectEditorState.timeline.cursorPosition;
		startY = e.clientY;
		startX = e.clientX;
		isStuckToZero = false;
		hasMoved = false;
		if (frame) {
			const layerId = node.dataset.overlayLayer;
			dragStartRect = frame.layers.find(({ id }) => id === layerId)?.rect ?? null;
			snapTargetRects = frame.layers.filter(({ id }) => id !== layerId).map(({ rect }) => rect);
		} else {
			dragStartRect = getVisibleContentRect(node);
			snapTargetRects = Array.from(
				node.closest('#overlay')?.querySelectorAll<HTMLElement>('[data-preview-draggable]') ?? []
			)
				.filter((element) => {
					const style = getComputedStyle(element);
					return element !== node && element.offsetParent !== null && style.opacity !== '0';
				})
				.map(getVisibleContentRect);
		}
		const overlay = node.closest<HTMLElement>('#overlay');
		if (overlay) {
			const overlayRect = overlay.getBoundingClientRect();
			previewScaleX = overlayRect.width / overlay.offsetWidth || 1;
			previewScaleY = overlayRect.height / overlay.offsetHeight || 1;
		}

		// Mode automatique
		if (opts.target && opts.verticalStyleId) {
			const styles = project.content.videoStyle.getStylesOfTarget(opts.target);
			originVertical = Number(styles.getEffectiveValue(opts.verticalStyleId, selectedIds[0]));
			if (opts.horizontalStyleId)
				originHorizontal = Number(styles.getEffectiveValue(opts.horizontalStyleId, selectedIds[0]));
		} else {
			// Mode manuel
			originVertical = opts.getInitialVertical!();
			if (opts.getInitialHorizontal) {
				originHorizontal = opts.getInitialHorizontal();
			}
		}
		runtimeVerticalOffset =
			opts.target && opts.verticalStyleId === 'vertical-position'
				? Number.parseFloat(getComputedStyle(node).getPropertyValue('--reactive-y-position')) || 0
				: 0;
		lastVerticalValue = originVertical;

		dragging = true;
		const isPositionDrag = [opts.verticalStyleId, opts.horizontalStyleId].some(
			(styleId) => styleId === 'vertical-position' || styleId === 'horizontal-position'
		);
		if (opts.target && isPositionDrag) {
			subtitlePositionDragContainer = node.closest<HTMLElement>('#subtitles-container');
			if (subtitlePositionDragContainer) {
				subtitlePositionDragContainer.dataset.positionDragTarget = opts.target;
			}
		}
		project.projectEditorState.videoPreview.showAlignmentGridWhileDragging = true;
		const cls = opts.classWhileDragging || 'dragging-vertical';
		node.classList.add(cls);
	}

	/** Applique la position du pointeur dans le repère du projet.
	 * @param {PointerEvent} e Déplacement courant.
	 * @returns {void}
	 */
	function move(e: PointerEvent): void {
		if (!down || down.pointerId !== e.pointerId) return;
		if (!dragging) {
			if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 6) return;
			clearTimeout(hold);
			suppressTouchClick = true;
			begin(down);
		}
		project.projectEditorState.videoPreview.showAlignmentGridWhileDragging = true;

		// Gestion du drag vertical
		// Le moteur natif reçoit des coordonnées de projet, le pointeur des pixels du viewport.
		const native = location.pathname !== '/exporter';
		const deltaY = (e.clientY - startY) / (native ? previewScaleY : 1);
		const deltaX = (e.clientX - startX) / (native ? previewScaleX : 1);
		let snappedDeltaY = deltaY;
		let snappedDeltaX = deltaX;
		let snappedGuideY: number | null = null;
		let snappedGuideX: number | null = null;
		if (dragStartRect) {
			let closestY = ELEMENT_SNAP_RANGE;
			let closestX = ELEMENT_SNAP_RANGE;
			const draggedCenterY = dragStartRect.top + dragStartRect.height / 2;
			const draggedCenterX = dragStartRect.left + dragStartRect.width / 2;
			for (const targetRect of snapTargetRects) {
				const targetCenterY = targetRect.top + targetRect.height / 2;
				const targetCenterX = targetRect.left + targetRect.width / 2;
				const yDistance = targetCenterY - (draggedCenterY + deltaY * previewScaleY);
				if (Math.abs(yDistance) < closestY) {
					closestY = Math.abs(yDistance);
					snappedDeltaY = deltaY + yDistance / previewScaleY;
					snappedGuideY = targetCenterY;
				}
				const xDistance = targetCenterX - (draggedCenterX + deltaX * previewScaleX);
				if (Math.abs(xDistance) < closestX) {
					closestX = Math.abs(xDistance);
					snappedDeltaX = deltaX + xDistance / previewScaleX;
					snappedGuideX = targetCenterX;
				}
			}
		}
		updateSnapGuides(snappedGuideX, snappedGuideY);
		let verticalVal = originVertical + snappedDeltaY;

		// Mode automatique pour le vertical
		if (opts.target && opts.verticalStyleId) {
			const style = project.content.videoStyle
				.getStylesOfTarget(opts.target)
				.findStyle(opts.verticalStyleId)!;
			if (typeof style.valueMin === 'number') verticalVal = Math.max(style.valueMin, verticalVal);
			if (typeof style.valueMax === 'number') verticalVal = Math.min(style.valueMax, verticalVal);
		} else {
			// Mode manuel
			if (typeof opts.verticalMin === 'number')
				verticalVal = Math.max(opts.verticalMin, verticalVal);
			if (typeof opts.verticalMax === 'number')
				verticalVal = Math.min(opts.verticalMax, verticalVal);
		}

		if (opts.round !== false) verticalVal = Math.round(verticalVal);
		lastVerticalValue = verticalVal;
		hasMoved = true;

		// Application du vertical
		if (opts.target && opts.verticalStyleId) {
			applyPosition(opts.verticalStyleId, verticalVal);
		} else {
			opts.applyVertical!(verticalVal);
		}

		// Gestion du drag horizontal (si activé)
		if (opts.horizontalStyleId || opts.applyHorizontal) {
			let horizontalVal = originHorizontal + snappedDeltaX;

			// Sticky behavior près de zéro
			// Si la valeur est dans la zone de stick (-50 à +50), on stick à 0
			if (snappedGuideX === null && Math.abs(horizontalVal) <= HORIZONTAL_STICK_RANGE) {
				// Si on n'était pas encore stuck, on devient stuck
				if (!isStuckToZero) {
					isStuckToZero = true;
				}
				horizontalVal = 0;
			} else {
				// Si on sort de la zone de stick, on n'est plus stuck
				isStuckToZero = false;
			}

			// Mode automatique pour l'horizontal
			if (opts.target && opts.horizontalStyleId) {
				const style = project.content.videoStyle
					.getStylesOfTarget(opts.target)
					.findStyle(opts.horizontalStyleId)!;
				if (typeof style.valueMin === 'number')
					horizontalVal = Math.max(style.valueMin, horizontalVal);
				if (typeof style.valueMax === 'number')
					horizontalVal = Math.min(style.valueMax, horizontalVal);
			} else {
				// Mode manuel
				if (typeof opts.horizontalMin === 'number')
					horizontalVal = Math.max(opts.horizontalMin, horizontalVal);
				if (typeof opts.horizontalMax === 'number')
					horizontalVal = Math.min(opts.horizontalMax, horizontalVal);
			}

			if (opts.round !== false) horizontalVal = Math.round(horizontalVal);

			// Application de l'horizontal
			if (opts.target && opts.horizontalStyleId) {
				applyPosition(opts.horizontalStyleId, horizontalVal);
			} else if (opts.applyHorizontal) {
				opts.applyHorizontal(horizontalVal);
			}
		}

		// Déclenche un refresh si nécessaire pour certains styles
		if (
			!subtitlePositionDragContainer &&
			(opts.verticalStyleId === 'vertical-position' ||
				opts.verticalStyleId === 'horizontal-position' ||
				opts.horizontalStyleId === 'vertical-position' ||
				opts.horizontalStyleId === 'horizontal-position')
		) {
			projectChanged(project, 'style');
		}
		scheduleSubtitleCollisionPreview();
	}

	/** Termine l'édition même en cas de perte du pointeur ou de changement de clip.
	 * @returns {void}
	 */
	function cancel(): void {
		finish(true);
	}

	/** @param {boolean} [cancelled] Annulation système ou fin de session.
	 * @returns {void} */
	function finish(cancelled = false): void {
		if (!down) return;
		editorSignal(project)?.removeEventListener('abort', cancel);
		down = undefined;
		frame = undefined;
		clearTimeout(hold);
		document.removeEventListener('pointermove', move);
		document.removeEventListener('pointerup', release);
		document.removeEventListener('pointercancel', release);
		window.removeEventListener('blur', cancel);
		if (!dragging) return;
		dragging = false;
		if (
			!cancelled &&
			hasMoved &&
			runtimeVerticalOffset !== 0 &&
			opts.target &&
			opts.verticalStyleId === 'vertical-position'
		) {
			const style = project.content.videoStyle
				.getStylesOfTarget(opts.target)
				.findStyle(opts.verticalStyleId)!;
			let committedVertical = lastVerticalValue + runtimeVerticalOffset;
			if (typeof style.valueMin === 'number') {
				committedVertical = Math.max(style.valueMin, committedVertical);
			}
			if (typeof style.valueMax === 'number') {
				committedVertical = Math.min(style.valueMax, committedVertical);
			}
			if (opts.round !== false) committedVertical = Math.round(committedVertical);
			applyPosition(opts.verticalStyleId, committedVertical);
			node.style.setProperty('--reactive-y-position', '0px');
		}
		project.projectEditorState.videoPreview.showAlignmentGridWhileDragging = false;
		updateSnapGuides(null, null);
		const cls = opts.classWhileDragging || 'dragging-vertical';
		node.classList.remove(cls);
		clearSubtitleCollisionPreview();
		const { history } = getProjectSession(project);
		if (cancelled) history.cancel();
		else history.commit();
		if (subtitlePositionDragContainer) {
			delete subtitlePositionDragContainer.dataset.positionDragTarget;
			if (!cancelled) subtitlePositionDragContainer.dataset.positionDragCommit = 'true';
			subtitlePositionDragContainer = null;
			projectChanged(project, 'style');
		}
	}

	node.dataset.previewDraggable = 'true';
	node.style.touchAction = 'none';
	node.addEventListener('pointerdown', press);
	node.addEventListener('previewpress', previewPress);
	touchTarget.addEventListener('touchend', endTouch, { passive: false });
	node.addEventListener('contextmenu', preventNativeHold, true);
	if (!node.style.cursor) node.style.cursor = 'move';

	return {
		update(newOptions: VerticalDragOptions) {
			if (down && newOptions.project !== project) cancel();
			opts = newOptions;
		},
		destroy() {
			cancel();
			delete node.dataset.previewDraggable;
			delete node.dataset.touchSelected;
			node.style.touchAction = originalTouchAction;
			document.removeEventListener('pointerdown', deselect, true);
			node.removeEventListener('pointerdown', press);
			node.removeEventListener('previewpress', previewPress);
			touchTarget.removeEventListener('touchend', endTouch);
			node.removeEventListener('contextmenu', preventNativeHold, true);
		}
	};
}
