# Open Canvas

**Design in chat. See it live. Keep the files.**

Open Canvas is a local design canvas for AI coding agents. Get live HTML and SVG previews, compare designs side by side and point to the exact change you want.

[Download](#download) · [Watch the 32-second demo](https://raw.githubusercontent.com/omrlw/open-canvas/main/.github/media/walkthrough.mp4) · [Quick start](#quick-start) · [Examples](#examples) · [Support](#support)

[![Open Canvas showing three working weather cards for Lima. Play the demo to see a button selected, changed and tested.](.github/media/canvas.png)](https://raw.githubusercontent.com/omrlw/open-canvas/main/.github/media/walkthrough.mp4)

## Download

Each download includes Node.js. Choose a project folder and keep Open Canvas running.

| Desktop | Download | Start |
| --- | --- | --- |
| Windows | [x64 installer](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvasSetup.exe) | Install and open → Open folder |
| macOS | [Apple silicon](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvas-macos-arm64.zip) · [Intel](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvas-macos-x64.zip) | Unzip and open **Open Canvas.app** |
| Linux | [x64](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvas-linux-x64.tar.gz) · [ARM64](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvas-linux-arm64.tar.gz) | Extract and run **open-canvas** |

The desktop builds are unsigned. The Mac app is not notarized. [Setup help](docs/setup.md) · [Code signing policy](CODE_SIGNING.md)

**Prefer a terminal?** Run this in your project with Node.js 22.13+, npm and Git.

```sh
npx --yes github:omrlw/open-canvas#v2.4.1
```

## Quick start

1. Open the **same folder** in Open Canvas and in Codex, Claude Code or another agent that can write files.
2. Paste this request into your agent's chat.

   ```text
   Design three Lima weather cards with a day/night toggle and sample data.
   Save each as a standalone HTML file in assets/ with inline CSS and JS.
   Return paths only.
   ```

3. **Compare** two designs by selecting their titles with Shift and pressing **C**. Press **S** and click a button. Choose **Copy to AI**, paste in chat and add “Increase the contrast of this toggle.” Watch the result update on save.

[Try the exact files from the demo](docs/examples/) · [Canvas guide](docs/canvas.md) · [Review and export](docs/review.md)

## How it works

![Your agent writes local files. The browser previews them. Copy to AI puts a selected reference on your clipboard to paste in chat.](.github/media/workflow.svg)

- **Your chat is the editor.** The viewer makes no model calls, consumes no AI tokens and sends no telemetry. Your agent's own usage still applies.
- **The browser runs the design.** Use CSS, JavaScript, SVG, Canvas or WebGL. The viewer has no required third-party packages or build step. [See the benchmarks](VALIDATION.md).
- **The files are yours.** Open a design on its own, commit it or reuse its source. Only open trusted designs. [How previews are isolated](docs/canvas.md#local-previews-and-trust)

## Examples

| [![Cobalt boarding pass from Lima to Cusco](.github/media/flight.png)](assets/00-components/Boarding-Cobalt.html) | [![A vinyl record on a Solar Radio player](.github/media/audio.png)](assets/01-Sound/01-Side-A.html) | [![A sun and clouds inside a day and night switch](.github/media/daylight.png)](assets/web/01-Daylight.html) |
| :--- | :--- | :--- |
| [Boarding pass](assets/00-components/Boarding-Cobalt.html) · Resize the layout | [Side A](assets/01-Sound/01-Side-A.html) · Spin the record | [Daylight](assets/web/01-Daylight.html) · Switch the sky |

## Support

If Open Canvas helps you design, [share feedback](https://github.com/omrlw/open-canvas/issues) or help fund its development.

[![Sponsor Open Canvas on GitHub](.github/github-sponsors.svg)](https://github.com/sponsors/omrlw) [![Support Open Canvas on Ko-fi](.github/ko-fi.svg)](https://ko-fi.com/omrlw)

[Development](docs/development.md) · [Performance tests](VALIDATION.md) · [Product principles](PRODUCT.MD) · [MIT license](LICENSE)
