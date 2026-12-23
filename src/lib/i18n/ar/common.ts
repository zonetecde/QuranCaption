import actions from './common/actions';
import languages from './common/languages';
import feedback from './common/feedback';
import bookmarks from './common/bookmarks';

export default {
	...actions,
	...languages,
	...feedback,
	...bookmarks
};
