import catalog from './translations/catalog';
import editions from './translations/editions';
import speech from './translations/speech';
import ai from './translations/ai';
import aiResponseErrors from './translations/aiResponseErrors';
import aiEditing from './translations/aiEditing';

export default {
	...catalog,
	...editions,
	...speech,
	...ai,
	...aiResponseErrors,
	...aiEditing
};
