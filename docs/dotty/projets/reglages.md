# Configure the language, editor, resources, and accounts

The interface language, Quran recitation, spoken language, and translation editions are independent.
For a global preference, check whether the change applies to new projects or the open document. Test
on a copy if the rendering is affected.

## Reference path in the English interface

### Appearance

Choose English, Arabic, French or Indonesian for the application. This is separate from the language
of your translations. Adjust **UI size**, theme, accent and intensity. In a compact layout, set
**Interface density** to **Compact** or **Comfortable**. A dimmed backdrop can help if blurred
dialogs feel slow. Enable supported desktop notifications for completed jobs.

### Editor and export

In **Editor & export**, use **Show video thumbnails in the timeline** to control whether video clips
display extracted frames. Turn it off to reduce disk and CPU usage. Set **Audio and video transition
duration** for new transitions. Use **Default export file name** to set patterns for recitations and
speeches. The pattern is used when you leave **File Name** empty.

Set a default YouTube title and description if you publish frequently. Check the filled-in values
before uploading.

### Tools and data

**AI & transcription** separates **Text**, **Transcription** and **Requests**. **Connected
accounts** lets you authorize Quran.com in a browser and configure a Hugging Face token for cloud
GPU quota. To save a verse to a Quran.com collection, connect the account and use the verse’s menu.
Disconnect accounts you no longer need.

Use **Resources → Refresh catalog** for available Quran packs. Install the required Mushaf, other
readings, word meanings and translation resources before working offline. Removing a local resource
leaves saved project texts in place. Repair incomplete downloads before replacing a whole
installation.

Use **Backups** before changing machines. Find your version and migration tools in **Help & about**.
If a local preset preview is missing, search for **Generate local preset thumbnails**. Use **Report
a bug**, **Suggest a feature**, **Leave a review** or **Support the project** to reach the
corresponding form or page.

### Telemetry

Under **Quran Caption**, open **Telemetry** to manage
[translation contributions](../traductions/decoupage.md) and
[automatic crash reports](aide-et-retour.md). On Android, you can also turn stability statistics on
or off. These settings do not change usage analytics.

## More information

- [Install resources and connect useful accounts](../projets/comptes-et-ressources.md)
- [Find a setting, get help, and send feedback](../projets/aide-et-retour.md)
- [Choose between community AI, a personal key, and copy-paste](../assistance/acces-ia.md)
- [Back up, restore, or find a missing file](../projets/sauvegarde.md)
- [Find and customize shortcuts](../projets/raccourcis.md)

**V4 references** — [Settings.svelte](../../../src/lib/components/settings/Settings.svelte),
[DefaultValuesSettings.svelte](../../../src/lib/components/settings/DefaultValuesSettings.svelte),
[Resources.svelte](../../../src/lib/components/settings/Resources.svelte).

[Manual contents](../README.md)
