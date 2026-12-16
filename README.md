<h1 align="center">
  <img src=".github/media/banner.png" width="100%" alt="Open Canvas — Design with AI. Keep the files. A local canvas for AI coding agents.">
</h1>

<p align="center">
  <a href="https://github.com/sponsors/omrlw"><img src=".github/github-sponsors.svg" height="36" alt="Sponsor Open Canvas on GitHub"></a>
  &nbsp;
  <a href="https://ko-fi.com/omrlw"><img src=".github/ko-fi.svg" height="36" alt="Support Open Canvas on Ko-fi"></a>
</p>

<p align="center">
  <strong>Open Canvas is a local, open-source design canvas for AI coding agents.</strong><br>
  Ask for three designs in chat. See each HTML or SVG file appear on save.<br>
  Try them side by side, then point to the part you want to change.
</p>

<p align="center">
  <a href="#get-started"><strong>Get started</strong></a> ·
  <a href="docs/examples/">Examples</a> ·
  <a href="docs/demo.md">Walkthrough</a>
</p>

![Three live HTML previews of Lima weather cards. Compare two, select the Night button, copy its reference to chat and test the larger button after a save.](.github/media/open-canvas-demo.webp)

## Get started

Choose one option. Open the **same project folder** in Open Canvas and your agent.

**1 · Download the app**<br>
[Windows x64](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvasSetup.exe) · [macOS Apple silicon](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvas-macos-arm64.zip) · [macOS Intel](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvas-macos-x64.zip) · [Linux x64](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvas-linux-x64.tar.gz) · [Linux ARM64](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvas-linux-arm64.tar.gz)

Choose your folder in the app. Node.js is included. [Version 2.4.1](docs/setup.md) has an earlier toolbar than the demo.

**2 · Run in a terminal**<br>
With Node.js 22.13+, npm and Git, run this in your project and leave it running.

```sh
npx --yes github:omrlw/open-canvas#v2.4.1
```

**3 · Ask your AI agent**<br>
With the same prerequisites and terminal access, paste this in chat.

```text
If Open Canvas isn't running here,
run this in the background.
npx --yes github:omrlw/open-canvas#v2.4.1
Share the local URL.

Design three distinct Lima weather cards
with sample data and a day/night switch.
Save each as a new standalone HTML file
in assets/ with inline CSS and JS.
Keep existing files intact.
```

## What can you create?

![Interactive mixtape, Kickflip SVG illustration, visits chart, animated daylight switch, boarding pass and Canvas waveform](.github/media/component-gallery.webp)

[Mixtape](assets/01-Sound/02-Mixtape.html) · [Kickflip](assets/03-Ink-Crew/02-Kickflip.svg) · [Activity](assets/00-components/Activity.html) · [Daylight](assets/02-Actions/01-Daylight%20%282%29.html) · [Boarding pass](assets/00-components/Boarding.html) · [Scope](assets/01-Sound/Scope.html)

## Give your agent a precise target

![Copy to AI turns a selected Night button into the file path assets/Coast.html and selector #mode. Paste them into chat and preview the next save.](.github/media/workflow.svg)

1. **Compare designs.** Click one title, Shift-click another and press <kbd>C</kbd>. Press <kbd>Esc</kbd> to return.
2. **Select a detail.** Press <kbd>S</kbd>, click a button and choose **Copy to AI**. Paste the reference into chat and add *“Make this easier to tap.”*
3. **Test the change.** The preview updates when your agent saves. Press <kbd>V</kbd> to try the button.

### Bring your own coding agent

Use OpenAI Codex, Claude Code, Cursor, Gemini CLI, GitHub Copilot or Windsurf in a mode that can write local files. The shared folder is the connection. [Try a landing page or dashboard](docs/examples/README.md#more-design-prompts).

> The chat is the editor.<br>
> Open Canvas is the canvas.<br>
> Files are the source of truth.<br>
> The browser is the engine.

## FAQ

<details>
<summary>Does Open Canvas generate designs or use AI tokens?</summary>

Your agent writes the designs and handles any AI usage or charges. The viewer makes no model calls, requires no account or API key and sends no telemetry. **Copy to AI** only copies to your clipboard. You choose what to share.

</details>

<details>
<summary>Can I use an existing project?</summary>

Yes. Save one self-contained HTML or SVG file per design in `assets/`. You can open the originals in a browser, commit them to Git or move them elsewhere. [Folder setup](docs/setup.md#opening-existing-work)

</details>

<details>
<summary>How does this differ from a single HTML live preview?</summary>

Keep multiple interactive versions visible together. [Compare](docs/canvas.md#compare) them at the same width or open one in [Focus](docs/canvas.md#focus) to check mobile, tablet and desktop layouts.

</details>

<details>
<summary>Can I work offline?</summary>

Yes, once installed. The local viewer runs inline CSS, JavaScript, SVG, Canvas and WebGL without a build step. Embed your resources. Preview frames block network requests but can run scripts, so [open trusted designs only](docs/canvas.md#local-previews-and-trust). Your agent may need a connection.

</details>

<details>
<summary>Can I select part of a Canvas or WebGL drawing?</summary>

Drag a region in Select mode. [Copy to AI](docs/review.md#send-a-precise-reference) can describe its bounds even when the drawing has no individual HTML elements.

</details>

---

[Setup](docs/setup.md) · [Canvas guide](docs/canvas.md) · [Review & export](docs/review.md) · [Development](docs/development.md) · [Principles (ES)](docs/product.md) · [MIT license](LICENSE)

If Open Canvas helped you choose a design, [star the project](https://github.com/omrlw/open-canvas) or [sponsor its development](https://github.com/sponsors/omrlw).
