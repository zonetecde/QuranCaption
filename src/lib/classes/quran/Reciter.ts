import type { ProjectDetail } from '../project/ProjectDetail.svelte';

export class Reciter {
	arabic: string;
	latin: string;
	number: number;

	constructor(data: { arabic: string; latin: string; number: number }) {
		this.arabic = data.arabic;
		this.latin = data.latin;
		this.number = data.number;
	}
}

function isReciterData(value: unknown): value is { arabic: string; latin: string; number: number } {
	return (
		typeof value === 'object' &&
		value !== null &&
		'arabic' in value &&
		'latin' in value &&
		'number' in value
	);
}

export default class RecitersManager {
	static reciters: Reciter[] = [];

	constructor() {}

	static async loadReciters() {
		try {
			const response = await fetch('/reciters/reciters.json');
			const data: unknown = await response.json();
			if (!Array.isArray(data)) {
				this.reciters = [];
				return;
			}
			// Une même entrée peut exister avec et sans calligraphie dans le catalogue.
			const names = new Map<string, Reciter>();
			for (const item of data.filter(isReciterData)) {
				if (item.number !== -1 || !names.has(item.latin)) names.set(item.latin, new Reciter(item));
			}
			this.reciters = [...names.values()];
		} catch (error) {
			console.error('Failed to load reciters:', error);
		}
	}

	/**
	 * @param {readonly ProjectDetail[]} projects Projets de la bibliothèque.
	 * @returns {{label:string,isCustom:boolean}[]} Récitateurs et noms personnalisés.
	 */
	static getRecitersWithCustomOnes(projects: readonly ProjectDetail[]) {
		const reciters: { label: string; isCustom: boolean }[] = this.reciters.map((r) => ({
			label: r.latin,
			isCustom: false
		}));
		// Ajoute aussi tout les récitateurs des autres projets qui sont "custom"
		projects.forEach((project) => {
			if (
				project.kind !== 'speech' &&
				project.reciter &&
				!reciters.find((r) => r.label === project.reciter)
			) {
				reciters.push({ label: project.reciter, isCustom: true });
			}
		});

		return reciters;
	}

	static getReciterObject(latinName: string): Reciter {
		return (
			this.reciters.find((r) => r.latin === latinName || r.arabic === latinName) ||
			new Reciter({ arabic: '', latin: latinName, number: -1 })
		);
	}
}
