# Open Canvas 2.1 validation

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
