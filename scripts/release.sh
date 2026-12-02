#!/bin/bash
# Build, package, and publish a GitHub release so other Macs' copies of
# Night Market Studio see the update (Settings → Updates → GitHub repo).
#
# One-time setup:
#   1. gh auth login
#   2. gh repo create <owner>/night-market-studio --private   (or public)
#   3. In the app: Settings → General → Updates → GitHub repo = <owner>/night-market-studio
#
# Usage: ./scripts/release.sh <owner>/<repo> [notes]
set -euo pipefail
cd "$(dirname "$0")/.."

REPO="${1:?usage: release.sh <owner>/<repo> [notes]}"
NOTES="${2:-}"

./scripts/build.sh
./scripts/package.sh

VERSION=$(defaults read "$(pwd)/build/Build/Products/Release/Night Market Studio.app/Contents/Info" CFBundleShortVersionString)
DMG="dist/Night-Market-Studio-$VERSION.dmg"
TAG="v$VERSION"

gh release create "$TAG" "$DMG" \
  --repo "$REPO" \
  --title "Night Market Studio $VERSION" \
  --notes "${NOTES:-Night Market Studio $VERSION}" \
  --latest
echo "Released $TAG to $REPO"
