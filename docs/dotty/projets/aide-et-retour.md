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
3. Check the project name before sending. From Home, a bug report includes the last project you
   opened if it is still in your library. The JSON may contain text, translations, and settings.
   Media files are not attached automatically. Check the selected files and the limits shown in the
   form.
4. If the time limit is exceeded, check the receipt message before sending again under a different
   reference to avoid duplicates.

Open **Settings → Report a bug → Recent preview and export errors** or search for `diagnostics` with
F1. Choose **Copy** to share errors separately. A bug report includes the last ten entries even when
no project is open. They exclude raw messages and media paths.

With analytics enabled, the app sends error codes and technical details, including GPU identifiers.
The GPU name stays on your device until you share the summary or send a report.

## After a crash

On Android, check **Settings → Editor & export → Preview compatibility mode**. Most devices start
with **Vulkan**. Some models start with **Light** on affected Android versions. Light uses OpenGL ES
for the preview. **Maximum** also draws the interface in software, which may slow it down. Reopen
the project after changing the mode. Export settings stay the same.

On Android 11 or later, if Android confirms a qualifying native crash while the preview was open,
Quran Caption automatically advances one level on restart, from Vulkan to Light or from Light to
Maximum. The message explains the change. Sending the crash report is optional.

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
[DefaultValuesSettings.svelte](../../../src/lib/components/settings/DefaultValuesSettings.svelte),
[Feedback.svelte](../../../src/lib/components/settings/Feedback.svelte),
[About.svelte](../../../src/lib/components/settings/About.svelte),
[Support.svelte](../../../src/lib/components/settings/Support.svelte).

[Manual contents](../README.md)
