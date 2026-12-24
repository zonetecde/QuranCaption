import type segmentation from './en/editor/segmentation';

type Messages = {
	[K in keyof typeof segmentation as K extends `task${string}` ? K : never]: () => string;
};

/** @param {object} editor Catalogue réactif de l'éditeur. @returns {Messages} Messages des traitements. */
export function taskMessages(editor: object): Messages {
	return editor as Messages;
}
