# Generate and review word-by-word links

Limit the first pass to one verse. This process may replace existing links in the selected edition
within the requested range. Keep a copy of any manual links. Compare the first and last words, as
well as a phrase whose word order is reversed.

## Reference workflow in the English interface

### Start with a short range

Keep a copy of any hand-made links. Run the assistant on a small range where the translated word
order differs from Arabic.

1. Open **Translations → Tools** and choose **AI WBW Translation Assistant**. Select the English
   edition under **Target edition**, then set the first and last verse in **AI WBW Translation
   Range**.
2. Start with one verse where the phrase order differs between Arabic and English. Processing
   replaces existing links in the selected segments of the target edition, so leave a reviewed range
   outside the run or duplicate the project.
3. **Include fully linked segments** is off by default. A segment is skipped only when every Arabic
   word is linked in the target edition. If even one word is missing a link, the assistant processes
   the whole segment again and may replace existing links. Enable the option to redo all segments.

### Prepare and validate the request

1. Choose **Copy and paste** to work through the example without configuring a personal key.
   **Personal key** uses the text endpoint and model configured in **Settings → AI Key**.
   **Community AI** uses the app’s separate access and review flow.
2. Press **Prepare prompts**, then use **Copy prompt** and send the full prompt to your usual AI
   chat. Paste the complete reply back into Quran Caption and choose **Check reply and continue**.
3. For an incomplete reply, use **Copy retry prompt**. Keep the whole reply intact, including its
   request identifier. The manual route applies the links after the last reply passes validation.

### Check links with different word order

1. Return to **Link words** and click each Arabic word. In the opening verse of Al-Waqi’ah, check
   that the second word maps to “takes place,” and the last maps back to “the Inevitable Event”.
2. Use **Clear current** to fix an inaccurate phrase, then drag over the correct words. Check the
   effect during playback before moving on to a larger range.

Check each occurrence of a repeated word. The same spelling may refer to a different position in the
sentence.

## Further reading

- [Link translated words to the Arabic rhythm](../traductions/lier-les-mots.md)
- [Choose between Community AI, a personal key, and copy-and-paste](../assistance/acces-ia.md)
- [Track, reduce, and resume a process](../assistance/taches.md)

**V4 references** —
[AiWbwTranslationModal.svelte](../../../src/lib/components/projectEditor/tabs/translationsEditor/modal/AiWbwTranslationModal.svelte),
[AiWbwTranslationMappingService.ts](../../../src/lib/services/ai/AiWbwTranslationMappingService.ts).

[Manual contents](../README.md)
