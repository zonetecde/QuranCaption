# Link translated words to the Arabic rhythm

Finish dividing the sentence and timing the Arabic words before linking words. Check word groups and
inversions between languages by reviewing them slowly. A synchronized sentence translation and a
gloss under each Arabic word serve two different purposes.

## Reference workflow in the English interface

### Prepare the verse

Use one fully timed Arabic verse and a complete translation. Finish trimming the sentence before you
link words.

1. Use the first verse of Al-Waqi’ah with Mustafa Khattab’s English edition. In **Subtitles**,
   select the verse, then open **Edit word timings** and listen to each interval with **Play word**.
2. Finish editing the English sentence before linking its words. Each link points to a range within
   the translation displayed on that subtitle clip.

### Link the English ranges

1. Open **Translations**, choose **Tools** in the inspector, and select **Link words**. Select the
   first Arabic word and click “When”. The selection advances to the next Arabic word after you add
   a link.
2. Drag across “takes place,” for the second word. For the last word, drag across “the Inevitable
   Event”. The linked phrases can appear in a different order within the English sentence.
3. Click any Arabic word to inspect its English range. Use **Clear current** to repair one mapping.
   **Clear all** removes all links from that translation of the clip.

### Show the active translation

1. Choose **Exit linking**, then open **Animations → Effects → Text → Word by Word**. Select the
   English edition in the inspector and apply **Moving Capsule**.
2. Play the verse at normal speed. The highlight should move from “When” to “takes place,” then back
   to “the Inevitable Event”. If the correct phrase lights up early, adjust the Arabic timestamp in
   **Edit word timings**.

If both highlights move early, fix the Arabic word boundary. If only the English phrase is wrong,
clear that link and select its range again.

## Further reading

- [Word-by-word animations and text echoes](../animations/catalogue-mot-a-mot.md)
- [Generate and review word-by-word mappings](../traductions/liaisons-ia.md)
- [Show phonetics and meaning under Arabic words](../style/apprentissage.md)
- [Retrieve and correct word-by-word timings](../coran/temps-des-mots.md)

**V4 reference points** —
[TranslationWordSelector.svelte](../../../src/lib/components/projectEditor/tabs/translationsEditor/workspace/translation/TranslationWordSelector.svelte),
[WbwTranslationService.ts](../../../src/lib/services/translations/WbwTranslationService.ts).

[Manual contents](../README.md)
