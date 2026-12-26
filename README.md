# pureline

A minimalist plain-text editor with zero runtime dependencies. Documents are
stored as plain `.txt` files; the editor keeps each paragraph as a clean `<p>`
and stores inline emphasis as lightweight markers in the saved text.

## Install

### Web / GitHub Pages (offline PWA)

Open the Pages deployment (or any static server hosting `dist/`) in a browser.
The app works offline after the first load; use the browser's "Install app" /
"Add to Home Screen" action to run it standalone.

### iOS — Scriptable

1. Install [Scriptable](https://scriptable.app) from the App Store.
2. Download `Pureline.scriptable.js` from the latest
   [GitHub Release](https://github.com/HC-NC/pureline/releases/latest) and copy
   it into Scriptable: Scripts → `+` → paste, or open the file in the Files app.
3. Run the script once; it opens the full editor in a WebView.
4. The header (`icon-color: brown; icon-glyph: pen-nib`) sets the script's icon
   inside Scriptable. For a Home Screen icon, create a Shortcuts shortcut with
   "Run Script" → Pureline and add it to the Home Screen. Tip: turn off
   Shortcuts' "Show When Run" option so no banner appears when launching.
5. Updates: open the Files drawer and tap "Check for updates" to install the
   latest release from GitHub without leaving the app.
6. Quick capture from Share Sheet / Shortcuts: launch the script with shared
   text (`args.plainTexts`) or Shortcuts query parameters (`text`, optional
   `mode=new` or `mode=append`, optional `name`). With no explicit mode the
   text appends to an already open document and otherwise opens as a new
   document. In Shortcuts, add "Run Script" → Pureline and pass the input as
   `text`; from a Share Sheet use "Run Script" with the shared text.

### Desktop — Windows, macOS, Linux

Download the release binary for your platform:

- **Windows:** `Pureline-*-setup.exe` runs the installer; `Pureline-windows-x64-portable.exe`
  is a standalone single-file build that runs without installing.
- **macOS:** `Pureline-*.dmg` — open and drag Pureline to Applications.
- **Linux:** `Pureline-*.AppImage` — `chmod +x` and run.

Builds are unsigned: on macOS right-click → Open on first launch, on Windows
choose "More info → Run anyway".

### iOS — unsigned IPA (AltStore / Sideloadly)

Each release also attaches `Pureline-ios-unsigned.ipa`, an unsigned build of
the Tauri app. It cannot be installed directly or submitted to the App Store;
sideload it with a signing tool on a computer:

1. Install [AltStore](https://altstore.io) (or AltServer) or
   [Sideloadly](https://sideloadly.io) on Windows/macOS and connect your iPhone.
2. Drag `Pureline-ios-unsigned.ipa` into the tool, sign it with your own Apple
   ID, and install it on the device.
3. Trust the developer certificate under Settings → General → VPN & Device
   Management if prompted.

Free Apple IDs require refreshing the app every ~7 days. This build is
unsigned and not notarized by Apple; use the Scriptable version above if you
prefer no sideloading.

### Android

Download `Pureline-android.apk` from the release and install it (allow
"Install unknown apps" for your file manager/browser when prompted).

## Features

- Full-width text area with configurable side margins, font, size, line height,
  paragraph indent and spacing.
- Hidden inline formatting — bold, italic, underline, and accent — edited through
  the floating context menu (right-click or long-press) or shortcuts
  `Mod+B` / `Mod+I` / `Mod+U` / `Mod+Shift+H`. Saved `.txt` files contain
  `**bold**`, `*italic*`, `__underline__`, and `==accent==` markers; literal
  marker characters typed or pasted are never auto-converted to formatting.
- Five themes: four presets (Light, Paper, Dark, OLED) plus a Custom builder
  with background, text, muted, accent, and surface colors. `Auto` follows the
  system appearance; `Mod+Shift+D` cycles the presets.
- Floating island chrome: a compact title pill, minimal edge triggers, a
  bottom metrics pill, and an edge fog mask so text dissolves under the islands.
- Files and Settings open as Apple HIG-style floating sheet drawers with a
  grabber, Done button, and dimmed scrim. Desktop supports edge-dwell peek;
  touch devices support edge-swipe with drag follow.
- Snapshot undo/redo (`Mod+Z`, `Mod+Shift+Z`, `Ctrl+Y`) with coalesced typing
  steps, plus typewriter mode, paragraph focus mode with dimming, smart
  typography, optional typing audio, and spellcheck.
- Quiet floating find & replace (`Mod+F` or the Find trigger) with match
  counts, wrapping navigation, case toggle, and replace current/all. Matches
  are painted with the CSS Custom Highlight API so keyboard focus stays in
  the find field while typing.
- Reading (zen) mode hides both bars; toggle it by clicking or tapping the title
  pill or pressing `Mod+Shift+.`; tap anywhere or press `Esc` to restore.
- Smart typography: `--` → `—`, `...` → `…`, straight quotes → `«`/`»`, and
  simple `• ` / `- ` list continuation (second Enter on an empty item exits).
- Unsaved-changes guard (Save / Discard / Cancel) before New, Open, and recent
  files, plus an idle autosave toggle and crash-recovery drafts.
- Recent-files list (last 8 opened/saved files).
- Caret focus lands in the first paragraph on boot, New, Open, and recent open.
- Optional session gains in the status bar: word delta against the document's
  load baseline and active writing time (gaps over 60 s excluded). Enable
  "Session gains" in Settings; "Reset session" re-baselines on demand.

## Storage locations

### Web (Chromium File System Access)

- Documents stay as user-chosen `.txt` files on disk.
- The active `FileSystemFileHandle` and the recent-file handles (up to 8) are
  stored in IndexedDB database `pureline` (stores `handles` and `recent`).
- Settings are stored in `localStorage` under `pureline.config.v1`.
- The crash-recovery draft is stored in `localStorage` under
  `pureline.draft.v1` (skipped above ~4 MB).

### Scriptable (iOS)

- Documents live in the Scriptable documents directory (iCloud when available,
  otherwise local).
- Launcher state is `pureline-state.json` in the Scriptable local library
  directory: last file name, recent paths (up to 8), and draft metadata.
- The crash-recovery draft text is `pureline-draft.txt` next to the state file
  in the local library directory — invisible in the Files app and not synced to
  iCloud.

### Tauri (desktop & Android wrapper)

- Documents stay as user-chosen `.txt` files; paths come from the native dialog.
- Last file, recents (up to 8) and the recovery draft live as
  `pureline-state.json` and `pureline-draft.json` in the app-data directory.

### Memory fallback

When neither a native bridge nor File System Access is available, saving and
recents stay in memory for the session; settings and the recovery draft still
use `localStorage`.

## Shortcuts

- `Mod+S` save · `Mod+O` open · `Mod+F` find & replace · `Alt+N` / `Mod+Shift+N` new
- `Mod+B` bold · `Mod+I` italic · `Mod+U` underline · `Mod+Shift+H` accent
- `Mod+Z` undo · `Mod+Shift+Z` / `Ctrl+Y` redo
- `Mod+Shift+F` focus mode · `Mod+Shift+T` typewriter mode · `Mod+Shift+.` reading (zen) mode
- `Mod+Shift+D` cycle theme presets (`light` → `paper` → `dark` → `oled`; from
  Custom back to `light`) · `Mod+Shift+M` toggle typing audio
- `Escape` closes the find bar, restores reading-mode bars, then the dialog, then the drawer
- Reading mode hides both bars completely; tap anywhere, click the title pill, or press `Esc` / `Mod+Shift+.` to restore them

## Formatting markers

Formatting is visual while editing and serializes to portable markers when a
document is saved as `.txt` (and read back the same way):

| Style | Markers | DOM |
| ----- | ------- | --- |
| Bold | `**text**` | `<strong>` |
| Italic | `*text*` | `<em>` |
| Underline | `__text__` | `<u>` |
| Accent | `==text==` | `<mark class="pl-accent">` |

Literal `*`, `_`, `=`, and `\` characters in plain text are escaped on save.
Typing or pasting those characters never triggers formatting; marks change only
through the formatting commands.

## License

Pureline is free software: you can redistribute it and/or modify it under the
terms of the GNU General Public License v3.0 (`GPL-3.0`). See
[`LICENSE`](LICENSE) for the full text.

Created by [HC-NC](https://github.com/HC-NC).

## Development

```bash
npm run check   # validate and bundle in memory
npm test        # pure node:test unit tests (no browser)
npm run build   # write dist/ (HTML, Scriptable launcher, PWA files)
npm run icon    # regenerate assets/icon.png and src-tauri/icons/ from assets/icon.svg
npx @tauri-apps/cli build   # native desktop bundles (requires Rust + Tauri v2)
```

The build bundles source modules with the tiny zero-dependency bundler in
`scripts/bundle.js`; `src/package.json` only marks source `.js` files as ES
modules for the Node test runner. Releases are built by
`.github/workflows/release.yml` on `v*` tags (and manual dispatch); the PWA
deploys to GitHub Pages when a `v*` release tag is pushed via
`.github/workflows/pages.yml`.
