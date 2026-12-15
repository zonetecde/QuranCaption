import editions from './translations/editions';
import speech from './translations/speech';
import ai from './translations/ai';
import aiResponseErrors from './translations/aiResponseErrors';
import aiEditing from './translations/aiEditing';

export default {
	...editions,
	...speech,
	...ai,
	...aiResponseErrors,
	...aiEditing
};
