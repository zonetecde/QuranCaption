# Search for a setting, get help, and send feedback

Use search in **Settings**. General sections include appearance, editor, and export preferences;
resources; backups; accounts; and shortcuts. Track and effect settings remain in the editor’s
inspector. If a label is missing, check the version in **Help and About**, the interface language,
the project type, and compact mode.

## A reproducible issue

1. Choose **Report a bug**. Provide a specific title, the observed result, the expected result, and
   the minimum steps to reproduce it. Useful example — “After cutting the second clip, its voice
   disappears during playback.”
2. Add the platform and version. Check whether a reduced copy of the project is enough to reproduce
   the issue. Avoid screenshots showing accounts, tokens, or private paths.
3. Check the project data option before sending. The JSON may contain text, translations, and
   settings. Media files are not attached automatically. Check the selected files and the limits
   shown in the form.
4. If the time limit is exceeded, check the receipt message before sending again under a different
   reference to avoid duplicates.

In **Settings** → **Report a bug**, expand **Recent preview and export errors**. You can also search
for `diagnostics` in Settings or with F1. Use **Copy** to share the diagnostic lines separately. The
app keeps the ten most recent entries on this device. A bug report includes them in
`qc-settings.json`, even without an open project. For a native rendering panic, check the module and
line, timeline position in milliseconds, GPU and app version when available. The summary omits raw
messages and media paths. With analytics enabled, the app sends filtered error codes and technical
fields, including numeric GPU vendor and model codes. The GPU name stays in the local summary until
you share it or send a report. [Feedback form](../../../src/lib/components/settings/Feedback.svelte)

## After a crash

On Windows, macOS, Linux and Android 11 or later, Quran Caption may offer a crash report the next
time it opens. Choose **Send report** to help diagnose the problem or **Don’t send** to delete the
local report. Reports contain technical details and may include recent editor tabs and filtered
render diagnostics from the preceding ten minutes. Clear **Attach the diagnostic file** to send only
the technical summary. The attachment can contain file paths or text snippets. Android may provide
only the exit reason.

Automatic sending is off by default. Change **Automatically send future crash reports** in
**Settings** → **Report a bug** at any time. Unsent reports expire after seven days. The service
retains attachments for up to 30 days and diagnostic information for up to one year.

## An idea or opinion

For **Suggest an idea**, describe a specific task, the desired action, and a verifiable result. To
share your experience, choose **Leave a review**. The project support section is separate from the
support forms. The changelog and installed version help identify differences between two
installations.

[Editing diagnostics](diagnostic.md) and [settings](reglages.md).

**V4 reference** — [Settings.svelte](../../../src/lib/components/settings/Settings.svelte),
[CrashReport.svelte](../../../src/lib/components/modals/CrashReport.svelte),
[Feedback.svelte](../../../src/lib/components/settings/Feedback.svelte),
[About.svelte](../../../src/lib/components/settings/About.svelte),
[Support.svelte](../../../src/lib/components/settings/Support.svelte).

[Manual contents](../README.md)
