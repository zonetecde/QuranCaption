import importMedia from './batch/importMedia';
import queue from './batch/queue';
import segmentation from './batch/segmentation';
import exportMessages from './batch/export';
import translations from './batch/translations';
import styles from './batch/styles';

export default {
	...importMedia,
	...queue,
	...segmentation,
	...exportMessages,
	...translations,
	...styles
};
