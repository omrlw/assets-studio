![Assets Studio — The local design canvas for AI coding agents](assets/02-Actions/Banner.svg)

<p align="center">
  <a href="https://github.com/sponsors/omrlw"><img src=".github/github-sponsors.svg" alt="Support Assets Studio on GitHub Sponsors" width="164" height="36"></a>
  &nbsp;
  <a href="https://ko-fi.com/omrlw"><img src=".github/ko-fi.svg" alt="Support Assets Studio on Ko-fi" width="92" height="36"></a>
</p>

<p align="center">
  <strong>Chat is the editor. Assets Studio is the canvas. Files are the source of truth.</strong>
</p>

Assets Studio is a local design canvas for AI coding agents. Preview SVG graphics and interactive HTML components side by side in your browser. Refine them in chat and see each change on save.

![Testing three buttons, turning Send blue and downloading its HTML in Assets Studio.](.github/workflow.gif)

## Get started

You’ll need [Node.js](https://nodejs.org/) 22.13+, npm and Git. Pick one setup method.

**With AI** · Paste into your project’s chat.

```text
Install Assets Studio in this repo with npx --yes github:omrlw/assets-studio --init
Read assets-studio/AGENTS.md and run node assets-studio in the background.
```

**Manually** · Run from your project root and leave the terminal open.

```sh
npx --yes github:omrlw/assets-studio
```

Both open your browser and add one folder. Your app’s dependencies and instructions stay untouched.

```text
landing/
└── assets-studio/      Local viewer
    ├── AGENTS.md       Design instructions
    └── assets/         Your designs, empty at first
```

**Design in chat** · Add “in Assets Studio” to your request and point your agent to the canvas folder.

> Design three pricing card variations in Assets Studio. Save each as a standalone HTML file in `assets-studio/assets/`.

## Preview and export

Select a design and click **Preview**. Compare with ← → and return with Esc.

![Beat in Preview with SVG and PNG export options.](.github/gallery.png)

- **Download** originals individually or together as a ZIP.
- **Copy** code into your project or paste an SVG into Figma.
- **Copy ▾** offers PNG and, for compatible designs, SVG.

## Stop and reopen

Closing the tab keeps the viewer running. Reopen the URL from your terminal or ask your agent for it.

| Action | Terminal in your project root | AI agent |
| --- | --- | --- |
| Stop | Ctrl+C in the running terminal | “Stop Assets Studio.” |
| Start again, even offline | `node assets-studio` | “Start Assets Studio.” |

Your files stay on disk. Open v1.0 designs with `node assets-studio assets/studio`.

## Native by design

Draw vectors in SVG, build layouts with HTML and CSS, or animate with JavaScript, Canvas and WebGL shaders. The local Node.js viewer has no runtime dependencies, build step, AI calls or telemetry.

Only preview HTML you trust. Scripts run automatically.

Try the examples in a clone with `node server.js`. Open the printed URL.

[Daylight](assets/02-Actions/01-Daylight.html) · [Love](assets/00-components/02-Love.html) · [Takeoff](assets/02-Actions/03-Takeoff.html) · [Side A](assets/01-Sound/01-Side-A.html) · [Beat](assets/03-Ink-Crew/01-Beat.svg) · [Mixtape](assets/01-Sound/02-Mixtape.html)

## Support Assets Studio

Help keep Assets Studio free and independently developed. [Sponsor on GitHub](https://github.com/sponsors/omrlw) or [buy me a coffee on Ko-fi](https://ko-fi.com/omrlw).

[MIT License](LICENSE) © 2026 omrlw
