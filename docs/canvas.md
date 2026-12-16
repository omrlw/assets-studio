[Open Canvas](../README.md) · [Setup](setup.md) · [Canvas](canvas.md) · [Review](review.md) · [Development](development.md)

# Canvas and Focus

![Grouped designs, the file explorer and the canvas tools](../.github/media/studio.png)

Try the [boarding pass](../assets/00-components/Boarding.html), [record player](../assets/01-Sound/01-Side-A.html) or [daylight switch](../assets/02-Actions/01-Daylight%20%282%29.html).

**Canvas** groups designs by folder. Click a chevron to expand or collapse a folder, or its name to open it. The explorer and grouped canvas remember their own choices. Search reveals matching designs. Drag folders in the sidebar to reorder them. Right-click a folder to create a subfolder.

Open the folder menu at the top left and click the path to copy it. Right-click or hold a caption, or press Shift+F10, for file, layout and review actions. In narrow windows the explorer overlays the canvas.

- Click a caption to select without interacting. Ctrl/Cmd-click toggles, Shift-click selects a range. Drag from empty space to select by area. Esc cancels.
- **Grouped** is the default. Drag a title to another folder on the canvas or in the sidebar. Release when the folder highlights to move the files and keep the current layout.
- To place a design freely, drag its title to open space. Pasting also enters **Free**. Use the layout button beside zoom to switch between Grouped and Free. Each folder and All files remember their layout, positions, sizes and zoom.
- Middle-drag, Space-drag or use **Hand** to pan. Ctrl/Cmd-wheel zooms around the pointer. Click the percentage for zoom controls in narrow windows. Change the background with **Canvas settings** beside **Help & shortcuts**. At very small scales, a placeholder can stand in for an uncaptured preview. Select it or zoom in to see the design. Shift+2 fits the selection. Scrolling inside a live design stays there.
- **Pause** requests stills on Canvas. Focus opens a live view. The same button pauses Compare independently. A temporary frame may run scripts to capture a still. Slow initialization and discarded graphics buffers can affect the result.

Resize a selected design using the right edge, bottom edge or corner handle. Hold Shift to keep its proportions. The badge shows the preview width and height in CSS pixels. Double-click a handle to reset. Right-click a caption and choose **Layout** for **Viewport and scale** or **Auto fit**.

<details><summary>Sizing and snapping</summary>

Auto fit measures the content and its spacing. Tall responsive pages get a wider preview and a second measurement after reflow. Pages that exceed 4,096 CSS pixels or grow with the viewport remain scrollable. Resize manually or enter Focus for normal scrollbars. Drag with Alt to bypass magnetic alignment. Movement and resizing still leave space between designs. With multiple designs selected, use the alignment icon for alignment, equal gaps, distribution and automatic arrangement.

</details>

## Copy and paste

Select one or more titles, press Ctrl/Cmd+C, point to a spot and press Ctrl/Cmd+V in this tab or another open tab of the same project and origin.

<details><summary>Copy between tabs and folders</summary>

Keep the source tab open for cross-tab copies. If the browser strips custom clipboard types, use Copy source. Each paste creates independent files, preserves preview sizes and spacing, and selects the copies. All assets keeps the original folders. Open a specific folder before pasting to put the copies there. Collisions get numbered. If a source changes, copy it again. The keyboard shortcut uses a local reference to avoid loading the source. Choose **Export → Copy source** to paste the original into another app. Click the title to return keyboard focus from an interactive design.

</details>

## Reuse and import

Ctrl/Cmd+D duplicates the current selection. Ctrl/Cmd+Shift+D downloads originals or a ZIP. Paste SVG or HTML markup, plain text or Markdown, screenshots and PNG, JPEG or WebP files. Drop files on the canvas or right-click to import. Text becomes a note. Rich text can be pasted as text or HTML. Only import trusted executable designs. The import limit is approximately 24 MiB per file, subject to encoded request size.

## Select an element

**Select** (S) works in Canvas, Focus and Compare. Click to inspect without activating a control. Shift-click or Ctrl/Cmd-click to select several elements within one design. Use ↑ and ↓ to select the parent or a visible child. Drag a rectangle to mark a region. Use Ctrl/Cmd+C, open a destination folder and paste, or right-click for **Create component**, **AI tools → Copy as reference** and export actions. Each selected node becomes a separate file. V returns to Cursor.

<details><summary>What an extracted component includes</summary>

Extraction keeps an editable HTML subtree with matching styles, inherited properties and ancestor context, or SVG with a cropped viewBox and definitions. Inline behavior within a subtree may travel with it. Check the result for layout dependencies, global event listeners, fonts, animation and scripts defined elsewhere. A region or non-isolatable canvas becomes a static PNG. Browser rasterization, cross-origin media and WebGL buffers can limit captures. Use **Export static PNG** to request a visual fallback directly.

</details>

## Notes

Press **N**. Click a target, drag a region, or click empty space for a free note. Right-click a selection or a folder to annotate it. Expand **Markdown file** for the destination and optional title. Ctrl/Cmd+Enter saves. Open a numbered pin to edit, reply or resolve. Double-click a free note to edit.

Open **Notes** in the sidebar to search, filter or group by file or folder. Hide pins, reassign a comment or copy selected or open tasks to AI. Press Esc to return to your files. A missing selector is flagged when the design is inspected. Verify positional references if a design changed substantially.

<details><summary>Markdown files and references</summary>

Each comment lives in a readable `*.note.md` file. A structured header contains status and optional relative paths, selectors, text, region and viewport data. The body starts below `## Note`. Legacy notes remain readable, and arbitrary Markdown is displayed as inert text. Viewer moves and renames update structured references. Free-form text and external renames require manual review.

</details>

## Compare

Select at least two designs and press **C**. Choose a grid, side-by-side view or quick switching. Change the shared viewport and zoom, toggle page scroll sync or right-click a caption and choose **Layout** to set an individual width. Inner scrolling containers may differ. Use F to open the active proposal in Focus. C or Esc returns to the saved canvas. Esc first clears an active internal selection.

## Focus

**Focus** opens with the Focus button or F and starts with Cursor active. Choose Auto, Desktop, Tablet, Mobile or Custom beside zoom. Shift+1 fits the current design. The menu sets CSS width independently of zoom.

<details><summary>Reading position and links</summary>

Scroll to read a long page. Saving reloads the design at the current width, zoom and document scroll position. Left and right arrows switch designs. Esc clears a reference or returns to Canvas. **Export → Copy design link** copies the current design URL for use while the project is running.

</details>

- **Cursor** (V) lets you click, type and scroll inside live designs in Canvas, Focus and Compare. After clicking inside a design, use the toolbar to switch tools.
- Open **Export** to copy a selected fragment or the full source. The same menu offers PNG and compatible SVG conversions. Right-click a selected element for **Export static PNG**. **Download** saves originals or a ZIP.

Each design is a single SVG with a viewBox or an HTML document with inline CSS, JavaScript and embedded resources. Include a title within the first 16 KiB. See [Beat](../assets/03-Ink-Crew/01-Beat.svg) for an animated SVG.

## Local previews and trust

Open trusted projects only. The server listens on loopback and checks the request origin for writes. Executable previews use [sandboxed frames with an opaque origin](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox). Inline scripts can run. The preview policy blocks network fetches, external scripts and form submission. Embed resources in the design.

A sandbox does not limit CPU, memory or GPU use. A runaway script can stall the tab. Check copied code and prompts before using them. Other programs running on your computer can access the local server. Browser storage belongs to the current origin, so using a different port can hide saved layouts. Reopen the original URL after a restart on the same port if live sync does not resume.
