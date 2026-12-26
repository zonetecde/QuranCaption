# Reuse a style with the word brush

First, test on two words, one of which is already styled. Check whether the action adds a property,
removes the same treatment, or replaces the whole set. Review the selection in the list and preview
before applying it more broadly.

## Reference workflow in the English interface

### Select and style one word

Pick a caption with several words and one existing style. This makes the difference between toggling
and replacing easy to see.

1. Open **Style**, choose **Word styles** in the Library’s **Style** tab and switch to **List**.
   This view lets you browse captions while the playhead stays in place.
2. Choose **Select** and click mountains in the English translation of Al-Waqi’ah verse five. Apply
   a warm color and then **Bold**. Confirm that the Inspector shows one selected word before
   changing its appearance.
3. Use the multiple selection control or Control click when you want to treat several words
   together. Check the selection count and return to one finished word before sampling its style.

### Paint and reuse a treatment

1. Choose **Copy to brush** from the selected word’s Inspector. Choose **Toggle styles** and paint
   another word. Clicking again removes matching properties, while unchecked properties stay as they
   were.
2. Choose **Replace styles** when you want only the checked brush properties on the painted word.
   This mode clears its other individual styles. Try it on a separate word so the difference is easy
   to review.
3. Select **Save Preset** and name the brush Warm emphasis. A saved word preset loads the brush when
   no words are selected. With words selected, the preset applies to those words.

### Review at playback size

1. Use **Eraser** to remove a complete word treatment, or select the word and turn off one property
   to remove it individually. Switch to **Video**, seek to the edited verse and check the emphasis
   in the rendered preview.

Check the vowel marks and any existing word styles after applying the brush. Test with the active
highlight turned on.

## Further reading

- [Highlight specific words](../style/mots.md)
- [Choose the target, typography, position, and contrast](../style/texte.md)

**V4 references** —
[WordTools.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/WordTools.svelte),
[WordList.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/WordList.svelte),
[WordAppearance.svelte](../../../src/lib/components/projectEditor/tabs/styleEditor/WordAppearance.svelte).

[Manual contents](../README.md)
