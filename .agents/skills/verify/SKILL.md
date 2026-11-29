---
name: verify
description: Build and drive the hfgui Electron app under Playwright to verify changes at the real UI, with screenshots as evidence.
---

# Verifying hfgui changes

Build, then drive the packaged output with playwright-core (already a devDependency):

```bash
export PATH="$HOME/.local/node/bin:$PATH"   # only if Node isn't on PATH (a local install there)
npm run build                                # electron-vite → out/
node scripts/screenshot.mjs /tmp/shots both  # every page, dark + light (seeded, see below)
node scripts/e2e.mjs                         # full download flow (real HF API)
node scripts/e2e-paste.mjs                   # omnibox, link drop, clipboard, drag-to-download
node scripts/e2e-throttle.mjs [shotDir]      # speed cap: app + socket rate, live toggle, pause
```

`scripts/e2e-mlx.mjs` downloads ~140 MB into the user's real `~/.exo/models` and leaves it
there — only run it when that is what you want. It skips if the folder already exists.

**hfgui's own updates** (GitHub Releases via electron-updater, `src/main/appUpdater.ts`).
Only packaged builds update, so under the drivers (`Electron out/main`) the status is
`unavailable` ("This is a development build…"). To see the UI in any state, inject one:
`__hfguiTest.setAppUpdate({ status: 'ready', version: '0.3.0', checkedAt: Date.now() })`
(also `idle` / `checking` / `downloading` with `percent` / `error` with `message`). A
`ready` status shows the sidebar card (`app-update-card`, which restarts on click) and a
toast once per version (`app-update-toast-restart`). Settings → About has
`app-update-status`, `app-update-check` and `app-update-settings-restart`. With downloads busy,
restarting opens an alertdialog first (`app-update-restart-confirm`). For the real thing,
run `npm run build && npm run e2e:update -- [shotDir]`. It takes several minutes, needs a Developer ID
Application identity in the keychain (see `docs/RELEASING.md`), builds and signs two throwaway `hfgui-update-test` apps (own bundle id, profile at
`~/Library/Application Support/hfgui-update-test`, deleted at the end), serves the newer
from a local feed, restarts mid-download, and checks the relaunched copy resumed it. The
release pipeline's dry run is `APPLE_KEYCHAIN_PROFILE=hfgui npm run release -- --no-upload`
(`hfgui` is the notarytool profile `docs/RELEASING.md` sets up; add `--allow-dirty` for
uncommitted work). It notarizes for real (minutes) and never
uploads.

`screenshot.mjs` shoots Overview, Discover, Browse (grid and table), the model sheet,
Downloads, Settings, Private inference, the Guide and the first-run welcome. It seeds `downloads.json` with sample jobs (paused, failed,
finished — nothing on disk), points `HF_HOME` at an empty dir so no personal token or
account lands in a screenshot, and exits 1 on CSP errors, page errors, or an interactive
element left inside a window drag region (Playwright clicks bypass drag regions, so this
computed-style check is the only thing that catches them). Settings shows real folder
paths — keep it out of anything committed.

Custom drivers: copy the launch block from `scripts/screenshot.mjs` — it runs
`node_modules/electron/dist/Electron.app/Contents/MacOS/Electron out/main/index.js`
with `HFGUI_USER_DATA_DIR` pointed at a `mkdtempSync` dir (pre-seed
`settings.json` there with `{"customDir": "/tmp"}` so no native dialog opens). Any driver
that downloads must click `destination-custom` and check the job's `jobDir` — on a Mac
where LM Studio or exo is installed, hfgui auto-selects it otherwise.

**First-run welcome.** A profile with no `settings.json` opens on the welcome screen
(`data-testid="onboarding"`), which covers the whole app. Any seeded `settings.json` counts
as an existing install and skips it; seed `{"onboarded": false}` to show it, or flip it live
with `window.hfgui.setSettings({ onboarded: false })` + `__hfguiTest.refreshSettings()`.
Its destination radios are `onboarding-{kind}`; LM Studio and exo appear only when installed.
To see hfgui as someone without them, launch with `HOME` set to an empty temp dir — neither
app is detected, and `~/Models` resolves inside that dir.

**Model updates.** Automatic update checks don't run under a driver (`HFGUI_USER_DATA_DIR`
set); call `window.hfgui.checkForUpdates()` (results by job id, also `getUpdates()`), or click
**Check for updates** on Downloads. A row with a newer version gets `update-{jobId}`, which
opens a dialog: `update-replace` / `update-keep` (radios), `update-confirm`. An update builds
in `<jobDir>@<new rev7>`, then moves into `jobDir` file by file; kept, the old version's
files move to `<jobDir>@<old rev7>`. Updates (any size) and downloads with under 256 MB left
skip the slot limit and don't take a slot, so a test update runs even while big downloads
hold every slot and more wait in the queue. Never run a driver on a copy
of a real `downloads.json`: launch-time cleanup (duplicate updates, unfinished
moves) acts on the folders it names. To test without the real Hub, rewrite main's fetch to a local server
(`app.evaluate` replacing `https://huggingface.co/`) that answers `/api/models/{repo}`
(`{sha}`), `/api/models/{repo}/tree/{sha}` (files with `oid`, and `lfs.oid` for big ones)
and `/{repo}/resolve/{sha}/{path}`; a local, untracked `.context/verify-updates.mjs` does this, if your checkout has one.

Gotchas:

- The app **lands on Overview**. The card grid lives on Browse: call
  `__hfguiTest.setView('browse')` before waiting for `[data-testid="model-grid"] > button`.
- Driver scripts must live **inside the repo** (`.context/` is gitignored) or
  `import 'playwright-core'` won't resolve.
- Playwright pins `prefers-color-scheme` on attach. Always start with
  `await win.emulateMedia({ colorScheme: null })` — otherwise `nativeTheme.themeSource`
  changes never reach the page and the theme looks broken when it isn't.
- After setting `nativeTheme.themeSource`, **wait for the class, not a timeout**:
  `await win.waitForFunction(t => document.documentElement.classList.contains('light') === (t === 'light'), theme)`.
  `<html>` carries `.light` or `.dark` (shadcn tokens key off `.dark`; drivers wait on
  `.light`). Propagation can lag a second or more when the renderer is busy.
- Reading a screenshot you have already read at the same path can serve a stale image.
  Write to a new filename, or confirm with pixels (`sips -z 1 1 -s format bmp`).
- Test hooks on `window.__hfguiTest`: `openModel(id)`, `setView(view)` (views:
  `overview`, `discover`, `browse`, `downloads`, `private-inference`, `guide`, `settings`),
  `getJobs()`, `getUi()`, `openRef(text)`, `beginDrag(model)` / `endDrag()` /
  `getDragModel()`, `dropModel(model, kind)`, `refreshSettings()`, `setAppUpdate(status)`,
  `setMemoryGB(gb)` (see the app as on a Mac with that much memory — fit hints and
  Discover's picks; on a Mac with lots of memory, use it to check small-Mac layouts).
  The hooks exist in a run from source (what every driver here launches); a packaged
  build installs them only when started with `HFGUI_TEST_HOOKS=1`, as `e2e-update.mjs` does.
- Useful selectors: `[data-testid="model-grid"] > button` (the grid's direct children must
  stay `<button draggable>` elements), `model-table`, `layout-grid` / `layout-table`,
  `overview-picks` (Overview's recommendations, `> button` children), Discover's
  `discover-tab-{chat|coding|vision|speech|embeddings}`, `discover-gguf` / `discover-mlx`,
  `memory-ladder` with `ladder-{GB}` stops, `discover-picks` and `discover-popular` (both
  `> button`), `discover-bigger-mac` (shown while a bigger Mac's stop is selected), Browse's
  `remix-note` / `remix-toggle` (the default listing hides uncensored and adult remixes —
  a driver taking the first card gets a regular model),
  `nav-{view}`, `[data-testid="search-input"]`,
  `[data-testid^="download-"]`, `destination-{kind}` (radio items), `omnibox-open`,
  `clipboard-chip`, `sheet-error` (+ `data-error-code`), `downloads-dock`,
  `drop-target-{kind}` (only for places that exist on the Mac, like `destination-*`),
  `system-stats` (sidebar), `#guide-{section}` (Guide cards: `how`, `formats`, `sizes`,
  `location`, `running`, `gated`, `space`), `cancel-{jobId}` / `dock-stop-{jobId}` →
  `cancel-confirm` (cancelling asks first once bytes have landed).
- Copy that the drivers match on: `Completed` (a finished row's status badge — tabs,
  headings and summaries on Downloads say "finished" so the match stays meaningful),
  `No downloads yet.` (empty state), and the inline button `aria-label="Remove from list"`.
  Nothing always on screen — sidebar, header, dock, toasts — may render those, and no new
  testid may start with `download-`.
- `scripts/e2e-mlx.mjs` asserts `locator('text=/Users/').first()` over the **whole page** —
  the model sheet's destination path must stay the only absolute path rendered as text,
  and no other text anywhere may contain "Users". Show other paths with `displayPath()`
  (`@/lib/utils`), which renders the home folder as `~`.
- Don't wrap buttons a driver clicks right before Escape (`download-*`, `destination-*`,
  `omnibox-open`) in tooltips: an open tooltip takes the Escape. The sheet focuses its own
  panel on open for the same reason.
- To run main-process checks use `app.evaluate(({ nativeTheme }) => ...)`. Under a driver
  (`HFGUI_USER_DATA_DIR` set) notifications are recorded, not shown:
  `app.evaluate(() => globalThis.__hfguiNotifications)`; the Dock badge is
  `app.evaluate(({ app }) => app.dock.getBadge())`. Notifications only fire while the
  window is unfocused — blur it via `BrowserWindow.getAllWindows()[0].blur()`.
- Network-level measurement: `nettop -P -x -n -d -L <n> -s 1 -J bytes_in -p <pid>` on the
  Electron main process (`app.process().pid` — Node's fetch runs there). **`-n` is required**:
  without it nettop blocks on reverse-DNS lookups and prints nothing. In `-d` mode the first
  sample is a cumulative total; drop it and average the rest.
- Settings changed over IPC from a driver don't reach the UI's cache on their own — call
  `__hfguiTest.refreshSettings()` before asserting on anything the renderer computes from them.
- Storage: `window.hfgui.getStorageReport()` (`held` per unfinished job, `leftovers`,
  `missing`), `cleanLeftovers()`, `deleteDownload(jobId)` → confirm with `delete-confirm`.
  Cleanup only deletes paths in `userData/incomplete-files.json` (the ledger of files hfgui
  wrote for unfinished downloads) — test it on a seeded temp folder, never on the real
  LM Studio / exo libraries. Removing an unfinished job with `removeDownload` keeps its data,
  which is how a driver makes leftovers.
- Speed limit selectors: `speed-chip` (header), `speed-limit-label`, and by role
  `getByRole('switch', { name: 'Limit download speed' })` /
  `getByRole('slider', { name: 'Download speed limit' })`.
- Popovers, dialogs and the sheet animate (open ≤300 ms, close ≤200 ms); screenshot after
  they settle, or they look translucent.
- Many runs back to back can hit Hugging Face rate limits or slow responses: a driver that
  times out waiting for cards or quant rows right after other runs usually passes on a
  re-run. Check `curl -s -o /dev/null -w "%{http_code}" https://huggingface.co/api/models?limit=1`.
