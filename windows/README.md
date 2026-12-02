# Night Market Studio for Windows

Generate images and videos with the AppleToken routes listed for your account. Open Settings, save your AppleToken key, then select a model. [View the image and video catalog](../MODELS.md).

## Development

```
npm install
npm run tauri dev     # native window (macOS or Windows)
npm run dev           # UI only in a browser (mock mode works)
```

## Building the Windows installer

CI does this automatically: pushing a `v*` tag runs
`.github/workflows/windows-release.yml` on a `windows-latest` runner, builds
the NSIS installer (`Night Market Studio_<version>_x64-setup.exe`), and attaches it to
the GitHub release for that tag — alongside the macOS `.dmg`.

On a Windows machine you can build locally with:

```
npm install
npx tauri build --bundles nsis
# → src-tauri/target/release/bundle/nsis/*.exe
```

## Where data lives

`%APPDATA%/com.seanyu.falstudio/` — `library.json`, `media/`, `thumbnails/`,
`refs/`, and the `fal_key` file. UI preferences (language, mock mode, improve
LLM, update repo) live in the webview's localStorage.

## Release versioning

Keep `windows/package.json`, `windows/src-tauri/tauri.conf.json`, and
`windows/src-tauri/Cargo.toml` versions in sync with the release tag: the
in-app updater compares the running version against the latest release tag and
offers the download when the tag is newer and carries a Windows installer
asset.
