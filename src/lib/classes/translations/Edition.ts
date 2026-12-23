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
