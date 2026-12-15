[Open Canvas](../README.md) · [Setup](setup.md) · [Canvas](canvas.md) · [Review](review.md) · [Development](development.md)

# Review and reuse

Press **Ctrl/Cmd+K** or choose **Quick actions** in the sidebar to search actions, files, folders and notes. Use arrows and Enter to run an action. Right-click a caption and choose **Review** to mark it **Favorite** or **Approved**, or lock position, size or both. Position locking pins a Free layout. Unlock to regroup. Use Quick actions or search for `#favorite` or `#approved`. These flags stay in browser storage.

## Send a precise reference

**Copy to AI** copies project-relative paths and the selected target or region. Paste into chat and complete the task. Nothing is sent automatically. Choose **Preview AI prompt** under **AI tools** in the three-dot menu or from Quick actions to edit the text. **Detailed** adds available geometry and text. Switching detail preserves your task. Reset regenerates the prompt. For notes, choose the main instruction, latest reply, conversation or selected text.

**Copy as reference** describes traits to reuse. **Add to references** keeps targets across files for this session. In **Design properties**, check CSS declarations to control which values you share. Recent drafts stay in this tab until reload, separated by action, file, selection and saved version.

**Create variation** prepares a request for independent files. Select designs or an inner element, set the number and destination, add optional references and type the task. In Compare the active proposal is the target. For a saved version, confirm creation of a project copy first. Copy the prompt into your chat when ready.

**Copy visual reference** produces a PNG of the design, selected region or the bounding box of a selection. It excludes viewer controls and annotation pins. Copy image and text together, use the separate actions or save the PNG. Some apps paste just one format. Ordinary Copy to AI remains text-only.

## Transfer layouts

**Export workspace** and **Import workspace** are available from Quick actions or the empty-space context menu. Transfer the designs separately, keeping the same relative paths. The optional `project.opencanvas.json` includes layouts, preview sizes, camera positions, folder order, marks and visual preferences.

<details><summary>What transfers</summary>

Import lists missing paths and offers Merge or Replace. Use Ctrl/Cmd+Z to undo. Designs, prompts, snapshots, automatic capture settings and caches stay out of this file.

</details>

## Check and restore a design

**Design issues** opens from a warning badge or Quick actions. Script and resource failures are reported by the sandbox. Layout and empty-content warnings are estimates. Recheck reloads the preview. Review any copied diagnostics before sharing.

**Version history** stores optional local snapshots in `~/.open-canvas/versions/`. Save a named checkpoint or enable automatic capture per design. Automatic capture follows stable revisions while the viewer is active. Hidden tabs combine updates, so intermediate saves may be missed. Snapshots are independent of Git and of canvas Undo.

<details><summary>Storage, versions and recovery</summary>

The limits are 8 MiB per snapshot, 30 versions per file, 500 entries or 128 MiB per project and 512 MiB overall. Old unnamed entries expire first. A full store can prevent capture or restoration. Deleting a design does not erase saved snapshots. History follows viewer moves, renames and Trash restores. A mirrored index supports recovery if the main index is unreadable. An external rename can leave history at the original path.

</details>

Choose **Compare against** to review two saved versions or compare with Current. **Restore** verifies the current file and saves its bytes before replacement. **Variant** creates an independent numbered copy. **Reference** copies the local snapshot path, which may be outside an agent's workspace. Use Variant to bring it into the project.

## Compare and present

Compare shows up to 12 live designs per page. For pairs use Before / After, Slider, Opacity or Difference. Swap changes the active layer. Pause requests static captures. Difference uses browser compositing, so fonts, animation timing and dynamic content can affect results. Play resumes inspection and scrolling. **Presentation mode** shows the selection or visible folder with proportional sizing, background controls and optional fullscreen. Navigate with arrows and exit with Esc. The workspace and reading positions are retained. Reloaded frames can lose transient script and form state.

## Recovery

Use Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y, or right-click empty canvas space.

<details><summary>Undo limits and conflicts</summary>

Session history keeps up to 60 actions. File changes use version checks. A stale revision stops history and leaves the external edit intact. Note edits above 256 KiB of combined text are excluded. Undoing creation moves files to Trash. Restore deleted folders from Trash. Emptying Trash is permanent. A filesystem error midway through a batch can leave a partial result. Check Live sync and Trash before retrying.

</details>
