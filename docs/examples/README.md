[Open Canvas](../../README.md) · [Setup](../setup.md) · [Walkthrough](../demo.md)

# Preview AI-generated HTML and SVG designs locally

Open the project root in your agent and Open Canvas. Each save in `assets/` updates the live preview. For example, use Codex or Claude Code in the project directory, or open the same workspace in Cursor and allow local edits. If your agent runs in a separate worktree, open that worktree in Open Canvas. A chat without file access can still give you code to save by hand.

## Lima weather cards

Download [Coast](Coast.html), [Dunes](Dunes.html) and [Harbor](Harbor.html) to `assets/`. Each file works offline with sample data. The switch changes the time of day, temperature and sky. [Compare two cards and select the switch](../demo.md) to request a change.

![Blue lighthouse, purple desert and orange harbor weather cards on one canvas](../../.github/media/canvas.png)

## More design prompts

Once the viewer is running, paste one request into your agent's chat. Use a new filename for each variant. Include a title in the first 16 KiB, inline styles and scripts, and a viewBox for SVG.

### Compare responsive landing pages

```text
Design two landing pages for a neighborhood record shop.
Keep the same copy and albums. Try a poster layout and a catalog.
Save two new standalone HTML files in assets/ with inline CSS and JS.
```

Select the titles and press **C**. Set a common width in [Compare](../canvas.md#compare), then use [Focus](../canvas.md#focus) to check how the album grid wraps on mobile.

### Prototype an interactive dashboard

```text
Create a visits dashboard with sample data and a 7/30 day switch.
Update both the total and chart when the range changes.
Save a new standalone HTML file in assets/ with inline CSS and JS.
```

Try both ranges with **Cursor**. Use [Activity](../../assets/00-components/Activity.html) as a visual reference for the chart. Press **S** to select the total and copy its selector to chat if the formatting needs work.

### Animate an SVG

```text
Draw a turntable as a standalone SVG with a title and viewBox.
Rotate the vinyl with inline CSS and respect reduced motion.
Save it as a new file in assets/.
```

Open the SVG on its own to check portability. See [Kickflip](../../assets/03-Ink-Crew/02-Kickflip.svg) for CSS animation and [Scope](../../assets/01-Sound/Scope.html) for a Canvas example.
