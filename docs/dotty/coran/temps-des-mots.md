# Retrieve and correct word-by-word timings

A subtitle’s start and end times do not define the timings of its individual words. Check for
missing timestamps and make sure the boundaries are in order. If highlighting is out of sync,
correct the timing on one passage before trying another visual effect.

## Keep gaps and distinguish word timing from vowel timing

Listen across each pause. A gap between word markers can be deliberate. Cancel an interrupted drag
and check the previous boundaries before editing again. Undo also updates the timing draft. In batch
review, wait for the next project to open before making further changes. For an extension inside one
word, edit the [Madd Stretch interval](../animations/madd-stretch.md) separately.

## Reference workflow in the English interface

### Get word timings for the recitation

In **Subtitles → Tools → Word timings**, check for missing timestamps. Use the timing tool to fetch
timings from an existing alignment when available or to prepare the local model. Local word timing
works across readings using Hafs word references. When two references correspond to one spoken word
in the chosen reading, the editor treats them as one editable word. Listen after switching readings
to check that the boundaries still match.

### Update the local aligner

Open **Local word timings** from the settings button in **Word timings**, or choose **On device** in
**AI Segmentation**. If you have the classic version, select **Update local aligner** when you are
ready. Windows and macOS may download a small program. The existing models are reused. If the update
fails, the classic version stays available and you can retry.

After a successful update, **Local aligner up to date** replaces the button. There is no switch
back. New installations already use this version. The update affects future full analyses and
[Madd Stretch](../animations/madd-stretch.md) calculations. Saved timings are preserved.

### Set the end of each Arabic word by hand

1. Open **Edit word timings** for a passage. Play from the first word. Choose **Mark word end**
   after each word or use the displayed key. Mark the final end or let playback finish. Lower the
   playback speed if several words pass before you can mark them.
2. Use **Undo mark** for an early tap or **Start over** for a new pass. Click the waveform to seek,
   drag boundaries and use **Play word** to hear a single interval.
3. Choose **Save timings**. Recheck the end of long vowels and the silence before the next phrase.
   Read the confirmation if restoring or recalculating would replace your manual timing.

### Highlight the current word with Moving Capsule

Choose **Animations → Word by Word**. Select the Arabic target and try **Moving Capsule**. Play the
sentence. Adjust the effect’s timing and color until the highlight changes on the sound. For one
passage only, switch from **Global** to **Selected Clips** first.

To move the translation highlight with the reciter, map the Arabic words in **Translations → Link
words**. Export a short sample and check a repeated word, a long word and a pause.

## Further reading

- [Link translated words to the Arabic rhythm](../traductions/lier-les-mots.md)
- [Animate a recitation in 3D](../animations/texte-3d.md)

**V4 references** —
[WordTimings.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/WordTimings.svelte),
[WordTimingWaveform.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/WordTimingWaveform.svelte).

[Manual contents](../README.md)
