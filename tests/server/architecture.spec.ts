import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { expect, it } from 'vitest';

it('checks domain boundaries, runtime reexports and missing entry points', () => {
	const cwd = mkdtempSync(join(tmpdir(), 'qc-architecture-'));
	const script = resolve('scripts/check-architecture.js');
	/** Écrit un module du graphe isolé.
	 * @param {string} file Chemin sous src/lib.
	 * @param {string} source Contenu du module.
	 * @returns {void}
	 */
	function moduleFile(file: string, source = '') {
		const full = join(cwd, 'src/lib', file);
		mkdirSync(dirname(full), { recursive: true });
		writeFileSync(full, source);
	}
	try {
		for (const path of [
			'editor/session/projectFile.ts',
			'editor/timeline/transitionPlan.ts',
			'runes/globalState.svelte.ts',
			'classes/styles/index.ts',
			'classes/timeline/tracks/index.ts',
			'classes/serialization/ClassRegistry.ts'
		])
			moduleFile(path);
		moduleFile('render/test.ts', "import type { Foo } from '../services/foo.js';");
		moduleFile('services/foo.ts', "export * from '$lib/runes/globalState.svelte.js';");
		const clean = spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });
		expect(clean.status, clean.stderr).toBe(0);
		moduleFile('render/test.ts', "export * from '../services/foo.js';");
		moduleFile('editor/media/example.ts', 'globalState.currentProject;');
		moduleFile('classes/timeline/tracks/newTrack.ts', 'projectEditorState.selection;');
		moduleFile('services/segmentation/example.ts', "import 'svelte-5-french-toast';");
		moduleFile('core/test.ts', "import '@tauri-apps/api/core';");
		moduleFile('render/ipc.ts', "import('@tauri-apps/api/path');");
		moduleFile('classes/project/test.ts', "import '$lib/classes';");
		moduleFile('services/a.ts', "import './b';");
		moduleFile('services/b.ts', "import './a';");
		moduleFile('services/missing.ts', "import '$lib/notFound';");
		rmSync(join(cwd, 'src/lib/classes/serialization/ClassRegistry.ts'));
		const invalid = spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });
		expect(invalid.status).toBe(1);
		for (const violation of [
			'render/test.ts -> src/lib/services/foo.ts -> src/lib/runes/globalState.svelte.ts',
			'example.ts reads globalState',
			'newTrack.ts depends on the active editor',
			'example.ts imports svelte-5-french-toast',
			'test.ts imports @tauri-apps/api/core',
			'ipc.ts imports @tauri-apps/api/path',
			'imports the model barrel',
			'services/b.ts / src/lib/services/a.ts',
			'unresolved import $lib/notFound',
			'Missing architecture entry: src/lib/classes/serialization/ClassRegistry.ts'
		])
			expect(invalid.stderr).toContain(violation);
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
});
