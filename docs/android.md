# Android build and installation

LearnHarness for Android runs the existing LearnHarness server and interface locally on an ARM64 phone. It needs no desktop server, Termux app or ADB connection after installation. Provider requests still use the provider configured in the app and require internet access.

The documented minimum is **Android 13 on ARM64 (`arm64-v8a`)**. Device evidence is narrower than that target:

| Device and Android version | Evidence |
| --- | --- |
| Xiaomi 2411DRN47I, Android 16 | Previously exercised on an earlier build. The current `main` revision has not been rechecked on hardware. |
| Other models and Android versions | Not verified. |

Treat the minimum version as a build target, not a promise that every device has been tested.

## Personal release

This fork integrates [0.9.3](https://github.com/amosblomqvist/learnharness/releases/tag/v0.9.3) into the Android port. The package is `ai.learnharness.android.personal`. To switch from the debug app, create a password-protected backup in General settings and keep the original app installed until you have checked your restored sessions and graph. The backup excludes provider credentials and does not guarantee transfer of third-party plugin state. Reconnect providers separately.

The owner can run `bash android/setup-personal.sh` once from a trusted checkout on Linux with GitHub CLI, OpenSSL and JDK 17 installed. The script is specific to ndrewA/learnharness-android. It creates a private signing directory under `~/.local/share/learnharness-signing`, sets the two Actions secrets and requests a main build. Back up that whole directory securely. Repository administrators and future workflow changes must be trusted with access to signing secrets.

Download the `LearnHarness-signed-<number>` artifact from a successful main build while signed into GitHub. Extract the ZIP and open LearnHarness.apk. If the secrets are absent the signing test discards the temporary key and no signed artifact is published. Never uninstall an existing personal build to work around an update error without first backing up its data.

On resume, the app requests public GitHub artifact metadata at most once per day under normal conditions. It opens a newer build in the browser after confirmation. Android requires the same signing key for updates. Release checks are separate from the upstream compatibility workflow, which tests candidates on an isolated runner. Only the personal package uses the Android Keystore wrapper for ChatGPT credentials. This does not cover API keys for other providers. Desktop-only features such as native desktop speech workers are outside the Android build.

## Debug install

Build the APK using the steps below, or install a copy supplied by the project maintainer. To install a locally built APK over an existing installation while keeping its data, use:

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -n ai.learnharness.android/.MainActivity
```

You can also copy `android/app/build/outputs/apk/debug/app-debug.apk` to the phone and open it there. Android may ask you to allow installation from that file app.

This is a debug-signed direct-install build, not a Play Store release. Android requires an update to use the same signing key as the installed APK. Keep your signing key for future updates; it is not included in this repository. Uninstalling or clearing app storage erases learning records and provider connections.

## Build from source

The commands below target Linux. Install Node.js 26 with npm, Java 17 or newer, Android SDK 36, Python 3, Rustup, and the `ar`, `readelf`, `bsdtar` and `patchelf` tools. Set `ANDROID_HOME` to the SDK directory. Network access is needed to install npm dependencies and fetch the checksum-pinned Android runtime packages and source.

```bash
npm ci
npm run plugins:setup
npm run build
node scripts/build-server.mjs
python3 android/prepare.py
./android/gradlew -p android :app:assembleDebug :app:lintDebug
```

`android/prepare.py` checks the pinned Termux Node.js 26 runtime and native libraries against `android/runtime/termux-lock.json`. It builds resvg from a checksum-pinned upstream source revision using Rust 1.99.1 and Android NDK 29, with 16 KB ELF page alignment; the Android canvas binary is pinned by the npm lockfile's integrity hash. The packaging step includes the production server and required runtime files, restores Next.js package symlinks, and preserves license notices. It excludes host-platform native binaries. CI inspects every packaged ARM64 ELF library and fails on incorrect machine type, missing app identity, private data paths or ELF segments aligned below 16 KB.

## Android behavior

- The app starts Node from its packaged native library directory and binds the local server to `127.0.0.1:43872` for Personal or `127.0.0.1:43871` for debug. A per-launch random cookie plus host and origin checks gate the server.
- Learning records and provider connections stay in app-private storage. Android cloud backup and device transfer are disabled for that profile.
- On launch, the runtime package is reused only when its install marker and server entrypoints are present; an incomplete extraction is discarded and unpacked again.
- A foreground service keeps accepted work running while the interface detaches. When the app is backgrounded, it stops the local server after ten idle minutes; active work is rechecked every minute. Android can still stop data-sync work at its system time limit; reopening the app restarts the local server and upstream recovery behavior applies.
- File imports and Markdown, SVG and HTML exports use Android's document picker. Exports are limited to 25 MB.
- General settings can create a password-encrypted backup of sessions, knowledge, preferences and prompt overrides. Restore checks the archive before offering merge or replace. Saved provider credentials, subscription sign-ins, diagnostics and temporary jobs are excluded; users reconnect providers after restoring.
- Browser-based subscription sign-in opens in the phone's browser and returns through the local callback listener.
- Demo checks run in a separate WebView with file access and the app bridge disabled. Requests are capped at 4 MiB, diagnostics at 64 entries of 512 characters per category, probe results at 256 KiB, and responses at 1 MiB; the runner reports console errors, page errors, failed resources and asynchronous probe results.
- Android Back dismisses the active menu or dialog before navigating. Menus, settings, information panels, chains controls and chat layout adapt to small viewports and keyboard resizing.

Desktop-only local CLI providers and Electron's desktop updater are not Android features. Install a newer build to update.

## Checks and limits

The source suite covers the local app capability check, bounded Android demo diagnostics/transport, export picker bridge, draft isolation, atomic JSON writes, runtime-extraction readiness and encrypted backup validation/restore recovery. Android CI runs JVM unit tests, assembles and lints the release APK, and validates app identity, private-data exclusion and 16 KB ELF alignment. The previous device check exercised installation, provider connection, lesson generation, demos, keyboard resizing, Back navigation and opening the document picker. The picker save/import round trip was not completed, and the current build has not been installed on hardware. A synthetic browser test completed encrypted backup creation, preview and restore. It checked 320 CSS pixels with a simulated 200% root text size; this does not verify Android system font scaling or physical touch dimensions.

Earlier browser sweeps of the original port found no page-wide horizontal overflow on Home at 320, 360, 640, 800 and 1024 CSS pixels; Settings at 320, 360, 640 and 800 pixels; and Chains at 320, 360 and 800 pixels. Samples included an 800×480 short-landscape viewport, but do not cover every app surface, phone, tablet, font scale or Android window mode. TalkBack acceptance, release signing and Android 15 background timeout behavior remain unverified.

An earlier ChatGPT subscription-backed lesson was tested using a user-authorized account connection. This repository does not add API-key billing. Provider access, model availability and account terms remain controlled by each provider.

### Attachments and touch checks

Tap the paperclip to open Android Files. Select up to 10 documents (100 MiB total). Each selection creates private copies under the app profile's Attachments directory. Removing a reference from a draft leaves its copy on the phone for later use. The original files stay unchanged. Allow extra free storage for large PDFs. Sending a prompt can share selected content with the configured provider.

The mobile browser test checks the packaged interface with a simulated picker response. A separate emulator job uses the Android system picker and a debug host connected over adb reverse to the packaged server running on Linux. It uses a sample PDF and no provider credentials. It does not exercise ARM binaries or Samsung-specific firmware.
