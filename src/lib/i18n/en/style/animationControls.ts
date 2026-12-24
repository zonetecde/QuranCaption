export default {
	animationControls: {
		title: 'Animations',
		mix: 'Combinations',
		enterHint: 'Choose how the subtitle appears on screen.',
		loopHint: 'These animations repeat for as long as the subtitle is on screen.',
		outHint: 'Choose how the subtitle disappears from the screen.',
		effectsHint: 'Animate subtitle effects such as shadows, outlines and glow.',
		wholeSubtitle: 'Text echoes',
		echoColors: 'Copy color',
		echoSize: 'Copy size',
		echoOpacity: 'Copy opacity',
		echoX: 'Horizontal offset',
		echoY: 'Vertical offset',
		echoSizeHelp: '100% matches the original text size.',
		echoOpacityHelp: 'Adjust the visibility of the copies behind the subtitle.',
		echoXHelp: 'Move the copies sideways as a percentage of the font size.',
		echoYHelp: 'Move the copies vertically as a percentage of the font size.',
		sceneHint:
			'Choose Apply Full Look in Global to include screen effects with the Arabic and its translation.',
		mixHint: 'These presets combine several animations into a ready-to-use sequence.',
		enter: 'In',
		out: 'Out',
		loop: 'Loop',
		motion: 'Motion',
		scale: 'Scale & rotation',
		reveal: 'Reveals',
		light: 'Light & words',
		only: 'Apply Animation Only',
		full: 'Apply Full Look',
		replace: 'Replaces',
		active: 'Active animations',
		empty: 'Select a preset in the library',
		inherit: 'Use global animation',
		ms: 'ms',
		clipShort: 'Clip',
		ayahShort: 'Ayah',
		wordShort: 'Word',
		timing: 'Timing',
		noMatches: 'No animations or settings match your search.',
		search: 'Search animations and settings',
		sync: 'Sync',
		fixed: 'Fixed duration',
		clip: 'Clip duration',
		ayah: 'Ayah duration',
		word: 'Word timing',
		wholeAyah: 'Once per ayah',
		duration: 'Duration',
		delay: 'Delay',
		endDelay: 'Before end',
		repeat: 'Cycles',
		continuous: 'Continuous',
		pingPong: 'Ping pong',
		direction: 'Direction',
		textDirection: 'Text direction',
		ltr: 'Left to right',
		rtl: 'Right to left',
		reverse: 'Reverse',
		intensity: 'Intensity',
		distance: 'Distance',
		easing: 'Easing',
		linear: 'Linear',
		easeIn: 'Ease in',
		easeOut: 'Ease out',
		easeInOut: 'Ease in out',
		bezier: 'Custom Bézier',
		origin: 'Origin',
		unit: 'Animate by',
		block: 'Block',
		line: 'Line',
		words: 'Word',
		stagger: 'Stagger',
		fadeIn: 'Fade in',
		fadeOut: 'Fade out',
		glowFadeOut: 'Glow decay',
		clipFadeOut: 'Fade at clip end',
		moveDuration: 'Travel time',
		fadeInHelp:
			'Time for the effect to appear. The capsule stays visible between consecutive words. Set to 0 for an instant start.',
		fadeOutHelp:
			'Time for the effect to fade before the word ends. The capsule fades before a pause or the final word ends. Set to 0 for an instant stop.',
		glowFadeOutHelp:
			'How long the glow lingers after each word. Set to 0 to turn it off immediately.',
		clipFadeOutHelp:
			'Fade the accumulated effect at the end of the subtitle. Set to 0 to keep it until the cut.',
		moveDurationHelp:
			'Time for the capsule to glide to the next word, even across lines. Set to 0 to jump directly.',
		syncHelp:
			'Fixed uses the duration you set. Clip spans one clip. Ayah spans the verse across clips. Word timing follows the recorded timestamps of the recited words.',
		durationHelp:
			'Length of the animation in milliseconds. 500 ms is half a second. In continuous mode, this is the length of one cycle.',
		delayHelp: 'Wait this many milliseconds after the start before animating.',
		endDelayHelp:
			'Finish the exit this many milliseconds before the end. The text stays hidden for the remaining time.',
		wholeAyahHelp:
			'Play the entrance on the first clip of the verse or the exit on the last, even if the verse spans several clips.',
		repeatHelp:
			'How many times the animation plays in the available time. Two cycles in four seconds take two seconds each.',
		continuousHelp: 'Keep repeating until the end. Duration sets the length of each cycle.',
		pingPongHelp:
			'Each cycle plays forward, then backward. A two-second cycle takes one second each way.',
		directionHelp:
			'Choose which way the effect moves. Text direction follows the reading direction, right to left for Arabic.',
		reverseHelp:
			'Reverse the motion or the order in which the lines or words animate, depending on the effect.',
		intensityHelp: 'Adjust the strength of the effect. 100% is the original strength.',
		distanceHelp: 'How far the text travels. 100% uses the preset distance and 50% halves it.',
		easingHelp:
			'Change the speed during the animation. Linear keeps it constant. Ease in starts slowly, ease out ends slowly, and ease in-out does both.',
		unitHelp:
			'Animate the entire text as one block, each line separately, or each word separately. Timing determines when they move.',
		staggerHelp:
			'Offset the lines or words within the animation. At 0% they move together. At 50% the last is offset by half a cycle from the first.',
		originHelp:
			'Pick the point the text rotates or scales around. Choose the center to keep the middle fixed.',
		firstPointHelp:
			'The first control point shapes the start of the curve. X sets time and Y sets progress, from 0 to 1.',
		secondPointHelp:
			'The second control point shapes the end of the curve. X sets time and Y sets progress, from 0 to 1.',
		scheduleHelp:
			'Click or drag on a track to seek through the video. Drag the handles to adjust the start or end of an animation.',
		schedule: 'Timing overview',
		custom: 'My combinations',
		animation: 'Animation',
		missing: 'Requires word timestamps',
		incompatible: 'Unavailable for this layer',
		play: 'Preview',
		disabled: 'Disabled',
		enabled: 'Enabled'
	}
};
