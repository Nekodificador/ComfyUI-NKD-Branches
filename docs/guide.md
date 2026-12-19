# Guide

What each part of the panel does. The [front page](../README.md) covers the basics.

## When a point is saved

Choose it with the switch in the panel, or in Settings → NKD → Branches:

- **Automatic**: any change except the seed creates a new version. The same settings with a new seed add a result to the same version.
- **Checkpoints**: runs collect in an open checkpoint. Press **Save checkpoint** when you reach something worth keeping, and the next run opens a new one.

Adding, deleting or replacing a node saves a point right away, without waiting for a run. Several nodes added before the next generation count as one point, and deleting them again removes it. Notes, reroutes, hint nodes and moving things around do not count.

## Going back to a point

- **Restore here** replaces the canvas you have open with the point, nodes included. Edits you never ran are kept first, as a version named `Before restoring` and the point you went back to.
- **Open in new tab** keeps your canvas and opens the point beside it, linked to the same tree. You choose whether to keep its seed or take a new one, and can make that choice permanent in Settings.
- **Apply values** puts only its widget values on the open canvas. Nodes are matched by id and type, the ones your canvas does not have are skipped and counted, and Ctrl+Z undoes it. It does not create a point: the next run continues from that version.

## Branches

- The first branch is **main**, the line the workflow really followed. Its points are releases: `v1.12` is the 12th point of release 1. Points of other branches are numbered inside their branch, and a number never changes while the point stays where it is.
- Hover any point and press **Branch** to start one. It shows at once, before it has any point, and **Discard** drops it. Restoring another point drops it too if you never used it.
- Going back to an older point and changing something also opens a branch, named after where it started (`from-v1.12`). If an agent did it, it is named after the reason it gave.
- Double-click the name of a branch or a point to rename it.
- Branches from trees made by an earlier version are called `old-1`, `old-2`… by age and start archived.

### Merging into main

**Merge into main**, on the heading or the row of a branch, first shows what would change: the images side by side, and every node and value before and after.

- The branch's points become the next release. If main was in release 2, `test 1` to `test 3` become `v3.1` to `v3.3`.
- The two workflows are not mixed: main becomes what the branch has. What main had made since the branch started is kept as `main (replaced)`. The heading tells you whether that will happen (`3 ahead, 1 behind main`).
- **New workflow instead** starts a separate workflow from the branch and leaves main as it is.

### Folding several points into one

**Merge…**, in an open point, folds a run of versions on one line into a single checkpoint, handy after a phase of adding nodes and testing. Press it on the first version, then press **Merge up to here** on the last one. Every result is kept.

## Reading the panel

- It starts with the branch your canvas is on and goes down to main. Time goes up.
- Blue is main and what you merged, orange is the branch you are on, and a grey dotted line is a branch you left. The ring marks where the canvas is.
- A branch with one point shows that point. With more, it opens in place. One that left another branch says where it started (`from test 2`).
- The chips count nodes added and removed, values changed, and inputs connected or disconnected. Hover them to read it in words.
- Star the points you want to find again. The search box looks in names and prompts, in every branch.
- **Compare** shows two results side by side, with a table of changed inputs and a word diff of the prompts.

### Map

The network button at the top opens the whole tree: main first, then a column per branch, with the newest on top and a line per day. Filled dots have results, hollow ones have not been run. Hover a point for its details and click it to find it in the panel.

## Changes outside the canvas

If a saved workflow linked to a tree is edited on disk, by an agent or another editor, it appears as an **external** version within a few seconds. A copy named `Name (propuesta).json` or `Name (proposal).json` next to it appears as a **proposal**. You can compare, search and continue them like any version. Your open canvas is never overwritten.

## The ⋯ menu

- Link the workflow to another tree, or start a new one.
- Export or import a tree as JSON, thumbnails included. It also imports trees from the original Branches extension.
- **Split into separate workflows** shows when a tree holds several workflows, which happens when you use Save as. Each one becomes a tree with its own history and its own main. The oldest stays in the current tree, you name the others, and you can leave any of them where they are. A copy of the original is kept in `nkd-branches/backups/`, and workflow files saved earlier still open in their new tree.

To move the panel to the right, use ComfyUI's own setting: Settings → Appearance → Sidebar location.

## How it is stored

Trees live in ComfyUI's user data (`user/default/nkd-branches/`): one JSON per tree and an index. Each point keeps the whole workflow, but what does not change between points is written only once, so a long history stays small. Trees from earlier versions are converted the next time they are saved; after that, an older copy of the pack cannot open them. A workflow knows its tree through a small marker saved inside it (`extra.nkd_branches`), so renaming or moving the file keeps the link. Nothing is sent anywhere.

Images are not copied. The panel shows the files in ComfyUI's output folder, and previews while they are in the temp folder, which ComfyUI empties when it restarts. Use a Save Image node for the results you want to keep seeing. Thumbnails made by earlier versions stay in `thumbs/` and are still shown, and so are those of imported trees.

## Limits

- Seeds are restored on `seed` and `noise_seed` widgets, also when a primitive feeds them or they sit inside a subgraph. Custom seed controls may need a manual check; the panel tells you when a seed could not be restored.
- Only images are shown, not video or audio.
- Use one browser tab per tree while generating: the last write wins.

## Tests

```
node --test tests/core.test.mjs
```

---

[← 😺NKD Branches](../README.md)
