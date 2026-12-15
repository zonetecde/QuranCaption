import { packBytes, packJson, library } from '../translations/translationCatalog.svelte';
import { corpusRevision } from '$lib/classes/quran/Quran';
import { convertFileSrc } from '@tauri-apps/api/core';
import { appDataDir, basename, extname, join } from '@tauri-apps/api/path';
import { copyFile, exists, mkdir, readDir, remove } from '@tauri-apps/plugin-fs';
import {
	getQpcGlyphIndexesForWord,
	getQpcVerseNumberGlyphIndex
} from '../quran/QpcGlyphWordOverrides';

export type ImportedFont = {
	family: string;
	label: string;
	path: string;
	format: 'opentype' | 'truetype' | 'woff' | 'woff2';
};

export class QPCFontProvider {
	static qpc2Glyphs: Record<string, string> | undefined = undefined;
	static qpc1Glyphs: Record<string, string> | undefined = undefined;
	static verseMappingV2: Record<string, string> | undefined = undefined;
	static verseMappingV1: Record<string, string> | undefined = undefined;
	static loadedFonts: Set<string> = new Set();
	static fontLoadPromises: Map<string, Promise<void>> = new Map();
	static importedFontsPromise: Promise<ImportedFont[]> | null = null;
	private static readonly FONT_WAIT_TIMEOUT_MS = 1200;
	private static readonly IMPORTED_FONTS_FOLDER = 'imported-fonts';
	private static readonly IMPORTED_FONT_FILE_PATTERN =
		/^(\d+-[a-z0-9]+)__(.+)\.(otf|ttf|woff|woff2)$/i;
	private static layouts = new Map<string, Promise<void>>();
	/** @param {string} id Pack modifié. @returns {void} Libère les polices et tables de cette version. */
	static invalidate(id: string): void {
		if (!id.startsWith('qpc')) return;
		if (id === 'qpc1') {
			this.qpc1Glyphs = this.verseMappingV1 = undefined;
		}
		if (id === 'qpc2') {
			this.qpc2Glyphs = this.verseMappingV2 = undefined;
		}
		this.layouts.delete(id.slice(-1));
		const matches = (name: string) =>
			id === 'qpc4' ? name.endsWith('-v4') : name.startsWith(id.toUpperCase() + '_');
		for (const family of this.fontLoadPromises.keys())
			if (matches(family)) {
				this.fontLoadPromises.delete(family);
				this.loadedFonts.delete(family);
			}
		document.fonts.forEach((face) => {
			if (matches(face.family)) document.fonts.delete(face);
		});
		corpusRevision.update((value) => value + 1);
	}

	/** @param {'1'|'2'} version Jeu de glyphes. @returns {Promise<void>} Police et tables de la même version. */
	static loadLayout(version: '1' | '2' = '2'): Promise<void> {
		const existing = this.layouts.get(version);
		if (existing) return existing;
		const id = 'qpc' + version;
		const task = Promise.all([
			packJson<Record<string, string>>(id, 'qpc-v' + version + '.json'),
			packJson<Record<string, string>>(id, 'verse-mapping.json')
		])
			.then(([glyphs, mapping]) => {
				if (version === '1') {
					this.qpc1Glyphs = glyphs;
					this.verseMappingV1 = mapping;
				} else {
					this.qpc2Glyphs = glyphs;
					this.verseMappingV2 = mapping;
				}
				corpusRevision.update((value) => value + 1);
				window.dispatchEvent(new Event('qc-surface'));
			})
			.catch((error) => {
				this.layouts.delete(version);
				throw error;
			});
		this.layouts.set(version, task);
		return task;
	}

	/** @param {'1'|'2'} version Police à utiliser. @returns {boolean} Le texte Hafs reste lisible pendant le transfert. */
	static ready(version: '1' | '2'): boolean {
		if (version === '1' ? this.qpc1Glyphs : this.qpc2Glyphs) return true;
		if (typeof window !== 'undefined' && !library.failures['qpc' + version])
			void this.loadLayout(version).catch(console.warn);
		return false;
	}

	/** @param {string} family Nom CSS. @param {string} id Pack. @param {string} file Entrée. @returns {Promise<void>} Police locale prête à afficher. */
	private static loadPage(family: string, id: string, file: string): Promise<void> {
		if (typeof document === 'undefined' || !('fonts' in document)) return Promise.resolve();
		const existing = this.fontLoadPromises.get(family);
		if (existing) return existing;
		const task = packBytes(id, file)
			.then(async (bytes) => {
				const face = await new FontFace(family, bytes).load();
				document.fonts.add(face);
				this.loadedFonts.add(family);
			})
			.catch((error) => {
				this.fontLoadPromises.delete(family);
				console.warn(error);
			});
		this.fontLoadPromises.set(family, task);
		return task;
	}

	/**
	 * Copie une police dans la bibliothèque globale puis la charge dans le document.
	 * @param {string} sourcePath Chemin du fichier choisi par l’utilisateur.
	 * @returns {Promise<ImportedFont>} Police importée et prête à être utilisée.
	 */
	static async importFontFromFile(sourcePath: string): Promise<ImportedFont> {
		const extension = (await extname(sourcePath)).toLowerCase().replace(/^\./, '');
		if (!['otf', 'ttf', 'woff', 'woff2'].includes(extension)) {
			throw new Error('Unsupported font format');
		}

		const originalFileName = await basename(sourcePath);
		const rawLabel = originalFileName.slice(0, -(extension.length + 1));
		const label =
			rawLabel
				.replace(/[<>:"/\\|?*]/g, '_')
				.trim()
				.slice(0, 80) || 'font';
		const id = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
		const folder = await QPCFontProvider.getImportedFontsFolder();
		const destinationPath = await join(folder, `${id}__${label}.${extension}`);

		await copyFile(sourcePath, destinationPath);
		const font = QPCFontProvider.parseImportedFont(destinationPath, `${id}__${label}.${extension}`);
		if (!font) {
			await remove(destinationPath);
			throw new Error('Invalid imported font file');
		}

		try {
			await QPCFontProvider.registerImportedFont(font);
			QPCFontProvider.importedFontsPromise = null;
			return font;
		} catch (error) {
			await remove(destinationPath);
			throw error;
		}
	}

	/**
	 * Restaure une police importée depuis un paquet de projet.
	 * @param {string} sourcePath Chemin du fichier extrait du paquet.
	 * @param {string} fileName Nom interne original de la police.
	 * @param {string} expectedFamily Famille attendue par le projet.
	 * @returns {Promise<ImportedFont>} Police restaurée et enregistrée.
	 */
	static async restoreImportedFontFile(
		sourcePath: string,
		fileName: string,
		expectedFamily: string
	): Promise<ImportedFont> {
		if (!fileName || fileName !== fileName.split(/[\\/]/).pop()) {
			throw new Error('Invalid imported font file name');
		}

		const sourceFont = QPCFontProvider.parseImportedFont(sourcePath, fileName);
		if (!sourceFont || sourceFont.family !== expectedFamily) {
			throw new Error('Imported font metadata does not match the project');
		}

		const folder = await QPCFontProvider.getImportedFontsFolder();
		const destinationPath = await join(folder, fileName);
		if (!(await exists(destinationPath))) await copyFile(sourcePath, destinationPath);

		const restoredFont = QPCFontProvider.parseImportedFont(destinationPath, fileName);
		if (!restoredFont) throw new Error('Invalid restored imported font file');
		QPCFontProvider.importedFontsPromise = null;
		await QPCFontProvider.registerImportedFont(restoredFont);
		return restoredFont;
	}

	/**
	 * Charge toutes les polices de la bibliothèque globale dans le document courant.
	 * @returns {Promise<ImportedFont[]>} Polices valides disponibles dans Quran Caption.
	 */
	static loadImportedFonts(): Promise<ImportedFont[]> {
		QPCFontProvider.importedFontsPromise ??= (async () => {
			const folder = await QPCFontProvider.getImportedFontsFolder();
			const entries = await readDir(folder);
			const fonts: ImportedFont[] = [];

			for (const entry of entries) {
				if (!entry.isFile || !entry.name) continue;
				const path = await join(folder, entry.name);
				const font = QPCFontProvider.parseImportedFont(path, entry.name);
				if (!font) continue;
				try {
					await QPCFontProvider.registerImportedFont(font);
					fonts.push(font);
				} catch (error) {
					console.warn(`Could not load imported font "${font.label}".`, error);
				}
			}

			return fonts.sort((a, b) => a.label.localeCompare(b.label));
		})();
		return QPCFontProvider.importedFontsPromise;
	}

	/**
	 * Crée si nécessaire le dossier global des polices importées.
	 * @returns {Promise<string>} Chemin absolu du dossier.
	 */
	private static async getImportedFontsFolder(): Promise<string> {
		const folder = await join(await appDataDir(), QPCFontProvider.IMPORTED_FONTS_FOLDER);
		if (!(await exists(folder))) await mkdir(folder, { recursive: true });
		return folder;
	}

	/**
	 * Reconstitue les métadonnées d’une police depuis son nom de fichier interne.
	 * @param {string} path Chemin absolu du fichier.
	 * @param {string} fileName Nom interne du fichier.
	 * @returns {ImportedFont | null} Métadonnées de police, ou `null` si le nom est invalide.
	 */
	private static parseImportedFont(path: string, fileName: string): ImportedFont | null {
		const match = QPCFontProvider.IMPORTED_FONT_FILE_PATTERN.exec(fileName);
		if (!match) return null;
		const [, id, label, extension] = match;
		const formatByExtension: Record<string, ImportedFont['format']> = {
			otf: 'opentype',
			ttf: 'truetype',
			woff: 'woff',
			woff2: 'woff2'
		};
		return {
			family: `QCImported-${id}`,
			label,
			path,
			format: formatByExtension[extension.toLowerCase()]
		};
	}

	/**
	 * Enregistre une police importée avec l’API FontFace du navigateur.
	 * @param {ImportedFont} font Police à enregistrer.
	 * @returns {Promise<void>} Promesse résolue lorsque la police est chargée.
	 */
	private static registerImportedFont(font: ImportedFont): Promise<void> {
		if (typeof document === 'undefined') return Promise.resolve();
		if (QPCFontProvider.loadedFonts.has(font.family)) return Promise.resolve();

		const existingPromise = QPCFontProvider.fontLoadPromises.get(font.family);
		if (existingPromise) return existingPromise;

		const fontUrl = convertFileSrc(font.path);
		const escapedFontUrl = QPCFontProvider.escapeCssString(fontUrl);
		const style = document.createElement('style');
		style.textContent = `
			@font-face {
				font-family: "${font.family}";
				src: url("${escapedFontUrl}") format("${font.format}");
				font-weight: normal;
				font-style: normal;
			}
		`;
		document.head.appendChild(style);

		const loadPromise = new FontFace(
			font.family,
			`url("${escapedFontUrl}") format("${font.format}")`
		)
			.load()
			.then((fontFace) => {
				document.fonts.add(fontFace);
				QPCFontProvider.loadedFonts.add(font.family);
			})
			.catch((error) => {
				style.remove();
				QPCFontProvider.fontLoadPromises.delete(font.family);
				throw error;
			});

		QPCFontProvider.fontLoadPromises.set(font.family, loadPromise);
		return loadPromise;
	}

	/**
	 * Charge dynamiquement une police QCP si elle n'est pas déjà chargée
	 */
	static loadFontIfNotLoaded(fontName: string, version: '1' | '2'): Promise<void> {
		if (fontName.includes('BSML')) return this.waitForFontFamily(fontName);
		return this.loadPage(
			fontName,
			'qpc' + version,
			String(this.extractPageNumberFromMappedFontName(fontName))
		);
	}

	static getFontNameForVerse(surah: number, verse: number, qpcVersion: '1' | '2'): string {
		// Get the font name for the verse
		const verseKey = `${surah}:${verse}`;
		const verseMapping = qpcVersion === '1' ? this.verseMappingV1 : this.verseMappingV2;
		if (!verseMapping) {
			this.ready(qpcVersion);
			return 'Hafs';
		}

		const fontName = verseMapping[verseKey] || (qpcVersion === '1' ? 'QPC1_p0001' : 'QPC2_p0001');

		// Charge dynamiquement la police si elle n'est pas déjà chargée
		QPCFontProvider.loadFontIfNotLoaded(fontName, qpcVersion);

		return fontName;
	}

	static getTajweedFontNameForVerse(surah: number, verse: number): string {
		const verseKey = `${surah}:${verse}`;
		if (!this.verseMappingV2) {
			this.ready('2');
			return 'Hafs';
		}
		const mappedFontName = this.verseMappingV2[verseKey] || 'QPC2_p001';
		const pageNumber = this.extractPageNumberFromMappedFontName(mappedFontName);
		const fontName = `p${pageNumber}-v4`;

		if (!library.failures.qpc4) void this.loadPage(fontName, 'qpc4', String(pageNumber));
		return fontName;
	}

	static getQuranVerseGlyph(
		surah: number,
		verse: number,
		startWord: number,
		endWord: number,
		includeVerseNumber: boolean,
		qpcVersion: '1' | '2' = '2'
	): string {
		const glyphs = qpcVersion === '1' ? QPCFontProvider.qpc1Glyphs : QPCFontProvider.qpc2Glyphs;
		if (!glyphs) {
			this.ready(qpcVersion);
			return '';
		}

		let str = QPCFontProvider.getQuranVerseGlyphWords(
			surah,
			verse,
			startWord,
			endWord,
			qpcVersion
		).join(' ');

		// Si on veut inclure le numéro de verset
		if (includeVerseNumber) {
			const verseNumberGlyphIndex = getQpcVerseNumberGlyphIndex(surah, verse, endWord);
			const key = `${surah}:${verse}:${verseNumberGlyphIndex + 1}`;
			const glyph = glyphs[key];
			if (glyph) {
				str += (str ? ' ' : '') + glyph; // Ajoute le symbole du numéro de verset
			}
		}

		return str.trim();
	}

	/**
	 * Retourne les glyphes QPC regroupes par mot logique Uthmani.
	 * @param {number} surah Numero de sourate.
	 * @param {number} verse Numero de verset.
	 * @param {number} startWord Index 0-based du premier mot logique.
	 * @param {number} endWord Index 0-based du dernier mot logique.
	 * @param {'1' | '2'} qpcVersion Version QPC a utiliser.
	 * @returns {string[]} Glyphes regroupes par mot logique.
	 */
	static getQuranVerseGlyphWords(
		surah: number,
		verse: number,
		startWord: number,
		endWord: number,
		qpcVersion: '1' | '2' = '2'
	): string[] {
		const glyphs = qpcVersion === '1' ? QPCFontProvider.qpc1Glyphs : QPCFontProvider.qpc2Glyphs;
		if (!glyphs) {
			this.ready(qpcVersion);
			return [];
		}

		const words: string[] = [];
		for (let wordIndex = startWord; wordIndex <= endWord; wordIndex++) {
			const wordGlyph = getQpcGlyphIndexesForWord(surah, verse, wordIndex)
				.map((glyphIndex) => glyphs[`${surah}:${verse}:${glyphIndex + 1}`])
				.filter((glyph): glyph is string => Boolean(glyph))
				.join('');

			if (wordGlyph) words.push(wordGlyph);
		}

		return words;
	}

	/**
	 * Retourne uniquement le glyphe QPC du numéro de verset.
	 * @param {number} surah Numéro de sourate.
	 * @param {number} verse Numéro de verset.
	 * @param {number} lastWordIndex Index 0-based du dernier mot logique.
	 * @param {'1' | '2'} qpcVersion Version QPC à utiliser.
	 * @returns {string} Glyphe du numéro, ou une chaîne vide s'il est indisponible.
	 */
	static getQuranVerseNumberGlyph(
		surah: number,
		verse: number,
		lastWordIndex: number,
		qpcVersion: '1' | '2' = '2'
	): string {
		const glyphs = qpcVersion === '1' ? QPCFontProvider.qpc1Glyphs : QPCFontProvider.qpc2Glyphs;
		if (!glyphs) {
			this.ready(qpcVersion);
			return '';
		}

		const verseNumberGlyphIndex = getQpcVerseNumberGlyphIndex(surah, verse, lastWordIndex);
		return glyphs[`${surah}:${verse}:${verseNumberGlyphIndex + 1}`] ?? '';
	}

	static getBasmalaGlyph(version: '1' | '2'): string {
		switch (version) {
			case '1':
				return '#"!'; // ou alors peut-être -,+*
			case '2':
				return 'ﭑﭒﭓ';
			default:
				return '';
		}
	}

	static getIstiadhahGlyph(version: '1' | '2'): string {
		switch (version) {
			case '1':
				return 'FEDCB'.split('').join(' ');
			case '2':
				return 'ﭲﭳﭴﭵﭶ'.split('').join(' ');
			default:
				return '';
		}
	}

	static getSadaqaGlyph(): string {
		return 'A@ ?';
	}

	private static extractPageNumberFromMappedFontName(fontName: string): number {
		const match = /_p(\d+)/i.exec(fontName);
		if (!match) return 1;
		const pageNumber = parseInt(match[1], 10);
		return Number.isFinite(pageNumber) && pageNumber > 0 ? pageNumber : 1;
	}

	/**
	 * Attends une police spécifique dans le document.
	 * @param fontFamily Le nom de la police à attendre.
	 * @returns Une promesse qui se résout lorsque la police est chargée.
	 */
	private static waitForFontFamily(fontFamily: string): Promise<void> {
		if (typeof document === 'undefined' || !('fonts' in document)) return Promise.resolve();
		if (this.isGenericFontFamily(fontFamily)) return Promise.resolve();

		const existingPromise = this.fontLoadPromises.get(fontFamily);
		if (existingPromise) return existingPromise;

		const escapedFontFamily = fontFamily.replace(/(["\\])/g, '\\$1');
		const fontSpec = `normal 32px "${escapedFontFamily}"`;

		const loadPromise = (async () => {
			if (document.fonts.check(fontSpec)) return;
			try {
				const didLoad = await this.waitWithTimeout(document.fonts.load(fontSpec));
				if (!didLoad) {
					console.warn(`Timed out while waiting for font "${fontFamily}".`);
				}
			} catch (error) {
				console.warn(`Could not finish loading font "${fontFamily}".`, error);
			}
		})();

		this.fontLoadPromises.set(fontFamily, loadPromise);
		return loadPromise;
	}

	private static isGenericFontFamily(fontFamily: string): boolean {
		return (
			fontFamily === 'serif' ||
			fontFamily === 'sans-serif' ||
			fontFamily === 'monospace' ||
			fontFamily === 'cursive' ||
			fontFamily === 'fantasy' ||
			fontFamily === 'system-ui' ||
			fontFamily === 'emoji' ||
			fontFamily === 'math' ||
			fontFamily === 'fangsong' ||
			fontFamily === 'ui-serif' ||
			fontFamily === 'ui-sans-serif' ||
			fontFamily === 'ui-monospace' ||
			fontFamily === 'ui-rounded'
		);
	}

	private static escapeCssString(value: string): string {
		return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\A ');
	}

	private static async waitWithTimeout(promise: Promise<unknown>): Promise<boolean> {
		const result = await Promise.race([
			promise.then(() => true).catch(() => false),
			new Promise<boolean>((resolve) => setTimeout(() => resolve(false), this.FONT_WAIT_TIMEOUT_MS))
		]);

		return result;
	}
}

if (typeof window !== 'undefined')
	window.addEventListener('qc-resource', (event) =>
		QPCFontProvider.invalidate((event as CustomEvent<string>).detail)
	);
export default QPCFontProvider;
