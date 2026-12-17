<h1 align="center">
  <img src=".github/media/banner.png" width="100%" alt="Open Canvas — Design in chat. See it live. A local canvas for AI coding agents.">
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

Choose your folder in the app. Node.js is included. See [desktop 2.5.0 background controls](docs/setup.md) for the release candidate. [Version 2.4.1](docs/setup.md) has an earlier toolbar than the demo.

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

![Interactive mixtape, Kickflip SVG illustration, animated daylight switch and visits chart](.github/media/component-gallery.webp)

[Mixtape](assets/01-Sound/02-Mixtape.html) · [Kickflip](assets/03-Ink-Crew/02-Kickflip.svg) · [Daylight](assets/02-Actions/01-Daylight%20%282%29.html) · [Activity](assets/00-components/Activity.html) · [All designs](assets/)

## Give your agent a precise target

![Copy to AI turns a selected Night button into the file path assets/Coast.html and selector #mode. Paste them into chat and preview the next save.](.github/media/workflow.svg)

1. **Compare designs.** Click one title, Shift-click another and press <kbd>C</kbd>. Press <kbd>Esc</kbd> to return.
2. **Select a detail.** Press <kbd>S</kbd>, click a button and choose **Copy to AI**. Paste the reference into chat and add *“Make this easier to tap.”*
3. **Test the change.** The preview updates when your agent saves. Press <kbd>V</kbd> to try the button.

### Bring your own coding agent

Use OpenAI Codex, Claude Code, Cursor, Gemini CLI, GitHub Copilot or Windsurf in a mode that can write local files. The shared folder is the connection. [Try a landing page or dashboard](docs/examples/README.md#more-design-prompts).

The viewer runs [locally](docs/canvas.md#local-previews-and-trust) without an account, API key or telemetry. Only your agent uses AI tokens. **Copy to AI** puts a reference on your clipboard. You choose what to share.

> The chat is the editor.<br>
> Open Canvas is the canvas.<br>
> Files are the source of truth.<br>
> The browser is the engine.

---

[Setup](docs/setup.md) · [Canvas guide](docs/canvas.md) · [Review & export](docs/review.md) · [Development](docs/development.md) · [Principles (ES)](docs/product.md) · [MIT license](LICENSE)

If Open Canvas helped you choose a design, [star the project](https://github.com/omrlw/open-canvas) or [sponsor its development](https://github.com/sponsors/omrlw).
