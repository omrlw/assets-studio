<p align="center">
  <img src=".github/media/banner.png" width="100%" alt="Open Canvas — Design in chat. See it live.">
</p>

<p align="center">
  <a href="https://github.com/sponsors/omrlw"><img src=".github/github-sponsors.svg" height="36" alt="Sponsor Open Canvas on GitHub"></a>
  &nbsp;
  <a href="https://ko-fi.com/omrlw"><img src=".github/ko-fi.svg" height="36" alt="Support Open Canvas on Ko-fi"></a>
</p>

<p align="center">
  <strong>A local design canvas for your AI coding agent.</strong><br>
  Ask for variations in chat. Preview them on save.<br>
  Compare them side by side and point to what you want to change.
</p>

<p align="center">
  <a href="#get-started"><strong>Get started</strong></a> ·
  <a href="docs/demo.md">32s demo</a> ·
  <a href="docs/examples/">Examples</a>
</p>

[![Three interactive weather cards for Lima, each saved as a separate HTML file in the same project.](.github/media/canvas.png)](docs/demo.md)

## Get started

Pick one option. Open the **same project folder** in Open Canvas and your AI agent.

**Desktop** · [Download a release](https://github.com/omrlw/open-canvas/releases/latest) for [Windows](docs/setup.md#windows), [macOS or Linux](docs/setup.md#macos-and-linux-desktop-builds). Open the app and choose your folder. Node.js is included.

**Terminal** · With Node.js 22.13+, npm and Git, run this in your project and leave it running.

```sh
npx --yes github:omrlw/open-canvas#v2.4.1
```

**AI chat** · Give this prompt to Codex, Claude Code or another agent with [terminal access](docs/setup.md#terminal). Skip the command if Open Canvas is already running.

```text
Run this here in the background and
send me the local URL.
npx --yes github:omrlw/open-canvas#v2.4.1

Create three Lima weather cards with
sample data and a day/night toggle.
Save each as standalone HTML in assets/.
```

## Try one change

<p align="center">
  <img src=".github/media/compare.png" width="32%" alt="Compare Coast and Dunes side by side">
  <img src=".github/media/inspect.png" width="32%" alt="Select the Night button in Coast to capture its exact reference">
  <img src=".github/media/night.png" width="32%" alt="Test the larger toggle on the updated card at night">
</p>

1. **Compare.** Click one title, Shift-click another and press <kbd>C</kbd>. Press <kbd>Esc</kbd> to return.
2. **Point.** Press <kbd>S</kbd>, click the Night button and choose **Copy to AI**. Paste in chat and add *“Make this button easier to tap.”*
3. **Try it.** When the file updates, press <kbd>V</kbd> and click the larger button to switch to night mode.

## Why Open Canvas?

**Chat is the editor.** You choose what to send to your agent. The viewer makes no AI calls and sends no telemetry.

**The browser runs your designs.** Try buttons, animations and responsive layouts without a build step.

**You keep the files.** Open each HTML or SVG on its own, commit it or reuse it in another project. [Preview safety](docs/canvas.md#local-previews-and-trust)

[Setup](docs/setup.md) · [Canvas guide](docs/canvas.md) · [Review & export](docs/review.md) · [Development](docs/development.md) · [Principles (ES)](docs/product.md) · [MIT](LICENSE)
