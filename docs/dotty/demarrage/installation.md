# Install, prepare tools, and update

Check the platform, architecture, and version actually open in **Settings → Help & about**. If the
V4 menus are missing, check which application is running before reinstalling resources. Downloading
the application and downloading a local engine are two separate operations.

## Reference workflow in the English interface

### Download Quran Caption

Use the official Quran Caption download page and check the version for your platform. If you have
version 3, the V4 editor shown in these guides will be missing. See **Settings → Help & about** in
V4 to check for updates.

### Install on Windows

1. Use the Windows x64 installer on Windows 10 or 11. Run the downloaded executable and follow the
   installer.
2. Open Quran Caption. If it asks you to install media tools, follow the prompt. FFmpeg and FFprobe
   support import, preview, audio processing and export.
3. If you chose **Continue with available resources**, return to **Settings → Resources** and look
   for **Media tools**. Choose **Detect again** for a system installation or **Repair** for a
   damaged managed installation.

The optional download tools are for supported web sources. YouTube downloads also need Deno or a
compatible Node.js runtime. Local files do not require a YouTube setup.

### Install on macOS

In **About This Mac**, look for Chip or Processor. Use the ARM disk image for Apple silicon or the
Intel disk image for an Intel Mac. Open the DMG, drag the application to Applications and launch it
there. If macOS reports a damaged package, download a fresh copy for the correct processor and check
the release notes before proceeding.

### Install on Linux

Choose the x86-64 AppImage or Debian package. For AppImage, open the file properties, allow
execution and launch the file. On a Debian-based distribution open the .deb with the software
installer so it can resolve dependencies. Check your graphics driver if the window opens but the
preview stays black.

### First launch

Allow storage for the original media, downloaded resources and a second copy of the video for the
export. For smooth editing, try one short 1080p project before moving to 4K. Available encoders and
resolutions depend on the device.

If the Madinah Mushaf font download fails, choose **Retry** or **Continue with available resources**
to start with Hafs. The same button lets you continue if FFmpeg or FFprobe is missing, even when the
font download also failed. Without the media tools, import, preview, audio processing and export may
be unavailable.

Open **Settings → Resources**. Download the Quran script and word data you plan to use offline.
Optional resources can be repaired individually. Test playback, then export a few seconds and check
the saved file.

### Updates

Back up your library and media before changing installations. Use the in-app update prompt on
supported desktop builds or get the current package above. Open **Settings → Help & about** for
**Check for updates** and **Release history**. On Android, choose **Open Google Play** if the app
cannot check the store for you.

If a desktop update fails, use **Copy error** to include the failed step and diagnostic code in a
bug report. **Open on GitHub** opens the official page for the offered version. Choose the installer
for your system and architecture if you need to install it manually.

## Further reading

- [Configure language, editor, resources, and accounts](../projets/reglages.md)
- [Edit on Android and use touch controls](../projets/mobile.md)

**V4 reference points** —
[FirstLaunchSetup.svelte](../../../src/lib/components/home/FirstLaunchSetup.svelte),
[MediaDependencies.svelte](../../../src/lib/components/settings/MediaDependencies.svelte).

[Manual contents](../README.md)
