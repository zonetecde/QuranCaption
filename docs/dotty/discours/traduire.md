# Translate a lecture and its quoted verses

Add the target language for the speech. The associated Quran edition supplies Quran passages for
this track. It is not a second translation of the lecture. Check the speech, quotations and verses
separately, especially after editing the transcript.

## Reference workflow in the English interface

### Choose a language and a Quran translation for the lecture

In **Translations → Add translation**, choose the **Project language** to add. Speech supports one
track per language. Choose the **Associated Quran translation** where available. The selected
edition supplies translation text for Quran blocks only.

### Translate the speaker and the quoted verse separately

Use **Continuous** to follow a paragraph or **Focus** for a single subtitle. Type in the target
field beside the original. For a mixed segment, translate the free text before, between and after
blocks and each quotation separately. For a Quran passage check the edition, then choose **Select
words** or **Full verse** as appropriate.

Choose **Tools → Translate video with AI**. Select **Community AI**, **Personal key** or **Copy and
paste**. Under **Subtitles to translate**, choose whether to fill incomplete work or also replace
earlier AI or manual translations. Set **Arabic Islamic terminology** to the translated term,
transliteration or both. Leave **Overwrite manual Quran translations** off to keep your manual
selection. If your language lacks an associated edition, check every Quran block by hand.

### Review the final composition

Use the status button to **Mark as reviewed** when the entire subtitle reads correctly. To correct
it again, click the reviewed status to return it to **To review**. In **Style**, check the settings
for the source, Quran and quotation text in the target language. Preview the transition from
ordinary speech into a quotation and back. Check the line breaks and alignment in the output format.

## Further reading

- [Complete example of a sentence with speech, a verse and commentary](../discours/phrase-mixte.md)
- [Transcribe, edit and time a speech recording](../discours/transcrire.md)
- [Insert an oral quotation or a Quran reference](../discours/citations.md)
- [Install, add, display and check a translation](../traductions/editions.md)

**V4 reference** —
[SpeechCard.svelte](../../../src/lib/components/projectEditor/tabs/speechTranslations/workspace/SpeechCard.svelte).

[Manual contents](../README.md)
