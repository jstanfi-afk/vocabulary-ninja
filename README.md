# Vocabulary Ninja

Vocabulary Ninja is an offline Android tablet app built around the Real English Word Up 400 vocabulary list. The supplied workbook contains 320 entries in 16 units. Vacation appears as the ninth sheet section and displays as Unit 9 despite the repeated Unit 10 heading in the source.

## Play

Create one local profile per student. Each Adventure unit contains five stages covering Korean-to-English recognition, spelling recognition, English-to-Korean recognition, English definitions, and typed recall. Each stage uses all 20 entries from the unit. A score of 16/20 unlocks the next stage, and passing all five stages unlocks the next unit.

Play six arcade games in individual practice or in a turn-based class competition on a shared tablet. Everyone in a class competition gets the same vocabulary prompts, starting layouts, and time limits. The Teacher dashboard shows student history, achievements, missed words, and class rankings. The dashboard also exports and restores progress as a JSON file.

## Install and update

Download [VocabularyNinja.apk](https://github.com/jstanfi-afk/vocabulary-ninja/releases/latest/download/VocabularyNinja.apk) from GitHub Releases. Install it on an Android tablet with a current Android System WebView. Future APKs signed with the same release key install over this version and retain student progress. You can also export a backup from the Teacher dashboard before updating.

The v1/v2 preview APKs were signed with debug keys. Android requires a matching signing key for in-place updates, so moving from a preview to the signed release requires a one-time export, reinstall, and restore. **Keep the preview installed until you have a backup.**

1. Connect the tablet with USB debugging enabled. Install Android platform-tools so that `adb` is on your path and authorize your computer on the tablet.
2. On a computer with Python and the `plyvel` package, run `python tools/export-preview-progress.py VocabularyNinja-preview.json`. The tool reads the installed debug preview's WebView storage using ADB and saves the JSON file locally.
3. Check that the file exists and contains student records before uninstalling the preview. Install the release APK and copy the JSON file to the tablet.
4. Open **Teacher dashboard → Restore backup** and choose the JSON file. Check the displayed student records.

If the export fails, keep the preview installed. The extraction tool reads the LevelDB storage layout used by current Android WebView versions.

## Build and verify

Use JDK 17, Gradle 8.9, Android SDK 35 and Android Build Tools 35.0.0.

```sh
gradle :app:lintRelease :app:assembleRelease
node tools/arcade-smoke.cjs
```

For the offline UI smoke test, install Playwright where Node can resolve it and set `CHROMIUM` to your installed Chromium executable before running `node tools/smoke.cjs`.

Keep the release signing key backed up privately. Sign the aligned unsigned APK using its `vocabulary-ninja` alias and verify the result with `apksigner verify --verbose VocabularyNinja.apk`. CI can sign with the same key when `VN_KEY_BASE64` and `VN_KEY_PASSWORD` are set as GitHub Actions secrets. Increment the version code before distributing an update.

Regenerate the bundled vocabulary from the source workbook with `python tools/import-word-up.py "/path/to/Word Up 400_Vocabulary Lists.xlsx"` using Python with `openpyxl` installed.
