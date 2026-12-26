# Create your first Quran video

Start with an identified phrase and a single audible audio track. Check the voice, the first words,
their timing, then the translation and background. Export this short passage before working on the
entire surah.

## Reference workflow in the English interface

### Set up the frame

1. From **All projects**, choose **New project → Quran recitation**. Give the project a short name
   and choose or type a reciter.
2. Select **16:9** and **1080p**, then **Create project**. This gives you a wide frame. For a phone
   video, choose 9:16 instead.
3. In **Video editor**, choose **Import media** and select the recording. If it only appears in
   **Project media**, use **Add to Timeline** on the imported file. Press play. You should hear the
   reciter once.

### Make the first subtitle

1. Open **Subtitles**. Choose the surah, verse and reading that match the recording. Pause just
   before the first word and choose **Set start**.
2. Select the recited words. Use **Full verse** if the speaker completes the ayah without a long
   pause. Play to the end of the phrase, pause and choose **Add subtitle**.
3. Click the new row. Replay from a second before it begins. Adjust the edges if a word appears too
   late. Repeat for the next phrase, or use **Auto-segment** for a longer recording.

### Add English and a background

Open **Translations → Add Translation**. Search for English, select an edition and add it. Read the
result beside the Arabic. If a verse spans two rows, keep only the matching words in each row.

In **Video editor**, place a landscape image or a quiet clip on a video track. Mute any unwanted
sound from the background. In **Style**, select Arabic and then the translation. Keep them separated
and check the longest line against the brightest part of the picture.

### Export your first Quran video as MP4

Choose **Export → Video**. Set **By time** to the passage you just made, use **Play selection** and
resolve review warnings. Choose the output folder, give the file a name and choose **Export Video**.
Open the completed MP4 from the monitor and check both ends before sharing.

## To go further

- [Add subtitles manually and correct a reference](../coran/manuel.md)
- [Segment automatically locally or in the cloud](../coran/segmentation.md)
- [Install, add, display and check a translation](../traductions/editions.md)
- [Export a complete video, a range or clips](../sortie/video.md)

**V4 reference points** —
[CreateProjectModal.svelte](../../../src/lib/components/home/modals/CreateProjectModal.svelte),
[SubtitlesWorkspace.svelte](../../../src/lib/components/projectEditor/tabs/subtitlesEditor/SubtitlesWorkspace.svelte).

[Manual contents](../README.md)
