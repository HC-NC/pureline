# pureline

A minimalist plain-text editor with zero runtime dependencies. Documents are
stored as plain `.txt` files; the editor keeps each paragraph as a clean `<p>`
with text-only content.

## Features

- Full-width text area with configurable side margins, font, size, line height,
  paragraph indent and spacing.
- Light / dark themes, typewriter mode, paragraph focus mode with dimming,
  smart typography, optional typing audio, and spellcheck.
- Smart typography: `--` → `—`, `...` → `…`, straight quotes → `«`/`»`, and
  simple `• ` / `- ` list continuation (second Enter on an empty item exits).
- Minimal top bar with Files and Settings overlay drawers. Desktop supports
  edge-dwell peek; touch devices support edge-swipe with drag follow.
- Unsaved-changes guard (Save / Discard / Cancel) before New, Open, and recent
  files, plus an idle autosave toggle and crash-recovery drafts.
- Recent-files list (last 8 opened/saved files).
- Caret focus lands in the first paragraph on boot, New, Open, and recent open.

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

### Memory fallback

When neither a native bridge nor File System Access is available, saving and
recents stay in memory for the session; settings and the recovery draft still
use `localStorage`.

## Shortcuts

- `Mod+S` save · `Mod+O` open · `Alt+N` / `Mod+Shift+N` new
- `Mod+Shift+F` focus mode · `Mod+Shift+T` typewriter mode
- `Mod+Shift+D` toggle theme · `Mod+Shift+M` toggle typing audio
- `Escape` closes the dialog, then the drawer

## Development

```sh
npm run check   # validate and bundle in memory
npm test        # pure node:test unit tests (no browser)
npm run build   # write dist/pureline.html and dist/Pureline.scriptable.js
```

The build bundles source modules with the tiny zero-dependency bundler in
`scripts/bundle.js`; `src/package.json` only marks source `.js` files as ES
modules for the Node test runner.
