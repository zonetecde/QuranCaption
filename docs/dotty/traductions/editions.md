# Install, add, display, and verify a translation

On mobile, open **Translations** and tap **Subtitles**, **Editions** or **Tools** in the top bar.
Choose **Editions** to manage the translations in your project. When recitation passages still need
review, **Trim with AI** is highlighted in the same bar.

The library may contain French editions even if only an English track has been added. Then check the
text entered for the passage, the review filters, and visibility in the video. A French style
template does not create a French translation.

## Reference workflow in the English interface

### Compare and install editions

Quran Caption checks the edition list at startup. To see newly published editions while the app is
open, go to **Settings → Resources → Quran resources** and select **Refresh catalog** on the
**Translation catalog** card. The Quran Caption date shows when your device last received a changed
list. Refreshing leaves installed translations and project text intact. Offline, **Add translation**
opens on **Installed**.

1. Finish timing a few verses and open **Translations → Add Translation**. Search by language or
   author. Select a translation to preview it, or use the eye to preview it without selecting it.
   Check the translator as well as the language.
2. Select one English edition and one French edition. **Install** downloads an edition for reuse.
   Use **Add translation** to include the selected installed editions in this project, or **Install
   & add** to download and add them together.
3. When an edition includes notes, choose whether to enable **Include translation footnotes in the
   video**. Play a verse with a note and make sure it fits in the frame.

**Use community splits** sends the edition, verse text, and Arabic splits to Quran Caption to look
for matching work. Each untouched subtitle can be filled independently when the edition and its
Arabic word range match. Find the **Community** status in the review filters and compare the matched
passages with the recording.

### Turkish editions

After updating Quran Caption, reopen the project to see corrected Turkish edition names. Existing
text and word selections stay in place. **Elmalılı Hamdi Yazır (Eski aktarım)** identifies the older
copy previously listed as **Diyanet Isleri · tur-diyanetisleri1**. It remains available in existing
projects. For the standard spelling, add **Elmalılı Hamdi Yazır** as a separate edition.

**Diyanet İşleri (Eski)** and **Diyanet İşleri (Yeni)** are separate translations. Choose **Add
translation** to add Yeni. It translates some verses together, so check repeated text on adjacent
subtitles, especially in Al-Fatihah.

### Compare the same verse in two languages

Once a translation is available, check the review progress above the list. Choose **All** to see
every passage or **To review** to focus on unfinished work. Use **Continuous** to read neighboring
rows or **Focus** to work on one passage. Switch between **By subtitle** and **By verse** where
available. Enable **Play on selection** to listen as you work. **Word meanings** and **WBW helper
language** help you identify the corresponding phrase.

Open **Editions** and use the eye beside an edition to simplify the workspace. Open its details to
see the edition source and review progress. This eye only changes your editing view. To hide a
language in the exported video, choose its target in **Style** and turn off **Show Subtitles**.

### Finish a multilingual video

Trim each partial verse separately in each language. Select the translation in **Style**, set its
font and position, then repeat for the other language. Give the longer language a wider box or
reduce its font size. Check the preview on a passage with three visible rows.

Mark checked passages as reviewed. In **Export → Video**, play the selection before rendering. To
deliver one video per language, save separate versions or use batch variants with different language
settings.

> Resetting or removing an edition can discard manual edits and AI results. Duplicate the project
> first if you need to keep an alternative wording.

## Further reading

- [Which translations does this project actually contain?](../traductions/diagnostic-langues.md)
- [Reuse splits, manage notes, and preserve edits](../traductions/recuperation-et-notes.md)
- [Split a translation manually, by recovery, or with AI](../traductions/decoupage.md)
- [Create a personal translation or import verses](../traductions/personnelles.md)
- [Translate a lecture and its quoted verses](../discours/traduire.md)

**V4 references** —
[AddTranslationModal.svelte](../../../src/lib/components/projectEditor/tabs/translationsEditor/modal/AddTranslationModal.svelte),
[EditionViewer.svelte](../../../src/lib/components/projectEditor/tabs/translationsEditor/rightPanel/EditionViewer.svelte).

[Manual contents](../README.md)
