# Create a Personal Translation or Import Verses

Choose between a blank edition to fill in, a file structured by references, and a timed translation.
Check the first and last references against a copy. Keep the author and source information, and
review the result before attributing text to an edition.

## Reference workflow in the English interface

### Write a translation

In **Add Translation**, choose **Blank translation**. Pick a language or choose **Other language**
and type its name. Set the text direction and optionally name the edition. Select **Add
translation**. Choose **All** to show the **To Translate** fields, even if this is your first
edition. Enter your wording, compare it with the Arabic and listen before marking it reviewed.

### Import verse data

Choose **Import JSON → Download template**. Keep the UTF-8 array structure and exactly the fields
**surah**, **verse** and **text** per entry. Use a valid reference once, with nonempty text. Do not
use the project backup JSON here.

For **This project**, check **Matched verses**, **Ignored** and **Missing verses**. Only the
relevant verses are needed. Choose **Leave missing verses empty for manual entry** if you will
supply them yourself. For a reusable **Full edition**, supply all 114 surahs and 6,236 verses, then
look in **My editions**.

### Import by timestamp

After creating Quran subtitles, open **Tools → Import SRT translation** in the top bar. Choose an
SRT that follows the same edit of the recording, then select its language. Compare the matched count
with your timeline and inspect a few boundaries. If nothing matches, check the offset and whether an
introduction was added.

### Request another edition

Use **Request edition** and identify the translator, language and digital source. Provide a copyable
web page, TXT or JSON, or precise directions to the text in an app. A scanned page or photograph
cannot supply the required text. A request does not guarantee availability.

## Further reading

- [Import an SRT translation and check the matches](../traductions/import-srt.md)
- [Install, add, display and check a translation](../traductions/editions.md)

**V4 references** —
[Personal.svelte](../../../src/lib/components/projectEditor/tabs/translationsEditor/modal/Personal.svelte),
[Request.svelte](../../../src/lib/components/projectEditor/tabs/translationsEditor/modal/Request.svelte),
[editionImport.ts](../../../src/lib/services/translations/editionImport.ts).

[Manual contents](../README.md)
