# Changes from an agent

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

## Read the canvas first

This returns what is open right now, unsaved edits included, which the saved file and the last run may not have:

```
curl "http://127.0.0.1:8188/nkd-branches/canvas?workflow=My%20Workflow.json"
```

`nodes` has each node's `id`, `type`, `title`, `mode`, `pos`, `size`, `widgets`, `inputs` (with the node each one comes `from`) and `outputs`; `view` is the part of the canvas on screen (`[x, y, width, height]`). Without `workflow` it reads the active tab. `canvas` is a mark of that state: send it back in the request (`"canvas": "…"`) and the request is refused as `stale` if you changed the canvas in between. Moving, renaming, rewiring and editing count as changes; zooming, resizing and seeds do not. Every answer to a change brings the new mark, so an agent can chain requests.

## What a request can do

A change is a widget value (`node`, `widget`, `value`), a node mode (`node`, `mode`: `active`, `mute` or `bypass`) or a new title (`node`, `title`), which keeps the node's id, position and links. A node inside a subgraph is `"5:12"`.

A request can also add, connect and remove nodes. A new node can be named with `ref` so the next changes of the same request use it, and the answer returns its real id in `ids`:

```
{"add": "LoadImage", "ref": "ref1", "title": "Reference 1", "near": 12, "widgets": {"image": "a.jpg"}}
{"connect": {"from": "ref1", "output": "IMAGE", "to": 20, "input": "images.image_4"}}
{"disconnect": {"to": 20, "input": "images.image_4"}}
{"remove": 30}
```

Slots are found by name. A node that grows its inputs as you connect them (`images.image_4`, then `images.image_5`) can be connected in order in one request. A new node goes under the node given in `near`; without it, beside the nodes it is connected to, or else in the part of the canvas on screen. `pos` (`[x, y]`) sets the position instead. A new node never covers another: it moves to the closest free spot, and the answer gives its final `pos`. Nodes that were already there are never moved. One Ctrl+Z undoes the whole request.

- A request is applied **whole or not at all**. It is tried first on a copy of the canvas that is never shown; if any change cannot be made (a node that is not there, an input not found, types that do not match, an unknown value), nothing is changed, no version is made, and `skipped` lists each problem with the position of the change in the request (`index`).
- A file the agent has just copied into `input/` is accepted: if a combo value is not in the list the page already has, it refreshes the node definitions once (what the R key does) before refusing it as `not one of the options`.

## What you see

- If the tab has **unsaved edits**, nothing is applied until you choose. A panel lists every change by node, with the values, titles and connections before and after: apply here, apply in a copy of the canvas in a new tab, or decline.
- Every change is kept as a version named `Agent: <reason>`, with its diff and a small robot mark, so you can compare it and go back with **Restore here**. If the canvas had edits that were never run, they are kept first as `Before an agent change`.
- The change lands on the canvas and in the tab's history, so saving the workflow keeps it. Editing the file on disk instead is still detected, but the open canvas does not change by itself.

## Answers

The page answers with what was applied (`applied`, `version`). Other answers: `stale` (the canvas changed since it was read), `rejected` (it cannot be applied, or you declined it; `message` says which), `not_open` (the workflow is not open), `not_active` (it is open in a background tab), `pending` (waiting for you), `no_page` (ComfyUI is not open in a browser) and `error` (something failed; `message` says what). `GET /nkd-branches/agent/<id>` reads an answer later.

## Safety

Requests from other websites are refused. Any program on your computer can still send them, so use it only on a machine you trust, and keep one ComfyUI page open.

---

[← 😺NKD Branches](../README.md)
