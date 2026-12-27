# Process a batch and resume projects for review

## Avoid making changes to the wrong rows

Check **Apply to** for every operation. The open project, selected rows, filtered results, and
entire batch may include different projects. Check the count after changing a search. For an
exception specific to one recitation, return to **This project**.

## Segmentation and translation

1. Check the audio import, type, and any captions already present. For batch segmentation, choose
   the offered cloud or local engine. If the local engine is missing, install the required resources
   from a project’s segmentation view first.
2. Distinguish automatic segmentation from attaching an already-generated JSON file. Apply a shared
   file only when the timings match. Check the option for replacing existing captions.
3. Read the status of each row. For passages to review, check coverage, low confidence, and long
   segments. Open the review in the editor, listen, correct it, or leave it pending. Return to the
   batch and move to the next project.
4. If needed, split long captions **before** distributing a translation. For the batch AI splitting
   tool by word count, the requested maximum must be an integer between 1 and 30.
5. Check that the edition is present in the target projects. Add missing editions, retrieve
   compatible translations, then apply splitting to eligible items. Review the counts of complete,
   remaining, and retrieved passages.
6. For a speech, use compatible transcription and reference detection. If a method such as copy and
   paste is unavailable in the batch operation, open the corresponding individual tool.

A skipped row, an error, and a result to review each require different follow-up. Check the summary
before trying again. A task still in progress may prevent changes to the same projects.

### If AI Trim Translations pauses

Community AI shares two simultaneous requests across projects and tools. A large selection is
processed in a queue. When the server reports temporary congestion or deployment before accepting a
request, the current client can retry for up to four minutes. Once accepted, the app polls the same
job. A server outage (HTTP 502 or 503) can still fail a row. Check the batch summary and the saved
translation for that row before retrying. Select only unfinished projects and check **Apply to**
again. Completed, saved projects keep their results.

[Community request handling](../../../src/lib/services/ai/community.ts) and
[access and quotas](../assistance/acces-ia.md).

[Segmentation](../coran/segmentation.md),
[translation retrieval](../traductions/recuperation-et-notes.md), and
[output variants](variantes.md).

**V4 reference files** —
[BatchSegmentationService.ts](../../../src/lib/services/batch/BatchSegmentationService.ts),
[BatchTranslationService.ts](../../../src/lib/services/batch/BatchTranslationService.ts),
[BatchReviewNavigationService.ts](../../../src/lib/services/batch/BatchReviewNavigationService.ts),
[BatchProjectTable.svelte](../../../src/lib/components/batch/BatchProjectTable.svelte).

[Manual contents](../README.md)
