# Madd Stretch — animate long Arabic vowels (madd, mad, مد, المدود)

In a **Quran recitation** project, choose **Animations → Arabic → Word by Word → Madd Stretch**. For
a translation or speech layer, switch back to the Arabic recitation first. On desktop, **F1** can
find Madd Stretch. Set **Global** for the Arabic track or select the clips to affect. Use **Add** to
keep an existing highlight such as Reading Bar.

## Find and preview a held vowel

1. Check that the right recitation is audible and that its Arabic subtitles line up. Unlock the
   Quran track if needed. In the Madd Stretch controls, choose **Calculate phoneme timings**.
   Complete the local engine setup first if prompted. The button appears when the engine is ready.
   If it is disabled, check for a running task, a locked track or missing Arabic subtitles. Analysis
   runs locally on the recitation mix. It preserves the Quran text and subtitle cuts.
2. **Vowels detected** counts intervals across the recitation. **Show stretch** finds a qualifying
   interval in the chosen scope, starting from the playhead and wrapping to the first match.
3. If the count is positive but nothing moves, check the eye icon and the selected clips. Lower
   **Minimum duration** to include shorter vowels. The threshold is in milliseconds. If detection
   found nothing, check the audio and [word timing](../coran/temps-des-mots.md) for this occurrence.
   Only vowels with a suitable letter connection inside the word can stretch.

## Choose the timing method

**Enable letter timing** uses the recited letter to choose where to stretch. If the letter is
ambiguous, the editor uses the vowel sound and spelling as in **Use classic**. The choice also
applies to [local segmentation](../coran/temps-des-mots.md). Switching alone leaves saved intervals
untouched. Choose **Calculate phoneme timings** to recalculate with the selected engine.

## Correct one vowel without retiming the word

Select the Arabic clip, choose **Show timing** below the preview and find **Madd Stretch**. Drag the
left or right edge of the vowel bar to the sound's start or end. The readout shows milliseconds
relative to the clip. Dim intervals fall below the threshold. Handles stay inside the clip and
cannot overlap the adjacent vowel. Replay from before the word. This changes the stretch interval
only. Undo reverses the correction. Recalculate after changing the audio or word boundaries. Manual
intervals take priority when the analysis is refreshed.

## Control the appearance

- **Maximum stretch** caps the extension relative to font size. The line width can limit it further.
  **Motion → Stretch per second** changes the rate. With **Keep word fixed** on, the final width is
  reserved from the start. Turn it off to recenter the word during the stretch.
- **After the madd** can keep the stretch, shrink it gradually or shrink at the next madd. Set
  **Shrink duration** for either shrinking option. The last stretch stays if there is no next one in
  the clip and you chose **Shrink at the next madd**.
- **Keep next letters visible** shows the rest of the word throughout. Turn it off to adjust
  **Reveal duration**. Check that the final letters appear before the subtitle ends.
- If the typeface changes on one word, Hafs can render a connection the current font cannot stretch.
  For consistent shapes in the Hafs reading, try **Hafs** or [Lifta Black](../coran/lectures.md).

[Public guide and tutorial](https://qurancaption.com/documentation/madd-stretch)

**V4 references** —
[MaddTiming.svelte](../../../src/lib/components/projectEditor/tabs/animations/MaddTiming.svelte),
[AnimationTimeline.svelte](../../../src/lib/components/projectEditor/tabs/animations/AnimationTimeline.svelte),
[madd.ts](../../../src/lib/services/segmentation/madd.ts),
[animation controls](../../../src/lib/i18n/en/style/animationControls.ts).

[Manual contents](../README.md)
