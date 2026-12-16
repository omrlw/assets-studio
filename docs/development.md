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

- `project.js` resolves the project layout. `server.js` handles process lifetime and CLI arguments.
- `core.js` exports `startCanvas({ directory, prefix, port })`, returning the local URL and a close function. It indexes titles, watches the design directory, serves immutable originals and sends file deltas via Server-Sent Events.
- `index.html` and `studio.css` define the viewer. `studio.js` coordinates selection, navigation and file changes. `workspace.js` renders the explorer, menus, dialogs and gallery layouts. `rendering.js` budgets live frames and caches stills.
- `context.js` builds prompts, `clipboard.js` handles capture and transfer, and `notes.js` edits notes. `history.js` handles file requests and Undo. `portability.js` manages workspace preferences. `versions.js` manages local snapshots. `diagnostics.js` runs inside the sandbox. `geometry.js` implements packing, snapping and collision handling. `annotations.js` parses and updates Markdown references. `preview.js` runs only inside previews. Inspection and extraction share `inspect.js`. Selection outlines live outside the design. SVG and ZIP exporters load on demand.
- `desktop/` contains the Windows WPF launcher and installer, plus the portable macOS and Linux entry point. Windows owns a local child process via a pipe. The launchers use the system browser. The desktop artwork in `desktop/Welcome.png` is a 2× rendition of `welcome.svg` for WPF.

On Windows x64 run `npm run build:windows` to produce an unsigned `dist/OpenCanvasSetup.exe` and the portable `dist/Open Canvas/` folder. The intermediate `dist/canvas.zip` is embedded in the installer. The build uses the Windows .NET Framework compiler, PowerShell, the local Node executable and its matching license. It fetches the license once if `dist/NODE-LICENSE-<node-version>.txt` is missing. Packaging uses an explicit file list that excludes internal product documentation and designs. See [Windows release signing](../.github/signpath/README.md) for the separate release process.

For Mac and Linux, `npm run build:portable` uses Python 3.9+ and its standard library at packaging time only. Alternatively use `python3 desktop/build-portable.py linux-x64` or substitute `linux-arm64`, `darwin-x64` or `darwin-arm64`. The script caches official Node archives in `dist/`, checks pinned SHA-256 hashes, and bundles the executable and license with the same viewer file list. Run `node --test .github/portable-smoke.mjs` on the corresponding host to extract and start the app without a GUI.

The benchmark copies the example gallery to a temporary folder and adds a 200-section HTML page. It measures server readiness, ten saves through event delivery and retrieval of the changed bytes, server RSS and idle CPU. Browser rendering and GPU usage are outside this measurement.

Optional checks use a separate Playwright installation. Set `PLAYWRIGHT_CORE` to its absolute module path or use an available `playwright-core` package with Chromium. Run `node .github/browser.mjs` for end-to-end workflows, `node .github/browser.mjs --bench` for synthetic galleries, `--lod` for zoomed-out frame counts, `--cold` for dynamic thumbnail pixels or `--review` for history, diagnostics and presentation. Add `--hardware` to test 500 files using installed Chrome on Windows. The workflow tests use the clipboard. After a Windows build run `powershell.exe -NoProfile -File .github/desktop-smoke.ps1` to check the embedded files and start the packaged server in a temporary project. See [validation notes](../VALIDATION.md) for measurements and scope.
