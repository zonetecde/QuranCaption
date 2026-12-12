import { expect, it, vi } from 'vitest';
import { Project, ProjectDetail } from '$lib/classes';
import { globalState } from '$lib/runes/main.svelte';
import { mouseDrag } from '$lib/services/verticalDrag';
import { ProjectHistoryManager } from '$lib/services/undoRedo/ProjectHistoryManager';

it('keeps preview taps separate from touch drags and commits only the active gesture', () => {
	const originalProject = globalState.currentProject;
	globalState.currentProject = new Project(new ProjectDetail('Touch', ''));
	const begin = vi.spyOn(ProjectHistoryManager, 'begin');
	const commit = vi.spyOn(ProjectHistoryManager, 'commit');
	const applyVertical = vi.fn();
	const element = document.createElement('div');
	document.body.append(element);
	const drag = mouseDrag(element, { applyVertical, getInitialVertical: () => 10 });

	/** Envoie un contact au calque de prévisualisation.
	 * @param {string} type Phase du contact.
	 * @param {number} y Ordonnée du pointeur.
	 * @param {number} [id] Identifiant du doigt.
	 * @returns {void}
	 */
	function contact(type: string, y: number, id = 1): void {
		element.dispatchEvent(
			new PointerEvent(type, {
				bubbles: true,
				pointerType: 'touch',
				isPrimary: id === 1,
				pointerId: id,
				clientY: y
			})
		);
	}

	try {
		contact('pointerdown', 10);
		contact('pointermove', 12);
		contact('pointerup', 12);
		expect(element.dataset.touchSelected).toBe('true');
		expect(begin).not.toHaveBeenCalled();
		vi.useFakeTimers();
		const menu = vi.fn();
		element.addEventListener('contextmenu', menu);
		contact('pointerdown', 10);
		vi.advanceTimersByTime(550);
		contact('pointerup', 10);
		expect(menu).toHaveBeenCalledOnce();
		const release = new TouchEvent('touchend', { cancelable: true });
		element.dispatchEvent(release);
		expect(release.defaultPrevented).toBe(true);
		vi.useRealTimers();
		contact('pointerdown', 10);
		contact('pointermove', 70, 2);
		expect(applyVertical).not.toHaveBeenCalled();
		contact('pointermove', 30);
		expect(applyVertical).toHaveBeenLastCalledWith(30);
		contact('pointercancel', 30);
		contact('pointermove', 70);
		expect(applyVertical).toHaveBeenCalledOnce();
		expect(begin).toHaveBeenCalledOnce();
		expect(commit).toHaveBeenCalledOnce();
		expect(globalState.getVideoPreviewState.showAlignmentGridWhileDragging).toBe(false);
	} finally {
		vi.useRealTimers();
		drag.destroy();
		element.remove();
		globalState.currentProject = originalProject;
		vi.restoreAllMocks();
	}
});
