import { describe, expect, it } from 'vitest';
import type { BatchProjectItem } from '$lib/classes/project/Batch';
import { BatchWorkspaceWorkflow, targets } from '$lib/services/batch/BatchWorkspaceWorkflow.svelte';

describe('BatchWorkspaceWorkflow', () => {
	it('autorise une seule opération Batch à la fois', () => {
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

	it('identifie uniquement les opérations globales', () => {
		const workflow = new BatchWorkspaceWorkflow();

		workflow.begin('style');
		expect(workflow.isGlobalOperationActive()).toBe(true);

		workflow.finish('style');
		workflow.begin('translation');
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
