[Open Canvas](../README.md) · [Setup](setup.md) · [Canvas](canvas.md) · [Review](review.md) · [Development](development.md)

# Development

Node 22.13+ is sufficient for the core. There is no dependency installation or viewer build.

```sh
node server.js
node server.js --project "path/to/project"
node server.js "path/to/designs"
npm test
npm run bench
```

The first command serves the examples in a checkout. The positional form watches a specific design directory. Source checkouts print the loopback URL without opening a browser. The old `assets-studio` CLI alias remains available.

## Where things live

| Path | Responsibility |
| --- | --- |
| [server.js](../server.js) | CLI options, opening the browser and stopping the server. |
| [src/](../src/) | Native browser and Node.js code, including the viewer's local font and artwork. |
| [assets/](../assets/) | Standalone designs shown when you start a checkout. |
| [desktop/](../desktop/) | Windows launcher and installer, portable macOS and Linux launcher, packaging scripts. |
| [.github/](../.github/) | Tests, release automation and README media. |

Start with [project.js](../src/project.js) for folder setup and [core.js](../src/core.js) for the server. `startCanvas({ directory, prefix, port })` returns the local URL and a close function. File changes reach the browser through Server-Sent Events.

For the UI, [studio.js](../src/studio.js) coordinates interactions, [workspace.js](../src/workspace.js) builds the explorer and menus, and [rendering.js](../src/rendering.js) manages live frames and stills. [preview.js](../src/preview.js) runs inside a design.

## Desktop packages

Keep the runtime file list in [package.json](../package.json) in sync with changes under `src/`. npm and both desktop builders use it. Start with a fresh output directory when switching from a flat build.

On Windows x64 run `npm run build:windows` to produce an unsigned `dist/OpenCanvasSetup.exe` and the portable `dist/Open Canvas/` folder. The intermediate `dist/canvas.zip` is embedded in the installer. The build uses the Windows .NET Framework compiler, PowerShell, the local Node executable and its matching license. It fetches the license once if `dist/NODE-LICENSE-<node-version>.txt` is missing. Packaging uses an explicit file list that excludes internal product documentation and designs. See [Windows release signing](../.github/signpath/README.md) for the separate release process.

For Mac and Linux, `npm run build:portable` uses Python 3.9+ and its standard library at packaging time only. Alternatively use `python3 desktop/build-portable.py linux-x64` or substitute `linux-arm64`, `darwin-x64` or `darwin-arm64`. The script caches official Node archives in `dist/`, checks pinned SHA-256 hashes, and bundles the executable and license with the same viewer file list. Run `node --test .github/portable-smoke.mjs` on the corresponding host to extract and start the app without a GUI.

## Validation

The benchmark copies the example gallery to a temporary folder and adds a 200-section HTML page. It measures server readiness, ten saves through event delivery and retrieval of the changed bytes, server RSS and idle CPU. Browser rendering and GPU usage are outside this measurement.

Optional checks use a separate Playwright installation. Set `PLAYWRIGHT_CORE` to its absolute module path or use an available `playwright-core` package with Chromium. Run `node .github/browser.mjs` for end-to-end workflows, `node .github/browser.mjs --bench` for synthetic galleries, `--lod` for zoomed-out frame counts, `--cold` for dynamic thumbnail pixels or `--review` for history, diagnostics and presentation. Add `--hardware` to test 500 files using installed Chrome on Windows. The workflow tests use the clipboard. After a Windows build run `powershell.exe -NoProfile -File .github/desktop-smoke.ps1` to check the embedded files and start the packaged server in a temporary project. See [validation notes](validation.md) for measurements and scope.
