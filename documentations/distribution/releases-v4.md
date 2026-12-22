# Quran Caption V4 releases

Open [Releases](https://api.qurancaption.com/admin#releases) after pushing to `qc/v4`. Start
**Nouvelle release**, review the full commit, version, Android code and platforms, then launch. TEST
is selected initially. Write the release notes while the jobs run. The first plain paragraph below
the heading supplies the home card. The server stores private revisions and copies the approved
source Markdown to GitHub. All publication and Play decisions are separate from builds.

## Build contract

- The default branch registers
  [Build & Release Quran Caption](../../.github/workflows/release-v4.yml). It cannot build from
  main. The admin dispatches the same workflow path at `qc/v4` with `sha`, `version`, `targets`,
  `code` and `test`. A moved branch fails the SHA check. No version commit is necessary. The
  selected version is written to Tauri, npm and Cargo files only inside each runner. The Android
  override inherits the common version.
- Build targets are `windows` (x64 NSIS), `mac-arm` and `mac-intel` (DMG and updater archives),
  `linux` (x64 AppImage and deb) and `android` (arm64 APK and AAB). Assembly verifies Tauri
  signatures before uploading the desktop packages and creating the exact-tag manifest. Android
  signature and package verification precede encryption. Re-run failed jobs only on the original
  release and SHA.
- Keep the existing Tauri updater signing key, the Android upload keystore, alias and passwords, and
  the uploader identity for `com.qurancaption`. Keep the public RSA PEM matching the server
  decryption key in `RELEASE_ENCRYPTION_PEM`. CI uploads the encrypted Android archive for 30 days.
  Retrieve individual files through the authenticated administration. No APK or AAB is a GitHub
  Release asset.
- PostHog ingestion uses the project token in `PUBLIC_POSTHOG_KEY` and the EU ingestion origin in
  `PUBLIC_POSTHOG_HOST`. A personal API key belongs only on the statistics server. TEST builds
  receive empty analytics settings. To check ingestion without building, dispatch with test enabled,
  a test version, current SHA, code 0 and the special target `posthog`. Look up
  `qc_release_diagnostic` by `run_id` in the project. This single anonymous event is excluded from
  adoption.
- Protect both workflow branches and restrict write access to trusted maintainers. Release signing
  credentials must never be injected into pull request jobs. Keep the legacy workflows and
  independent media tools separate.

## Compatibility and launch gate

The last historical Android production code observed during migration was 1002062. The nominal code
for 4.0.0 is 4000000. Always compare the proposed code with the current Play Console inventory. An
upload already accepted by Play can consume its code even when a release was never published.

V3 desktop reads stable QC tags directly. Only publish a complete desktop set after validating
upgrades from the installed V3, project preservation, the embedded updater key and clean restart on
every supported OS. The workflow signs Tauri updates. This does not certify Apple notarization or
Windows reputation. The macOS bundle declares a minimum of 10.13, which is not an end-to-end
compatibility guarantee. Check the actual runtime and bundled tools on the oldest supported systems.
Windows needs a compatible WebView2 runtime. Linux needs a compatible WebKitGTK and system
libraries, plus a working AppImage or deb installation path. Android declares API 24 minimum. If
older installations cannot upgrade safely, keep the desktop draft private until compatibility is
resolved. V3 cannot be filtered by the new service.

V4 reads `/v4/updates` and `/v4/updates/history`. It never falls back to the latest public release.
The native updater checks the selected tag and architecture. Google Play must offer the authorized
code to that device. The generic Store link remains available manually. An Android-only release
stays private on GitHub. Confirm the separate mobile transition only at full Play availability for
4.0.0.

See the administration memo and `docs/releases.md` in the API repository for permissions, recovery
and rollout. Run `node --test scripts/distribution/release-v4.test.mjs` for the workflow contract
tests.
