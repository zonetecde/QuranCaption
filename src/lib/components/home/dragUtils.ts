import { ALL_PROJECTS_SELECTION, type ExplorerSelection } from './homeExplorer';

export type DragPointer = {
	x: number;
	y: number;
};

/**
 * Keeps drag-preview coordinates serializable and independent from the full event object.
 */
export function getDragPointerPosition(
	event: Pick<PointerEvent, 'clientX' | 'clientY'>
): DragPointer {
	return {
		x: event.clientX,
		y: event.clientY
	};
}

/**
 * Reads the logical explorer node id from the hovered DOM node, if any.
 */
export function getExplorerNodeIdFromElement(element: Element | null): string | null {
	const node = element?.closest('[data-explorer-node]');
	return node instanceof HTMLElement ? (node.dataset.explorerNode ?? null) : null;
}

/**
 * Converts serialized node ids back to the selection model used by the homepage.
 */
export function getExplorerSelectionFromNodeId(
	nodeId: string | null | undefined
): ExplorerSelection | null {
	if (nodeId === 'all') return ALL_PROJECTS_SELECTION;
	for (const kind of ['speech', 'recitation'] as const) {
		if (nodeId?.startsWith(kind + ':')) return { kind, reciter: nodeId.slice(kind.length + 1) };
	}

	return null;
}

/**
 * Convenience helper for pointer-up handling on the homepage.
 */
export function getExplorerSelectionFromElement(element: Element | null): ExplorerSelection | null {
	return getExplorerSelectionFromNodeId(getExplorerNodeIdFromElement(element));
}
