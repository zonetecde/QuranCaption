# Add the istiʿādha or basmala before the recitation

Distinguish between two cases. If the formula is already audible, subtitle its time range using the
corresponding predefined passage. If it is missing from the recording and needs to be heard, use
**Add istiʿādha / basmala** in the recitation workflow.

1. Choose the istiʿādha, the basmala, or both. Make sure the formula fits the passage and the edit’s
   intent.
2. Choose the reciter, then select **Listen before adding**. The audio comes from EveryAyah. Some
   options may share a recording. Compare the voice and volume with the project.
3. To allow for a breath, set the pauses before and after in seconds; values can be positive or
   zero. The operation inserts the audio and its subtitles, shifting the existing audio, video, and
   subtitles together.
4. Confirm **Add at the beginning**. Listen from zero and check the first word of the original
   project, the shot’s start, the framing, and the export range. If there is a duplicate, undo the
   addition and return to the predefined subtitle.

If the download fails, check your connection and try the preview. If the open project has changed,
reopen the tool on the intended document. To enlarge only the formula, check the
[style settings](../style/lecture-et-typographie.md).

[Create a manual subtitle](manuel.md).

**V4 references** —
[RecitationIntroModal.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/modal/RecitationIntroModal.svelte),
[RecitationIntroService.ts](../../../src/lib/services/subtitles/RecitationIntroService.ts).

[Manual contents](../README.md)
