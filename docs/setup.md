[Open Canvas](../README.md) · [Setup](setup.md) · [Canvas](canvas.md) · [Review](review.md) · [Development](development.md)

# Install Open Canvas

[Desktop releases](https://github.com/omrlw/open-canvas/releases/latest) · [Terminal](#terminal) · [Start from chat](#start-from-chat)

## Desktop 2.5.0 · release candidate

Open the same folder in Open Canvas and your agent. **Live** means the local server is ready. Choose **Open canvas** to launch your browser or **Copy link** for an embedded browser. **Pause** stops the server. **Resume** starts it again and can change the link. Reopen the canvas if a tab still shows the last preview.

Closing the project window keeps your session available. Open the app again to restore it, or use the system controls below. Choose **Quit Open Canvas** before updating or removing the app.

- **Windows** — Click the tray icon to restore the window. Right-click for controls. The **…** menu also lets you change folders, close the project or quit.
- **macOS** — Click the menu bar icon to show the window. Right-click or Control-click for controls. Use ⌘Q to quit.
- **Linux** — With Python 3, PyGObject and GTK 3, the panel uses Ayatana AppIndicator when installed, or the GTK tray where supported. Some panels open the menu on click. Choose **Show Open Canvas** there. Without an indicator, the window minimizes to the taskbar. Zenity and KDialog offer basic session controls on systems without GTK bindings.

The downloads below still point to the published 2.4.1 release, where closing the window stops the server.

## Windows

1. [Download the Windows x64 installer](https://github.com/omrlw/open-canvas/releases/download/v2.4.1/OpenCanvasSetup.exe) and choose **Install and open**. It installs the app and its private Node runtime for your Windows account and adds **Open Canvas** to Start.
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

In an agent with file and terminal access, paste the [setup prompt](../README.md#get-started) from your project root. It uses the [terminal prerequisites](#terminal) and requests a local URL. If the agent cannot keep a background process running, use a separate terminal. For an existing session, ask only for the designs. See [examples for local coding agents](examples/README.md).

## Opening existing work

- Select a project root to use its `assets/` directory. Open Canvas creates that folder and a short root `AGENTS.md` if absent. Existing instructions are preserved.
- A legacy project with only `assets-studio/assets/` continues using that directory. If both layouts exist, the root `assets/` takes priority. Select either design directory directly to choose explicitly.
- Selecting a folder named `assets` directly uses that folder as the root. References then start with `./`. The app leaves the enclosing project alone.

An empty `assets/` and `AGENTS.md` are all you should see in a new project. The viewer and server stay in the installation. The canvas updates when a file is saved. A chat without folder access can provide code for you to save there. Only open trusted designs. They can run scripts automatically in sandboxed preview frames.

To reuse the example, open **Help & shortcuts** and choose **Copy example prompt**. To append just the saving rules to an existing request, right-click empty canvas space and choose **Copy design instructions**.
