# 😺NKD Branches

Branchable generation history for ComfyUI, one tree per workflow.

![A history read from the bottom up. Main is the version you keep. An abandoned branch left main and is kept just in case. A merged branch worked and is now part of main. The open branch is where you are testing, and main stays safe.](assets/history.gif)

*Read it from the bottom up: main is the big pot, and every branch is a small pot on the side.*

Every run is recorded with its settings, seed, status and a small preview. Change something and run again, and the new result appears as a child version. Go back to any result, press **Open in new tab**, and it opens in a new tab ready to branch off, without touching your current canvas.

## How it works

Each point tells you what changed, who changed it and what came out.

![The parts of a point: the ring that marks where you are, its number, its name, the nodes added and removed, the values changed, the cables rewired, a robot if an agent did it, and the result. Below, how to read the line: out and back in is merged, only out is abandoned, out with a ring is where you are.](assets/point.svg)

Hover a point to see its image, its seed and every value before and after.

![The panel with five versions of a sunset, and the card of the hovered one with its image, seed and changes.](assets/preview.svg)

## Use

Open the **Branches** tab in the sidebar (tree icon) and run your workflow.

- **Versioning** (switch in the panel, or Settings → NKD → Branches):
  - **Automatic**: any change except the seed creates a new version. Same settings with a new seed add a result to the same version.
  - **Checkpoints**: runs collect in an open checkpoint. Press **Save checkpoint** when you reach something worth keeping; the next run opens a new one.
- **Open in new tab** opens the selected result in a new tab, linked to the same tree. You choose whether to keep its seed or take a new one, and can make that choice permanent in Settings.
- **Compare** two results: side-by-side images, a table of changed inputs and a word diff of the prompts.
- **Adding, deleting or replacing a node saves a point right away**, without waiting for a run. Several nodes added before the next generation count as one point; deleting them again removes it. Notes, reroutes and hint nodes do not count.
- **Merge…** (on any version) folds a run of versions on one line into a single checkpoint, handy after a phase of adding nodes and testing. Pick the first version, press Merge…, then press Merge up to here on the last one. Every result is kept.
- **Each point shows what kind of change it was**: a chip with the nodes added and removed, one with the number of values changed, and one with the inputs connected or disconnected. Hover it to read it in words.
- **Changes outside the canvas**: if a saved workflow linked to a tree is edited on disk (by an agent or another editor), it appears as an **external** version within a few seconds. A copy named `Name (propuesta).json` (or `(proposal)`) next to the workflow appears as a **proposal**. They can be compared, searched and continued like any version. Moving nodes around does not count; your open canvas is never overwritten.
- **Main and branches, like git.** Points are saved on their own (every run, every change of nodes, every edit made outside the canvas). The first branch is **main**, the line the workflow really followed to get where it is. Main's points are releases, named `v<major>.<minor>`: `v1.12` is the 12th point of the first release. Points of any other branch are named by the branch and their place on it (`variant 4`). Names never renumber while a point stays where it is. Work goes on on the branch you are on while you are at its latest point; going back to an older point and changing something, or hovering any point and pressing **Branch**, opens a branch. A branch you start shows at once, before it has any point; **Discard**, or restoring any point, drops it if you never used it. A branch that opens on its own is named after what started it: `from-main-12`, or the reason an agent gave (`add-two-reference-images`). An agent's change follows the same rule. Branches from trees made by an earlier version are called `old-1`, `old-2`… by age and start archived. Double-click a branch name to rename it, and a version name (or **Name**) to label a single point.
- **The panel** starts with the branch your canvas is on and continues with the ones it came from, down to main. Time goes up, so any other branch is one row above the point it left from, drawn as an exit from the line. With one point, that row is the point; with more, it opens in place. There are two lanes, and the line tells what happened: out and back in is a merge, only out is a branch you left. Main and what you merged are blue, the branch you are experimenting on is orange, and the ones you left are a grey dotted line. A branch that left another branch goes above it and says where it started (`from test 2`). Each point shows its number, its name (or what it changed, such as `steps 20 → 30`), what kind of change it was and its image; hover it for the rest. The ring marks where the canvas is. A search shows matches from every branch.
- **Merge into main** (on the heading of a branch, or on its row) first shows what would change: the images side by side, and every node and value before and after. The branch's points then become the next release (`test 1` to `test 3` become `v3.1` to `v3.3` if main was in release 2). The two workflows are not mixed: main becomes what the branch has, and what main had made since the branch started is kept as `main (replaced)`. `3 ahead, 1 behind main` on the heading tells you whether that will happen. **New workflow instead** starts a separate workflow from the branch and leaves main as it is.
- **Split into separate workflows** (⋯ menu, shown when a tree holds several workflows, which happens when you use Save as): each workflow becomes a tree of its own, with its own history and its own main, as if it had been promoted. The oldest stays in the current tree, you name the others, and you can leave any of them where they are. A copy of the original tree is kept in `nkd-branches/backups/`. Workflow files saved earlier still open in their new tree.
- **Map** (the network button at the top of the panel) opens the whole tree in one modal: main's line first, then a column per branch, a row per version with the newest on top, and day lines to see when things happened. Hover a point for its name, age and change counts; click it to find it in the panel. Filled dots have results, hollow ones have not been run, and the ring marks where the canvas is.
- **Restore here** replaces the canvas you have open with a version, nodes included, instead of opening a new tab. If the canvas has edits that were never run, they are kept first as a version named `Before restoring 12.03`, so nothing is lost. **Open in new tab** keeps your canvas and opens the version beside it.
- **Apply values** (the arrow button next to each version name, or the button in the expanded card) puts that version's widget values back on the canvas you have open, instead of opening a new tab. Nodes are matched by id and type; nodes the canvas does not have are skipped and counted. Positions and wiring are not touched, and Ctrl+Z undoes it. Use **Restore here** or **Open in new tab** when you want the whole version, nodes included.
  - It does not create a point. The canvas now continues from that version, so the next run joins it if nothing else changed, or adds a point after it if you edit something.
- Star the ones you want to find again, and use the search box to filter by name or prompt.
- The **⋯** menu links the workflow to another tree, starts a new tree, and exports or imports a tree as JSON (thumbnails included). It also imports trees exported by the original Branches extension.

To keep the panel on the right, use ComfyUI's own setting: Settings → Appearance → Sidebar location.

## Changes from an agent

![An agent is asked to turn a cat into a dog. It reads the canvas and sends its request, a panel lists every change with Decline, Apply in a new tab and Apply here, and the change becomes a point in the history.](assets/agent.svg)

The panel asks only when the canvas has unsaved edits. Otherwise the change is applied straight away, and one Ctrl+Z undoes it.

A local agent (Claude Code, a script) can change the workflow you have open without touching its file, and you see it on the canvas straight away:

```
curl -X POST http://127.0.0.1:8188/nkd-branches/agent -H "Content-Type: application/json" -d '{
  "workflow": "My Workflow.json",
  "reason": "Make the prompt more specific",
  "changes": [
    {"node": 14, "widget": "text", "value": "…"},
    {"node": 15, "mode": "bypass"}
  ]
}'
```

- A request is applied **whole or not at all**. It is tried first on a copy of the canvas that is never shown; if any change cannot be made (a node that is not there, an input not found, types that do not match, an unknown value), nothing is changed, no version is made, and `skipped` lists each problem with the position of the change in the request (`index`).
- **Read the canvas first.** It returns what is open right now, unsaved edits included, which the saved file and the last run may not have:

  ```
  curl "http://127.0.0.1:8188/nkd-branches/canvas?workflow=My%20Workflow.json"
  ```

  `nodes` has each node's `id`, `type`, `title`, `mode`, `pos`, `size`, `widgets`, `inputs` (with the node each one comes `from`) and `outputs`; `view` is the part of the canvas on screen (`[x, y, width, height]`). Without `workflow` it reads the active tab. `canvas` is a mark of that state: send it back in the request (`"canvas": "…"`) and the request is refused as `stale` if you changed the canvas in between. Moving, renaming, rewiring and editing count as changes; zooming, resizing and seeds do not. Every answer to a change brings the new mark, so an agent can chain requests.
- A request can also add, connect and remove nodes. A new node can be named with `ref` so the next changes of the same request use it, and the answer returns its real id in `ids`:

  ```
  {"add": "LoadImage", "ref": "ref1", "title": "Reference 1", "near": 12, "widgets": {"image": "a.jpg"}}
  {"connect": {"from": "ref1", "output": "IMAGE", "to": 20, "input": "images.image_4"}}
  {"disconnect": {"to": 20, "input": "images.image_4"}}
  {"remove": 30}
  ```

  Slots are found by name. A node that grows its inputs as you connect them (`images.image_4`, then `images.image_5`) can be connected in order in one request. A new node goes under the node given in `near`; without it, beside the nodes it is connected to, or else in the part of the canvas on screen. `pos` (`[x, y]`) sets the position instead. A new node never covers another: it moves to the closest free spot, and the answer gives its final `pos`. Nodes that were already there are never moved. One Ctrl+Z undoes the whole request.
- A change is a widget value (`node`, `widget`, `value`), a node mode (`node`, `mode`: `active`, `mute` or `bypass`) or a new title (`node`, `title`), which keeps the node's id, position and links. A node inside a subgraph is `"5:12"`.
- A file the agent has just copied into `input/` is accepted: if a combo value is not in the list the page already has, it refreshes the node definitions once (what the R key does) before refusing it as `not one of the options`.
- The page answers with what was applied (`applied`, `version`). Other answers: `stale` (the canvas changed since it was read), `rejected` (it cannot be applied, or you declined it; `message` says which), `not_open` (the workflow is not open), `not_active` (it is open in a background tab), `pending` (waiting for you) and `no_page` (ComfyUI is not open in a browser). `GET /nkd-branches/agent/<id>` reads an answer later.
- Every change is kept as a version named `Agent: <reason>`, with its diff and a small robot mark, so you can compare it and go back with **Restore here**. If the canvas had edits that were never run, they are kept first as `Before an agent change`.
- If the tab has **unsaved edits**, nothing is applied until you choose. A panel lists every change by node, with the values, titles and connections before and after: apply here, apply in a copy of the canvas in a new tab, or decline.
- The change lands on the canvas and in the tab's history, so saving the workflow keeps it. Editing the file on disk instead is still detected, but the open canvas does not change by itself.
- Requests from other websites are refused. Any program on your computer can still send them, so use it only on a machine you trust, and keep one ComfyUI page open.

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
