import featureSearch from './common/featureSearch';
import actions from './common/actions';
import languages from './common/languages';
import feedback from './common/feedback';
import bookmarks from './common/bookmarks';

export default {
	...featureSearch,
	...actions,
	...languages,
	...feedback,
	...bookmarks
};
