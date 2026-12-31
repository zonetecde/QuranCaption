import { describe, expect, it } from 'vitest';
import type { BatchProjectItem } from '$lib/classes/project/Batch';
import { BatchWorkspaceWorkflow, targets } from '$lib/services/batch/BatchWorkspaceWorkflow.svelte';

describe('BatchWorkspaceWorkflow', () => {
	it('protège les opérations qui réservent tout le lot', () => {
		const workflow = new BatchWorkspaceWorkflow();

		expect(workflow.begin('media')).toBe(true);
		expect(workflow.begin('export')).toBe(false);
		expect(workflow.isActive('media')).toBe(true);
		expect(workflow.activeOperation).toBe('media');
	});

	it('ne libère pas le verrou depuis une autre opération', () => {
		const workflow = new BatchWorkspaceWorkflow();

		workflow.begin('segmentation');
		workflow.finish('media');
		expect(workflow.activeOperation).toBe('segmentation');

		workflow.finish('segmentation');
		expect(workflow.activeOperation).toBeNull();
	});

	it('libère chaque projet après la dernière opération qui le réserve', () => {
		const flow = new BatchWorkspaceWorkflow();
		expect(flow.begin('segmentation', [1, 2])).toBe(true);
		expect(flow.canOpen(3)).toBe(true);
		expect(flow.canOpen(1)).toBe(false);
		flow.release('segmentation', 1);
		expect(flow.canOpen(1)).toBe(true);
		expect(flow.begin('addEdition', [1, 2])).toBe(true);
		expect(flow.begin('addEdition', [2])).toBe(false);
		expect(flow.begin('delete')).toBe(false);
		expect(flow.canOpen(1)).toBe(false);
		flow.release('addEdition', 1);
		expect(flow.canOpen(1)).toBe(true);
		flow.finish('segmentation');
		expect(flow.canOpen(2)).toBe(false);
		flow.finish('addEdition');
		expect(flow.canOpen(2)).toBe(true);
		expect(flow.begin('delete')).toBe(true);
		expect(flow.canOpen(1)).toBe(false);
	});

	it('ordonne les actions par projet et laisse les autres lignes avancer', async () => {
		const flow = new BatchWorkspaceWorkflow();
		const rows = [1, 2, 3].map((projectId) => ({ projectId })) as BatchProjectItem[];
		expect(flow.begin('media', [1, 2])).toBe(true);
		expect(flow.begin('style', [2, 3])).toBe(true);
		expect(flow.begin('export', [1, 2, 3])).toBe(true);
		expect(flow.begin('delete')).toBe(false);
		expect(await flow.takeReady('style', rows.slice(1))).toBe(rows[2]);
		const remaining = [...rows];
		const next = flow.takeReady('export', remaining);
		flow.release('media', 2);
		flow.release('style', 3);
		expect(await next).toBe(rows[2]);
		flow.release('export', 3);
		expect(flow.canOpen(3)).toBe(true);
		expect(flow.canOpen(2)).toBe(false);
		flow.finish('style');
		expect(await flow.takeReady('export', remaining)).toBe(rows[1]);
		flow.finish('media');
		expect(await flow.takeReady('export', remaining)).toBe(rows[0]);
	});

	it('identifie uniquement les opérations globales', () => {
		const workflow = new BatchWorkspaceWorkflow();

		workflow.begin('delete');
		expect(workflow.isGlobalOperationActive()).toBe(true);

		workflow.finish('delete');
		workflow.begin('translation', [1]);
		expect(workflow.isGlobalOperationActive()).toBe(false);
	});

	it('centralise la sélection des projets affichés', () => {
		const workflow = new BatchWorkspaceWorkflow();
		const projects = [
			{ projectId: 1, media: { status: 'pending' } },
			{ projectId: 2, media: { status: 'pending' } }
		] as BatchProjectItem[];

		workflow.toggleProject(1);
		expect(workflow.getSelectedProjects(projects)).toEqual([projects[0]]);

		workflow.toggleAllProjects(projects);
		expect(workflow.areAllProjectsSelected(projects)).toBe(true);

		workflow.toggleAllProjects(projects);
		expect(workflow.selectedProjectIds.size).toBe(0);
	});

	it('conserve les sélections hors filtre sans inclure les échecs hors portée', () => {
		const flow = new BatchWorkspaceWorkflow();
		const items = Array.from({ length: 30 }, (_, i) => ({
			projectId: i,
			media: { status: i === 29 ? 'failed' : 'completed' },
			segmentation: { status: i === 29 ? 'needs_review' : 'auto_verified' }
		})) as BatchProjectItem[];
		const visible = items.slice(0, 29);
		expect(targets(items, visible, flow.selectedProjectIds, 'selection')).toHaveLength(0);
		flow.toggleAllProjects(visible);
		expect(targets(items, visible, flow.selectedProjectIds, 'selection')).toEqual(visible);
		flow.toggleAllProjects(visible.slice(0, 1));
		expect(flow.selectedProjectIds.size).toBe(28);
		expect(targets(items, visible, flow.selectedProjectIds, 'filtered')).toEqual(visible);
		expect(targets(items, visible, flow.selectedProjectIds, 'all')).toEqual(items);
	});
});
