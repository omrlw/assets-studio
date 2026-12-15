# Open Canvas

Design alongside your chat. Open Canvas watches a local folder of standalone designs, image references and Markdown notes, renders them in your browser and refreshes each design when you save. It makes no model calls and sends no telemetry.

## Windows

1. Download [OpenCanvasSetup.exe](https://github.com/omrlw/open-canvas/releases/download/v2.4.0/OpenCanvasSetup.exe) for Windows x64 and choose **Install and open**. It installs the app and its private Node runtime for your Windows account and adds **Open Canvas** to Start. For a portable copy, extract the [Windows ZIP](https://github.com/omrlw/open-canvas/releases/download/v2.4.0/OpenCanvas-2.4.0-windows-x64.zip) and run `Open Canvas.exe`.
2. Choose **Open folder…**, drop a project folder on the window or select a recent project. Use **Copy link** for the browser inside Codex or **Open in browser** for your default browser.
3. Open the **same folder** in Codex, Claude Code or another agent with file access. On the empty canvas, keep the Lima weather card example or type your own idea. Click **Copy prompt** and paste it in chat. Open Canvas adds the current destination and saving rules. **Import files** also lets you start with an existing design.
4. Keep the app minimized while you work. **Stop**, switching projects or closing the app stops the current server. Closing a browser tab leaves it running.

The installer works offline. The build in this workspace is unsigned. To remove it, close the app, delete its Start menu shortcut and remove `%LOCALAPPDATA%\Programs\Open Canvas`. Recent paths live in `%LOCALAPPDATA%\Open Canvas\recent.txt`. Canvas preferences are stored locally in the browser.

## macOS and Linux desktop builds

Choose the download for your processor. Each portable build includes Node and uses system dialogs to open a folder. The browser runs the same canvas on every platform.

| System | Archive | Start |
| --- | --- | --- |
| macOS, Apple silicon | [macOS ARM64](https://github.com/omrlw/open-canvas/releases/download/v2.4.0/OpenCanvas-macos-arm64.zip) | Extract and open **Open Canvas.app** |
| macOS, Intel | [macOS x64](https://github.com/omrlw/open-canvas/releases/download/v2.4.0/OpenCanvas-macos-x64.zip) | Extract and open **Open Canvas.app** |
| Linux, x86-64 | [Linux x64](https://github.com/omrlw/open-canvas/releases/download/v2.4.0/OpenCanvas-linux-x64.tar.gz) | Extract and run **open-canvas** |
| Linux, ARM64 | [Linux ARM64](https://github.com/omrlw/open-canvas/releases/download/v2.4.0/OpenCanvas-linux-arm64.tar.gz) | Extract and run **open-canvas** |

Choose a project folder and keep the status dialog open. The browser opens automatically. On macOS, **Copy link** copies the local URL. Choose **Stop** to end the session. Local builds are unsigned and the Mac app is not notarized. If macOS blocks it, use the terminal workflow below.

Linux uses Zenity or KDialog for folder selection and `xdg-open` for the browser. Without a dialog utility, run `./open-canvas "/path/to/project"` from the extracted directory in a terminal. The URL is printed there. Append `--no-open` to skip the browser and press Ctrl+C to stop.

## Terminal

From your project folder, run this with Node.js 22.13+, npm and Git.

```sh
npx --yes github:omrlw/open-canvas#v2.4.0
```

The command prints a local link and opens your browser in an interactive terminal. Keep the terminal running. Press Ctrl+C to stop. Append `--no-open` for the link only, `--init` to prepare the folder and exit, or `--prompt` to prepare it and print a ready-to-paste design request without starting a server.

## Start from chat

In an agent with terminal and file access, paste this into a new project. Replace the design request with your own.

```text
Run npx --yes github:omrlw/open-canvas#v2.4.0 --no-open in the background from this folder.
Create a Lima weather card with a day/night toggle as one standalone HTML file in assets/.
Return the local canvas URL and the file path.
```

If the viewer is already running, send just the design request. The viewer never calls a model.

## Opening existing work

- Select a project root to use its `assets/` directory. Open Canvas creates that folder and a short root `AGENTS.md` if absent. Existing instructions are preserved.
- A legacy project with only `assets-studio/assets/` continues using that directory. If both layouts exist, the root `assets/` takes priority. Select either design directory directly to choose explicitly.
- Selecting a folder named `assets` directly uses that folder as the root. References then start with `./`. The app leaves the enclosing project alone.

An empty `assets/` and `AGENTS.md` are all you should see in a new project. The viewer and server stay in the installation. The canvas updates when a file is saved. A chat without folder access can provide code for you to save there. Only open trusted designs. They can run scripts automatically in sandboxed preview frames.

To reuse the example, open **Guide** and choose **Copy example prompt**. To append just the saving rules to an existing request, use **Ctrl/Cmd+K → Copy design instructions**.

## Canvas and Focus

**Canvas** groups designs by folder. Expand a folder with its arrow, open it with its name or click a file to locate it. Drag folders to reorder them. Right-click a folder to create a subfolder. In narrow windows the explorer overlays the board.

- Click a caption to select without interacting. Ctrl/Cmd-click toggles, Shift-click selects a range. Drag from empty space to select by area. Esc cancels.
- Drag a caption or paste to enter **Free** layout. The icon left of Pause switches between Grouped and Free. Each folder and All assets keep their own positions, sizes and camera. Drop on a highlighted folder to move the files.
- Middle-drag, Space-drag or use **Hand** to pan. Ctrl/Cmd-wheel zooms around the pointer. Click **Fit all designs** beside zoom or press Shift+1 to see the whole collection. Shift+2 fits the selection. Scrolling inside a live design stays there.
- **Pause** requests stills on Canvas. Focus opens a live view. Compare has its own pause control. A temporary frame may run scripts to capture a still. Slow initialization and discarded graphics buffers can affect the result.

Resize a selected design using the right edge, bottom edge or corner handle. Hold Shift to keep its proportions. The badge shows the preview width and height in CSS pixels. Double-click a handle to reset. Right-click a caption for **Viewport and scale** or **Auto fit**. Auto fit measures the content and its spacing. Tall responsive pages get a wider preview and a second measurement after reflow. Pages that exceed 4,096 CSS pixels or grow with the viewport remain scrollable. Resize manually or enter Focus for normal scrollbars. Drag with Alt to bypass magnetic alignment. Movement and resizing still leave space between designs. With multiple designs selected, use the alignment icon for alignment, equal gaps, distribution and automatic arrangement.

**Copy and paste**. Select one or more titles, press Ctrl/Cmd+C, point to a spot and press Ctrl/Cmd+V in this tab or another open tab of the same project and origin. Keep the source tab open for cross-tab copies. If the browser strips custom clipboard types, use Copy source. Each paste creates independent files, preserves preview sizes and spacing, and selects the copies. All assets keeps the original folders. Open a specific folder before pasting to put the copies there. Collisions get numbered. If a source changes, copy it again. The keyboard shortcut uses a local reference to avoid loading the source. The **Copy** button copies original source for other apps and also supports pasting on Canvas. Click the title to return keyboard focus from an interactive design.

**Reuse and import**. Ctrl/Cmd+D duplicates the current selection. Ctrl/Cmd+Shift+D downloads originals or a ZIP. Paste SVG or HTML markup, plain text or Markdown, screenshots and PNG, JPEG or WebP files. Drop files on the canvas or right-click to import. Text becomes a note. Rich text can be pasted as text or HTML. Only import trusted executable designs. The import limit is approximately 24 MiB per file, subject to encoded request size.

**Select** (S) works in Canvas, Focus and Compare. Click to inspect without activating a control. Shift-click or Ctrl/Cmd-click to select several elements within one design. Use ↑ and ↓ to select the parent or a visible child. Drag a rectangle to mark a region. Use Ctrl/Cmd+C, open a destination folder and paste, or right-click for **Create component**, **Copy as reference** and export actions. Each selected node becomes a separate file. V returns to Cursor.

Extraction keeps an editable HTML subtree with matching styles, inherited properties and ancestor context, or SVG with a cropped viewBox and definitions. Inline behavior within a subtree may travel with it. Check the result for layout dependencies, global event listeners, fonts, animation and scripts defined elsewhere. A region or non-isolatable canvas becomes a static PNG. Browser rasterization, cross-origin media and WebGL buffers can limit captures. Use **Export static PNG** to request a visual fallback directly.

**Notes** (N). Click a target, drag a region, or click empty space for a free note. Right-click a selection or a folder to annotate it. Ctrl/Cmd+Enter saves. Open a numbered pin to edit, reply or resolve. Double-click a free note to edit. The sidebar **Notes** panel groups by file or folder and supports search, status filters, hiding pins, reassignment and Copy to AI for selected or open tasks. A missing selector is flagged when the design is inspected. Verify positional references if a design changed substantially.

Each comment lives in a readable `*.note.md` file. A structured header contains status and optional relative paths, selectors, text, region and viewport data. The body starts below `## Note`. Legacy notes remain readable, and arbitrary Markdown is displayed as inert text. Viewer moves and renames update structured references. Free-form text and external renames require manual review.

**Compare** (C). Select at least two designs. Choose a grid, side-by-side view or quick switching. Change the shared viewport and zoom, toggle page scroll sync or right-click a caption to set an individual width. Inner scrolling containers may differ. Use F to open the active proposal in Focus. C or Esc returns to the saved canvas. Esc first clears an active internal selection.

## Review and reuse

Press **Ctrl/Cmd+K** or choose **Quick actions** in the sidebar to search actions, files, folders and notes. Use arrows and Enter to run an action. Right-click a caption to mark it **Favorite** or **Approved**, or lock position, size or both. Position locking pins a Free layout. Unlock to regroup. Use Quick actions or search for `#favorite` or `#approved`. These flags stay in browser storage.

**Copy to AI** copies project-relative paths and the selected target or region. Paste into chat and complete the task. Nothing is sent automatically. Choose **Preview AI prompt** from the three dots or Quick actions to edit the text. **Detailed** adds available geometry and text. Switching detail preserves your task. Reset regenerates the prompt. For notes, choose the main instruction, latest reply, conversation or selected text.

**Copy as reference** describes traits to reuse. **Add to references** keeps targets across files for this session. In **Design properties**, check CSS declarations to control which values you share. Recent drafts stay in this tab until reload, separated by action, file, selection and saved version.

**Create variation** prepares a request for independent files. Select designs or an inner element, set the number and destination, add optional references and type the task. In Compare the active proposal is the target. For a saved version, confirm creation of a project copy first. Copy the prompt into your chat when ready.

**Copy visual reference** produces a PNG of the design, selected region or the bounding box of a selection. It excludes viewer controls and annotation pins. Copy image and text together, use the separate actions or save the PNG. Some apps paste just one format. Ordinary Copy to AI remains text-only.

**Export workspace** and **Import workspace** are available from Quick actions or the empty-space context menu. Transfer the designs separately, keeping the same relative paths. The optional `project.opencanvas.json` includes layouts, preview sizes, camera positions, folder order, marks and visual preferences. Import lists missing paths and offers Merge or Replace. Use Ctrl/Cmd+Z to undo. Designs, prompts, snapshots, automatic capture settings and caches stay out of this file.

**Design issues** opens from a warning badge or Quick actions. Script and resource failures are reported by the sandbox. Layout and empty-content warnings are estimates. Recheck reloads the preview. Review any copied diagnostics before sharing.

**Version history** stores optional local snapshots in `~/.open-canvas/versions/`. Save a named checkpoint or enable automatic capture per design. Automatic capture follows stable revisions while the viewer is active. Hidden tabs combine updates, so intermediate saves may be missed. Snapshots are independent of Git and of canvas Undo. The limits are 8 MiB per snapshot, 30 versions per file, 500 entries or 128 MiB per project and 512 MiB overall. Old unnamed entries expire first. A full store can prevent capture or restoration. Deleting a design does not erase saved snapshots. History follows viewer moves, renames and Trash restores. A mirrored index supports recovery if the main index is unreadable. An external rename can leave history at the original path.

Choose **Compare against** to review two saved versions or compare with Current. **Restore** verifies the current file and saves its bytes before replacement. **Variant** creates an independent numbered copy. **Reference** copies the local snapshot path, which may be outside an agent's workspace. Use Variant to bring it into the project.

Compare shows up to 12 live designs per page. For pairs use Before / After, Slider, Opacity or Difference. Swap changes the active layer. Pause requests static captures. Difference uses browser compositing, so fonts, animation timing and dynamic content can affect results. Play resumes inspection and scrolling. **Presentation mode** shows the selection or visible folder with proportional sizing, background controls and optional fullscreen. Navigate with arrows and exit with Esc. The workspace and reading positions are retained. Reloaded frames can lose transient script and form state.

**Recovery**. Use Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y, or right-click empty canvas space. Session history keeps up to 60 actions. File changes use version checks. A stale revision stops history and leaves the external edit intact. Note edits above 256 KiB of combined text are excluded. Undoing creation moves files to Trash. Restore deleted folders from Trash. Emptying Trash is permanent. A filesystem error midway through a batch can leave a partial result. Check Live sync and Trash before retrying.

**Focus** opens with the Focus button or F and starts with Cursor active. Choose Auto, Desktop, Tablet, Mobile or Custom. The menu sets CSS width independently of zoom. Scroll to read a long page. Saving reloads the design at the current width, zoom and document scroll position. Left and right arrows switch designs. Esc clears a reference or returns to Canvas. The chain icon copies the current design URL for use while the project is running.

- **Cursor** (V) lets you click, type and scroll inside live designs in Canvas, Focus and Compare. After clicking inside a design, use the toolbar to switch tools.
- **Copy** uses the selected fragment when inspecting, or the original source for whole components. Its menu offers PNG and compatible SVG exports. **Download** saves originals or a ZIP.

Each design is a single SVG with a viewBox or an HTML document with inline CSS, JavaScript and embedded resources. Include a title within the first 16 KiB. [Daylight](assets/web/01-Daylight.html), [Side A](assets/01-Sound/01-Side-A.html) and [Beat](assets/03-Ink-Crew/01-Beat.svg) are examples in this repository.

## Local previews and trust

Open trusted projects only. The server listens on loopback and checks the request origin for writes. Executable previews use [sandboxed frames with an opaque origin](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox). Inline scripts can run. The preview policy blocks network fetches, external scripts and form submission. Embed resources in the design.

A sandbox does not limit CPU, memory or GPU use. A runaway script can stall the tab. Check copied code and prompts before using them. Other programs running on your computer can access the local server. Browser storage belongs to the current origin, so using a different port can hide saved layouts. Reopen the original URL after a restart on the same port if live sync does not resume.

## Development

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
- `index.html`, `studio.css` and `studio.js` manage Canvas, Focus and Compare. `rendering.js` budgets live frames and caches stills. `workspace.js` renders the explorer, dialogs and Quick actions. `context.js`, `clipboard.js`, `notes.js`, `comparison.js`, `history.js` and `portability.js` handle prompts, capture, note editing, comparisons, Undo and workspace transfer. `versions.js` manages local snapshots. `diagnostics.js` runs inside the sandbox. `geometry.js` implements packing, snapping and collision handling. `annotations.js` parses and updates Markdown references. `preview.js` runs only inside previews. Inspection frames add `inspect.js` and `extract.js`. Selection outlines live outside the design. SVG and ZIP exporters load on demand.
- `desktop/` contains the Windows WPF launcher and installer, plus the portable macOS and Linux entry point. Windows owns a local child process via a pipe. The launchers use the system browser. The desktop artwork in `desktop/Welcome.png` is a 2× rendition of `welcome.svg` for WPF.

On Windows x64 run `npm run build:windows` to produce `dist/OpenCanvasSetup.exe` and the portable `dist/Open Canvas/` folder. The portable archive is `dist/canvas.zip`. The build uses the Windows .NET Framework compiler, PowerShell, the local Node executable and its matching license. It fetches the license once if `dist/NODE-LICENSE-<node-version>.txt` is missing. Packaging uses an explicit file list that excludes internal product documentation and designs.

For Mac and Linux, `npm run build:portable` uses Python 3.9+ and its standard library at packaging time only. Alternatively use `python3 desktop/build-portable.py linux-x64` or substitute `linux-arm64`, `darwin-x64` or `darwin-arm64`. The script caches official Node archives in `dist/`, checks pinned SHA-256 hashes, and bundles the executable and license with the same viewer file list. Run `node --test .github/portable-smoke.mjs` on the corresponding host to extract and start the app without a GUI.

The benchmark copies the example gallery to a temporary folder and adds a 200-section HTML page. It measures server readiness, ten saves through event delivery and retrieval of the changed bytes, server RSS and idle CPU. Browser rendering and GPU usage are outside this measurement.

Optional checks use a separate Playwright installation. Set `PLAYWRIGHT_CORE` to its absolute module path or use an available `playwright-core` package with Chromium. Run `node .github/browser.mjs` for end-to-end workflows, `node .github/browser.mjs --bench` for synthetic galleries, `--lod` for zoomed-out frame counts, `--cold` for dynamic thumbnail pixels or `--review` for history, diagnostics and presentation. Add `--hardware` to test 500 files using installed Chrome on Windows. The workflow tests use the clipboard. After a Windows build run `powershell.exe -NoProfile -File .github/desktop-smoke.ps1` to check the embedded files and start the packaged server in a temporary project. See [validation notes](VALIDATION.md) for measurements and scope.

[MIT License](LICENSE) · [GitHub Sponsors](https://github.com/sponsors/omrlw) · [Ko-fi](https://ko-fi.com/omrlw)
