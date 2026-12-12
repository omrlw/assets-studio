![Assets Studio — The local design canvas for AI coding agents](assets/02-Actions/Banner.svg)

<p align="center">
  <strong>Chat is the editor. Assets Studio is the canvas. Files are the source of truth.</strong>
</p>

Assets Studio is a local canvas for SVG and HTML. Your coding agent writes files in your project. You try them side by side in the browser and ask for edits in chat. Each save updates the canvas.

![Assets Studio showing nine designs. A user tries three buttons, previews the updated blue Send button and downloads its HTML.](.github/workflow.gif)

## Get started

You’ll need [Node.js](https://nodejs.org/) 22.13+, npm and Git. Choose **one** way to install and open Assets Studio.

### With an AI agent

Open your project in your coding agent and paste this prompt.

```text
Install Assets Studio in this repo with npx --yes github:omrlw/assets-studio --init
Read assets-studio/AGENTS.md and run node assets-studio in the background.
```

### Manually

Run this command in a terminal at your project root. Leave the terminal open while you design.

```sh
npx --yes github:omrlw/assets-studio
```

### Where your designs go

Both methods open the viewer in your browser and create one folder in your project. Your app’s dependencies and instructions stay untouched.

```text
landing/
└── assets-studio/      Local viewer
    ├── AGENTS.md       Design instructions
    └── assets/         Your designs, empty at first
```

Ask your agent for variations in `assets-studio/assets/`, or save an SVG or HTML file there yourself. The canvas updates on save.

## Stop and reopen

Closing the browser tab leaves the viewer running. To return, open the local URL printed in the terminal or ask your agent for it.

- **Stop** the viewer with Ctrl+C in the terminal that started it. If your agent started it in the background, ask it to stop Assets Studio.
- **Reopen** the viewer by asking your agent to start Assets Studio or running this command from your project root, even offline.

```sh
node assets-studio
```

Your designs stay on disk. To view designs from v1.0, run `node assets-studio assets/studio`.

## Preview and export

Select a design and click **Preview**. Use ← and → to compare designs, then press Esc to return to the canvas.

![The Beat illustration in Assets Studio with the SVG and PNG export options open.](.github/gallery.png)

- **Download** the original file or select several to get a ZIP.
- **Copy** the source into your project, or copy an SVG and paste it into Figma.
- Open the arrow beside **Copy** to export a PNG or, for compatible designs, an SVG.

## Native by design

Use SVG for vectors, HTML and CSS for layouts, or JavaScript, Canvas and WebGL for interactions and shaders. The viewer runs locally on Node.js with no runtime dependencies or build step. It makes no AI calls and sends no telemetry.

Only preview HTML you trust. Scripts run automatically.

Explore [Daylight](assets/02-Actions/01-Daylight.html), [Love](assets/00-components/02-Love.html), [Takeoff](assets/02-Actions/03-Takeoff.html), [Side A](assets/01-Sound/01-Side-A.html), [Beat](assets/03-Ink-Crew/01-Beat.svg) and [Mixtape](assets/01-Sound/02-Mixtape.html). To try the examples locally, run `node server.js` from a clone of this repository and open the printed URL.

[MIT License](LICENSE) © 2026 omrlw
