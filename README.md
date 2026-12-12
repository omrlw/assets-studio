![Assets Studio — The local design canvas for AI coding agents](assets/06-Actions/Banner.svg)

<p align="center">
  <strong>Chat is the editor. Assets Studio is the canvas. Files are the source of truth.</strong>
</p>

Ask your coding agent for a few variations. Try them side by side in your browser, refine the one you like in chat, then take the original code into your project.

## See it in action

![Three buttons appear as HTML files are saved. The day switch, heart and send button respond to clicks. A color edit appears live, then all three originals are downloaded as a ZIP.](docs/workflow.gif)

## Get started

Open your project in Codex, Claude Code, Cursor or another agent that can write files and run commands. You’ll need [Node.js](https://nodejs.org/) 22.13 or later with npm, and internet access for the first download.

### Ask your AI

```text
Start Assets Studio from this project’s root and keep it running.
Run this command:
npx https://github.com/omrlw/assets-studio/releases/download/v1.0.0/assets-studio-1.0.0.tgz

Create three interactive buttons in assets/studio/ — a day/night
switch, a heart that counts likes, and a Send button that launches
a paper plane. Save each as one standalone HTML file with an English
filename, an early <title>, inline CSS and native JavaScript.
Only write the three designs. Leave the rest of my project untouched.
```

### Or run it yourself

```sh
npx https://github.com/omrlw/assets-studio/releases/download/v1.0.0/assets-studio-1.0.0.tgz
```

The browser opens automatically. Save an SVG or HTML file in `assets/studio/` to see it appear. Press Ctrl+C in the terminal to stop the viewer.

## Why Assets Studio?

- **Native** — Draw with SVG, compose with HTML and CSS, or build a shader in WebGL.
- **Instant** — See each saved change without reloading the page.
- **Private** — The viewer runs locally with zero AI calls or telemetry.
- **Lightweight** — Zero runtime dependencies and no build step.
- **Portable** — Every design is a standalone file you can edit, version and reuse.

## What can you create?

![A dancing character, a day and night switch, a boarding pass, a spinning record, a stereo oscilloscope and a glass prism](docs/gallery.png)

Explore the source for [Beat](assets/07-Ink-Crew/01-Beat.svg), [Daylight](assets/06-Actions/01-Daylight.html), [Boarding](assets/00-components/Boarding.html), [Solar Radio](assets/04-Sound/01-Side-A.html), [Scope](assets/04-Sound/Scope.html) and [Glass prism](assets/04-Sound/glass-prism.html).

## How it works

**Prompt → Files → Canvas → Export**

Your agent writes files. Assets Studio watches the folder and previews the results. Copy the source, export a PNG, bring compatible vectors into Figma, or download a selection as a ZIP.

## Learn more

[Read the user guide](docs/guide.md) for custom folders, shortcuts, export options and local execution. Only preview HTML you trust. Scripts run automatically.

## Support Assets Studio

Assets Studio is free and open source. If it helps you create something beautiful, [star the project on GitHub](https://github.com/omrlw/assets-studio) and share what you made.

## License

[MIT](LICENSE) © 2026 omrlw.
