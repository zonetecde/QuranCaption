# Estimate requests, check a response, and resume a task

## Choose the request size

In **Settings → AI and Transcription → Requests**, distinguish the translation limit from the limit
for correction, detection, and reorganization tasks. Settings are shared across projects and saved
automatically. They apply to the relevant tools whether or not you use your own key. The size of a
text request is independent of the duration of an audio transcription batch and the number of
projects in a batch.

- A larger request reduces the number of back-and-forth exchanges but may produce an incomplete
  response. Reduce the size if responses are truncated, imprecise, or difficult to validate.
- The maximum limit does not guarantee a single request. Sentence length, pauses, and protected
  passages affect the estimate.
- Check the summary after processing. Distinguish between applied, skipped, needs review, and
  rejected segments. A completed progress bar does not guarantee that every item succeeded.

## Use copy and paste when the tool offers it

1. Choose the edit or range, then **Copy and paste**. Prepare the prompts. Read the content before
   sending it to the selected service, especially private text.
2. Copy each complete prompt and keep its response with the corresponding request. Paste the
   complete response into the designated window. Preserve the identifiers, indices, and source
   words.
3. Use **Check reply and continue**. If an error occurs, read the cause and use the suggested retry
   instructions. Avoid mixing responses from two requests or reconstructing words by hand.
4. Once validation is complete, check whether the tool applies the result directly or presents a
   comparison step. Review the modified range before starting again.
5. If the source edit has changed, rerun the analysis on the current data. If a task was simply
   reduced, reopen it in the tracker before starting another.

[Compare the three methods](acces-ia.md) and [track processing](taches.md).

**V4 reference points** —
[AiBatchSettings.svelte](../../../src/lib/components/settings/AiBatchSettings.svelte),
[AiBatchOverviewCard.svelte](../../../src/lib/components/projectEditor/tabs/translationsEditor/modal/shared/AiBatchOverviewCard.svelte),
[AiActivityLogCard.svelte](../../../src/lib/components/projectEditor/tabs/translationsEditor/modal/shared/AiActivityLogCard.svelte),
[ManualAiWorkflow.svelte](../../../src/lib/components/ai/ManualAiWorkflow.svelte).

[Manual contents](../README.md)
