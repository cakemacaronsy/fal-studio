#!/bin/bash
# Package Night Market Studio.app into a distributable DMG in dist/.
# The DMG contains the app, an Applications shortcut, and install notes.
# No API key is ever bundled — each user adds their own in the app's Settings.
set -euo pipefail
cd "$(dirname "$0")/.."

APP="build/Build/Products/Release/Night Market Studio.app"
[ -d "$APP" ] || { echo "Build first: ./scripts/build.sh"; exit 1; }

VERSION=$(defaults read "$(pwd)/$APP/Contents/Info" CFBundleShortVersionString 2>/dev/null || echo "1.0")
STAGE=$(mktemp -d)/FALStudio
mkdir -p "$STAGE" dist

cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"

cat > "$STAGE/READ ME FIRST.txt" <<'EOF'
Night Market Studio — Install Notes
==========================

REQUIRES: macOS 14 (Sonoma) or newer. Apple Silicon and Intel both work.

INSTALL
1. Drag "Night Market Studio" onto the "Applications" shortcut.
2. FIRST LAUNCH — macOS will block it once because this free app is not
   notarized by Apple ($99/yr program). This is expected. To approve it:
   a. Double-click Night Market Studio; when macOS says it can't verify it, click Done.
   b. Open System Settings -> Privacy & Security, scroll down, and click
      "Open Anyway" next to the Night Market Studio message, then confirm.
   (On macOS 13/14 you can instead right-click the app -> Open -> Open.)
   Terminal alternative that skips all dialogs:
   xattr -dr com.apple.quarantine "/Applications/Night Market Studio.app"
3. This approval is needed only once per version.

YOUR OWN API KEY (required)
Open Settings (Cmd+,), paste your AppleToken key and choose Save and load models.

UPDATES
The app checks this project's GitHub releases automatically and shows an
Update button in the toolbar when a newer version exists.

TRY IT FREE FIRST
Turn on "Mock mode" in Settings to explore the app with placeholder
images/videos — no account or credits needed.

COSTS
Review your AppleToken quote before submitting each generation.

Your works are saved in:
~/Library/Application Support/FAL Studio/
EOF

DMG="dist/Night-Market-Studio-$VERSION.dmg"
rm -f "$DMG"
hdiutil create -volname "Night Market Studio" -srcfolder "$STAGE" -ov -format UDZO "$DMG" >/dev/null
rm -rf "$(dirname "$STAGE")"
echo "Packaged: $(pwd)/$DMG"
