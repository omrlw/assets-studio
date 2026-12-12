![Assets Studio — The local design canvas for AI coding agents](assets/02-Actions/Banner.svg)

<p align="center">
  <strong>Chat is the editor. Assets Studio is the canvas. Files are the source of truth.</strong>
</p>

Assets Studio is a local canvas for SVG and HTML. Your coding agent writes files in your project. You try them side by side in the browser and ask for edits in chat. Each save updates the canvas.

![Assets Studio showing nine designs. A user tries three buttons, previews the updated blue Send button and downloads its HTML.](.github/workflow.gif)

## Get started

**Run this in your project root** with [Node.js](https://nodejs.org/) 22.13+ and npm.

```sh
npx https://github.com/omrlw/assets-studio/releases/download/v1.0.0/assets-studio-1.0.0.tgz
```

The viewer opens in your browser and creates `assets/studio/` if needed. Leave the terminal running while you design. Press Ctrl+C to stop.

**Ask your coding agent** for the three buttons in the demo.

```text
Create a day/night switch, a like button and an animated Send button.
Save each as standalone HTML in assets/studio/. Only write files.
```

Try the buttons, then ask in chat, “Make the Send button blue.”

## Preview and export

Select a design and click **Preview**. Use ← and → to compare designs, then press Esc to return to the canvas.

![The Beat illustration in Assets Studio with the SVG and PNG export options open.](.github/gallery.png)

- **Download** the original file or select several to get a ZIP.
- **Copy** the source into your project, or copy an SVG and paste it into Figma.
- Open the arrow beside **Copy** to export a PNG or, for compatible designs, an SVG.

## Native by design

Use SVG for vectors, HTML and CSS for layouts, or JavaScript, Canvas and WebGL for interactions and shaders. The viewer runs locally on Node.js with no runtime dependencies or build step. It makes no AI calls and sends no telemetry.

Only preview HTML you trust. Scripts run automatically.

Explore [Daylight](assets/06-Actions/01-Daylight.html), [Love](assets/00-components/02-Love.html), [Takeoff](assets/06-Actions/03-Takeoff.html), [Side A](assets/04-Sound/01-Side-A.html), [Beat](assets/07-Ink-Crew/01-Beat.svg) and [Glass prism](assets/04-Sound/glass-prism.html). To try the examples locally, run `node server.js` from a clone of this repository and open the printed URL.

[MIT License](LICENSE) © 2026 omrlw
