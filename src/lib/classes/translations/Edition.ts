export const legacyEditionCandidates: Record<string, string[]> = {
	'fra-muhammadhameedu': ['qc-fr-hamidullah', 'qc-fr-hamidullah-tanzil'],
	'qdc-translation-31': ['qc-fr-hamidullah', 'qc-fr-hamidullah-tanzil'],
	'eng-mustafakhattaba': ['qc-en-mustafakhattab'],
	'eng-saheehinternational': ['qc-en-saheehinternational'],
	'eng-saheehinternational-2': ['qc-en-saheehinternational'],
	'qdc-translation-20': ['qc-en-saheehinternational'],
	'spa-muhammadisagarc': ['enc-spanish_garcia']
};

export class Edition {
	provider?: 'QuranEnc.com' | 'Quran Caption';
	languageCode?: string;
	includeNotes?: boolean;
	personal?: 'blank' | 'project' | 'local';

	constructor(
		public key: string,
		public name: string,
		public author: string,
		public language: string,
		public direction: string,
		public source: string,
		public comments: string,
		public title: string,
		public version: string,
		public showInTranslationsEditor: boolean = true,
		public quranEdition?: Edition | null
	) {}
}
