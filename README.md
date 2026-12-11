# 😺NKD Branches

Branchable generation history for ComfyUI, one tree per workflow.

Every run is recorded with its settings, seed, status and a small preview. Change something and run again, and the new result appears as a child version. Go back to any result, press **Open in new tab**, and it opens in a new tab ready to branch off, without touching your current canvas.

## Use

Open the **Branches** tab in the sidebar (tree icon) and run your workflow.

- **Versioning** (switch in the panel, or Settings → NKD → Branches):
  - **Automatic**: any change except the seed creates a new version. Same settings with a new seed add a result to the same version.
  - **Checkpoints**: runs collect in an open checkpoint. Press **Save checkpoint** when you reach something worth keeping; the next run opens a new one.
- **Open in new tab** opens the selected result in a new tab, linked to the same tree. You choose whether to keep its seed or take a new one, and can make that choice permanent in Settings.
- **Compare** two results: side-by-side images, a table of changed inputs and a word diff of the prompts.
- **Adding, deleting or replacing a node starts a new branch right away**, without waiting for a run. Several nodes added before the next generation count as one change; deleting them again removes that branch. Notes, reroutes and hint nodes do not count.
- **Merge…** (on any version) folds a run of versions on one line into a single checkpoint, handy after a phase of adding nodes and testing. Pick the first version, press Merge…, then press Merge up to here on the last one. Every result is kept.
- **Changes outside the canvas**: if a saved workflow linked to a tree is edited on disk (by an agent or another editor), it appears as an **external** version within a few seconds. A copy named `Name (propuesta).json` (or `(proposal)`) next to the workflow appears as a **proposal**. They can be compared, searched and continued like any version. Moving nodes around does not count; your open canvas is never overwritten.
- **Numbering:** every version has a number like `2.07`: the branch, then the point on it. Changing values (prompts, settings, seeds) adds the next point on the same branch. **Adding, deleting or replacing nodes starts a new branch** (`3.01`), since that is a new version of the workflow, and so does continuing from a point that already has a child. Numbers never change. Double-click a version (or press **Name**) to add a name such as "Hero shot"; the number stays in front. Merging keeps the last number of the range and is named `Merged 1.01 to 1.03`. Trees from earlier versions are numbered the first time they open, and their old "Version 160" names are dropped.
- **The panel is a list of branches**, newest first. Each row shows the branch number, the nodes or values that started it (`+1 −1 ~3`) and how many points it has. Click a row to open its points; inside, **Started from 41.01** jumps to the version it came from. The newest branch and the one the canvas continues from start open, and a search shows matches from every branch.
- **Map** (the network button at the top of the panel) opens the whole tree in one modal: a column per branch, a row per version with the newest on top, forks drawn as curves, and day lines to see when things happened. Hover a point for its number, age and change counts; click it to find it in the panel. Filled dots have results, hollow ones have not been run, and the ring marks where the canvas is.
- **Restore here** replaces the canvas you have open with a version, nodes included, instead of opening a new tab. If the canvas has edits that were never run, they are kept first as a version named `Before restoring 12.03`, so nothing is lost. **Open in new tab** keeps your canvas and opens the version beside it.
- **Apply values** (the arrow button next to each version name, or the button in the expanded card) puts that version's widget values back on the canvas you have open, instead of opening a new tab. Nodes are matched by id and type; nodes the canvas does not have are skipped and counted. Positions and wiring are not touched, and Ctrl+Z undoes it. Use **Restore here** or **Open in new tab** when you want the whole version, nodes included.
  - It does not create a version. The canvas now continues from that version, so the next run joins it if nothing else changed, or branches from it if you edit something.
- Star the ones you want to find again, and use the search box to filter by name or prompt.
- The **⋯** menu links the workflow to another tree, starts a new tree, and exports or imports a tree as JSON (thumbnails included). It also imports trees exported by the original Branches extension.

To keep the panel on the right, use ComfyUI's own setting: Settings → Appearance → Sidebar location.

## How it is stored

Trees live in ComfyUI's user data (`user/default/nkd-branches/`): one JSON per tree, an index, and WebP thumbnails in `thumbs/`. A workflow knows its tree through a small marker saved inside the workflow (`extra.nkd_branches`), so renaming or moving the file keeps the link. Nothing is sent anywhere; there is no Python backend.

Exported JSON files contain your prompts, model names, file names and thumbnails.

## Limits

- Seeds are restored on `seed` / `noise_seed` widgets, also when they are fed by a primitive or sit inside a subgraph. Custom seed controls may need a manual check; the panel tells you when a seed could not be restored.
- Previews are made for image outputs only.
- Use one browser tab per tree while generating: the last write wins.

## Tests

```
node --test tests/core.test.mjs
```

## Credits

Rewrite of Branches v0.1.1 by the Branches contributors (MIT). Its license notice is kept in [LICENSE-Branches-MIT](LICENSE-Branches-MIT).

## License

GPL-3.0. See [LICENSE](LICENSE).
