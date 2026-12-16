[Open Canvas](../README.md) · [Setup](setup.md) · [Canvas](canvas.md) · [Review](review.md) · [Development](development.md)

# Setup

[Desktop releases](https://github.com/omrlw/open-canvas/releases/latest) · [Terminal](#terminal) · [Start from chat](#start-from-chat)

The screenshots show the source checkout. The v2.4.1 release has an earlier toolbar. Open the same project folder in your agent and Open Canvas.

## Windows

1. [Download the Windows x64 installer](https://github.com/omrlw/open-canvas/releases/latest/download/OpenCanvasSetup.exe) and choose **Install and open**. It installs the app and its private Node runtime for your Windows account and adds **Open Canvas** to Start.
2. Choose **Open folder…**, drop a project folder on the window or select a recent project. Use **Copy link** for the browser inside Codex or **Open in browser** for your default browser.
3. Open the **same folder** in Codex, Claude Code or another agent with file access. On the empty canvas, keep the Lima weather card example or type your own idea. Click **Copy prompt** and paste it in chat. Open Canvas adds the current destination and saving rules. **Import files** also lets you start with an existing design.
4. Keep the app minimized while you work. **Stop**, switching projects or closing the app stops the current server. Closing a browser tab leaves it running.

The installer works offline. Version 2.4.1 is unsigned. See the [Code signing policy](../CODE_SIGNING.md).

<details><summary>Remove Open Canvas or find preferences</summary>

To remove it, close the app, delete its Start menu shortcut and remove `%LOCALAPPDATA%\Programs\Open Canvas`. Recent paths live in `%LOCALAPPDATA%\Open Canvas\recent.txt`. Canvas preferences are stored locally in the browser.

</details>

## macOS and Linux desktop builds

Choose the download for your processor. Each portable build includes Node and uses system dialogs to open a folder. The browser runs the same canvas on every platform.

| System | Archive | Start |
| --- | --- | --- |
| macOS, Apple silicon | [macOS ARM64](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvas-macos-arm64.zip) | Extract and open **Open Canvas.app** |
| macOS, Intel | [macOS x64](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvas-macos-x64.zip) | Extract and open **Open Canvas.app** |
| Linux, x86-64 | [Linux x64](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvas-linux-x64.tar.gz) | Extract and run **open-canvas** |
| Linux, ARM64 | [Linux ARM64](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvas-linux-arm64.tar.gz) | Extract and run **open-canvas** |

Choose a project folder and keep the status dialog open. The browser opens automatically. On macOS, **Copy link** copies the local URL. Choose **Stop** to end the session. Local builds are unsigned and the Mac app is not notarized. If macOS blocks it, use the terminal workflow below.

Linux uses Zenity or KDialog for folder selection and `xdg-open` for the browser. Without a dialog utility, run `./open-canvas "/path/to/project"` from the extracted directory in a terminal. The URL is printed there. Append `--no-open` to skip the browser and press Ctrl+C to stop.

## Terminal

From your project folder, run this with Node.js 22.13+, npm and Git.

```sh
npx --yes github:omrlw/open-canvas#v2.4.1
```

The command prints a local link and opens your browser in an interactive terminal. Keep the terminal running. Press Ctrl+C to stop. Append `--no-open` for the link only, `--init` to prepare the folder and exit, or `--prompt` to prepare it and print a ready-to-paste design request without starting a server.

## Start from chat

Use an agent with terminal and file access in a project with the [terminal prerequisites](#terminal). Replace the design request with your own.

```text
Run this here in the background and
send me the local URL.
npx --yes github:omrlw/open-canvas#v2.4.1

Create three Lima weather cards with
sample data and a day/night toggle.
Save each as standalone HTML in assets/.
```

If the viewer is already running, send just the design request. The viewer never calls a model.

## Opening existing work

- Select a project root to use its `assets/` directory. Open Canvas creates that folder and a short root `AGENTS.md` if absent. Existing instructions are preserved.
- A legacy project with only `assets-studio/assets/` continues using that directory. If both layouts exist, the root `assets/` takes priority. Select either design directory directly to choose explicitly.
- Selecting a folder named `assets` directly uses that folder as the root. References then start with `./`. The app leaves the enclosing project alone.

An empty `assets/` and `AGENTS.md` are all you should see in a new project. The viewer and server stay in the installation. The canvas updates when a file is saved. A chat without folder access can provide code for you to save there. Only open trusted designs. They can run scripts automatically in sandboxed preview frames.

To reuse the example, open **Help & shortcuts** and choose **Copy example prompt**. To append just the saving rules to an existing request, right-click empty canvas space and choose **Copy design instructions**.
