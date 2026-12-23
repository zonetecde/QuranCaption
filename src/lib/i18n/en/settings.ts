import preferences from './settings/preferences';
import ai from './settings/ai';
import general from './settings/general';
import keyboard from './settings/keyboard';
import appearance from './settings/appearance';
import backup from './settings/backup';
import support from './settings/support';
import accounts from './settings/accounts';
import resources from './settings/resources';
import mediaDependencies from './settings/mediaDependencies';
import shortcuts from './settings/shortcuts';
import shortcutActions from './settings/shortcutActions';
import aiBatches from './settings/aiBatches';

export default {
	...preferences,
	...ai,
	...general,
	...keyboard,
	...appearance,
	...backup,
	...support,
	...accounts,
	...resources,
	...mediaDependencies,
	...shortcuts,
	...shortcutActions,
	...aiBatches
};
