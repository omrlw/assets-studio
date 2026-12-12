![Assets Studio](assets/02-Actions/Banner.svg)

<p align="center">
  <a href="https://github.com/sponsors/omrlw"><img src=".github/github-sponsors.svg" alt="Support Assets Studio on GitHub Sponsors" width="164" height="36"></a>
  &nbsp;
  <a href="https://ko-fi.com/omrlw"><img src=".github/ko-fi.svg" alt="Support Assets Studio on Ko-fi" width="92" height="36"></a>
</p>

Assets Studio is a local design canvas for AI coding agents, with live SVG and HTML previews from your repo. Ask in chat, “Make the Send button blue.” Your browser updates on save.

![Testing a day/night switch and a like button, then turning Send blue and downloading its HTML.](.github/workflow.gif)

## Install Assets Studio once

You’ll need [Node.js](https://nodejs.org/) 22.13+, npm and Git. Choose one method.

**With AI** · Paste into your project’s chat.

```text
Install Assets Studio in this repo with npx --yes github:omrlw/assets-studio --init
Read assets-studio/AGENTS.md and run node assets-studio in the background.
```

**Manually** · Run from your project root and leave the terminal open.

```sh
npx --yes github:omrlw/assets-studio
```

Both open the viewer and add one folder. Your app’s dependencies and instructions stay untouched.

- `assets-studio/AGENTS.md` holds the design instructions.
- `assets-studio/assets/` starts empty.

## Design in chat

Try three pricing cards. “In Assets Studio” tells your agent where to work.

```text
Design three pricing card variations in Assets Studio.
Save each as a standalone HTML file in assets-studio/assets/.
```

Each variant is a file you can edit, version and reuse.

## Compare UI components side by side

Test the cards in your browser, then ask in chat, “Make the price larger on the second card.”

Select a design and click **Preview**. Switch with ← → and return with Esc.

![Beat in Preview with SVG and PNG in the Copy as menu.](.github/gallery.png)

- **Download** originals individually or together as a ZIP.
- **Copy** code into your project or paste an SVG into Figma.
- **Copy ▾** offers PNG and, for compatible designs, SVG.

## Stop and reopen offline

Closing the tab keeps the viewer running. Reopen the URL from your terminal or ask your agent for it.

- **Stop** with Ctrl+C or ask your agent to stop Assets Studio.
- **Restart** with `node assets-studio` from your project root.

For v1.0 designs, run `node assets-studio assets/studio`.

## Run the examples

In a clone, run `node server.js` and open the printed URL to explore `assets/`.

**Only preview HTML you trust.** Scripts run automatically.

[Daylight](assets/02-Actions/01-Daylight.html) · [Love](assets/00-components/02-Love.html) · [Takeoff](assets/02-Actions/03-Takeoff.html) · [Side A](assets/01-Sound/01-Side-A.html) · [Beat](assets/03-Ink-Crew/01-Beat.svg) · [Mixtape](assets/01-Sound/02-Mixtape.html)

Use SVG or standalone HTML with CSS, JavaScript, Canvas 2D, WebGL or WebGL2 shaders.

The local viewer needs no extra packages or build step. It makes no AI calls, uses no tokens and sends no telemetry. Your agent may use tokens.

## Support Assets Studio

Help keep Assets Studio free and independently developed. [Sponsor on GitHub](https://github.com/sponsors/omrlw) or [buy me a coffee on Ko-fi](https://ko-fi.com/omrlw).

[MIT License](LICENSE) © 2026 omrlw
