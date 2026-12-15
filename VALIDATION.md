# Open Canvas validation

## Working tree · Small previews and narrow windows

In headless Chromium at 1360 × 880, a temporary project held 500 HTML cards with a script counter and 500 SVGs across five folders. During ten seconds at minimum detail, a sampled card measured about 5.2 CSS pixels wide. One run before the change recorded 99 script executions and 102 mounted canvas thumbnails at the end. The same check after the change recorded zero of each. The initial gallery had already run visible cards. This measures additional preview work at that scale only.

At 420 × 760 with no selection, the same three weather examples went from 15 visible header controls to 9 and from 644 to 704 pixels of gallery height.

## 2.4.1 · Desktop controls and large collections

Windows x64, Node 26.13.1, 2026-12-15. All 15 Node tests, the Chromium main and review workflows and all 49 cold previews passed on the final run. Checks cover disabled actions before selection, Notes inside the sidebar, submenu navigation, the position of Focus controls and a standalone project. An intermediate run timed out on SVG inspection after undo. Two repeats and the final run passed.

Three server runs per revision used 27 files. The table shows medians. The save metric ends at receipt of the updated bytes. Browser rendering, agent time and the launcher are outside this test.

| Revision | Server startup | Save to bytes | Server RSS | Idle CPU time per 1.5 s |
| --- | ---: | ---: | ---: | ---: |
| 0a5d0f3 | 110 ms | 34.7 ms | 67.9 MiB | 0 ms |
| 2.4.1 | 103 ms | 31.0 ms | 67.4 MiB | 0 ms |

Idle CPU readings are rounded. Small differences fall within the observed variation. The viewer now creates search keys on demand, avoids building marks for unmarked files and releases closed notes and menu rows.

Time to the first HTML heading in Chromium, in milliseconds, across three local runs of the final build.

| Files | Run 1 | Run 2 | Run 3 | Median |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 303 | 312 | 301 | 303 |
| 500 | 708 | 560 | 548 | 560 |
| 1,000 | 312 | 329 | 377 | 329 |

The 300 ms target is still open. Each sample had four initial frames and at most four after zooming out, including temporary captures. This does not time all thumbnails. A smaller second batch was discarded after interleaved measurements varied from 347 to 1,061 ms for 1,000 files versus 310 to 1,524 ms on the baseline. These measurements do not establish a general speedup.

[Reproduce the tests](docs/development.md)

## 2.3 and 2.4.0

## Desktop and first-use checks

Windows x64, Node 26.13.1, 2026-12-15. All 15 Node tests, the Chromium main and review workflows and 49 cold preview checks passed. The main workflow now checks the empty folder, prompt editing, the destination in the clipboard, clearing search and the file chooser. The toolbar check uses an active selection at widths from 320 to 1920 pixels. An earlier run timed out waiting for an SVG after undo. The final runs passed with the original sidebar width.

The Windows installer smoke test verified 30 files and the packaged server lifecycle. The installer, first launch, recent folders and active project layouts were rendered offscreen. A separate local harness ran the launcher logic with a temporary project, checked the HTTP response, pressed Stop and checked the recent entry. The account installation, interactive folder picker and drag from Explorer were not exercised.

Both x64 and ARM64 archives for macOS and Linux were inspected on Windows. Checks included the Node binary architecture, Unix execute bits, shell syntax, viewer bytes, license and Mac bundle metadata. The JavaScript from each package served a temporary project using Windows Node. Native execution, desktop dialogs, signing and notarization remain unverified. The native CI smoke test requires the matching host.

Two consecutive three-run server samples used the 27-file benchmark. The original checkout had medians of 120 ms to start, 41.5 ms from save to updated bytes and 67.6 MiB RSS. The desktop changes measured 110 ms, 48.3 ms and 67.2 MiB. Both median idle CPU readings rounded to zero over 1.5 s. The results varied between runs and exclude the launcher and browser. They do not establish a speed improvement.

## Refinement check

Windows x64, Node 26.13.1, 2026-12-14. A clean temporary copy passed 15 Node tests, Chromium main and review workflows, all 49 cold thumbnail checks and the 29-file Windows installer smoke check. Reference drafts were checked across files, element selections and detail changes.

With 500 root SVGs, adding one file previously removed 500 explorer rows and inserted 501. A MutationObserver on the explorer now recorded one insertion and zero removals. The zoomed-out view used 501 images and zero preview frames in both runs.

Three interleaved Chromium runs per build measured time to the first HTML heading with 100, 500 and 1,000 files. Medians went from 179, 240 and 425 ms to 176, 247 and 300 ms respectively. The 1,000-file samples varied widely (163–435 ms before, 190–416 ms after). No consistent startup improvement was established. Each final sample started with four preview frames and had at most two when zoomed out and zero at Select. These counts do not measure thumbnail completion or GPU use.

Three server runs with 27 files had medians of 60 ms to start, 78 ms to index from launch, 31 ms from save to updated bytes and 64.2 MiB RSS. All three 1.5 s idle CPU samples rounded to zero. These measurements exclude browser and design execution costs.

## Earlier 2.3 check

Windows x64, Node 26.13.1, 2026-12-14. All 14 Node tests passed. The main and review workflows passed in headless Chromium with temporary projects. They covered extraction, undo and redo, live moves, note editing, draft retention, variations, image and text clipboard data, workspace import and undo, history, comparison, diagnostics and presentation. One earlier hover check timed out after undo. The final run passed.

The `--cold` run checked the center pixel of 49 synthetic thumbnails before interactive preview. All matched the expected opaque blue (#176ac9), and capture frames were released. Cases included delayed DOM updates, animation frames, CSS entrance animations, scripts beyond the initial scan, scripted SVG and canvas. The WebGL case allowed a 2D fallback. This check cannot establish GPU compatibility or verify every pixel of arbitrary designs.

The `--lod` sample measured navigation to the first HTML heading. The other columns count live preview frames, including transient captures, at each sample.

| Files | First heading (ms) | Initial | Zoomed out | Select |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 370 | 4 | 0 | 0 |
| 500 | 482 | 4 | 0 | 0 |
| 1,000 | 373 | 4 | 2 | 2 |

The 100-file sample exceeded the 300 ms goal. Thumbnail completion, sustained frame rate and GPU usage were outside this measurement.

The unsigned Windows installer embedded the same ZIP as the portable release. The smoke check verified all 29 files against the portable directory by SHA-256 and tested server startup, module routes and shutdown on pipe close in a temporary project. The installed application was left unchanged.

## Earlier Open Canvas 2.2 validation

Windows x64, Node 26.13.1, 2026-12-14. Tests used temporary projects. The 11 Node checks include stale restore rejection, backup recovery, independent variants and snapshot isolation. Chromium exercised the main workflow and the new review tools, including a deliberately thrown design error, detailed prompts, saved comparisons, pause and presentation exit.

The final standalone `--lod` run at 1360 × 880 measured navigation to the first HTML heading. The initial, Zoomed out and Select columns count preview iframes at sample time, including transient capture frames. These are not timings for all thumbnails to finish.

| Files | First heading (ms) | Initial | Zoomed out | Select |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 320 | 4 | 0 | 0 |
| 500 | 532 | 4 | 4 | 0 |
| 1,000 | 1,012 | 4 | 0 | 0 |

The 100-file result exceeded the 300 ms target. An earlier development run measured 184/334/673 ms. A run overlapping Windows packaging measured 327/748/1,246 ms. Sampling during thumbnail generation can include a few frames still switching to static representations.

With 27 files, the median of three server runs was 112 ms to readiness, 165 ms to index receipt, 38.9 ms from save to verified bytes and 61.2 MiB RSS. Idle CPU counters advanced by 0 ms during each 1.5 s sample. Startup exceeded the 100 ms target. These measurements do not establish sustained FPS, GPU savings or universal timing guarantees.

The Windows build produced an unsigned installer and portable ZIP. The smoke check matched all 23 payload files against the portable directory and verified the packaged server, module routes and shutdown on pipe close. No account installation was performed.

## Earlier Open Canvas 2.1 validation

Local Windows x64 run on 2026-12-13 using Node 26.13.1. The baseline used the working tree supplied with the brief, including the existing uncommitted changes. No design files were changed by validation.

## Automated checks

- `npm test` passed all 10 tests. The seven original checks cover CLI packaging, desktop process lifetime, legacy folders, symlinks, frame isolation, live deltas, copies, notes, interaction and scrolling. New checks cover variable-size packing of 500 tiles, snapping, rigid collision resolution, Markdown metadata and grouped prompts, nested folder creation, safe import, folder renames, exact moves and stale versions.
- `node .github/browser.mjs` passed in headless Chromium. The workflow creates 20 files in five temporary folders, extracts markup across folders and checks for unrelated source, exercises undo/redo, writes five annotations, combines them into a Spanish request, removes and restores the target, checks file renames, moves, Trash, SVG extraction, PNG region capture, external edit conflicts, paste and file input.
- The same workflow checks movement, resizing, alignment, multi-copy spacing, a four-way comparison at 390 CSS pixels, a nested workspace with a button, a vertical widget, a 12,000 px document and Canvas 2D. It verifies a 700 px reading position across a live save, zoom restoration after switching and reloading, and header group bounds at 320, 390, 560, 768, 1024, 1230 and 1440 px.
- `npm run build:windows` compiled the launcher and unsigned installer. `.github/desktop-smoke.ps1` verified the 19 embedded entries against the portable folder, started the extracted Node executable with the desktop arguments, fetched the viewer and modules, and closed the input pipe. No account installation, Start shortcut or interactive Windows dialogs were exercised.
- The packaged core also opened a temporary copy of the actual 18-file example gallery. Four HTML frames ran in the initial viewport and one in Focus. The long landing page rendered at 520 × 368 on the canvas with a 43% visual scale. Its first section was selectable in Focus. No page exceptions were reported in this check.

A separate hardware Chrome check used temporary WebGL designs with a solid red clear. The packaged viewer produced a PNG with the expected RGBA sample (255, 0, 0, 255) both with a preserved drawing buffer and with a continuously redrawn, non-preserved buffer. In the first case, the tab held one preview frame plus the viewer across 15 Focus round trips. The main heap after explicit collection measured 2060, 2190, 2255 and 2258 KiB at 0, 5, 10 and 15 cycles. This short check cannot exclude long-term leaks.

## Server measurements

`npm run bench` uses 18 example designs plus a 200-section document. The table gives the median of three runs. Each run performs ten saves. Retrieval ends when the client receives and validates the new bytes.

| Metric | Before | After |
| --- | ---: | ---: |
| Ready (ms) | 91 | 101 |
| Initial index received (ms from startup) | 125 | 134 |
| Save to bytes (ms) | 31.6 | 31.5 |
| Server RSS (MiB) | 65.4 | 65.3 |
| Idle CPU (ms per 1.5 s) | 0 | 0 |

Zero is the observed CPU counter delta at this sampling resolution.

## Browser measurements

One run per size at 1360 × 880 with Chromium and SwiftShader using `node .github/browser.mjs --bench`. Each cell shows baseline → final. Galleries alternate simple inline HTML and SVG across five folders. Initial visibility includes navigation and waiting for the first HTML heading. Save to visible includes the automation wait for updated frame text and two animation frames. Click timing includes browser automation overhead.

| Files | Initial visibility (ms) | Save to visible (ms) | Live frames | Select (ms) | Scroll frames/s | Idle CPU (ms/s) |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 275 → 171 | 127 → 128 | 3 → 2 | 55 → 43 | 61 → 62 | 3 → 3 |
| 50 | 169 → 196 | 124 → 124 | 5 → 4 | 38 → 41 | 61 → 62 | 3 → 4 |
| 100 | 166 → 241 | 120 → 96 | 6 → 4 | 41 → 53 | 62 → 61 | 3 → 3 |
| 500 | 875 → 949 | 142 → 144 | 6 → 4 | 56 → 69 | 61 → 61 | 1 → 3 |

At 500 files, the 30-frame horizontal scroll used 267 → 350 ms of sampled CPU outside the GPU process and 125 → 167 ms of GPU-process CPU. The final sampler matches process IDs across readings to avoid counting exited processes as negative usage. Snapshot counts depend on the initial tile sizes. The final run shows higher startup and interaction costs at 500 files. The timings vary and do not establish a general speedup.

With software rendering, the 500-file main JS heap sample was 10.1 MiB. A 45-step pointer drag took 1065 ms and 24 wheel zoom inputs took 1229 ms including automation. A separate installed Chrome run with an Intel Arc B580 and Direct3D 11 reported 122 scroll frames/s, 627 ms for the drag, 2025 ms for zoom inputs and 4.2 MiB main JS heap. The short Windows GPU counter sample reported 0%, which is inconclusive. The heap omits frame, image and GPU allocations. GPU-process CPU time cannot establish graphics hardware utilization.

The end-to-end workflow recorded 9 ms from the copy shortcut to extraction feedback and 108 ms from paste to a visible component in the final run. These timings depend on clipboard access, browser scheduling and file notifications.

## Scope and recovery

- The viewer keeps presentation state in browser storage per project and folder. Existing size entries are read as fallbacks. Files remain portable. The core has no build or package installation step. Browser automation is optional.
- History stores board changes, versioned file identities and bounded Markdown edits. Undoing a creation uses Trash. Folder deletion uses explicit restoration. A batch can partially complete if the filesystem changes after preflight. External edits or ambiguous targets require review.
- Inspectors run in sandboxed frames. The parent supplies the input overlay. HTML and SVG extraction is best effort. CSS dependent on siblings, layout or viewport, document-wide JavaScript, shadow DOM, external media, nested scrolling and discarded WebGL buffers can affect fidelity. PNG captures are static. The automated workflow covers HTML, SVG and Canvas 2D. It does not establish fidelity for every shader, browser or complex animated design.
- Native clipboard, drag and drop, OS-reserved shortcuts and the interactive Windows installer still merit manual platform checks. This run did not perform a prolonged memory-leak soak test.
