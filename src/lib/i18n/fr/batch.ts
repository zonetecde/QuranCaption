import importMedia from './batch/importMedia';
import queue from './batch/queue';
import segmentation from './batch/segmentation';
import exportMessages from './batch/export';
import translations from './batch/translations';
import styles from './batch/styles';

import workspace from './batch/workspace';
export default {
	...workspace,
	...importMedia,
	...queue,
	...segmentation,
	...exportMessages,
	...translations,
	...styles
};
