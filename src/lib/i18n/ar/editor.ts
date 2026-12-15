import workspace from './editor/workspace';
import timeline from './editor/timeline';
import preview from './editor/preview';
import media from './editor/media';
import downloads from './editor/downloads';
import subtitles from './editor/subtitles';
import styles from './editor/styles';
import translations from './editor/translations';
import translationReview from './editor/translationReview';
import assistants from './editor/assistants';
import segmentation from './editor/segmentation';
import engines from './editor/engines';
import guide from './editor/guide';
import split from './editor/split';
import wordTiming from './editor/wordTiming';
import wordStyles from './editor/wordStyles';
import stockMedia from './editor/stockMedia';
import transcript from './editor/transcript';
import alignmentModels from './editor/alignmentModels';
import transitions from './editor/transitions';
import inspector from './editor/inspector';
import nativePreview from './editor/nativePreview';
import recitationIntro from './editor/recitationIntro';
import manualAi from './editor/manualAi';
import alignmentStage from './editor/alignmentStage';
import namesText from './editor/styles/namesText';
import namesVideo from './editor/styles/namesVideo';
import descriptionsText from './editor/styles/descriptionsText';
import descriptionsVideo from './editor/styles/descriptionsVideo';
import subtitleCorrection from './editor/subtitleCorrection';
import referenceDetection from './editor/referenceDetection';
import speechToText from './editor/speechToText';

export default {
	...workspace,
	...timeline,
	...preview,
	...media,
	...downloads,
	...subtitles,
	...styles,
	...translations,
	...translationReview,
	...assistants,
	...segmentation,
	...engines,
	...guide,
	...split,
	...wordTiming,
	...wordStyles,
	...stockMedia,
	...transcript,
	...alignmentModels,
	...transitions,
	...nativePreview,
	...recitationIntro,
	...manualAi,
	...alignmentStage,
	...subtitleCorrection,
	...referenceDetection,
	...speechToText,
	touchTimeline: { ...timeline.touchTimeline, ...inspector.touchTimeline },
	styleName: { ...namesText.styleName, ...namesVideo.styleName },
	styleDescription: { ...descriptionsText.styleDescription, ...descriptionsVideo.styleDescription }
};
