import type { BaseTranslation } from '../i18n-types';
import editor from './editor';
import settings from './settings';
import batch from './batch';
import exportMessages from './export';
import translations from './translations';
import common from './common';
import style from './style';
import tools from './tools';
import home from './home';
import exporterMonitor from './exporterMonitor';
import tour from './tour';
import modals from './modals';
import status from './status';
import migration from './migration';
import donation from './donation';

const en: BaseTranslation = {
	editor,
	settings,
	batch,
	export: exportMessages,
	translations,
	common,
	style,
	tools,
	home,
	exporterMonitor,
	tour,
	modals,
	status,
	migration,
	donation
};

export default en;
