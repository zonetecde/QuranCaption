# Install resources and connect the accounts you need

## Prepare for offline work

In **Settings → Quranic Resources**, refresh the catalog while connected to the internet. Install
what your project needs, such as recitations, a Mushaf font, word-by-word meanings, editions, and
notes. Check a verse with the desired recitation, open a translation preview, and select it for the
project. If the Madinah Mushaf font fails to download at startup, choose **Continue with available
resources** to use Hafs. Video exports also use Hafs while QPC2 is unavailable. The project keeps
its font preference. Retry the font download in **Settings → Quran resources** when you reconnect.

You can remove a local resource without deleting text already saved in the project. To add more
content offline later, reinstall the required resources. Original media, analysis engines, and
personal fonts are managed separately.

## Choose the right account

| Need                                    | Where to go                                                                                                          |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Add bookmarks and manage reflections    | **Connected Accounts → Quran.com**. Complete authorization in your browser, return to the app, and check the status. |
| Use your own QUD segmentation GPU quota | Optional Hugging Face account. Follow the steps in the dedicated panel. Never send a token in a message.             |
| Transcribe a speech recording           | Transcription settings: choose a provider and enter its key.                                                         |
| Use your own text AI                    | Text settings: configure the endpoint and model for your chosen provider.                                            |
| Upload a video                          | Open the publishing workflow from [export tracking](../sortie/suivi.md), then check the destination account.         |

## Save a verse to a collection

Open the verse menu, then select **Bookmark Verse**. Check the reference. Select one or more
collections, or create a named collection. The new collection is selected automatically. Check any
cleared boxes before **Save changes**, as they may remove a bookmark. If the list does not load,
check your account connection and try again.

[Segmentation](../coran/segmentation.md), [translations](../traductions/editions.md), and
[reflections](../sortie/reflexion.md).

**V4 references** — [Resources.svelte](../../../src/lib/components/settings/Resources.svelte),
[QuranIntegrationSettings.svelte](../../../src/lib/components/settings/QuranIntegrationSettings.svelte),
[HuggingFaceAccountSettings.svelte](../../../src/lib/components/settings/HuggingFaceAccountSettings.svelte),
[BookmarkVerseModal.svelte](../../../src/lib/components/modals/BookmarkVerseModal.svelte).

[Manual contents](../README.md)
