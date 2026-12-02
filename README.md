# Night Market Studio

A Mac and Windows app for generating images and videos through AppleToken. Add your own AppleToken key to load your account’s catalog and quote each generation.

Left side is the control panel, right side is your gallery wall. Pick a model,
type a prompt, press Generate. Drop an image in and the app automatically
switches to the right endpoint (image-to-video, edit, or multi-reference)
without you having to know which is which.

AppleToken is the default on Mac and Windows. The image and video pickers include a bundled catalog from the first launch. Connect your key in Settings to check which routes your account can use. [Browse every AppleToken image and video route](MODELS.md).

## Install (no build required)

On Windows x64, download and run the `.exe` installer from [Releases](https://github.com/cakemacaronsy/night-market-studio/releases/latest). On Mac:

1. Download the latest `Night-Market-Studio-*.dmg` from
   [Releases](https://github.com/cakemacaronsy/night-market-studio/releases/latest).
2. Open the DMG and **drag Night Market Studio into the Applications shortcut**.
   Install it in Applications — running it from the DMG or Downloads breaks
   in-app updates (macOS runs quarantined apps from a temporary read-only copy).
3. First launch, macOS blocks it once because this free app isn't notarized:
   - Double-click it, click **Done** on the warning.
   - Open **System Settings → Privacy & Security**, scroll down, click
     **Open Anyway**, confirm.
   - Or skip the dialogs entirely:
     `xattr -dr com.apple.quarantine "/Applications/Night Market Studio.app"`
4. Open **Settings** (⌘, on Mac or ⚙ on Windows). Paste your AppleToken API key and choose **Save and load models**. Pick an **AppleToken** model for image or video. An optional fal.ai key powers prompt improvement.

Requires macOS 14 (Sonoma) or newer. Universal binary — Apple Silicon and Intel.

**Try it with zero credits:** Settings → turn on **Mock mode**. Every
generation returns a local placeholder so you can explore the whole UI without
an account.

## Build from source

Prerequisites (macOS only):

- Xcode 26 or newer (`xcode-select --install` is not enough — the full Xcode)
- [XcodeGen](https://github.com/yonaskolb/XcodeGen): `brew install xcodegen`

```bash
git clone https://github.com/cakemacaronsy/night-market-studio.git
cd night-market-studio
./scripts/build.sh        # generates the Xcode project and builds Release
open "build/Build/Products/Release/Night Market Studio.app"
```

Other scripts:

| Script | What it does |
|---|---|
| `scripts/build.sh` | XcodeGen + `xcodebuild` Release build, stamped with a timestamp build number |
| `scripts/package.sh` | Wraps the built app into `dist/Night-Market-Studio-<version>.dmg` |
| `scripts/release.sh <owner>/<repo>` | Builds, packages, and publishes a GitHub release (needs `gh auth login`) |

Nothing in the build depends on paths outside the repo, so it works from any
folder on any Mac. `build.sh` records its output path under
`~/Library/Application Support/FAL Studio/` purely so that a machine which
builds the app can offer one-click "install this build" updates.

## How your data is stored

Everything is local to your machine, per user:

```
~/Library/Application Support/FAL Studio/
├── fal_key            your API key, chmod 600 (never leaves your Mac except to fal.ai)
├── library.json       gallery index: prompts, models, settings, costs
├── custom_models.json endpoints you added yourself
├── media/             finished images and videos
├── thumbnails/
└── refs/              copies of reference images you used
```

Keys and galleries do **not** sync between machines — set up each Mac once.

## Costs

Studio shows an AppleToken quote before submitting a generation.

## Notes

- Not notarized: distributing without the Apple Developer Program means the
  one-time Privacy & Security approval above. Managed/enterprise Macs that
  forbid unnotarized apps can't run it.
- Prompt improvement (✨) and the model catalog follow each model's official
  fal.ai prompting guide, per model — not one generic template.
- Windows x64 installers are published alongside each Mac release.
