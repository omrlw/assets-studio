# Open Canvas

Design alongside your chat. Open Canvas watches a local folder of standalone designs, image references and Markdown notes, renders them in your browser and refreshes each design when you save. It makes no model calls and sends no telemetry.

## Windows

1. Run **OpenCanvasSetup.exe** once. It installs the app and its private Node runtime for your Windows account and adds **Open Canvas** to Start.
2. Choose **Open folder…** or a recent project. Use **Copy link** for the browser inside Codex or **Open in browser** for your default browser.
3. Open that project in your agent. Ask it to “Design three pricing cards in Open Canvas.” If the project has its own instructions, use **Copy instructions** on the empty canvas to tell the agent where to save files.
4. Keep the app minimized while you work. **Stop**, switching projects or closing the app stops the current server. Closing a browser tab leaves it running.

The installer works offline. The build in this workspace is unsigned. To remove it, close the app, delete its Start menu shortcut and remove `%LOCALAPPDATA%\Programs\Open Canvas`. Recent paths live in `%LOCALAPPDATA%\Open Canvas\recent.txt`. Canvas preferences are stored locally in the browser.

### Opening existing work

- Select a project root to use its `assets/` directory. Open Canvas creates that folder and a short root `AGENTS.md` if absent. Existing instructions are preserved.
- A legacy project with only `assets-studio/assets/` continues using that directory. If both layouts exist, the root `assets/` takes priority. Select either design directory directly to choose explicitly.
- Selecting a folder named `assets` directly uses that folder as the root. References then start with `./`. The app leaves the enclosing project alone.

The runtime stays in the installation. No terminal, account, SDK, package installation or per-project configuration is needed. Only open trusted designs. They can run scripts automatically in sandboxed preview frames.

## Canvas and Focus

**Canvas** starts in **Grouped** mode. Each folder has a heading and count, follows sidebar order and wraps to fit the available width. Click a folder heading to open it. Drag a title or paste to start a **Free** layout. In All assets, captions then show the folder. Use the layout icon immediately left of Pause to regroup or restore your free positions. A drag or paste in Grouped switches to Free. Existing free positions are kept for the other designs. Click a disclosure arrow to browse a folder without opening it. Click its name to work there and its files to locate them. Use + inside a folder or right-click it to create a subfolder. Each workspace keeps its camera, preview sizes and layout locally.

Hover and click directly inside a live design. Use its caption to select without activating the component, Ctrl/Cmd-click to toggle or Shift-click for a range. Drag from empty space to select every design the rectangle touches. Hold Shift to add to your selection or Ctrl/Cmd to toggle. Drag a title to place a design anywhere on Canvas. Drag a selection together to preserve its spacing, or press Esc to cancel. Positions and stacking order are saved in this browser separately for All assets and each folder. Drop onto a highlighted sidebar folder to move the actual files. Hover near either end of the folder list to scroll it during a drag. Creating a folder keeps your current view and selection. Drag folders to reorder the sidebar. Hold the middle mouse button and drag to pan from any tool, including over live designs. You can also use **Hand** or Space-drag to pan, Ctrl/Cmd-wheel to zoom, Shift+1 to fit all and Shift+2 to fit selected designs. Scrolling inside a live preview stays there, even at its boundaries. Scroll on empty space or switch to Hand to move the canvas. Pause freezes live previews. SVGs with hover or event handlers detected in the first 16 KiB use live frames too. Plain SVGs stay lightweight images.

Resize a selected design using the right edge, bottom edge or corner handle. Hold Shift to keep its proportions. The badge shows the preview width and height in CSS pixels. Double-click a handle to reset. Right-click a caption for **Viewport and scale** or **Auto fit**. The first visible render estimates content size, preserves aspect ratio and gives tall pages a representative viewport. Manual sizes override automatic measurements. Drag with Alt to bypass magnetic alignment. Movement and resizing still leave space between designs. With multiple designs selected, use the alignment icon for alignment, equal gaps, distribution and automatic arrangement.

**Copy and paste**. Select one or more titles, press Ctrl/Cmd+C, point to a spot and press Ctrl/Cmd+V in the same Canvas tab. Each paste creates independent files, preserves preview sizes and spacing, and selects the copies. All assets keeps the original folders. Open a specific folder before pasting to put the copies there. Collisions get numbered. If a source changes, copy it again. The keyboard shortcut uses a local reference to avoid loading the source. The **Copy** button copies original source for other apps and also supports pasting on Canvas. Click the title to return keyboard focus from an interactive design.

**Reuse and import**. Ctrl/Cmd+D duplicates the current selection. Ctrl/Cmd+Shift+D downloads originals or a ZIP. Paste SVG or HTML markup, plain text or Markdown, screenshots and PNG, JPEG or WebP files. Drop files on the canvas or right-click to import. Text becomes a note. Rich text can be pasted as text or HTML. Only import trusted executable designs. The import limit is approximately 24 MiB per file, subject to encoded request size.

**Select** (S) works in Canvas, Focus and Compare. Click to inspect without activating a control. Shift-click or Ctrl/Cmd-click to select several elements within one design. Use ↑ and ↓ to select the parent or a visible child. Drag a rectangle to mark a region. Use Ctrl/Cmd+C, open a destination folder and paste, or right-click for **Create component**, **Copy as reference** and export actions. Each selected node becomes a separate file. V returns to Cursor.

Extraction keeps an editable HTML subtree with matching styles, inherited properties and ancestor context, or SVG with a cropped viewBox and definitions. Inline behavior within a subtree may travel with it. Check the result for layout dependencies, global event listeners, fonts, animation and scripts defined elsewhere. A region or non-isolatable canvas becomes a static PNG. Browser rasterization, cross-origin media and WebGL buffers can limit captures. Use **Export static PNG** to request a visual fallback directly.

**Notes** (N). Click a target, drag a region, or click empty space for a free note. Right-click a selection or a folder to annotate it. Ctrl/Cmd+Enter saves. Open a numbered pin to edit, reply or resolve. Double-click a free note to edit. The sidebar **Notes** panel groups by file or folder and supports search, status filters, hiding pins, reassignment and Copy to AI for selected or open tasks. A missing selector is flagged when the design is inspected. Verify positional references if a design changed substantially.

Each comment lives in a readable `*.note.md` file. A structured header contains status and optional relative paths, selectors, text, region and viewport data. The body starts below `## Note`. Legacy notes remain readable, and arbitrary Markdown is displayed as inert text. Viewer moves and renames update structured references. Free-form text and external renames require manual review.

**Compare** (C). Select at least two designs. Choose a grid, side-by-side view or quick switching. Change the shared viewport and zoom, toggle page scroll sync or right-click a caption to set an individual width. Inner scrolling containers may differ. Use F to open the active proposal in Focus. C or Esc returns to the saved canvas. Esc first clears an active internal selection.

**Recovery**. Use Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y, or right-click empty canvas space. Session history keeps up to 60 actions. File changes use version checks. A stale revision stops history and leaves the external edit intact. Note edits above 256 KiB of combined text are excluded. Undoing creation moves files to Trash. Restore deleted folders from Trash. Emptying Trash is permanent. A filesystem error midway through a batch can leave a partial result. Check Live sync and Trash before retrying.

**Focus** opens with the Focus button or F and starts in Interact mode. Choose Auto, Desktop, Tablet, Mobile or Custom. The menu sets CSS width independently of zoom. Scroll to read a long page. Saving reloads the design at the current width, zoom and document scroll position. Left and right arrows switch designs. Esc clears a reference or returns to Canvas. The chain icon copies the current design URL for use while the project is running.

- **Interact** (I) lets the design receive clicks, input and scrolling. Use the toolbar to switch tools after interacting.
- **Copy to AI** starts a prompt with quoted project-relative paths in selection order. When available, a Target line identifies the selected element or region in document CSS pixels with viewport size. Paste it into your chat and complete the Task line. Nothing is sent automatically.
- **Copy** uses the selected fragment when inspecting, or the original source for whole components. Its menu offers PNG and compatible SVG exports. **Download** saves originals or a ZIP.

Each design is a single SVG with a viewBox or an HTML document with inline CSS, JavaScript and embedded resources. Include a title within the first 16 KiB. [Daylight](assets/web/01-Daylight.html), [Side A](assets/01-Sound/01-Side-A.html) and [Beat](assets/03-Ink-Crew/01-Beat.svg) are examples in this repository.

## Development

Node 22.13+ is sufficient for the core. There is no dependency installation or viewer build.

```sh
node server.js
node server.js --project "path/to/project"
node server.js "path/to/designs"
npm test
npm run bench
```

The first command serves the examples in a checkout. The positional form watches a specific design directory. All print the loopback URL. Ctrl+C stops the server. The old `assets-studio` CLI alias and `--no-open` remain accepted. `--init` now prepares the project without copying a runtime.

- `project.js` resolves the project layout. `server.js` handles process lifetime and CLI arguments.
- `core.js` exports `startCanvas({ directory, prefix, port })`, returning the local URL and a close function. It indexes titles, watches the design directory, serves immutable originals and sends file deltas via Server-Sent Events.
- `index.html`, `studio.css` and `studio.js` manage Canvas, Focus and Compare. `geometry.js` implements packing, snapping and collision handling. `annotations.js` parses and updates Markdown references. `preview.js` runs only inside previews. Inspection frames add `inspect.js` and `extract.js`. Selection outlines live outside the design. SVG and ZIP exporters load on demand.
- `desktop/` contains a small Windows Forms launcher and a per-user installer. The launcher owns a local child process via a pipe. It never embeds a browser.

On Windows x64 run `npm run build:windows` to produce `dist/OpenCanvasSetup.exe` and the portable `dist/Open Canvas/` folder. The build uses the Windows .NET Framework compiler, PowerShell, the local Node executable and its matching license. It fetches the license once if `dist/NODE-LICENSE-<node-version>.txt` is missing. Packaging uses an explicit file list that excludes internal product documentation and designs.

The benchmark copies the example gallery to a temporary folder and adds a 200-section HTML page. It measures server readiness, ten saves through event delivery and retrieval of the changed bytes, server RSS and idle CPU. Browser rendering and GPU usage are outside this measurement.

Optional checks use a separate Playwright installation. Set `PLAYWRIGHT_CORE` to its absolute module path or use an available `playwright-core` package with Chromium. Run `node .github/browser.mjs` for end-to-end workflows, `node .github/browser.mjs --bench` for synthetic galleries or add `--hardware` to test 500 files using installed Chrome on Windows. The workflow tests use the clipboard. After a Windows build run `powershell.exe -NoProfile -File .github/desktop-smoke.ps1` to check the embedded files and start the packaged server in a temporary project. See [validation notes](VALIDATION.md) for measurements and scope.

[MIT License](LICENSE) · [GitHub Sponsors](https://github.com/sponsors/omrlw) · [Ko-fi](https://ko-fi.com/omrlw)
