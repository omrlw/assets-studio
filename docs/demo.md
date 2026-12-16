[Open Canvas](../README.md) · [Example files](examples/) · [Setup](setup.md)

# Compare two HTML designs and send feedback to your AI agent

The [27-second README demo](../README.md) uses the current source checkout and real file saves. The chat messages are illustrative. The close-ups follow the actual selection and the next save. A local script saves the files in place of an agent. Open Canvas never sends a prompt. The [v2.4.1 release](setup.md) has an earlier toolbar.

[Watch or download the MP4](../.github/media/walkthrough.mp4)

## Try the same change

Save [Coast](examples/Coast.html), [Dunes](examples/Dunes.html) and [Harbor](examples/Harbor.html) in your project's `assets/` folder. Try the **Day** button on Dunes. The temperature, landscape and button label change together.

![Three HTML files on the canvas, each with a day and night toggle](../.github/media/canvas.png)

Click the title above Coast, Shift-click the title above Dunes and press **C** to [compare them](canvas.md#compare). Look at how the two designs separate the temperature from the illustration.

![Compare shows the lighthouse and desert designs at the same width in daylight](../.github/media/compare.png)

Press **Esc** to return to the canvas, then **S** to select an element. Click **Night** on Coast. The button stays in day mode while you inspect it.

![Select highlights the 74 by 35 pixel button in Coast without activating it](../.github/media/inspect.png)

Choose [Copy to AI](review.md#send-a-precise-reference). Paste into your agent's chat and complete the task.

```text
In "assets/Coast.html"
Target: #mode

Task: Make this button larger and increase the contrast.
```

The demo changes the button padding to `13px 27px`, the font size to `17px` and the colors to white on `#081943`. After the save, press **V** and click **Night**. Check that the other two files still look the same.

![Coast at night with a larger Day button, alongside Dunes and Harbor in daylight](../.github/media/night.png)

[Try another design prompt](examples/README.md#more-design-prompts)
