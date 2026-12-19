# 😺NKD Branches

Branchable generation history for ComfyUI, one tree per workflow.

![A history read from the bottom up. Main is the version you keep. An abandoned branch left main and is kept just in case. A merged branch worked and is now part of main. The open branch is where you are testing, and main stays safe.](assets/history.gif)

*Read it from the bottom up: main is the big pot, and every branch is a small pot on the side.*

Every run is saved with its settings, seed and image. Try something on a branch, then merge it if it works or leave it there if it doesn't. You can always go back.

## Use

Open the **Branches** tab in the sidebar and run your workflow. Points save themselves, after each run and each time you add or remove a node.

- **Branch**: hover a point and press it to try something from there. Main stays as it is.
- **Restore here** puts a point back on your canvas. What you had is kept.
- **Merge into main** when the experiment works. You see what will change first.
- **Compare** two results: images, values and prompts side by side.

The [guide](docs/guide.md) has the rest: checkpoints, the map, search, seeds, import and export.

## Reading the history

![The parts of a point: the ring that marks where you are, its number, its name, the nodes added and removed, the values changed, the cables rewired, a robot if an agent did it, and the result. Below, how to read the line: out and back in is merged, only out is abandoned, out with a ring is where you are.](assets/point.svg)

Hover a point to see its image, its seed and every value before and after.

![The panel with five versions of a sunset, and the card of the hovered one with its image, seed and changes.](assets/preview.svg)

## Changes from an agent

A local agent (Claude Code, a script) can change the workflow you have open. You see it on the canvas, it becomes a point in the history, and one Ctrl+Z undoes it.

![An agent is asked to turn a cat into a dog. It reads the canvas and sends its request, a panel lists every change with Decline, Apply in a new tab and Apply here, and the change becomes a point in the history.](assets/agent.svg)

It asks first only when the canvas has unsaved edits. [How to connect an agent](docs/agents.md).

## Good to know

- Everything stays on your computer, in ComfyUI's user folder.
- Exported trees contain your prompts, model names, file names and thumbnails.
- Images are not copied: a point shows its picture while the file is still in ComfyUI's output or temp folder.
- Generate from one browser tab per tree: the last one to save wins.

## Credits

Rewrite of Branches v0.1.1 by the Branches contributors (MIT). Its license notice is kept in [LICENSE-Branches-MIT](LICENSE-Branches-MIT).

## License

GPL-3.0. See [LICENSE](LICENSE).
