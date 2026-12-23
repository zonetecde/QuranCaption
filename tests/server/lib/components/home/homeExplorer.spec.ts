import { expect, it } from 'vitest';
import { ProjectDetail } from '$lib/classes/project/ProjectDetail.svelte';
import {
	projectPeople,
	filterProjectsForSelection,
	filterStandaloneProjects
} from '$lib/components/home/homeExplorer';

it('keeps speakers, reciters, favorites and batch children distinct', () => {
	const a = new ProjectDetail('A', 'Voice');
	const b = new ProjectDetail('B', 'Voice', undefined, undefined, null, null, 'speech');
	const c = new ProjectDetail('C', 'Voice', undefined, undefined, 12);
	b.starred = true;
	const projects = filterStandaloneProjects([a, b, c]);
	expect(projects).toEqual([a, b]);
	expect(projectPeople(projects, 'speech')).toEqual([
		{ kind: 'speech', reciter: 'Voice', count: 1 }
	]);
	expect(filterProjectsForSelection(projects, { kind: 'recitation', reciter: 'Voice' })).toEqual([
		a
	]);
	expect(filterProjectsForSelection(projects, { kind: 'starred' })).toEqual([b]);
	expect(filterProjectsForSelection(projects, { kind: 'batches' })).toEqual([]);
});
