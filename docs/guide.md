# Assets Studio user guide

[Back to the project](../README.md) · [Canvas](#canvas) · [Shortcuts](#shortcuts) · [Export](#export) · [Troubleshooting](#troubleshooting)

## Start in your own project

Install [Node.js](https://nodejs.org/) 22.13 or newer with npm. Open a terminal in the project root and run the published GitHub release.

```sh
npx https://github.com/omrlw/assets-studio/releases/download/v1.0.0/assets-studio-1.0.0.tgz
```

The first run downloads the package into the npm cache. Confirm the installation prompt if npm shows one. The viewer creates `assets/studio/` if needed and opens a local browser tab. It leaves your application dependencies, settings and agent instructions alone.

Use the same command next time. Your designs stay on disk. Closing the tab leaves the server running. Press Ctrl+C in the terminal to stop it.

### Choose a folder

Append a folder path to the command to watch an existing collection or create a new one. Relative paths start at your terminal’s working directory. Put paths containing spaces in quotes. Add `--no-open` to print the URL without opening a tab.

```sh
npx https://github.com/omrlw/assets-studio/releases/download/v1.0.0/assets-studio-1.0.0.tgz "./brand studies" --no-open
```

Choose a dedicated design folder. **Moving, renaming or deleting items changes real files.** Watching a whole repository can include unrelated HTML pages and large folders.

### Run from source

To explore the examples, download and extract the [source archive](https://github.com/omrlw/assets-studio/archive/refs/tags/v1.0.0.zip) and run this inside it.

```sh
node server.js
```

Open the URL printed in your terminal. This watches the repository’s `assets/` folder. Run `node server.js "../my-project/assets/studio"` to watch another directory. No package installation or build is required. To exercise the project CLI from source, use `node cli.js --help`.

## Design with an agent

Tell the agent which folder to use in each new session. It can begin with the design brief and the output path. If a design needs to match your app, point to the relevant colors, type styles or components.

> Create three compass icons in assets/studio/navigation/. Give each a different silhouette. Use a transparent 24 × 24 SVG with a viewBox and a title. Save each variant in its own file and return the paths.

Follow up with a specific change.

> Keep the second compass. Make its needle cobalt blue and increase the stroke to 2 px. Edit that SVG only.

Use English filenames and put a short `<title>` within the first 16 KiB. For SVG, include a `viewBox`. For responsive HTML, inline CSS, scripts and any resources. Canvas 2D, WebGL and WebGL2 work directly in HTML. Use transparent backgrounds when you want to inspect edges on the checkerboard.

## Canvas

Each folder has a row in **All assets**. Loose files come first. Open a folder for a wrapping grid. Drag folder names to reorder the rows. The browser remembers the layout, zoom, background and last view locally.

- Use **+** beside **Folders** to create a folder. Hover over a folder and click the copy icon to get its path for your next prompt.
- Drag a title to reorder designs. Drop on another row or a sidebar folder to move the selected files. Drop on **All assets** to move to the root. Name collisions get a number.
- Double-click a title to rename the file and its embedded title together. Press Enter to save or Esc to cancel.
- Click a title or interact with a design to select it. **Preview** enlarges it. Use the arrows to compare alternatives.
- Visible HTML plays automatically. **Pause** captures stills and unloads the live frames. New or edited HTML runs briefly to create its still. Double-click a still to run just that design in Preview. **Play** restarts visible designs.

### Trash and restore

Move selected designs to **Trash** with the toolbar trash icon. Hover over a folder for its trash action. Removing a folder includes **every file and subfolder**, even items the gallery does not display.

The viewer keeps deleted files under `.trash/` inside the watched folder. Restore them to their original paths before renaming them. A conflicting name gets a number. **Empty trash permanently removes all trashed items**, including those hidden by search. If you use Git, consider ignoring the watched folder’s `.trash/` directory.

## Shortcuts

Use ⌘ in place of Ctrl on macOS. Click a title or the canvas after interacting with an embedded design. The **?** button opens the quick guide. Browser-reserved shortcuts have toolbar equivalents.

| Action | Shortcut |
| --- | --- |
| Search · selection tool | `/` · `V` |
| Pan | Drag empty space or hold Space and drag |
| Scroll sideways | Shift + wheel |
| Toggle selection · extend range | Ctrl + click · Shift + click |
| Navigate · extend selection | Arrows · Shift + arrows |
| Select matching designs | Ctrl + A |
| Preview · compare · exit | Ctrl + V · ← / → · Esc |
| Zoom · reset | Ctrl + wheel or Ctrl + plus/minus · Ctrl + 0 |
| Fit collection · fit selection | Shift + 1 · Shift + 2 |
| New folder · rename · trash | Ctrl + Shift + N · F2 · Delete |
| Copy code · copy paths | Ctrl + C · Ctrl + Shift + C |
| Download originals | Ctrl + D |

## Export

| What you need | What to use |
| --- | --- |
| Original source | **Copy** or **Download**. Multiple downloads produce a ZIP with folder paths. |
| Paths for your agent | Click the filename or use Ctrl + Shift + C. |
| Editable vectors | Open the arrow next to **Copy** and choose **SVG**. Use the eye for preview options. Check fonts, shadows and complex CSS after importing into Figma. |
| A still image | Choose **PNG**. Keep the design in view and playing, or open it in Preview. |

Scripted HTML, Canvas and WebGL may require PNG. A WebGL design that discards its drawing buffer must redraw when resized or animate continuously for reliable capture.

## Local execution and privacy

The server binds to `127.0.0.1`. It indexes file headers and sends changes to the browser. SVGs render as images. HTML runs in sandboxed frames that allow inline scripts and restrict external resources. Review unfamiliar designs before opening them. Scripts can still consume CPU, GPU and memory.

The viewer makes no AI calls and sends no telemetry. Your coding agent has its own permissions and data policies. Once you have the source and Node.js, you can run the viewer offline.

## Troubleshooting

- **No tab opened?** Use the exact URL printed in the terminal. The default port is 59521. If busy, the server picks another port. Set `ASSETS_STUDIO_PORT` to request a specific port.
- **Empty canvas?** Check the watched path, clear any search and confirm the file ends in `.svg` or `.html`.
- **Missing image or font?** Embed the resource in the file. External requests are restricted.
- **Clipboard blocked?** Use the download icon next to the format.
- **WebGL unavailable?** Check browser graphics support. Try a current desktop browser with hardware acceleration enabled.
