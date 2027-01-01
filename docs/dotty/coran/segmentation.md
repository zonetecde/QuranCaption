# Detect Quran verses with AI

Choose the track containing the recitation and identify the reading. Set the range and decide what
to do with existing subtitles before starting. For an edit that has already been corrected, make a
copy first. Review flagged segments, repetitions, and silences, then listen to the last word.

## Reference workflow in the English interface

### Choose where to detect the verses

1. Place the recitation on an audio track. In **Subtitles**, choose **Detect Quran verses with AI**
   or open **Tools → Auto-segment** if you already have subtitles. In
   **Setup**, select the track or use **All Audio Tracks**. For a mix, mute microphones or
   background tracks that the aligner should skip.
2. Choose **Cloud** to send the mix to QUD through Hugging Face. Check the reading, **Base** or
   **Large**, and **GPU** or **CPU**. Sign in if you want to use your own Hugging Face GPU quota.
3. Choose **On device** to keep the recording and corrections on this device. Full local
   segmentation uses Hafs. Choose **QuranReciteToText** (default) or **Tilawa v6** and download the
   selected model. QuranReciteToText on Android may also need a Google Play download. Review the
   QuranReciteToText licence notice before using its output for a monetized project.

Under **Settings → AI & transcription → Local AI**, install either model and choose the local engine
separately for **Automatic word timing** and **Madd Stretch**. Changing these choices leaves
existing timings in place. To refresh prolongations, run Madd Stretch again.

### Keep or replace existing work

Choose **Retime existing subtitles and keep translations** when the recording contains the same
verses and the captions only need new timing. **Replace subtitles and their translations** rebuilds
the captions. For a Hugging Face JSON import, **Append subtitles** is also available when the
project already contains subtitles.

Open **Show advanced options**. Use **Start earlier (ms)** and **End later (ms)** to give
clipped sounds more room. When generating new captions, enable **Maximum words per subtitle** to
limit the length. Enable **Respect stop signs** with that limit when you want the splits to take the
recitation stops into account.

For cloud, on-device or Hugging Face JSON results, open **Show advanced options** and enable **Fill
silence gaps** to keep each subtitle visible until the next one starts, even across long pauses.
This affects only gaps within the current result. Word timings, the first start and the last end
stay unchanged. The option is off each time you open **Auto-segment**.

### Run and review

Choose **Detect verses**. During **Detection**, the engine finds pauses, identifies verses and
aligns words. A Cloud job can fall back to CPU when the GPU quota is exhausted. Choose **Minimize**
to return to the editor and select the task pill to reopen it. Keep Quran Caption running.

If Cloud fails, check the message and open **Technical details** for the filtered service response.
Choose **Retry** to send the same request again or **Back** to change the settings. For a compatible
Hafs recitation, **Try on this device** opens local setup. Check the engine status, download
any missing resources, then choose **Detect verses**.

A word outside the detected verse range or with unusable timing can leave a subtitle without word
timings. **Results** lists the affected times. The text and the other subtitles are kept. If the
verse range itself is invalid, the passage is excluded. If no usable passage remains, the existing
subtitles stay in place.

In **Results**, check **Unmatched audio, excluded from subtitles** and the flagged passages. Choose
**Apply** when there are no flags, or **Apply and review** to work through flagged passages now. Use
**Loop passage** to compare the words with the sound, then choose **Confirm and continue**. **Skip**
leaves an issue for later. Return through **Guided review** in Tools.

### Reuse alignment results

For a compatible QUD alignment result, open **Auto-segment**, choose **Cloud** and select **Import
Hugging Face JSON**. Choose the file or paste the JSON, then select **Preview subtitles**. Use **Import Multi-Aligner
JSON** for a compatible Multi-Aligner export. Check the first and last timestamps against the exact
cut you aligned.

If the timeline contains a recitation with official native timings, open **Subtitles → Tools →
Native Timing** to load its subtitles. Confirm before replacing any existing captions. Play the
first and last loaded verse to check the alignment.

## Further reading

- [Retiming the same text while preserving already-corrected work](../coran/alignement-et-reprises.md)
- [Checking readings, references, and aligned words](../coran/lectures.md)
- [Retrieving and correcting word-by-word timings](../coran/temps-des-mots.md)
- [Tracking, minimizing, and resuming a task](../assistance/taches.md)

**V4 references** —
[AutoSegmentationModal.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/modal/AutoSegmentationModal.svelte),
[LocalEngineStatus.svelte](../../../src/lib/components/LocalEngineStatus.svelte).

[Manual contents](../README.md)
