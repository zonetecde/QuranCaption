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

When you send a bug report, Quran Caption automatically includes up to ten recent preview and export
errors in `qc-settings.json`, even when no project is open. These entries exclude raw messages and
media paths.

With analytics enabled, the app sends error codes and technical details, including GPU identifiers.
You can also share the GPU name in a diagnostic summary or crash report.

On Android, **Settings → Telemetry → Share Android stability statistics** is on by default. Turning
it off stops new statistics and your choice is saved. When enabled, Quran Caption receives the
device model, memory, GPU, driver, system and app versions, and active protections at launch, when a
preview loads or fails, when a video export succeeds or fails, and after successful recovery.
Cancelled exports, installation IDs and project content are excluded. Crash reports have a separate
setting.

## After a crash or freeze

On Android, check **Settings → Editor & export → Preview compatibility mode**. **Automatic
(recommended)** uses the protections for your device, including when you are offline. A downloaded
update takes effect the next time the app starts. **Light** prefers OpenGL ES. **Maximum** also
reduces effects and draws the interface in software, which may slow it down. Reopen the project
after changing modes. The preview may reduce its frame rate and resolution during playback to stay
responsive. Your project and export resolution stay the same.

On Android 11 or later, a confirmed native preview crash can trigger a safer mode. The message
explains the change. Your original preference is preserved. Choosing another mode resets this
recovery setting. Device protections can still limit unsupported effects or rendering options.
Sending the crash report is optional.

On Windows, macOS, Linux and Android 11 or later, Quran Caption may offer a report the next time it
opens. On Android this includes freezes that the system recorded as an app not responding (ANR).
Choose **Send report** to help diagnose the problem or **Don’t send** to delete the local report.

The technical summary can include available memory, preview or export settings, filtered rendering
diagnostics and recent editor tabs when available. Android reports can also include thermal status
and battery temperature. A freeze report contains only the technical summary. For crashes, clear
**Attach the diagnostic file** to send the summary alone. A crash attachment can contain file paths
or text snippets. Some Android reports contain only the exit reason.

Automatic sending is off by default. In **Settings → Telemetry**, use **Automatically send future
crash reports** on desktop or **Automatically send future crash and freeze reports** on Android.
When enabled, **Attach the diagnostic file** controls whether future crash reports include an
attachment. Unsent reports expire after seven days. The service retains attachments for up to 30
days and diagnostic information for up to one year.

## An idea or opinion

For **Suggest an idea**, describe a specific task, the desired action, and a verifiable result. To
share your experience, choose **Leave a review**. The project support section is separate from the
support forms. The changelog and installed version help identify differences between two
installations.

[Editing diagnostics](diagnostic.md) and [settings](reglages.md).

**V4 reference** — [Settings.svelte](../../../src/lib/components/settings/Settings.svelte),
[TelemetrySettings.svelte](../../../src/lib/components/settings/TelemetrySettings.svelte),
[CrashReport.svelte](../../../src/lib/components/modals/CrashReport.svelte),
[DefaultValuesSettings.svelte](../../../src/lib/components/settings/DefaultValuesSettings.svelte),
[Feedback.svelte](../../../src/lib/components/settings/Feedback.svelte),
[About.svelte](../../../src/lib/components/settings/About.svelte),
[Support.svelte](../../../src/lib/components/settings/Support.svelte).

[Manual contents](../README.md)
