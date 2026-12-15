import { SerializableBase } from '../serialization/SerializableBase';

export class Status extends SerializableBase {
	static readonly NOT_SET = Object.freeze(new Status('Not Set', '#ffffff'));
	static readonly TO_CAPTION = Object.freeze(new Status('To Caption', '#ffea00'));
	static readonly TO_TRANSLATE = Object.freeze(new Status('To Translate', '#c97b14'));
	static readonly TO_REVIEW = Object.freeze(new Status('To Review', '#00b3ff'));
	static readonly TO_EXPORT = Object.freeze(new Status('To Export', '#e600ff'));
	static readonly EXPORTED = Object.freeze(new Status('Exported', '#11ff00'));

	status: string;
	color: string;

	constructor(status: string, color: string) {
		super();
		this.status = status;
		this.color = color;
	}

	static getAllStatuses(): Status[] {
		return [
			Status.NOT_SET,
			Status.TO_CAPTION,
			Status.TO_TRANSLATE,
			Status.TO_REVIEW,
			Status.TO_EXPORT,
			Status.EXPORTED
		];
	}
}
