import type { ProjectDetail } from '../project/ProjectDetail.svelte';

export class Reciter {
	arabic: string;
	latin: string;
	number: number;
	alternateNumber?: number;
	haramayn?: number[];
	calligraphies?: number[];

	constructor(data: Reciter) {
		this.arabic = data.arabic;
		this.latin = data.latin;
		this.number = data.number;
		this.alternateNumber = data.alternateNumber;
		this.haramayn = data.haramayn;
		this.calligraphies = data.calligraphies;
	}
}

type Calligraphy = { id: number; font: string; text: string };

/**
 * 0 conserve le rendu d'origine. Les numéros dès 1000 désignent le pack, les autres positifs Haramayn
 * et les négatifs un dessin Reciters partagé avec une autre orthographe du nom.
 * @param {Reciter} person Nom à afficher.
 * @param {number | null} choice Variante enregistrée ou choix automatique.
 * @returns {{options: Calligraphy[], selected: Calligraphy}} Aperçus et rendu actif.
 */
export function reciterCalligraphies(person: Reciter, choice: number | null) {
	const plain = person.number === -1;
	const original: Calligraphy = {
		id: 0,
		font: plain ? 'Hafs' : 'Reciters',
		text: plain ? person.arabic : String(person.number)
	};
	const options = (person.haramayn ?? []).map((id) => ({ id, font: 'Haramayn', text: String(id) }));
	if (person.alternateNumber)
		options.unshift({
			id: -person.alternateNumber,
			font: 'Reciters',
			text: String(person.alternateNumber)
		});
	if (plain) options.push(original);
	else options.unshift(original);
	for (const id of person.calligraphies ?? []) {
		options.push({ id, font: 'qc-elgharib', text: String.fromCharCode(0xe000 + 3000 + id - 1) });
	}
	return { options, selected: options.find((option) => option.id === choice) ?? options[0] };
}

function isReciterData(value: unknown): value is Reciter {
	return (
		typeof value === 'object' &&
		value !== null &&
		'arabic' in value &&
		'latin' in value &&
		'number' in value &&
		(!('alternateNumber' in value) || Number.isInteger(value.alternateNumber)) &&
		(!('haramayn' in value) ||
			(Array.isArray(value.haramayn) && value.haramayn.every(Number.isInteger))) &&
		(!('calligraphies' in value) ||
			(Array.isArray(value.calligraphies) && value.calligraphies.every(Number.isInteger)))
	);
}

export default class RecitersManager {
	static reciters: Reciter[] = [];

	constructor() {}

	static async loadReciters() {
		try {
			const response = await fetch('/people/reciters.json');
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
