# Detect and validate references in a speech

Run detection on a reviewed transcript. Compare each proposed excerpt with the speech, distinguish
an exact quotation from a paraphrase, and accept only justified blocks. Check the words immediately
before and after the insertion.

## Reference workflow in the English interface

### Choose which quotations to detect

Work in a Speech / video project with a reviewed transcript. Locate a spoken introduction and a
short quotation to compare.

1. Open **Subtitles** for a transcribed speech project and compare the transcript with the
   recording. The example uses a Fajr lesson where the teacher quotes verse 14 of Al-Qiyamah inside
   a spoken sentence.
2. Open **Detect quotes and Quran verses** from the Subtitles Inspector or **Tools**. Enable **Quran
   quotations** for Quran references and **Other quotations** for reported speech. To focus on Quran
   references first, leave only **Quran quotations** enabled.

### Prepare and validate the reply

1. Select **Copy and paste** and choose **Prepare prompts**. Copy the prompt for the active batch
   into your chosen chat. Include any useful editorial preference, such as keeping the teacher's
   introduction as ordinary speech.
2. Paste the complete reply, including its request identifier, and select **Check reply and
   continue**. The tutorial uses a prepared example reply. If your reply is incomplete or belongs to
   another batch, use the retry prompt to get a new complete reply.

### Accept only verified annotations

1. Compare each confirmed proposal with the recording, the displayed Quran reference, and its word
   range. Leave uncertain or overlapping suggestions for manual review. Inspect other quotations
   separately when attribution matters.
2. Choose **Apply selected annotations**. Replay the teacher's introduction and the quoted words
   around the new reference. Check the translation on both sides if the annotation splits one
   sentence.

Check the words immediately before and after the quotation. Leave ambiguous references for manual
correction and preserve the speaker’s own words.

## To learn more

- [Insert a spoken quotation or Quran reference](../discours/citations.md)
- [Choose between community AI, a personal key, and copy and paste](../assistance/acces-ia.md)

**V4 reference** —
[DetectReferencesModal.svelte](../../../src/lib/components/modals/tools/DetectReferencesModal.svelte).

[Manual contents](../README.md)
