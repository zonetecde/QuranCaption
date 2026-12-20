import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

/**
 * Reads a source file used by the structural regression contracts.
 * @param {string} path Repository-relative source path.
 * @returns {string} UTF-8 source contents.
 */
const readSource = (path: string) => readFileSync(resolve(path), 'utf8');
const appCss = readSource('src/app.css');
const projectCard = readSource('src/lib/components/home/ProjectDetailCard.svelte');
const editableText = readSource('src/lib/components/shared/EditableText.svelte');
const navigator = readSource('src/lib/components/projectEditor/Navigator.svelte');
const exportMonitor = readSource('src/lib/components/export/ExportMonitor.svelte');
const subtitlesWorkspace = readSource(
	'src/lib/components/projectEditor/tabs/subtitlesEditor/SubtitlesWorkspace.svelte'
);
const dimensionControl = readSource(
	'src/lib/components/projectEditor/tabs/styleEditor/controls/DimensionControl.svelte'
);

describe('RTL interface regressions', () => {
	test('uses Zain for the Arabic interface only', () => {
		expect(appCss).toContain("font-family: 'Zain';");
		expect(appCss).toContain("html[lang='ar']");
		expect(appCss).toContain("--font-ui: 'Zain', sans-serif;");
		expect(appCss).toContain("--font-sans: 'Zain', sans-serif;");
		expect(appCss).toMatch(/\.arabic \{\r?\n\tfont-family: 'Hafs', sans-serif;/);
	});

	test('mirrors project card editing and status interactions', () => {
		expect(editableText).not.toMatch(/<button[^>]*dir="auto"/);
		expect(editableText).toMatch(/<h4 dir="auto"/);
		expect(projectCard).toContain('data-project-reciter dir="auto"');
		expect(projectCard).toMatch(/\.veil:dir\(rtl\)\s*\{\s*transform: scaleX\(-1\)/);
		expect(projectCard).toContain('inset-inline-end:');
		expect(projectCard).not.toMatch(/\b(?:margin|padding)-(left|right):/);
	});

	test('uses direction-independent spacing in the editor navigation', () => {
		expect(navigator).toMatch(/button\s*\{[^}]*gap:\s*8px/);
		expect(navigator).toMatch(/flex-direction:\s*column/);
		expect(navigator).not.toMatch(/margin-(left|right)|space-x-/);
		expect(navigator).toContain('<Icon name={tab.icon}');
	});

	test('keeps the export monitor anchored below its physical title bar button', () => {
		expect(exportMonitor).toContain('lg:absolute lg:top-12 lg:right-4');
		expect(exportMonitor).not.toContain('lg:end-4');
		expect(exportMonitor).toContain('max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0');
	});

	test('keeps the existing word selector ordering from being reversed twice', () => {
		expect(subtitlesWorkspace).toMatch(
			/<div\s+dir="ltr"\s+class="words-selector-container flex-1 min-h-0"/
		);
	});

	test('localizes every textual dimension control label', () => {
		expect(dimensionControl).toContain('dimensionCopy.orientation()');
		expect(dimensionControl).toContain('$LL.style.orientationLandscape()');
		expect(dimensionControl).toContain('$LL.style.orientationPortrait()');
		expect(dimensionControl).toContain('dimensionCopy.quality()');
		expect(dimensionControl).toContain('$LL.common.apply()');
		expect(dimensionControl).toContain('dimensionCopy.customDimensions()');
		expect(dimensionControl).not.toMatch(/>\s*(Orientation|Quality|Apply|Custom dimensions):?/);
	});
});
