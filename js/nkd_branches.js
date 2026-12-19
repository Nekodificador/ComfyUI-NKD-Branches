// 😺NKD Branches: branchable generation history per workflow.
// Rewrite of Branches v0.1.1 (MIT, Branches contributors); see LICENSE-Branches-MIT.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { readGraph, canvasMark, canvasDiff, freeSpot, anchorOf, suggestBranchName, addAgent, splitTree, workflowGroups, addExternal, addSnapshot, isRecorded, chainBetween, changeKind, differences, findResult, findVersion, label, historyRows, describe, isLink, startBranch, renameBranch, promote, forkTree, lineage, ancestors, mergeVersions, migrateV1, newTree, noteStructure, origin, placeRun, promptOf, shapeOf, summarizeChanges, uid, validateTree, wordDiff, workflowKey, workflowOf } from "./lib/core.js";

const REV = "0.17.1";
const DIR = "nkd-branches";
const MARK = "nkd_branches";
const SET_MODE = "NKD.Branches.Mode";
const SET_SEED = "NKD.Branches.SeedOnContinue";

const trees = new Map();            // tree id → tree (loaded)
const pending = new Map();          // prompt_id → { tree, version, result }
const cursors = new WeakMap();      // ComfyWorkflow tab → result id the canvas continues from
const dirty = new Set();
const versioning = () => (setting(SET_MODE) === "Checkpoints" ? "checkpoints" : "automatic");
let current = null;                 // tree of the active workflow tab
let muteSync = false;                // true while a new workflow is loaded: the active tab is still the old one
let state = { loading: false, error: "" };  // loading or failing to open the linked tree
let root = null;                    // panel root element (kept across sidebar re-mounts)
let compareA = null;
let mergeFrom = null;               // version id chosen as the start of a merge
let filter = "";
let pop = null;
let mountedAt = 0;                     // hover card shown beside the sidebar
const expanded = new Set(), picked = new Map();
const folds = new Map();            // tree id → { open: folds opened in the panel, cur: version the canvas continues from, show: one to bring into view }

const setting = (id) => app.extensionManager.setting.get(id);
const activeWorkflow = () => app.extensionManager.workflow?.activeWorkflow;
// Tell ComfyUI the canvas changed, so the tab shows as modified and keeps the change (checkState is its old name).
const track = (tab) => { const ct = tab?.changeTracker; (ct?.captureCanvasState || ct?.checkState)?.call(ct); };
const toast = (severity, summary, detail) => app.extensionManager.toast?.add({ severity, summary, detail, life: severity === "error" ? 8000 : 4000 });
const fail = (e) => { console.error("[NKD Branches]", e); toast("error", "Branches", e.message || String(e)); };
const thumbURL = (path) => api.apiURL(`/userdata/${encodeURIComponent(path)}`);
const viewURL = (img) => api.apiURL(`/view?${new URLSearchParams({ filename: img.filename, subfolder: img.subfolder || "", type: img.type || "output" })}`);
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : new Date(t).toLocaleDateString(); };

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) n.append(k.nodeType ? k : String(k));
  return n;
}
// Lucide icons (the set the Comfy frontend uses), drawn in the colour of the text around them.
const ICONS = {
  "bot": "<g><path d=\"M12 8V4H8\"/><rect width=\"16\" height=\"12\" x=\"4\" y=\"8\" rx=\"2\"/><path d=\"M2 14h2\"/><path d=\"M20 14h2\"/><path d=\"M15 13v2\"/><path d=\"M9 13v2\"/></g>",
  "archive": "<g><rect width=\"20\" height=\"5\" x=\"2\" y=\"3\" rx=\"1\"/><path d=\"M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8\"/><path d=\"M10 12h4\"/></g>",
  "copy": "<g><rect width=\"14\" height=\"14\" x=\"8\" y=\"8\" rx=\"2\" ry=\"2\"/><path d=\"M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2\"/></g>",
  "network": "<g><rect width=\"6\" height=\"6\" x=\"16\" y=\"16\" rx=\"1\"/><rect width=\"6\" height=\"6\" x=\"2\" y=\"16\" rx=\"1\"/><rect width=\"6\" height=\"6\" x=\"9\" y=\"2\" rx=\"1\"/><path d=\"M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3m-7-4V8\"/></g>",
  "undo-2": "<g><path d=\"M9 14L4 9l5-5\"/><path d=\"M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11\"/></g>",
  "chevron-down": "<path d=\"m6 9l6 6l6-6\"/>",
  "chevron-right": "<path d=\"m9 18l6-6l-6-6\"/>",
  "search": "<g><path d=\"m21 21l-4.34-4.34\"/><circle cx=\"11\" cy=\"11\" r=\"8\"/></g>",
  "ellipsis": "<g><circle cx=\"12\" cy=\"12\" r=\"1\"/><circle cx=\"19\" cy=\"12\" r=\"1\"/><circle cx=\"5\" cy=\"12\" r=\"1\"/></g>",
  "star": "<path d=\"M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z\"/>",
  "x": "<path d=\"M18 6L6 18M6 6l12 12\"/>",
  "external-link": "<path d=\"M15 3h6v6m-11 5L21 3m-3 10v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6\"/>",
  "images": "<g><path d=\"m22 11l-1.296-1.296a2.4 2.4 0 0 0-3.408 0L11 16\"/><path d=\"M4 8a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2\"/><circle cx=\"13\" cy=\"7\" r=\"1\"/><rect width=\"14\" height=\"14\" x=\"8\" y=\"2\" rx=\"2\"/></g>",
  "pencil": "<path d=\"M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4\"/>",
  "link": "<g><path d=\"M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71\"/><path d=\"M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71\"/></g>",
  "minus": "<path d=\"M5 12h14\"/>",
  "workflow": "<g><rect width=\"8\" height=\"8\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M7 11v4a2 2 0 0 0 2 2h4\"/><rect width=\"8\" height=\"8\" x=\"13\" y=\"13\" rx=\"2\"/></g>",
  "sliders-horizontal": "<path d=\"M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4\"/>",
  "plus": "<path d=\"M5 12h14m-7-7v14\"/>",
  "download": "<g><path d=\"M12 15V3m9 12v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/><path d=\"m7 10l5 5l5-5\"/></g>",
  "upload": "<path d=\"M12 3v12m5-7l-5-5l-5 5m14 7v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"/>",
  "history": "<g><path d=\"M3 12a9 9 0 1 0 9-9a9.75 9.75 0 0 0-6.74 2.74L3 8\"/><path d=\"M3 3v5h5m4-1v5l4 2\"/></g>",
  "arrow-down": "<path d=\"M12 5v14m7-7l-7 7l-7-7\"/>",
  "loader-circle": "<path d=\"M21 12a9 9 0 1 1-6.219-8.56\"/>",
  "triangle-alert": "<path d=\"m21.73 18l-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4m0 4h.01\"/>",
  "bookmark": "<path d=\"m19 21l-7-4l-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z\"/>",
  "git-branch": "<g><path d=\"M6 3v12\"/><circle cx=\"18\" cy=\"6\" r=\"3\"/><circle cx=\"6\" cy=\"18\" r=\"3\"/><path d=\"M18 9a9 9 0 0 1-9 9\"/></g>",
  "git-merge": "<g><circle cx=\"18\" cy=\"18\" r=\"3\"/><circle cx=\"6\" cy=\"6\" r=\"3\"/><path d=\"M6 21V9a9 9 0 0 0 9 9\"/></g>"
};
const NS = "http://www.w3.org/2000/svg";
function pi(name, fill = false) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("class", `nkd-br-svg${fill ? " fill" : ""}`); svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[name];
  return svg;
}

/* ---------------- storage (ComfyUI user data, no backend) ---------------- */

const store = (path, body) => api.storeUserData(path, body, { overwrite: true, stringify: false, throwOnError: true });

// A saved file, or null if there is none. Any other answer is an error: taking it for "nothing saved" would write over what is there.
async function readSavedFile(path) {
  const res = await api.getUserData(path);
  if (res.ok) return await res.json();
  if (res.status === 404) return null;
  throw Error(`ComfyUI could not read ${path} (${res.status}).`);
}

async function loadTree(id) {
  if (trees.has(id)) return trees.get(id);
  if (!/^[\da-f-]{36}$/i.test(id)) return null;
  const saved = await readSavedFile(`${DIR}/${id}.json`);
  if (!saved) return null;
  const tree = validateTree(saved);
  trees.set(id, tree);
  void reconcile(tree).catch(fail);
  return tree;
}

let saveTimer = null;
function save(tree) {
  dirty.add(tree);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 600);
}
let flushing = Promise.resolve();
function flush() {
  const batch = [...dirty];
  dirty.clear();
  flushing = flushing.then(async () => {
    for (const t of batch) await store(`${DIR}/${t.id}.json`, JSON.stringify(t));
    const index = await readIndex();
    for (const t of batch) index[t.id] = { name: t.name, updated: t.updated || t.created, versions: t.versions.length, results: t.versions.reduce((n, v) => n + v.results.length, 0), paths: t.links?.paths || [], ids: t.links?.ids || [] };
    await store(`${DIR}/index.json`, JSON.stringify(index));
  }).catch((e) => {
    for (const t of batch) dirty.add(t);          // goes with the next save
    fail(Error(`Could not save the tree: ${e.message} Use Export to keep a copy.`));
  });
  return flushing;
}
const readIndex = async () => (await readSavedFile(`${DIR}/index.json`)) ?? {};

async function writeThumb(path, blob) { await store(path, blob); }

async function makeThumb(img) {
  const res = await api.fetchApi(`/view?${new URLSearchParams({ filename: img.filename, subfolder: img.subfolder || "", type: img.type || "output" })}`);
  if (!res.ok) throw Error("preview unavailable");
  const bmp = await createImageBitmap(await res.blob());
  const s = Math.min(1, 320 / Math.max(bmp.width, bmp.height));
  const c = el("canvas"); c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return await new Promise((ok) => c.toBlob(ok, "image/webp", 0.8));
}

/* ---------------- workflow ↔ tree link ---------------- */

const markerOf = (graph) => graph?.extra?.[MARK];

function link(tree) {
  const graph = app.rootGraph;
  graph.extra ||= {};
  graph.extra[MARK] = { tree: tree.id };
  track(activeWorkflow());
}

const ZERO = "00000000-0000-0000-0000-000000000000";

// Remember which saved file and which graph id use a tree, so a workflow whose marker was never
// saved (or that was renamed) still finds its history in the next session.
function remember(tree, tab, graphId) {
  const links = (tree.links ||= { paths: [], ids: [] });
  let changed = false;
  const path = tab && !tab.isTemporary ? tab.path : null;
  if (path && !links.paths.includes(path)) { links.paths.push(path); changed = true; }
  if (graphId && graphId !== ZERO && !links.ids.includes(graphId)) { links.ids.push(graphId); changed = true; }
  if (changed) save(tree);
}

async function findLinked(tab, graphId) {
  const index = await readIndex();
  const entries = Object.entries(index).sort((a, b) => b[1].updated - a[1].updated);
  const path = tab && !tab.isTemporary ? tab.path : null;
  const hit = (path && entries.find(([, e]) => e.paths?.includes(path))) || (graphId && graphId !== ZERO && entries.find(([, e]) => e.ids?.includes(graphId)));
  return hit ? await loadTree(hit[0]) : null;
}

// Which workflow the canvas shows: the tab, the graph and the tree its marker names. When it changes (a tab
// switch, a load), the panel follows. Loading does not tell us when the tab has settled, so we look.
let seen = "";
const signature = (tab = activeWorkflow(), graph = app.rootGraph) => `${tab?.path ?? ""}|${graph?.id ?? ""}|${markerOf(graph)?.tree ?? ""}`;
let syncs = 0;                       // a tree that loads slowly must not replace the one of the tab you moved on to

async function syncActive() {
  const graph = app.rootGraph, tab = activeWorkflow(), mark = markerOf(graph), run = ++syncs;
  state = { loading: !!mark?.tree && !trees.has(mark.tree), error: "" };
  if (state.loading) render();
  const stop = (e) => {                // shown in the panel, and tried again in a while
    if (run !== syncs) return;
    state = { loading: false, error: e.message || String(e) }; current = null;
    const tried = seen = signature(tab, graph);
    setTimeout(() => { if (seen === tried && state.error) seen = ""; }, 5000);
    render(); throw e;
  };
  let tree = null;
  try { tree = mark?.tree ? await loadTree(mark.tree) : null; } catch (e) { return stop(e); }
  if (run !== syncs) return;
  state.loading = false;
  // The id of the workflow file may differ from the graph's own id until the tab is settled: try both.
  const gid = [graph?.id, tab?.activeState?.id, tab?.initialState?.id].find((id) => id && tree?.moved?.[id]), moved = gid && tree.moved[gid];
  if (moved) {
    tree = await loadTree(moved).catch(() => tree);
    if (graph) (graph.extra ||= {})[MARK] = { tree: tree.id };
  }
  if (!tree) {
    try { tree = await findLinked(tab, graph?.id); } catch (e) { return stop(e); }
    // Marker in memory only: opening a workflow must not mark it as modified.
    if (tree && graph) (graph.extra ||= {})[MARK] = { tree: tree.id };
  }
  if (run !== syncs) return;
  if (tree) remember(tree, tab, graph?.id);
  current = tree;
  seen = signature(tab, graph);
  render();
}

/* ---------------- capture ---------------- */

async function record(data, promptId, workflowTab) {
  const mark = data.workflow?.extra?.[MARK];
  let tree = (mark?.tree && await loadTree(mark.tree)) || await findLinked(workflowTab, data.workflow.id);
  if (!tree) {
    const name = (workflowTab?.filename || "Untitled").replace(/\.json$/i, "");
    tree = newTree(name);
    trees.set(tree.id, tree);
    if (activeWorkflow() === workflowTab) { link(tree); current = tree; }
  }
  remember(tree, workflowTab, data.workflow.id);
  const workflow = { ...data.workflow, extra: { ...data.workflow.extra, [MARK]: { tree: tree.id } } };
  const from = cursors.get(workflowTab) ?? tree.cursor ?? null;
  const { version, result } = placeRun(tree, { from: origin(tree, from) ? from : null, mode: versioning(), prompt: data.output, workflow, promptId });
  tree.cursor = result.id;
  if (workflowTab) cursors.set(workflowTab, result.id);
  picked.set(version.id, result.id);
  pending.set(promptId, { tree, version, result });
  save(tree);
  if (tree === current) render();
}

const isPicture = (img) => /\.(png|jpe?g|webp|gif)$/i.test(img.filename);

// The result's picture: the last saved output, not an intermediate preview (masks, crops...).
function bestImage(r) {
  const imgs = r?.images || [], out = imgs.filter((i) => i.type === "output");
  return out.findLast((i) => i.thumb) || out.at(-1) || imgs.findLast((i) => i.thumb) || imgs.at(-1);
}

async function thumbnail(result, img) {
  try {
    const path = `${DIR}/thumbs/${result.id}-${result.images.indexOf(img)}.webp`;
    await writeThumb(path, await makeThumb(img));
    img.thumb = path;
  } catch { /* keep the reference to the original file */ }
}

// Saved outputs get a thumbnail as they arrive; previews (temp) only if the run saved nothing, see finish().
async function addImages(entry, outputs) {
  const { tree, result } = entry;
  for (const out of Object.values(outputs || {})) {
    for (const img of out?.images || []) {
      if (!img.filename || result.images.length >= 32) continue;
      if (result.images.some((i) => i.filename === img.filename && i.subfolder === (img.subfolder || "") && i.type === (img.type || "output"))) continue;
      const entryImg = { filename: img.filename, subfolder: img.subfolder || "", type: img.type || "output" };
      result.images.push(entryImg);
      if (entryImg.type === "output" && isPicture(entryImg) && result.images.filter((i) => i.thumb).length < 8) await thumbnail(result, entryImg);
    }
  }
  save(tree);
  if (tree === current) render();
}

async function finish(entry) {
  const { tree, result } = entry;
  if (!result.images.some((i) => i.thumb)) {
    const last = result.images.findLast(isPicture);
    if (last) await thumbnail(result, last);
  }
  save(tree);
  if (tree === current) render();
}

async function reconcile(tree) {
  const open = tree.versions.flatMap((v) => v.results.filter((r) => r.status === "queued" || r.status === "running").map((r) => ({ v, r })));
  if (!open.length) return;
  const q = await (await api.fetchApi("/queue")).json();
  const live = new Set([...(q.queue_running || []), ...(q.queue_pending || [])].map((i) => i[1]));
  for (const { v, r } of open) {
    const h = (await (await api.fetchApi(`/history/${encodeURIComponent(r.promptId)}`)).json())[r.promptId];
    if (h) { r.status = h.status?.status_str === "error" ? "error" : "complete"; await addImages({ tree, version: v, result: r }, h.outputs); await finish({ tree, version: v, result: r }); }
    else if (live.has(r.promptId)) pending.set(r.promptId, { tree, version: v, result: r });
    else r.status = "unknown";
  }
  save(tree);
  if (tree === current) render();
}

function onEvent(name, e) {
  const d = e.detail || {};
  const entry = pending.get(d.prompt_id);
  if (!entry) return;
  const { tree, result } = entry;
  if (name === "execution_start") result.status = "running";
  else if (name === "executed") return void addImages(entry, { o: d.output }).catch(fail);
  else {
    result.status = name === "execution_error" ? "error" : name === "execution_interrupted" ? "interrupted" : "complete";
    pending.delete(d.prompt_id);
    // "executed" thumbnails may still be in flight: give them a moment before falling back to a preview.
    setTimeout(() => finish(entry).catch(fail), 1500);
  }
  if (tree === current) render();
}

/* ---------------- seeds ---------------- */

// Execution ids look like "12" or "5:12" (node 12 inside the subgraph of node 5).
function nodeByExecId(execId, from = app.rootGraph) {
  let graph = from, node = null;
  for (const part of String(execId).split(":")) {
    node = graph?.getNodeById(Number(part)) ?? graph?.getNodeById(part);
    graph = node?.subgraph;
  }
  return node;
}

function seedWidget(node, key) {
  const own = node?.widgets?.find((w) => w.name === key);
  const input = node?.inputs?.find((i) => i.name === key);
  if (input?.link == null) return own ? { node, widget: own } : null;
  // Seed fed by a primitive: write the value at its source.
  const graph = node.graph;
  const l = graph.getLink?.(input.link) ?? graph.links?.[input.link] ?? graph.links?.get?.(input.link);
  const src = l && graph.getNodeById(l.origin_id);
  const widget = src?.widgets?.find((w) => w.name === key) || src?.widgets?.[0];
  return widget ? { node: src, widget } : null;
}

function restoreSeeds(list, fixed) {
  let missing = 0;
  for (const s of list) {
    const hit = seedWidget(nodeByExecId(s.id), s.key);
    if (!hit) { missing++; continue; }
    const max = Math.min(Number.MAX_SAFE_INTEGER, hit.widget.options?.max ?? Number.MAX_SAFE_INTEGER);
    const r = crypto.getRandomValues(new Uint32Array(2));
    hit.widget.value = fixed ? s.value : (r[0] * 2097152 + (r[1] >>> 11)) % (max + 1);
    const control = hit.node.widgets?.find((w) => w.name === "control_after_generate" || w.name === `${s.key}_control_after_generate`);
    if (control) control.value = fixed ? "fixed" : "randomize";
  }
  app.rootGraph.setDirtyCanvas?.(true, true);
  return missing;
}

/* ---------------- actions ---------------- */

async function continueFrom(tree, version, result) {
  let choice = { "Keep seed": "fixed", "New seed": "random" }[setting(SET_SEED)];
  if (!choice && result?.seeds.length) choice = await askSeed(result);
  if (result?.seeds.length && !choice) return;
  const data = structuredClone(workflowOf(version, result));
  data.extra = { ...data.extra, [MARK]: { tree: tree.id } };
  const wf = app.extensionManager.workflow;
  if (wf?.createTemporary) {
    const temp = wf.createTemporary(`v${label(version).replace(/[\\/:*?"<>|]/g, "_")}.json`, data);
    await app.loadGraphData(data, true, true, temp);
  } else {
    // ponytail: frontends without temporary tabs replace the canvas; the old one is kept as the draft.
    tree.draft = app.rootGraph.serialize();
    await app.loadGraphData(data);
  }
  const cursor = result?.id ?? version.id;
  if (activeWorkflow()) cursors.set(activeWorkflow(), cursor);
  tree.cursor = cursor;
  const missing = result ? restoreSeeds(result.seeds, choice !== "random") : 0;
  track(activeWorkflow());
  current = tree;
  save(tree); render();
  if (missing) toast("warn", "Check the seed", `${missing} seed value(s) could not be restored (custom seed control or nested subgraph).`);
}

// Put a version's widget values back on the open canvas (nodes are matched by id and type), instead of
// opening a new tab. The canvas then continues from that version, so the next run branches from it.
function applyValues(tree, version, result) {
  const info = workflowOf(version, result).nodes;
  let changed = 0, missing = 0;
  for (const n of info) {
    const node = app.rootGraph.getNodeById(n.id);
    if (!node || node.type !== n.type) { missing++; continue; }
    const set = (w, value) => {
      if (!w || value === undefined || JSON.stringify(w.value) === JSON.stringify(value)) return;
      w.value = value; w.callback?.(value); changed++;
    };
    // The named map is the safe one; old files only have positions, which skip widgets that are not saved.
    if (n.widgets_values_named) for (const [name, value] of Object.entries(n.widgets_values_named)) set(node.widgets?.find((w) => w.name === name), value);
    else if (Array.isArray(n.widgets_values)) (node.widgets || []).filter((w) => w.serialize !== false && w.options?.serialize !== false).forEach((w, i) => set(w, n.widgets_values[i]));
  }
  const cursor = result?.id ?? version.id;
  if (activeWorkflow()) cursors.set(activeWorkflow(), cursor);
  tree.cursor = cursor;
  if (result && { "New seed": 1 }[setting(SET_SEED)]) restoreSeeds(result.seeds, false);
  app.rootGraph.setDirtyCanvas?.(true, true);
  track(activeWorkflow());
  save(tree); render();
  toast(changed ? "success" : "info", `Values of ${label(version)} applied`,
    `${changed ? `${changed} value${changed === 1 ? "" : "s"} changed` : "The canvas already had these values"}${missing ? `, ${missing} node${missing === 1 ? " is" : "s are"} not on this canvas` : ""}. Ctrl+Z undoes it.`);
}

// Replace the open canvas with a version, nodes included. Edits that were never run are kept as a version first,
// (loading a graph clears the canvas undo history, so that copy is the way back).
async function restoreHere(tree, version, result, quiet = false) {
  const tab = activeWorkflow();
  if (!tab) return;
  let kept = "";
  let now;
  try { now = await app.graphToPrompt(); } catch { now = { workflow: app.rootGraph.serialize(), output: {} }; }
  if (now.workflow.nodes?.length && !isRecorded(tree, now.workflow)) {
    const workflow = { ...now.workflow, extra: { ...now.workflow.extra, [MARK]: { tree: tree.id } } };
    kept = addSnapshot(tree, { from: cursors.get(tab) ?? tree.cursor ?? null, prompt: now.output, workflow, name: `Before restoring ${version.no}` }).no;
  }
  const data = structuredClone(workflowOf(version, result));
  data.extra = { ...data.extra, [MARK]: { tree: tree.id } };
  await app.loadGraphData(data, true, false, tab);
  const cursor = result?.id ?? version.id;
  cursors.set(tab, cursor);
  tree.cursor = cursor; tree.pending = null; tree.nextBranch = null;   // a branch just started and not used is left behind
  if (result && { "New seed": 1 }[setting(SET_SEED)]) restoreSeeds(result.seeds, false);
  track(tab);
  save(tree); render();
  if (!quiet) toast("success", `Restored ${label(version)}`, kept ? `Your edits that were never run are kept as ${kept}.` : "The canvas you had is already saved in the tree.");
}

function saveCheckpoint(tree, version) {
  tree.open = null;
  save(tree); render();
  setTimeout(() => root?.querySelector(`[data-id="${version.id}"] .nkd-br-name`)?.dispatchEvent(new Event("dblclick")), 80);
}

function rename(tree, version, nameEl) {
  if (nameEl.querySelector("input")) return;
  const input = el("input", { class: "nkd-br-rename", value: version.name, placeholder: "Name (optional)", "aria-label": `Name of ${version.no}` });
  nameEl.replaceChildren(input); input.focus(); input.select();
  let done = false;
  const finish = (ok) => {
    if (done) return; done = true; input.blur();
    if (ok) { version.name = input.value.trim(); save(tree); }
    render();
  };
  input.addEventListener("click", (e) => e.stopPropagation());
  input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
  input.addEventListener("blur", () => finish(true));
}

async function exportTree(tree) {
  const thumbs = {};
  for (const v of tree.versions) for (const r of v.results) for (const img of r.images) {
    if (!img.thumb) continue;
    const res = await api.getUserData(img.thumb);
    if (!res.ok) continue;
    const blob = await res.blob();
    thumbs[img.thumb] = await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(blob); });
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify({ ...tree, thumbs })], { type: "application/json" }));
  el("a", { href: url, download: `${tree.name.replace(/[^\p{L}\p{N} _-]/gu, "_")}.nkd-branches.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function importTree(file) {
  const data = JSON.parse(await file.text());
  let tree, thumbs = [];
  if (data.schema === 1) ({ tree, thumbs } = migrateV1(data));
  else {
    const { thumbs: map = {}, ...rest } = data;
    tree = validateTree(rest);
    tree.id = uid(); // never overwrite a tree that already exists here
    for (const v of tree.versions) for (const r of v.results) r.images.forEach((img, index) => {
      if (img.thumb && map[img.thumb]) thumbs.push({ resultId: r.id, index, dataURL: map[img.thumb] });
      delete img.thumb;
    });
  }
  for (const t of thumbs) {
    const path = `${DIR}/thumbs/${t.resultId}-${t.index}.webp`;
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(t.dataURL)) continue;
    await writeThumb(path, await (await fetch(t.dataURL)).blob());
    findResult(tree, t.resultId).result.images[t.index].thumb = path;
  }
  trees.set(tree.id, tree);
  link(tree); current = tree; tree.cursor = null;
  save(tree); render();
  toast("success", "Tree imported", `“${tree.name}” is now linked to this workflow.`);
}

async function linkOther() {
  const index = await readIndex();
  const ids = Object.keys(index).sort((a, b) => index[b].updated - index[a].updated);
  const d = dialog("Link this workflow to a tree");
  d.body.append(ids.length
    ? el("div", { class: "nkd-br-pick" }, ids.map((id) => el("button", { type: "button", class: "nkd-br-btn", onclick: async () => {
        const t = await loadTree(id); if (!t) return fail(Error("That tree could not be opened."));
        link(t); current = t; render(); d.close();
      } }, el("span", {}, index[id].name), el("small", {}, `${index[id].versions} versions, ${index[id].results} results`))))
    : el("p", {}, "No saved trees yet."));
}

function startNewTree() {
  const name = (activeWorkflow()?.filename || "Untitled").replace(/\.json$/i, "");
  const t = newTree(name);
  trees.set(t.id, t); link(t); current = t;
  save(t); render();
  toast("info", "New tree", "The next run starts a new tree for this workflow. The previous one is still under Link to another tree.");
}

/* ---------------- dialogs ---------------- */

function dialog(title, wide = false) {
  const d = el("dialog", { class: `nkd-br-dialog${wide ? " wide" : ""}`, "aria-label": title });
  const body = el("div", { class: "nkd-br-dbody" }), foot = el("div", { class: "nkd-br-dfoot" });
  d.append(el("div", { class: "nkd-br-dhead" }, el("span", {}, title), el("button", { type: "button", class: "nkd-br-icon", "aria-label": "Close", onclick: () => d.close() }, pi("x"))), body, foot);
  d.addEventListener("close", () => d.remove());
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  document.body.append(d); d.showModal();
  return { close: () => d.close(), body, foot, el: d };
}

function askSeed(result) {
  return new Promise((resolve) => {
    const d = dialog("Continue with the same seed?");
    const remember = el("input", { type: "checkbox", id: "nkd-br-remember" });
    let value = null;
    d.el.addEventListener("close", () => resolve(value));
    d.body.append(
      el("p", {}, "Keeping the seed lets you compare prompt and LoRA changes on the same image. A new seed explores further."),
      el("pre", { class: "nkd-br-code" }, result.seeds.map((s) => `#${s.id} ${s.key}: ${s.value}`).join("\n")),
      el("label", { class: "nkd-br-check", for: "nkd-br-remember" }, remember, "Remember my choice (Settings → NKD → Branches)"));
    const pick = (v) => () => {
      value = v;
      if (remember.checked) void app.extensionManager.setting.set(SET_SEED, v === "fixed" ? "Keep seed" : "New seed");
      d.close();
    };
    d.foot.append(
      el("button", { type: "button", class: "nkd-br-btn", onclick: () => d.close() }, "Cancel"),
      el("button", { type: "button", class: "nkd-br-btn", onclick: pick("random") }, "New seed"),
      el("button", { type: "button", class: "nkd-br-btn primary", onclick: pick("fixed") }, "Keep seed"));
    d.foot.lastChild.focus();
  });
}

function compare(a, b) {
  const pa = promptOf(a.version, a.result), pb = promptOf(b.version, b.result);
  const d = dialog("Compare results", true);
  const img = (x) => {
    const i = bestImage(x.result);
    if (!i) return el("div", { class: "nkd-br-noimg" }, "No image");
    const im = el("img", { src: viewURL(i), alt: label(x.version) });
    im.onerror = () => { im.onerror = null; if (i.thumb) im.src = thumbURL(i.thumb); };
    return im;
  };
  d.body.append(el("div", { class: "nkd-br-pair" }, [a, b].map((x, n) => el("figure", {}, img(x),
    el("figcaption", {}, `${"AB"[n]}, ${label(x.version)}, ${x.result?.seeds.map((s) => s.value).join(", ") || "no seed"}`)))));
  const rows = differences(pa, pb).filter((c) => c.from !== undefined || c.what);
  const sa = (a.result?.seeds || []).map((s) => s.value).join(", "), sb = (b.result?.seeds || []).map((s) => s.value).join(", ");
  if (sa !== sb && (a.result || b.result)) rows.unshift({ title: "Seed", key: "", from: sa || "none", to: sb || "none" });
  d.body.append(el("h4", {}, "Parameters"), rows.length
    ? el("div", { class: "nkd-br-scroll" }, el("table", { class: "nkd-br-table" }, el("tr", {}, el("th", {}, "Input"), el("th", {}, "A"), el("th", {}, "B")),
        rows.map((c) => el("tr", {}, el("th", {}, `${c.title}${c.key ? ": " + c.key : ""}`), el("td", {}, c.what || c.from), el("td", {}, c.what ? "" : c.to)))))
    : el("p", {}, "Same parameters."));
  for (const id of new Set([...Object.keys(pa), ...Object.keys(pb)])) {
    for (const key of new Set([...Object.keys(pa[id]?.inputs || {}), ...Object.keys(pb[id]?.inputs || {})])) {
      const x = pa[id]?.inputs?.[key], y = pb[id]?.inputs?.[key];
      if (typeof x !== "string" || typeof y !== "string" || x === y) continue;
      const diff = wordDiff(x, y);
      d.body.append(el("h4", {}, `${pb[id]?._meta?.title || pb[id]?.class_type || id}: ${key}`), el("div", { class: "nkd-br-text" },
        el("pre", {}, diff.filter((s) => s.t !== "+").map((s) => s.t === "-" ? el("del", {}, s.s) : s.s)),
        el("pre", {}, diff.filter((s) => s.t !== "-").map((s) => s.t === "+" ? el("ins", {}, s.s) : s.s))));
    }
  }
}

/* ---------------- panel ---------------- */

const STATUS = { queued: "queued", running: "generating", complete: "done", error: "failed", interrupted: "interrupted", unknown: "no server record" };

const GLYPH = { add: "+", del: "\u2212", chg: "~" };

// What kind of change a version made, readable without opening it: one chip for nodes added and removed, one for
// values changed, one for inputs connected or disconnected.
function deltas(v, words = false) {
  if (!v.parent || !v.changes.length) return null;
  const s = summarizeChanges(v.changes), nodes = [s.add && `${GLYPH.add}${s.add}`, s.del && `${GLYPH.del}${s.del}`].filter(Boolean);
  const chip = (icon, text, title) => el("span", { class: "nkd-br-chip", role: "img", title, "aria-label": title }, pi(icon), words ? title : text);
  const chips = [
    nodes.length ? chip("workflow", nodes.join(" "), `Nodes: ${[s.add && `${s.add} added`, s.del && `${s.del} removed`].filter(Boolean).join(", ")}`) : null,
    s.values ? chip("sliders-horizontal", s.values, `Values: ${s.values} changed`) : null,
    s.links ? chip("link", s.links, `Connections: ${s.links} added or removed`) : null,
  ].filter(Boolean);
  return chips.length ? el("span", { class: "nkd-br-deltas" }, chips) : null;
}

// A link in a list of changes, by the name of the node it comes from.
function linkName(v, s) {
  if (!isLink(s)) return "not connected";
  const id = JSON.parse(s)[0], old = v.parent && findVersion(current, v.parent);
  return v.prompt?.[id]?._meta?.title || old?.prompt?.[id]?._meta?.title || `node ${id}`;
}

function changeList(v) {
  if (!v.parent) return el("ul", { class: "nkd-br-chg" }, el("li", {}, el("span", { class: "k" }, "Root"), el("span", {}, "first generation of this tree")));
  if (!v.changes.length) return null;
  return el("ul", { class: "nkd-br-chg" }, v.changes.slice(0, 6).map((c) => el("li", { class: changeKind(c) },
    el("span", { class: "g", "aria-hidden": "true" }, GLYPH[changeKind(c)]),
    el("span", { class: "k" }, `${c.title}${c.key ? ": " + c.key : ""}`),
    el("span", { class: "v" }, c.what ? c.what : c.del ? [c.del.map((x) => [el("del", {}, x), " "]), c.ins.map((x) => [el("ins", {}, "+ " + x), " "])] : isLink(c.from) || isLink(c.to) ? `${linkName(v, c.from)} → ${linkName(v, c.to)}` : [el("del", {}, c.from), " → ", el("ins", {}, c.to)]))),
    v.changes.length > 6 ? el("li", { class: "more" }, `+${v.changes.length - 6} more`) : null);
}

function mergeButton(tree, v) {
  const btn = (label, icon, onclick, disabled, title) => el("button", { type: "button", class: "nkd-br-btn", disabled, title, onclick: (e) => { e.stopPropagation(); onclick(); } }, pi(icon), label);
  if (!mergeFrom || !findVersion(tree, mergeFrom)) return btn("Merge…", "git-merge", () => { mergeFrom = v.id; toast("info", "Merge started", "Pick the last version of the transition on the same line and press Merge here."); render(); }, false, "Fold a run of versions into one checkpoint");
  if (mergeFrom === v.id) return btn("Cancel merge", "x", () => { mergeFrom = null; render(); });
  const chain = chainBetween(tree, mergeFrom, v.id);
  return btn("Merge up to here", "git-merge", () => confirmMerge(tree, chain), !chain, chain ? "Fold these versions into one checkpoint" : "Both versions must be on one line of the tree");
}

function confirmMerge(tree, [from, to]) {
  const names = [];
  for (let v = findVersion(tree, to); v; v = v.id === from ? null : findVersion(tree, v.parent)) names.unshift(label(v));
  const d = dialog("Merge into one checkpoint?");
  d.body.append(el("p", {}, `${names.join(", ")} become one checkpoint with the latest settings. Every result is kept, and branches that left the line now leave from the checkpoint.`));
  d.foot.append(el("button", { type: "button", class: "nkd-br-btn", onclick: () => d.close() }, "Cancel"),
    el("button", { type: "button", class: "nkd-br-btn primary", onclick: () => {
      d.close();
      try {
        const merged = mergeVersions(tree, from, to);
        mergeFrom = null; expanded.add(merged.id); save(tree); render();
        setTimeout(() => root?.querySelector(`[data-id="${merged.id}"] .nkd-br-name`)?.dispatchEvent(new Event("dblclick")), 80);
      } catch (e) { fail(e); }
    } }, "Merge"));
}

function askName(title, text, initial, action) {
  return new Promise((resolve) => {
    const d = dialog(title);
    const input = el("input", { class: "nkd-br-field", value: initial, "aria-label": text });
    let value = null;
    const ok = () => { value = input.value.trim() || initial; d.close(); };
    d.el.addEventListener("close", () => resolve(value));
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") ok(); });
    d.body.append(el("label", { class: "nkd-br-fieldrow" }, el("span", {}, text), input));
    d.foot.append(el("button", { type: "button", class: "nkd-br-btn", onclick: () => d.close() }, "Cancel"), el("button", { type: "button", class: "nkd-br-btn primary", onclick: ok }, action));
    input.focus(); input.select();
  });
}

// Start branch: put the canvas on this version, and send the next point into a branch with a name.
async function startBranchHere(tree, v, r) {
  const name = await askName("Start a branch", "Branch name", suggestBranchName(tree, v), "Start");
  if (!name) return;
  await restoreHere(tree, v, r, true);
  const b = startBranch(tree, v, name);
  save(tree); render();
  toast("success", `Branch “${b.name}” started`, `The canvas is on ${v.no}. The next point goes into the branch.`);
}

// Nodes of a saved workflow, read the way the open canvas is.
function readSaved(workflow) {
  const copy = new app.rootGraph.constructor();
  try { copy.configure(structuredClone(workflow)); maskIds(copy); return readGraph(copy); } finally { release(copy); }
}

// Before a branch becomes main: the image and the settings main has now and would have, and what stays out.
async function mergeDialog(tree, id) {
  const pts = tree.versions.filter((v) => v.branch === id).sort((a, b) => a.created - b.created), tip = pts.at(-1), head = findVersion(tree, tree.main), name = tree.branches[id].name;
  const keeps = ancestors(tree, tip.id), lost = tree.versions.filter((v) => v.branch === tree.mainBranch && lineage(tree).has(v.id) && !keeps.has(v.id));
  const d = dialog(`Merge “${name}” into main`);
  d.el.classList.add("review");
  // A point that changed nothing shows the image of the one before it.
  const imageOf = (v) => bestImage(v.results.findLast((r) => bestImage(r))) || (v.parent && !v.changes.length ? imageOf(findVersion(tree, v.parent)) : undefined);
  const shot = (v, text) => { const img = imageOf(v); return el("figure", {}, img ? picture(img) : el("div", { class: "nkd-br-noimg" }, "No image"), el("figcaption", {}, text)); };
  if (imageOf(head) || imageOf(tip)) d.body.append(el("div", { class: "nkd-br-pair" }, shot(head, `Main now: ${head.no}`), shot(tip, `After merging: ${tip.no}`)));
  let diff = null;
  try { diff = canvasDiff(readSaved(workflowOf(head)), readSaved(workflowOf(tip))); } catch (e) { console.warn("[NKD Branches] could not compare the two workflows", e); }
  d.body.append(...(diff ? diffView(diff, "Both have the same nodes and values.") : [el("p", {}, "The two workflows could not be compared here.")]));
  if (lost.length) d.body.append(el("p", { class: "nkd-br-warn" }, pi("triangle-alert"), el("span", {}, `Main has ${points(lost.length)} that “${name}” does not: ${lost.slice(0, 3).map((v) => `${v.no} ${describe(v)}`).join("; ")}${lost.length > 3 ? "…" : ""}. ${lost.length === 1 ? "It is" : "They are"} kept as “main (replaced)”, not mixed in.`)));
  d.foot.append(el("button", { type: "button", class: "nkd-br-btn", onclick: () => d.close() }, "Cancel"),
    el("button", { type: "button", class: "nkd-br-btn", title: "Main stays as it is", onclick: async () => {
      d.close();
      const title = await askName("Create a new workflow", `It starts from ${tip.no} and opens in a new tab. Main stays as it is.`, `${tree.name} (${name})`, "Create");
      if (title) forkAsNewWorkflow(tree, tip, title, tree.branches[id]).catch(fail);
    } }, "New workflow instead…"),
    el("button", { type: "button", class: "nkd-br-btn primary", onclick: () => {
      d.close();
      const r = promote(tree, id), first = r.absorbed[0], last = r.absorbed.at(-1);
      save(tree); render();
      toast("success", `“${name}” is merged into main`, `${r.absorbed.length ? `Its points are now ${first.no}${last !== first ? ` to ${last.no}` : ""}. ` : ""}${r.replaced ? `${points(r.replaced)} of main ${r.replaced === 1 ? "is" : "are"} kept as “main (replaced)”.` : ""}`);
    } }, "Merge into main"));
}

// A new workflow with its own tree, starting from a copy of a version. The old tree remembers nothing of it;
// the new one remembers where it came from.
async function forkAsNewWorkflow(tree, version, name, branch) {
  const wf = app.extensionManager.workflow;
  if (!wf?.createTemporary) throw Error("This ComfyUI cannot open a new workflow tab.");
  const t = forkTree(tree, version, name), root = t.versions[0];
  root.workflow.extra = { ...root.workflow.extra, [MARK]: { tree: t.id } };
  trees.set(t.id, t);
  const data = structuredClone(root.workflow);
  // While it loads, the active tab is still the old one: linking the new tree to it would be wrong.
  muteSync = true;
  try { await app.loadGraphData(data, true, true, wf.createTemporary(`${name.replace(/[\\/:*?"<>|]/g, "_")}.json`, data)); } finally { muteSync = false; }
  if (activeWorkflow()) cursors.set(activeWorkflow(), root.id);
  tree.branches[branch.id].state = "archived";
  save(t); save(tree);
  await syncActive();
  toast("success", `“${name}” created`, `It starts from ${version.no} of “${tree.name}”. Save it to keep the workflow file.`);
}

// One tree can hold several workflows (Save as keeps the history of the original). Each one gets its own tree.
function splitDialog(tree) {
  const groups = workflowGroups(tree), d = dialog("Split into separate workflows", true);
  const when = (t) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  const inputs = groups.map((g, i) => el("input", { class: "nkd-br-field", value: i === 0 ? tree.name : `${tree.name} ${i + 1}`, "aria-label": `Name of workflow ${i + 1}` }));
  const splits = groups.map((g, i) => el("input", { type: "checkbox", checked: true, disabled: i === 0, "aria-label": `Split workflow ${i + 1} off` }));
  const picture = (g) => {
    for (const v of [...g.versions].reverse()) for (const r of [...v.results].reverse()) { const img = bestImage(r); if (img) return el("img", { src: img.thumb ? thumbURL(img.thumb) : viewURL(img), alt: "", loading: "lazy" }); }
    return el("span", { class: "none" }, "no image");
  };
  d.body.append(
    el("p", {}, `This tree holds ${groups.length} workflows. Each one you leave ticked becomes a tree of its own, with its own history and its own main. The oldest stays here. A new workflow remembers which version it started from.`),
    el("div", { class: "nkd-br-split" }, groups.map((g, i) => el("div", { class: "nkd-br-splitrow" },
      el("div", { class: "pic" }, picture(g)),
      el("div", { class: "info" }, inputs[i], el("small", {}, `${points(g.versions.length)}, ${when(g.versions[0].created)} to ${when(g.versions.at(-1).created)}${i === 0 ? ", stays in this tree" : ""}`)),
      i === 0 ? null : el("label", { class: "nkd-br-check", title: "Leave it unticked to keep this workflow in the original tree" }, splits[i], "Split off")))));
  d.foot.append(el("button", { type: "button", class: "nkd-br-btn", onclick: () => d.close() }, "Cancel"),
    el("button", { type: "button", class: "nkd-br-btn primary", onclick: async () => {
      d.close();
      try {
        // A copy first: the split rewrites this tree.
        await store(`${DIR}/backups/${tree.id}-before-split.json`, JSON.stringify(tree));
        const { kept, created } = splitTree(tree, inputs.map((x) => x.value.trim()), new Set(splits.flatMap((c, i) => (c.checked ? [] : [i]))));
        for (const t of created) trees.set(t.id, t);
        for (const t of [kept, ...created]) save(t);
        render();
        toast("success", `Split into ${created.length + 1} workflows`, `Each workflow opens on its own tree from now on. A copy of the original tree is in ${DIR}/backups.`);
      } catch (e) { fail(e); }
    } }, "Split"));
}

// The whole tree at once, like a git client: a drawing of main's line and the branches on the left, and one row
// per point beside it (newest on top) with its name, branch tags, what changed and when.
function openMap(tree) {
  const d = dialog(`Map of ${tree.name}`, true);
  d.el.classList.add("map");
  const vs = [...tree.versions].sort((a, b) => b.created - a.created);
  const line = lineage(tree), key = (v) => (line.has(v.id) ? "main" : v.branch);
  const cursor = cursors.get(activeWorkflow()) ?? tree.cursor;
  const here = tree.versions.find((v) => v.id === cursor || v.results.some((r) => r.id === cursor));
  const first = new Map(), count = new Map();
  for (const v of tree.versions) { first.set(key(v), Math.min(first.get(key(v)) ?? Infinity, v.created)); count.set(key(v), (count.get(key(v)) || 0) + 1); }
  const order = [...first].sort((a, b) => (a[0] === "main" ? -1 : b[0] === "main" ? 1 : a[1] - b[1])).map(([b]) => b);
  const nameOf = (k) => (k === "main" ? "main" : tree.branches[k]?.name || "");
  const CW = order.length > 8 ? 18 : 22, GW = 20 + order.length * CW, RH = 28, DH = 32, TOP = 6;
  const col = new Map(order.map((b, i) => [b, i])), onPath = new Set([...ancestors(tree, here?.id)].map((id) => key(findVersion(tree, id)))), tone = (k) => toneVar(k === "main" ? 0 : onPath.has(k) ? 1 : 2);
  const X = (v) => 14 + col.get(key(v)) * CW + CW / 2;

  // Rows: a day heading whenever the day changes, then the point.
  const rowsEl = el("div", { class: "nkd-br-maprows" }), ys = new Map(), items = [];
  let y = TOP, day = "";
  for (const v of vs) {
    const t = new Date(v.created).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "long" });
    if (t !== day) { day = t; items.push({ day: t, y }); y += DH; }
    ys.set(v.id, y + RH / 2); items.push({ v, y }); y += RH;
  }
  const H = y + 10;
  const tips = new Map();                              // the newest point of each branch carries its name
  for (const v of vs) if (!tips.has(key(v))) tips.set(key(v), v);

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", GW); svg.setAttribute("height", H); svg.setAttribute("aria-hidden", "true");
  const add = (tag, attrs) => { const n = document.createElementNS(svg.namespaceURI, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); svg.append(n); return n; };
  for (const v of vs) {
    const p = v.parent && findVersion(tree, v.parent);
    if (!p) continue;
    const same = key(p) === key(v), x0 = X(p), y0 = ys.get(p.id), x1 = X(v), y1 = ys.get(v.id);
    add("path", { d: same ? `M${x0} ${y0} L${x1} ${y1}` : `M${x0} ${y0} C${x1} ${y0} ${x1} ${y0} ${x1} ${y1}`, fill: "none", stroke: tone(key(v)), "stroke-width": 2 });
  }
  const dots = new Map();
  for (const v of vs) {
    const start = v.parent && key(findVersion(tree, v.parent)) !== key(v), big = !v.parent || start;
    if (v === here) add("circle", { cx: X(v), cy: ys.get(v.id), r: 9, fill: "none", stroke: "var(--primary)", "stroke-width": 2 });
    dots.set(v.id, add("circle", { cx: X(v), cy: ys.get(v.id), r: big ? 5.5 : 4, fill: v.results.length ? tone(key(v)) : "var(--popover)", stroke: tone(key(v)), "stroke-width": 2, "stroke-dasharray": tree.open === v.id ? "3 2" : "none" }));
  }

  d.el.append(pop);                                    // the popover has to live inside the modal to be seen
  d.el.addEventListener("close", () => { hidePop(); document.body.append(pop); });
  for (const it of items) {
    if (it.day) { rowsEl.append(el("div", { class: "nkd-br-mday", style: `top:${it.y}px;height:${DH}px` }, it.day)); continue; }
    const v = it.v, k = key(v), r = v.results.at(-1);
    const name = el("span", { class: "nm" }, label(v));
    const tags = [];
    // The tip of a branch carries its name; main's name goes on its head, which is where main points.
    if (tree.main === v.id) tags.push(el("span", { class: "tag head", style: `--tone:${tone("main")}` }, "main"));
    else if (tips.get(k) === v && k !== "main") tags.push(el("span", { class: "tag", style: `--tone:${tone(k)}` }, nameOf(k)));
    const go = () => { d.close(); reveal(tree, v); };
    const row = el("div", { class: `nkd-br-mrow${v === here ? " here" : ""}`, style: `top:${it.y}px;height:${RH}px`, role: "button", tabindex: 0, "aria-label": `${label(v)}, ${ago(v.created)}` },
      name, ...tags, deltas(v), el("span", { class: "sp" }),
      v.results.length > 1 ? el("span", { class: "rc" }, `×${v.results.length}`) : null,
      r && r.status !== "complete" ? el("span", { class: "rc" }, STATUS[r.status] || r.status) : null,
      el("span", { class: "rt" }, new Date(v.created).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })));
    const enter = () => { dots.get(v.id).classList.add("hov"); showPop(v, name); }, leave = () => { dots.get(v.id).classList.remove("hov"); hidePop(); };
    row.addEventListener("mouseenter", enter); row.addEventListener("focus", enter);
    row.addEventListener("mouseleave", leave); row.addEventListener("blur", leave);
    row.addEventListener("click", go);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    rowsEl.append(row);
  }

  const legend = el("div", { class: "nkd-br-maplegend" }, order.map((k) => el("span", { class: "lg" }, el("i", { style: `background:${tone(k)}` }), `${nameOf(k)} `, el("small", {}, String(count.get(k))))));
  const map = el("div", { class: "nkd-br-map", style: `--gw:${GW}px;height:${H}px` }, rowsEl, svg);
  d.body.append(legend, map);
  d.foot.append(el("span", { class: "m" }, `${tree.versions.length} points, ${order.length} ${order.length === 1 ? "line" : "lines"}`),
    el("span", { class: "m" }, "Filled dot: has results. Hollow: not run yet. Ring: where the canvas is."));
  d.body.addEventListener("scroll", hidePop);
}

// Bring a version's card into view in the panel.
function reveal(tree, v) {
  expanded.add(v.id);
  foldsOf(tree).show = v.id;
  filter = "";
  render();
  setTimeout(() => root?.querySelector(`[data-id="${v.id}"]`)?.scrollIntoView({ block: "center" }), 120);
}

const mark = (icon, text, tone = "") => el("span", { class: `nkd-br-mark ${tone}`, title: text, role: "img", "aria-label": text }, pi(icon));

function foldsOf(tree, cursorId) {
  let st = folds.get(tree.id);
  if (!st) folds.set(tree.id, st = { open: new Set(), cur: null, show: null });
  const cur = cursorId && tree.versions.find((v) => v.id === cursorId || v.results.some((r) => r.id === cursorId));
  if (cur && cur.id !== st.cur) { st.cur = cur.id; st.show = cur.id; }
  return st;
}

const iconBtn = (icon, text, onclick) => el("button", { type: "button", class: "nkd-br-icon", "aria-label": text, title: text, onclick: (e) => { e.stopPropagation(); onclick(); } }, pi(icon));
const points = (n) => `${n} ${n === 1 ? "point" : "points"}`;
const toneVar = (n) => `var(--nkd-br-tone-${n})`, LEFT = 2;          // see historyRows: main, experiment, left

// A branch is its name with an icon in the colour of its line, so it never reads as one of the points under it.
function branchTag(name, tone, nameEl = el("span", { class: "b" }, name)) {
  return el("span", { class: "nkd-br-tag", style: `--tone:${toneVar(tone)}` }, pi("git-branch"), nameEl);
}

// Under its branch a point only needs its number; the branch name comes back in search results.
function pointNo(tree, v, long) {
  const name = tree.branches[v.branch]?.name, inBranch = name && v.no === `${name} ${v.no.split(" ").at(-1)}`;
  return el("span", { class: "nkd-br-no" }, inBranch && !long ? `#${v.no.slice(name.length + 1)}` : v.no);
}

function renameBranchInline(tree, b, nameEl) {
  if (nameEl.querySelector("input")) return;
  const input = el("input", { class: "nkd-br-rename", value: b.name, "aria-label": `Name of branch ${b.name}` });
  nameEl.replaceChildren(input); input.focus(); input.select();
  let done = false;
  const finish = (ok) => { if (done) return; done = true; input.blur(); if (ok) { renameBranch(tree, b.id, input.value); save(tree); } render(); };
  input.addEventListener("click", (e) => e.stopPropagation());
  input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") finish(true); if (e.key === "Escape") finish(false); });
  input.addEventListener("blur", () => finish(true));
}

const behindText = (r) => `main has ${points(r.behind)} made after this branch started`;

// Heading of the branch the canvas is on, and of the ones it came from.
function branchHead(tree, r) {
  const b = tree.branches[r.key], own = b && !r.isMain;
  const name = el("span", { class: "b", title: own ? "Double-click to rename" : null }, r.name);
  if (own) name.addEventListener("dblclick", () => renameBranchInline(tree, b, name));
  const info = r.empty ? "just started" : r.isMain || !own ? points(r.count) : [el("span", { class: "ahead", title: `${points(r.ahead)} main does not have` }, `${r.ahead} ahead`), r.behind ? el("span", { title: behindText(r) }, `${r.behind} behind main`) : null];
  return el("div", { class: "nkd-br-bhead" }, branchTag(r.name, r.tone, name), el("span", { class: "m" }, info),
    r.empty ? el("span", { class: "acts" }, el("button", { type: "button", class: "nkd-br-btn", title: "Drop this branch. Nothing is lost: it has no points.", onclick: () => { tree.nextBranch = null; save(tree); render(); } }, "Discard"))
      : own && r.here ? el("span", { class: "acts" }, el("button", { type: "button", class: "nkd-br-btn", onclick: () => mergeDialog(tree, b.id).catch(fail) }, pi("git-merge"), el("span", {}, "Merge", el("span", { class: "wide" }, " into main")))) : null);
}

function branchActions(tree, b) {
  if (b.id === tree.mainBranch) return null;
  const set = (state) => () => { b.state = state; save(tree); render(); };
  return el("span", { class: "acts" }, iconBtn("git-merge", "Merge into main", () => mergeDialog(tree, b.id).catch(fail)),
    b.state === "archived" ? iconBtn("undo-2", "Reopen this branch", set("open")) : iconBtn("archive", "Archive this branch", set("archived")));
}

// One row for a branch above the point it left from, for the points a merge brought in, or for main's older ones.
function foldRow(tree, r) {
  const st = foldsOf(tree), what = r.kind === "merged" ? `${r.count} merged` : r.kind === "older" ? `${r.count} older ${r.count === 1 ? "point" : "points"}` : points(r.count);
  const arrow = pi(r.open ? "chevron-down" : "chevron-right");
  const toggle = el("button", { type: "button", class: "tog", "aria-expanded": String(r.open), onclick: () => { r.open ? st.open.delete(r.key) : st.open.add(r.key); hidePop(); render(); } },
    r.kind === "older" ? null : branchTag(r.name, r.tone), el("span", { class: "m" }, `${what}${r.inside && !r.open ? `, ${r.inside} more ${r.inside === 1 ? "branch" : "branches"}` : ""}${r.from ? `, from ${r.from.no}` : ""}`), arrow);
  const b = r.kind === "branch" && tree.branches[r.branch];
  return el("div", { class: `nkd-br-fold${b?.state === "archived" ? " archived" : ""}` }, toggle, b ? branchActions(tree, b) : null);
}

const picture = (img) => { const im = el("img", { class: "nkd-br-pic", src: img.thumb ? thumbURL(img.thumb) : viewURL(img), alt: "", loading: "lazy" }); im.onerror = () => im.remove(); return im; };

function card(tree, v, cursorId, row = {}) {
  const r = v.results.find((x) => x.id === picked.get(v.id)) || v.results.at(-1);
  const isCur = v.id === cursorId || v.results.some((x) => x.id === cursorId), isOpen = tree.open === v.id, isExp = expanded.has(v.id);
  const name = el("span", { class: "nkd-br-name", title: "Double-click to name" }, describe(v)), pic = !isExp && bestImage(r);
  name.addEventListener("dblclick", (e) => { e.stopPropagation(); rename(tree, v, name); });
  const failed = v.results.some((x) => x.status === "error"), busy = v.results.some((x) => x.status === "running" || x.status === "queued");
  const head = el("div", { class: "nkd-br-head" }, row.only ? branchTag(row.only.name, row.only.tone) : pointNo(tree, v, row.long), row.only?.from ? el("span", { class: "nkd-br-of" }, `from ${row.only.from.no}`) : null, name, isCur ? el("span", { class: "nkd-br-here" }, "You are here") : null, el("span", { class: "sp" }), row.only && tree.branches[row.only.branch] ? branchActions(tree, tree.branches[row.only.branch]) : null, deltas(v),
    v.results.length > 1 ? el("span", { class: "nkd-br-count", title: `${v.results.length} results` }, `×${v.results.length}`) : null,
    busy ? el("span", { class: "nkd-br-state spin", title: "Generating" }, pi("loader-circle")) : failed ? el("span", { class: "nkd-br-state err", title: "A run failed" }, pi("triangle-alert")) : null,
    row.from ? mark("git-merge", `${row.from} was merged into main here`) : null,
    v.agent ? mark("bot", `Changed by an agent: ${v.reason || "no reason given"}`) : null,
    v.external ? mark(v.proposal ? "copy" : "pencil", v.proposal ? `Proposal: ${v.file}` : `Changed outside the canvas: ${v.file}`) : null,
    isOpen ? mark("bookmark", "Open checkpoint: new runs join it", "warn") : null,
    el("button", { type: "button", class: "nkd-br-icon star start", "aria-label": `Start a branch from ${label(v)}`, title: "Start a branch from this point",
      onclick: (e) => { e.stopPropagation(); hidePop(); startBranchHere(tree, v, r).catch(fail); } }, pi("git-branch"), el("span", {}, "Branch")),
    el("button", { type: "button", class: "nkd-br-icon star", "aria-label": `Restore ${label(v)} on this canvas`, title: "Replace this canvas with this version",
      onclick: (e) => { e.stopPropagation(); restoreHere(tree, v, r).catch(fail); } }, pi("history")),
    el("button", { type: "button", class: `nkd-br-icon star${v.favorite ? " on" : ""}`, "aria-pressed": String(v.favorite), "aria-label": v.favorite ? "Remove from favorites" : "Add to favorites",
      onclick: (e) => { e.stopPropagation(); v.favorite = !v.favorite; save(tree); render(); } }, pi("star", v.favorite)),
    pic && (pic.thumb || isPicture(pic)) ? picture(pic) : null);
  head.addEventListener("mouseenter", () => { if (!isExp) showPop(v, c); });
  head.addEventListener("mouseleave", hidePop);
  const c = el("article", { class: `nkd-br-card${row.lane ? " off" : ""}${row.only?.state === "archived" ? " archived" : ""}${isCur ? " cur" : ""}${isOpen ? " open" : ""}${isExp ? " exp" : ""}`, "data-id": v.id, tabindex: 0 }, head);
  if (isExp) c.append(changeList(v) || "",
    el("div", { class: "nkd-br-thumbs", role: "listbox", "aria-label": `Results of ${label(v)}` }, v.results.map((x, i) => {
      const img = bestImage(x);
      const b = el("button", { type: "button", role: "option", "aria-selected": String(x.id === r.id), class: `nkd-br-th ${x.status}${x.id === r.id ? " sel" : ""}${compareA?.result === x ? " cmp" : ""}`,
        title: `Result ${i + 1}, ${STATUS[x.status] || x.status}, ${x.seeds.map((s) => s.value).join(", ") || "no seed"}`,
        onclick: (e) => { e.stopPropagation(); picked.set(v.id, x.id); expanded.add(v.id); render(); } });
      if (img) { const im = el("img", { src: img.thumb ? thumbURL(img.thumb) : viewURL(img), alt: "", loading: "lazy" }); im.onerror = () => im.replaceWith(el("span", {}, "missing")); b.append(im); }
      else b.append(el("span", {}, STATUS[x.status] || x.status));
      return b;
    })));
  if (isExp) {
    const here = { version: v, result: r || null }, isA = compareA?.version === v && compareA.result === here.result;
    c.append(el("div", { class: "nkd-br-seed" }, r ? `${r.seeds.map((s) => `${s.key} ${s.value}`).join(", ") || "no seed"}, ${STATUS[r.status] || r.status}`
      : v.external ? `${v.proposal ? "Proposal" : "Changed outside the canvas"}: ${v.file}` : "No generation yet"));
    c.append(el("div", { class: "nkd-br-actions" },
      isOpen ? el("button", { type: "button", class: "nkd-br-btn warn", onclick: (e) => { e.stopPropagation(); saveCheckpoint(tree, v); } }, pi("bookmark"), "Save checkpoint") : null,
      el("button", { type: "button", class: "nkd-br-btn primary", title: "Replace this canvas with the version, nodes included. What you had is kept.", onclick: (e) => { e.stopPropagation(); restoreHere(tree, v, r).catch(fail); } }, pi("history"), "Restore here"),
      el("button", { type: "button", class: "nkd-br-btn", title: "Put the canvas on this version and send what you do next into a new branch", onclick: (e) => { e.stopPropagation(); startBranchHere(tree, v, r).catch(fail); } }, pi("git-branch"), "Start branch"),
      el("button", { type: "button", class: "nkd-br-btn", title: "Keep this canvas and open the version in a new tab", onclick: (e) => { e.stopPropagation(); continueFrom(tree, v, r).catch(fail); } }, pi("external-link"), "Open in new tab"),
      el("button", { type: "button", class: "nkd-br-btn", title: "Put only the values on this canvas; nodes stay as they are", onclick: (e) => { e.stopPropagation(); applyValues(tree, v, r); } }, pi("undo-2"), "Apply values"),
      el("button", { type: "button", class: "nkd-br-btn", disabled: r && r.status !== "complete", onclick: (e) => {
        e.stopPropagation();
        if (isA) compareA = null;
        else if (compareA) { const a = compareA; compareA = null; compare(a, here); }
        else { compareA = here; toast("info", "Version A selected", "Pick another version and press Compare."); }
        render();
      } }, pi("images"), isA ? "Selected as A" : compareA ? "Compare with A" : "Compare"),
      mergeButton(tree, v),
      el("button", { type: "button", class: "nkd-br-btn", onclick: (e) => { e.stopPropagation(); rename(tree, v, name); } }, pi("pencil"), v.name ? "Rename" : "Name")));
  }
  c.addEventListener("click", () => { hidePop(); isExp ? expanded.delete(v.id) : expanded.add(v.id); render(); });
  c.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === c) c.click(); });
  return c;
}

// Details for a collapsed version, shown beside the sidebar on hover (card row or graph dot).
function startsBranch(v) {
  const p = v.parent && current && findVersion(current, v.parent);
  return p && p.branch !== v.branch ? el("div", { class: "m" }, `Starts branch ${current.branches[v.branch]?.name}, from ${p.no}`) : null;
}

function showPop(v, anchor) {
  if (!pop) return;
  const r = v.results.find((x) => x.id === picked.get(v.id)) || v.results.at(-1), img = bestImage(r);
  pop.replaceChildren(...[
    img ? el("img", { src: img.thumb ? thumbURL(img.thumb) : viewURL(img), alt: "" }) : null,
    el("div", { class: "t" }, pointNo(current, v, true), v.name ? ` ${v.name}` : "", el("span", { class: "m" }, ` · ${ago(v.created)}`)),
    startsBranch(v),
    v.was ? el("div", { class: "m" }, `Merged into main from ${v.was}`) : null,
    el("div", { class: "m" }, `${v.results.length} result${v.results.length === 1 ? "" : "s"}${r ? `, ${STATUS[r.status] || r.status}` : ""}`),
    r?.seeds.length ? el("div", { class: "m mono" }, r.seeds.map((s) => `${s.key} ${s.value}`).join(", ")) : null,
    changeList(v),
    deltas(v, true),
    el("div", { class: "m hint" }, anchor.closest?.("dialog") ? "Click to find it in the panel" : "Click to see all results and actions")].filter(Boolean));
  pop.hidden = false;
  const side = root.getBoundingClientRect(), a = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  // In the map the card sits beside the point; in the panel it sits beside the sidebar.
  const beside = anchor.closest?.("dialog") ? (a.right + 12 + w > innerWidth - 8 ? a.left - w - 12 : a.right + 12) : side.left < innerWidth / 2 ? side.right + 8 : side.left - w - 8;
  pop.style.left = `${beside}px`;
  pop.style.top = `${Math.max(8, Math.min(a.top, innerHeight - h - 8))}px`;
}
function hidePop() { if (pop) pop.hidden = true; }

// The list: the rows historyRows works out or, while searching, every version that matches.
function paintList(list) {
  const tree = current, cursorId = cursors.get(activeWorkflow()) ?? tree.cursor;
  const hist = el("div", { class: "nkd-br-history" });
  list.replaceChildren(hist);
  drawn = null;
  if (filter) {
    const text = (v) => `${label(v)} ${describe(v)} ${JSON.stringify(Object.keys(v.prompt || {}).length ? v.prompt : v.workflow.nodes.map((n) => n.widgets_values))}`.toLowerCase();
    const found = tree.versions.filter((v) => text(v).includes(filter)).sort((a, b) => b.created - a.created);
    hist.append(...(found.length ? found.map((v) => card(tree, v, cursorId, { long: true })) : [el("p", { class: "nkd-br-none" }, "No version matches.")]));
    return;
  }
  const st = foldsOf(tree, cursorId);
  let h = historyRows(tree, st.cur, st.open);
  if (st.show) {                                        // open what hides the version the canvas is on, or one picked in the map
    const keys = h.where.get(st.show) || [];
    st.show = null;
    if (keys.some((k) => !st.open.has(k))) { keys.forEach((k) => st.open.add(k)); h = historyRows(tree, st.cur, st.open); }
  }
  const day = (t) => { const d = new Date(t), n = new Date(); const ago = Math.round((new Date(n.toDateString()) - new Date(d.toDateString())) / 864e5); return ago === 0 ? "Today" : ago === 1 ? "Yesterday" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: d.getFullYear() === n.getFullYear() ? undefined : "numeric" }); };
  const draw = { head: (r) => branchHead(tree, r), fold: (r) => foldRow(tree, r), point: (r) => card(tree, r.v, h.rows[0].empty ? null : cursorId, r),
    day: (r) => el("div", { class: "nkd-br-day" }, day(r.at)), from: (r) => el("div", { class: "nkd-br-from" }, `started from ${label(r.v).length > 40 ? r.v.no : label(r.v)}`),
    empty: () => el("div", { class: "nkd-br-new" }, el("span", {}, "No points yet. Your next change goes here."), el("span", { class: "nkd-br-here" }, "You are here")) };
  const els = h.rows.map((r) => draw[r.t](r)), svg = document.createElementNS(NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  for (const g of h.groups) { els[g.from].classList.add("first"); els[g.to].classList.add("last"); }
  const xs = h.rows.map((r) => LANES[r.lane || 0]);
  h.rows.forEach((r, i) => els[i].style.setProperty("--gut", `${xs[i] + 18}px`));
  hist.append(...els, svg);
  drawn = { h, els, svg, hist, xs };
  drawGraph();
}

const LANES = [20, 44];                // main's line, and the one beside it

// A change of lane, like a track on a circuit board: straight, a short diagonal around `at`, straight again.
function switchLane(x0, y0, x1, y1, at) {
  const R = 5, half = 7, up = y1 < y0 ? -1 : 1, right = Math.sign(x1 - x0), len = Math.hypot(x1 - x0, 2 * half), dx = (Math.abs(x1 - x0) / len) * R * right, dy = ((2 * half) / len) * R * up;
  const a = at - half * up, b = at + half * up;                                             // where each corner would be
  return `M${x0} ${y0} V${a - R * up} Q${x0} ${a} ${x0 + dx} ${a + dy} L${x1 - dx} ${b - dy} Q${x1} ${b} ${x1} ${b + R * up} V${y1}`;
}
let drawn = null;                      // the rows on screen and the drawing beside them

// Two lanes, and how the line changes between them tells the story: out and back in is a merge, and main's own lane
// is empty meanwhile; only out is a branch that was left. Time goes up: a branch that was left is an exit, up and out of its point, with no way back. Dots are filled; the ring is where the canvas is.
function drawGraph() {
  if (!drawn?.hist.isConnected) return;
  const { h, els, svg, hist, xs } = drawn;
  svg.replaceChildren(); svg.setAttribute("width", Math.max(...xs) + 12); svg.setAttribute("height", hist.scrollHeight);
  const add = (tag, a) => { const n = document.createElementNS(NS, tag); for (const k in a) n.setAttribute(k, a[k]); svg.append(n); };
  // The middle of a row's first line: an open point is taller than that.
  const half = (i) => { const line = h.rows[i].t === "point" ? els[i].querySelector(".nkd-br-head") : null; return line ? line.offsetTop + line.offsetHeight / 2 : els[i].offsetHeight / 2; };
  const y = (i) => els[i].offsetTop + half(i), low = (i) => els[i].offsetTop + els[i].offsetHeight - half(i);
  const path = (d, tone) => add("path", { d, fill: "none", stroke: toneVar(tone), "stroke-width": 2, "stroke-dasharray": tone === LEFT ? "3 4" : "none" });
  const away = [];                       // where main's line is at the side
  const [a, b] = LANES, HALF = 18;       // half the way to the next row
  for (const g of h.groups) {
    const first = h.rows[g.from].t === "fold" && h.rows[g.from].open && g.kind === "branch" ? g.from + 1 : g.from, last = low(g.to), tip = g.parent === undefined ? null : y(g.parent);
    if (y(g.to) > y(first)) path(`M${b} ${y(first)} V${last}`, g.tone);
    if (tip === null) continue;          // it left a point that is already beside the line: its row says which
    if (g.kind === "merged") {
      const next = h.rows.findIndex((r, i) => i > g.to && !r.lane && (r.t === "point" || r.t === "fold"));
      const up = Math.max(tip, y(first) - 2 * HALF), down = Math.min(last + 2 * HALF, next < 0 ? Infinity : y(next));
      path(switchLane(a, up, b, y(first), y(first) - HALF), g.tone);
      path(switchLane(b, last, a, down, last + HALF), g.tone);
      away.push([up, down]);
    } else {
      const beside = h.lines.some((l) => l.from < g.parent && g.parent <= l.to);             // main is already drawn up to here
      path(switchLane(a, beside ? Math.min(tip, last + HALF + 12) : tip, b, last, last + HALF), g.tone);
    }
  }
  for (const l of h.lines) {
    if (l.to <= l.from) continue;
    let from = y(l.from);
    for (const [up, down] of away.filter(([up]) => up >= y(l.from) && up < y(l.to)).sort((p, q) => p[0] - q[0])) { if (up > from) path(`M${a} ${from} V${up}`, l.tone); from = down; }
    if (y(l.to) > from) path(`M${a} ${from} V${y(l.to)}`, l.tone);
  }
  h.rows.forEach((r, i) => {
    if ((r.t !== "point" && r.t !== "fold" && r.t !== "empty") || (r.t === "fold" && r.open)) return;
    const c = { cx: xs[i], cy: y(i) }, color = toneVar(r.tone), hollow = { fill: "var(--nkd-br-bg)", stroke: color };
    if (r.t === "empty") add("circle", { ...c, r: 5, ...hollow, "stroke-width": 2, "stroke-dasharray": "3 2" });
    else if (els[i].classList.contains("cur")) { add("circle", { ...c, r: 9, ...hollow, "stroke-width": 1.5 }); add("circle", { ...c, r: 5.5, fill: color }); }
    else if (r.t === "fold" || current.open === r.v.id) add("circle", { ...c, r: 4.5, ...hollow, "stroke-width": 2 });
    else add("circle", { ...c, r: 4.5, fill: color });
  });
}

let renderQueued = false;
function render() {
  if (renderQueued) return;
  renderQueued = true;
  setTimeout(() => { renderQueued = false; paint(); }, 16);
}

function paint() {
  if (!root?.isConnected) { if (Date.now() - mountedAt < 2000) setTimeout(render, 100); return; }
  // An inline rename would lose its text: wait for it to finish.
  if (document.activeElement?.matches?.(".nkd-br-rename")) { renderQueued = true; setTimeout(() => { renderQueued = false; paint(); }, 400); return; }
  const ae = document.activeElement, keep = ae?.matches?.(".nkd-br-treename, .nkd-br-search input") ? { sel: ae.matches(".nkd-br-treename") ? ".nkd-br-treename" : ".nkd-br-search input", a: ae.selectionStart, b: ae.selectionEnd } : null;
  hidePop();
  const tree = current, mode = versioning();
  const setMode = (m) => async () => {
    await app.extensionManager.setting.set(SET_MODE, m === "checkpoints" ? "Checkpoints" : "Automatic");
    if (m === "automatic" && tree?.open) { tree.open = null; save(tree); }
    render();
  };
  const menu = el("details", { class: "nkd-br-menu" }, el("summary", { class: "nkd-br-icon", "aria-label": "Tree options", title: "Tree options" }, pi("ellipsis")),
    el("div", { class: "nkd-br-menulist", role: "menu" },
      el("button", { type: "button", role: "menuitem", onclick: () => linkOther().catch(fail) }, pi("link"), "Link to another tree…"),
      tree && workflowGroups(tree).length > 1 ? el("button", { type: "button", role: "menuitem", onclick: () => splitDialog(tree) }, pi("git-branch"), "Split into separate workflows…") : null,
      el("button", { type: "button", role: "menuitem", onclick: startNewTree }, pi("plus"), "Start a new tree for this workflow"),
      el("hr"),
      el("button", { type: "button", role: "menuitem", disabled: !tree, onclick: () => tree && exportTree(tree).catch(fail) }, pi("download"), "Export JSON"),
      el("button", { type: "button", role: "menuitem", onclick: () => { const f = el("input", { type: "file", accept: ".json,application/json" }); f.onchange = () => f.files[0] && importTree(f.files[0]).catch(fail); f.click(); } }, pi("upload"), "Import JSON (NKD or Branches)"),
      el("button", { type: "button", role: "menuitem", disabled: !tree?.draft, onclick: async () => { await app.loadGraphData(tree.draft); tree.draft = null; save(tree); } }, pi("history"), "Recover previous edit")));
  menu.addEventListener("click", (e) => { if (e.target.closest("[role=menuitem]")) menu.open = false; });

  const head = el("div", { class: "nkd-br-top" },
    el("div", { class: "nkd-br-row" }, el("span", { class: "nkd-br-title" }, "Branches"),
      el("button", { type: "button", class: "nkd-br-icon", "aria-label": "Open the map of all changes", title: "Map of all changes", disabled: !tree?.versions.length, onclick: () => openMap(tree) }, pi("network")), menu),
    tree ? el("input", { class: "nkd-br-treename", value: tree.name, "aria-label": "Tree name", oninput: (e) => { if (e.target.value.trim()) tree.name = e.target.value.trim(); }, onchange: () => save(tree) }) : null,
    tree?.forkedFrom ? el("div", { class: "nkd-br-fork" }, `Forked from ${tree.forkedFrom.name}, ${tree.forkedFrom.no}`) : null,
    el("div", { class: "nkd-br-seg", role: "radiogroup", "aria-label": "Versioning" },
      el("button", { type: "button", role: "radio", "aria-checked": String(mode === "automatic"), class: mode === "automatic" ? "on" : "", onclick: setMode("automatic"),
        title: "Any change except the seed creates a new version. Same settings with a new seed add a result." }, "Automatic"),
      el("button", { type: "button", role: "radio", "aria-checked": String(mode === "checkpoints"), class: mode === "checkpoints" ? "on" : "", onclick: setMode("checkpoints"),
        title: "Runs collect in the open checkpoint. Save it when you reach something worth keeping." }, "Checkpoints")),
    el("label", { class: "nkd-br-search" }, pi("search"), el("input", { type: "search", value: filter, placeholder: "Search versions and prompts", "aria-label": "Search versions and prompts",
      oninput: (e) => { filter = e.target.value.trim().toLowerCase(); hidePop(); paintList(root.querySelector(".nkd-br-list")); } })));

  const list = el("div", { class: "nkd-br-list" });
  let rowsReady = false;
  if (state.loading) list.append(el("div", { class: "nkd-br-empty", role: "status" }, el("p", {}, "Loading history")));
  else if (state.error) list.append(el("div", { class: "nkd-br-empty", role: "alert" }, pi("triangle-alert"), el("p", {}, "This history could not be opened."), el("p", { class: "small" }, state.error)));
  else if (!tree || !tree.versions.length) {
    list.append(el("div", { class: "nkd-br-empty" }, pi("git-branch"), el("p", {}, "Run this workflow to start its tree."),
      el("p", { class: "small" }, "Each run is kept with its settings, seed and preview. Pick a result and press Restore here to go back to it.")));
  } else {
    rowsReady = true;
  }
  const total = tree ? tree.versions.reduce((n, v) => n + v.results.length, 0) : 0;
  const foot = el("div", { class: "nkd-br-foot" }, tree ? `${tree.versions.length} versions, ${total} results` : "No tree linked to this workflow");

  const scroll = root.querySelector(".nkd-br-list")?.scrollTop || 0;
  root.replaceChildren(head, list, foot);
  if (rowsReady) paintList(list);
  list.scrollTop = scroll;
  if (keep) { const i = root.querySelector(keep.sel); i?.focus(); i?.setSelectionRange?.(keep.a, keep.b); }
}

/* ---------------- styles ---------------- */

const CSS = `
.nkd-br{display:flex;flex-direction:column;height:100%;min-height:0;color:var(--foreground);font-size:var(--text-sm);line-height:var(--text-sm--line-height)}
.nkd-br *{box-sizing:border-box}
.nkd-br-svg{width:14px;height:14px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.nkd-br-svg.fill{fill:currentColor}
.nkd-br-tab-icon{display:inline-block;width:1em;height:1em;background:currentColor;-webkit-mask:var(--nkd-br-tab) center/contain no-repeat;mask:var(--nkd-br-tab) center/contain no-repeat;--nkd-br-tab:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 3v12'/%3E%3Ccircle cx='18' cy='6' r='3'/%3E%3Ccircle cx='6' cy='18' r='3'/%3E%3Cpath d='M18 9a9 9 0 0 1-9 9'/%3E%3C/svg%3E")}
.nkd-br-top{display:flex;flex-direction:column;gap:8px;padding:12px;border-bottom:1px solid var(--border)}
.nkd-br-row{display:flex;align-items:center;gap:6px}
.nkd-br-title{flex:1;font-weight:var(--font-weight-medium)}
.nkd-br-icon{width:28px;height:28px;display:grid;place-items:center;border:0;border-radius:var(--radius-md);background:none;color:var(--muted-foreground);cursor:pointer;list-style:none}
.nkd-br-icon::-webkit-details-marker{display:none}
.nkd-br-icon:hover{background:color-mix(in oklab,var(--accent) 40%,transparent);color:var(--foreground)}
.nkd-br-icon.star.on{color:var(--warning)}
.nkd-br-menu{position:relative}
.nkd-br-menulist{position:absolute;right:0;top:32px;z-index:20;min-width:240px;padding:4px;background:var(--popover);border-radius:var(--radius-lg);box-shadow:var(--shadow-lg)}
.nkd-br-menulist button{display:flex;align-items:center;gap:8px;width:100%;padding:6px 8px;border:0;border-radius:var(--radius-md);background:none;color:var(--foreground);text-align:left;cursor:pointer;font:inherit}
.nkd-br-menulist button:hover:not(:disabled){background:color-mix(in oklab,var(--accent) 40%,transparent)}
.nkd-br-menulist button:disabled{opacity:.4;cursor:default}
.nkd-br-menulist hr{border:0;border-top:1px solid var(--border);margin:4px 0}
.nkd-br-treename{width:100%;padding:4px 8px;border:1px solid transparent;border-radius:var(--radius-md);background:none;color:var(--foreground);font:inherit;font-weight:var(--font-weight-medium)}
.nkd-br-treename:hover{background:color-mix(in oklab,var(--accent) 40%,transparent)}
.nkd-br-treename:focus{outline:none;border-color:var(--ring);background:var(--input)}
.nkd-br-seg{display:grid;grid-template-columns:1fr 1fr;padding:2px;border-radius:var(--radius-md);background:var(--secondary)}
.nkd-br-seg button{padding:4px 0;border:0;border-radius:var(--radius-sm);background:none;color:var(--muted-foreground);cursor:pointer;font:inherit;font-size:var(--text-xs);line-height:var(--text-xs--line-height)}
.nkd-br-seg button.on{background:var(--background);color:var(--foreground);box-shadow:var(--shadow-sm)}
.nkd-br-search{display:flex;align-items:center;gap:8px;padding:0 8px;border-radius:var(--radius-md);background:var(--input);color:var(--muted-foreground)}
.nkd-br-search input{flex:1;min-width:0;padding:6px 0;border:0;background:none;color:var(--foreground);outline:none;font:inherit}
.nkd-br-search:focus-within{outline:1px solid var(--ring)}
.nkd-br-list{flex:1;min-height:0;overflow:auto}
.nkd-br,.nkd-br-dialog{--nkd-br-bg:var(--background);--nkd-br-tone-0:var(--primary);--nkd-br-tone-1:var(--warning);--nkd-br-tone-2:var(--muted-foreground)}
.nkd-br-list{background:var(--nkd-br-bg);container-type:inline-size}
.nkd-br-history{position:relative;padding:0 8px 16px}
.nkd-br-history>svg{position:absolute;left:8px;top:0;pointer-events:none;overflow:visible}
.nkd-br-dialog.map[open]{display:flex;flex-direction:column;width:min(980px,96vw);height:88vh;max-height:88vh}
.nkd-br-maplegend{position:sticky;top:0;z-index:3;display:flex;flex-wrap:wrap;gap:6px 16px;padding:10px 16px;background:var(--popover);border-bottom:1px solid var(--border);font-size:var(--text-xs);color:var(--muted-foreground)}
.nkd-br-maplegend .lg{display:inline-flex;align-items:center;gap:6px}
.nkd-br-maplegend .lg i{width:8px;height:8px;border-radius:50%}
.nkd-br-maplegend .lg small{font-size:inherit;opacity:.7}
.nkd-br-map{position:relative;flex:none}
.nkd-br-map>svg{position:absolute;left:0;top:0;pointer-events:none;overflow:visible}
.nkd-br-map>svg circle{transition:stroke-width .1s}
.nkd-br-map>svg circle.hov{stroke-width:3.5}
.nkd-br-maprows{position:absolute;inset:0}
.nkd-br-mrow{position:absolute;left:8px;right:8px;display:flex;align-items:center;gap:8px;padding:0 8px 0 var(--gw);border-radius:var(--radius-md);cursor:pointer;outline:none}
.nkd-br-mrow:hover,.nkd-br-mrow:focus-visible{background:color-mix(in oklab,var(--accent) 40%,transparent)}
.nkd-br-mrow:focus-visible{box-shadow:inset 0 0 0 2px var(--ring)}
.nkd-br-mrow .nm{font-weight:var(--font-weight-medium);white-space:nowrap}
.nkd-br-mrow .tag{padding:0 8px;border:1px solid var(--tone);border-radius:999px;color:var(--tone);font-size:var(--text-xs);line-height:var(--text-xs--line-height);white-space:nowrap}
.nkd-br-mrow .tag.head{background:color-mix(in oklab,var(--tone) 18%,transparent)}
.nkd-br-mrow .sp{flex:1}
.nkd-br-mrow .rc,.nkd-br-mrow .rt{color:var(--muted-foreground);font-size:var(--text-xs);font-variant-numeric:tabular-nums;white-space:nowrap}
.nkd-br-mday{position:absolute;left:8px;right:8px;display:flex;align-items:flex-end;padding:0 8px 6px var(--gw);border-bottom:1px solid var(--border);color:var(--muted-foreground);font-size:var(--text-xs);text-transform:none}
.nkd-br-dialog.map .nkd-br-dbody{flex:1;min-height:0;max-height:none;padding:0;gap:0;overflow:auto}
.nkd-br-dialog.map .nkd-br-dfoot{justify-content:space-between;align-items:center;flex-wrap:wrap}
.nkd-br-dfoot>.m{color:var(--muted-foreground);font-size:var(--text-xs)}
.nkd-br-empty{display:flex;flex-direction:column;align-items:center;gap:8px;padding:40px 24px;text-align:center;color:var(--muted-foreground)}
.nkd-br-empty p{margin:0}
.nkd-br-empty .nkd-br-svg{width:28px;height:28px}
.nkd-br-empty .small{font-size:var(--text-xs);line-height:var(--text-xs--line-height)}
.nkd-br-card{position:relative;padding:3px 8px 3px var(--gut,8px);border:1px solid transparent;border-radius:var(--radius-lg);cursor:pointer}
.nkd-br-card:hover{background:color-mix(in oklab,var(--accent) 40%,transparent)}
.nkd-br-card.cur{background:color-mix(in oklab,var(--accent) 60%,transparent)}
.nkd-br-card.open{border:1px dashed var(--warning)}
.nkd-br-card[hidden]{display:none}
.nkd-br-card:focus-visible,.nkd-br button:focus-visible,.nkd-br summary:focus-visible{outline:2px solid var(--ring);outline-offset:1px}
.nkd-br-head{display:flex;align-items:center;gap:8px;min-width:0;height:28px}
.nkd-br-card.off:not(.cur) .nkd-br-name{color:var(--muted-foreground)}
.nkd-br-here{flex:none;color:var(--foreground);font-size:var(--text-xs)}
@container (max-width:430px){.nkd-br-head .nkd-br-here,.nkd-br-bhead .wide{display:none}}
.nkd-br-pic{flex:none;width:26px;height:26px;border-radius:var(--radius-sm);object-fit:cover;outline:1px solid var(--border);outline-offset:-1px}
.nkd-br-name{flex:0 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.nkd-br-rename{width:100%;padding:1px 4px;border:1px solid var(--ring);border-radius:var(--radius-sm);background:var(--input);color:var(--foreground);font:inherit}
.nkd-br-no{flex:none;font-weight:600;font-variant-numeric:tabular-nums}
.nkd-br-card.off:not(.cur) .nkd-br-no{color:var(--muted-foreground);font-weight:var(--font-weight-medium)}
.nkd-br-head .sp{flex:1}
.nkd-br-pop .nkd-br-no{color:inherit;font-size:inherit}
.nkd-br-card.off{padding-top:0;padding-bottom:0}
.nkd-br-history>.first{margin-top:10px}
.nkd-br-history>.last{margin-bottom:10px}
.nkd-br-of{flex:none;color:var(--muted-foreground);font-size:var(--text-xs)}
.nkd-br-card.archived .nkd-br-tag{opacity:.6}
.nkd-br-head .nkd-br-tag{flex:none;max-width:40%}
.nkd-br-head .acts{display:flex}
.nkd-br-card:not(:hover,:focus-within) .acts{display:none}
.nkd-br-fold{display:flex;align-items:center;height:30px;padding:0 8px 0 var(--gut);border-radius:var(--radius-lg)}
.nkd-br-fold:hover{background:color-mix(in oklab,var(--accent) 40%,transparent)}
.nkd-br-fold.archived .nkd-br-tag{opacity:.6}
.nkd-br-fold .tog{display:flex;align-items:center;gap:8px;flex:1;min-width:0;height:100%;padding:0;border:0;background:none;color:var(--muted-foreground);font:inherit;text-align:left;cursor:pointer}
.nkd-br-fold .acts{display:flex}
.nkd-br-fold:not(:hover,:focus-within) .acts{display:none}
.nkd-br-day{padding:10px 8px 4px var(--gut);color:var(--muted-foreground);font-size:var(--text-xs)}
.nkd-br-from{display:flex;align-items:center;gap:8px;margin:8px 8px 0;color:var(--muted-foreground);font-size:var(--text-xs);white-space:nowrap}
.nkd-br-from::after{content:"";flex:1;height:1px;background:var(--border)}
.nkd-br-new{display:flex;align-items:center;justify-content:space-between;gap:8px;height:36px;padding:0 8px 0 var(--gut);border:1px dashed var(--border);border-radius:var(--radius-lg);color:var(--muted-foreground);font-size:var(--text-xs)}
.nkd-br-new span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nkd-br-none{margin:24px 0;text-align:center;color:var(--muted-foreground)}
.nkd-br-warn{display:flex;gap:8px;padding:8px 12px;border-radius:var(--radius-md);background:color-mix(in oklab,var(--warning) 12%,transparent)}
.nkd-br-dialog .nkd-br-warn{color:var(--foreground)}
.nkd-br-warn .nkd-br-svg{margin-top:3px;color:var(--warning)}
.nkd-br-pair .nkd-br-pic{width:100%;height:200px;object-fit:contain;background:var(--secondary)}
.nkd-br-dialog.review .nkd-br-noimg{height:200px;aspect-ratio:auto}
.nkd-br-tag{display:inline-flex;align-items:center;gap:6px;min-width:0;height:20px;padding:0 6px;border-radius:var(--radius-sm);background:color-mix(in oklab,var(--tone) 20%,transparent);font-size:var(--text-xs)}
.nkd-br-card.off:not(.cur) .nkd-br-tag,.nkd-br-fold .nkd-br-tag{color:var(--muted-foreground)}
.nkd-br-tag .nkd-br-svg{width:12px;height:12px;color:var(--tone)}
.nkd-br-tag .b{min-width:0;font-weight:var(--font-weight-medium);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.nkd-br-fold .m,.nkd-br-bhead .m{display:flex;flex-shrink:1000;gap:8px;min-width:0;overflow:hidden;color:var(--muted-foreground);font-size:var(--text-xs);white-space:nowrap}
.nkd-br-bhead .ahead{color:var(--foreground)}
.nkd-br-bhead{display:flex;align-items:center;gap:8px;min-height:32px;margin:8px 0 2px;padding:0 8px}
.nkd-br-bhead .acts{flex:none;margin-left:auto;display:flex}
.nkd-br-split{display:flex;flex-direction:column;gap:10px}
.nkd-br-splitrow{display:flex;gap:12px;align-items:center}
.nkd-br-splitrow .pic{flex:none;width:64px;height:64px;display:grid;place-items:center;overflow:hidden;border-radius:var(--radius-md);background:var(--secondary);color:var(--muted-foreground);font-size:var(--text-xs)}
.nkd-br-splitrow .pic img{width:100%;height:100%;object-fit:cover}
.nkd-br-splitrow .info{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.nkd-br-splitrow .nkd-br-check{flex:none}
.nkd-br-splitrow small{color:var(--muted-foreground)}
.nkd-br-fork{font-size:var(--text-xs);color:var(--muted-foreground)}
.nkd-br-field{width:100%;padding:6px 8px;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--input);color:var(--foreground);font:inherit}
.nkd-br-field:focus{outline:none;border-color:var(--ring)}
.nkd-br-fieldrow{display:flex;flex-direction:column;gap:6px;color:var(--muted-foreground)}
.nkd-br-deltas{display:inline-flex;flex:none;gap:4px;font-size:var(--text-xs);font-variant-numeric:tabular-nums;white-space:nowrap}
.nkd-br-chip{display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 5px;border-radius:var(--radius-sm);background:color-mix(in oklab,var(--muted) 60%,transparent);color:var(--muted-foreground)}
.nkd-br-chip .nkd-br-svg{width:12px;height:12px}
.nkd-br-chg .g{color:var(--muted-foreground)}
.nkd-br-chg .g{flex:none;width:1ch;text-align:center}
.nkd-br-pop .nkd-br-deltas{display:flex;flex-wrap:wrap;margin-top:8px;padding-top:8px;border-top:1px solid var(--border)}
.nkd-br-count{font-size:var(--text-xs);color:var(--muted-foreground);font-variant-numeric:tabular-nums}
.nkd-br-state{display:grid;place-items:center;color:var(--muted-foreground)}
.nkd-br-state.err{color:var(--destructive)}
.nkd-br-state.spin .nkd-br-svg{animation:nkd-br-spin 1s linear infinite}
@keyframes nkd-br-spin{to{transform:rotate(360deg)}}
.nkd-br-icon.star:not(.on){opacity:0}
.nkd-br-card:hover .nkd-br-icon.star,.nkd-br-icon.star:focus-visible{opacity:1}
.nkd-br-head .nkd-br-icon{width:24px;height:24px}
/* The row's buttons take no room until they show, so the name and the chips have it. */
.nkd-br-card:not(:hover,:focus-within) .nkd-br-head .nkd-br-icon.star:not(.on){width:0;margin-left:-6px;overflow:hidden}
.nkd-br-card:is(:hover,:focus-within) .nkd-br-head .nkd-br-icon.start{display:flex;flex:none;align-items:center;gap:4px;width:auto;padding:0 8px;background:color-mix(in oklab,var(--primary) 25%,transparent);color:var(--foreground);font-size:var(--text-xs)}
.nkd-br-card .nkd-br-head .nkd-br-icon.start:hover{background:color-mix(in oklab,var(--primary) 50%,transparent)}
@container (max-width:430px){.nkd-br-card:is(:hover,:focus-within) .nkd-br-head .nkd-br-icon.start{padding:0 6px}.nkd-br-icon.start span{display:none}.nkd-br-card:hover .nkd-br-head{gap:4px}.nkd-br-card:hover .nkd-br-head .nkd-br-deltas{display:none}}
.nkd-br-pop{position:fixed;z-index:1100;width:260px;padding:12px;border-radius:var(--radius-lg);background:var(--popover);color:var(--foreground);box-shadow:var(--shadow-lg);pointer-events:none;font-size:var(--text-xs);line-height:var(--text-xs--line-height)}
.nkd-br-pop[hidden]{display:none}
.nkd-br-pop img{display:block;width:100%;max-height:260px;object-fit:contain;margin-bottom:8px;border-radius:var(--radius-md);outline:1px solid var(--border);outline-offset:-1px}
.nkd-br-pop .t{font-weight:var(--font-weight-medium);font-size:var(--text-sm)}
.nkd-br-pop .m{color:var(--muted-foreground)}
.nkd-br-pop .mono{font-family:ui-monospace,Consolas,monospace}
.nkd-br-pop .hint{margin-top:6px}
.nkd-br-pop .nkd-br-chg{margin-top:6px}
.nkd-br-mark{flex:none;display:grid;place-items:center;color:var(--muted-foreground)}
.nkd-br-mark.warn{color:var(--warning)}
.nkd-br-chg{display:flex;flex-direction:column;gap:2px;margin:6px 0 0;padding:0;list-style:none;font-size:var(--text-xs);line-height:var(--text-xs--line-height)}
.nkd-br-chg li{display:flex;gap:6px;min-width:0}
.nkd-br-chg .k{flex-shrink:0;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--muted-foreground)}
.nkd-br-chg .v{min-width:0;overflow-wrap:anywhere}
.nkd-br-chg .more{color:var(--muted-foreground)}
.nkd-br del,.nkd-br-pop del,.nkd-br-dialog del{background:color-mix(in oklab,var(--destructive) 20%,transparent);color:inherit;text-decoration:none}
.nkd-br ins,.nkd-br-pop ins,.nkd-br-dialog ins{background:color-mix(in oklab,var(--success) 20%,transparent);color:inherit;text-decoration:none}
.nkd-br-thumbs{display:flex;gap:6px;margin-top:8px;padding-bottom:2px;overflow-x:auto}
.nkd-br-th{position:relative;flex:0 0 auto;width:56px;height:70px;padding:0;display:grid;place-items:center;overflow:hidden;border:2px solid transparent;border-radius:var(--radius-md);background:var(--secondary);color:var(--muted-foreground);font-size:var(--text-xs);cursor:pointer}
.nkd-br-th img{width:100%;height:100%;object-fit:cover;display:block}
.nkd-br-th.sel{border-color:var(--primary)}
.nkd-br-th.cmp::after{content:"A";position:absolute;top:2px;left:2px;padding:0 4px;border-radius:var(--radius-sm);background:var(--primary);color:var(--primary-foreground,white);font-size:var(--text-xs)}
.nkd-br-th.error{color:var(--destructive)}
.nkd-br-th.running span,.nkd-br-th.queued span{animation:nkd-br-pulse 1.2s ease-in-out infinite}
@keyframes nkd-br-pulse{50%{opacity:.35}}
.nkd-br-seed{margin-top:6px;font-size:var(--text-xs);line-height:var(--text-xs--line-height);font-family:ui-monospace,Consolas,monospace;color:var(--muted-foreground)}
.nkd-br-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.nkd-br-btn{display:inline-flex;align-items:center;gap:6px;min-height:28px;padding:0 12px;border:0;border-radius:var(--radius-md);background:var(--secondary);color:var(--foreground);cursor:pointer;font:inherit;font-size:var(--text-xs)}
.nkd-br-btn:hover:not(:disabled){background:color-mix(in oklab,var(--secondary) 80%,transparent)}
.nkd-br-btn:disabled{opacity:.5;cursor:default}
.nkd-br-btn.primary{background:var(--primary);color:var(--primary-foreground,white)}
.nkd-br-btn.primary:hover:not(:disabled){background:color-mix(in oklab,var(--primary) 90%,transparent)}
.nkd-br-btn.warn{background:none;box-shadow:inset 0 0 0 1px var(--warning);color:var(--warning)}
.nkd-br-foot{padding:8px 12px;border-top:1px solid var(--border);font-size:var(--text-xs);line-height:var(--text-xs--line-height);color:var(--muted-foreground)}
.nkd-br-dialog{margin:auto;width:min(460px,94vw);max-height:90vh;padding:0;border:0;border-radius:var(--radius-xl);background:var(--popover);color:var(--foreground);box-shadow:var(--shadow-lg);font-size:var(--text-sm);line-height:var(--text-sm--line-height)}
.nkd-br-dialog.wide{width:min(940px,94vw)}
.nkd-br-dialog::backdrop{background:color-mix(in oklab,var(--background) 60%,transparent)}
.nkd-br-dialog *{box-sizing:border-box}
.nkd-br-dhead{display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid var(--border);font-weight:var(--font-weight-medium)}
.nkd-br-dhead span{flex:1}
.nkd-br-dbody{display:flex;flex-direction:column;gap:12px;padding:16px;overflow:auto;max-height:calc(90vh - 110px)}
.nkd-br-dbody p{margin:0;color:var(--muted-foreground)}
.nkd-br-dbody h4{margin:4px 0 0;font-size:var(--text-sm);font-weight:var(--font-weight-medium);color:var(--muted-foreground)}
.nkd-br-dfoot{display:flex;justify-content:flex-end;gap:8px;padding:12px 16px;border-top:1px solid var(--border)}
.nkd-br-dfoot:empty{display:none}
.nkd-br-dialog .nkd-br-icon{border:0}
.nkd-br-dialog .nkd-br-btn{min-height:32px}
.nkd-br-dialog .nkd-br-btn:focus-visible,.nkd-br-dialog .nkd-br-icon:focus-visible{outline:2px solid var(--ring);outline-offset:1px}
.nkd-br-dialog.review{width:min(640px,94vw)}
.nkd-br-dialog.review[open]{display:flex;flex-direction:column}
.nkd-br-dialog.review .nkd-br-dbody{flex:1;min-height:0;gap:16px}
.nkd-br-dialog.review .why{color:var(--foreground);overflow-wrap:anywhere}
.nkd-br-dialog.review .sum{margin-top:-12px}
.nkd-br-dialog.review section{display:flex;flex-direction:column;gap:8px}
.nkd-br-dialog.review h4{display:flex;align-items:center;gap:6px;margin:0}
.nkd-br-dialog.review ul{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}
.nkd-br-dialog.review li{padding:8px 12px;border-radius:var(--radius-md);background:var(--secondary)}
.nkd-br-dialog.review .n{display:flex;align-items:baseline;gap:8px;min-width:0;overflow-wrap:anywhere}
.nkd-br-dialog.review .n b{font-weight:var(--font-weight-medium)}
.nkd-br-dialog.review .removed .n b{text-decoration:line-through}
.nkd-br-dialog.review .n small,.nkd-br-dialog.review dt,.nkd-br-dialog.review .to{color:var(--muted-foreground);font-size:var(--text-xs)}
.nkd-br-dialog.review dl{display:grid;grid-template-columns:minmax(0,120px) minmax(0,1fr);gap:4px 12px;align-items:baseline;margin:6px 0 0}
.nkd-br-dialog.review dt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nkd-br-dialog.review dd{margin:0;max-height:160px;overflow:auto;overflow-wrap:anywhere;white-space:pre-wrap}
.nkd-br-dialog.review dd del,.nkd-br-dialog.review dd ins{padding:0 4px;border-radius:var(--radius-sm)}
.nkd-br-dialog.review .to{margin:0 6px}
.nkd-br-dialog.review .none{color:var(--muted-foreground)}
.nkd-br-note{margin:0;padding:12px 16px 0;border-top:1px solid var(--border);color:var(--muted-foreground);font-size:var(--text-xs);line-height:var(--text-xs--line-height)}
.nkd-br-note+.nkd-br-dfoot{border-top:0}
.nkd-br-code{margin:0;padding:8px 12px;border-radius:var(--radius-md);background:var(--secondary);font:var(--text-xs)/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap}
.nkd-br-check{display:flex;align-items:center;gap:8px;color:var(--muted-foreground)}
.nkd-br-pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.nkd-br-pair figure{margin:0;min-width:0}
.nkd-br-pair img{display:block;width:100%;max-height:55vh;object-fit:contain;border-radius:var(--radius-md);outline:1px solid var(--border);outline-offset:-1px}
.nkd-br-pair figcaption{margin-top:6px;font-size:var(--text-xs);color:var(--muted-foreground)}
.nkd-br-noimg{display:grid;place-items:center;aspect-ratio:1;border-radius:var(--radius-md);background:var(--secondary);color:var(--muted-foreground)}
.nkd-br-scroll{overflow-x:auto}
.nkd-br-table{width:100%;border-collapse:collapse;font-size:var(--text-xs)}
.nkd-br-table th,.nkd-br-table td{padding:6px 8px;border-bottom:1px solid var(--border);text-align:left;vertical-align:top;overflow-wrap:anywhere}
.nkd-br-table th{font-weight:var(--font-weight-medium);color:var(--muted-foreground)}
.nkd-br-table td{font-family:ui-monospace,Consolas,monospace}
.nkd-br-text{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.nkd-br-text pre{min-width:0;margin:0;padding:8px 12px;border-radius:var(--radius-md);background:var(--secondary);font:var(--text-xs)/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap}
.nkd-br-pick{display:flex;flex-direction:column;gap:6px}
.nkd-br-pick .nkd-br-btn{height:auto;padding:8px 12px;flex-direction:column;align-items:flex-start;gap:2px}
.nkd-br-pick small{color:var(--muted-foreground)}
@media (max-width:560px){.nkd-br-pair,.nkd-br-text{grid-template-columns:1fr}}
@media (prefers-reduced-motion:reduce){.nkd-br-state.spin .nkd-br-svg,.nkd-br-th.running span,.nkd-br-th.queued span{animation:none}}
`;

/* ---------------- agent channel ---------------- */

// A local agent can read the open canvas and ask to change it (see agent_routes.py). The canvas is never changed
// behind your back: a request is rehearsed on a copy first and applied whole or not at all, unsaved edits are
// asked about, and every change is kept as a version.

const MODE = { active: 0, mute: 2, bypass: 4 };
const fileOf = (tab) => String(tab.path).replace(/^workflows\//, "").split("/").pop().replace(/\.json$/i, "");
const bare = (s) => String(s).replace(/^workflows\//, "").replace(/\.json$/i, "").toLowerCase();

function findTab(name) {
  const want = bare(name), tabs = app.extensionManager.workflow?.openWorkflows || [];
  const exact = tabs.find((w) => bare(w.path) === want);
  if (exact) return exact;
  const same = tabs.filter((w) => bare(w.path).split("/").pop() === want.split("/").pop());
  return same.length === 1 ? same[0] : null;
}

const TITLE = 30;                     // height of a node's title bar, which sits above its position

const nodesOnCanvas = () => readGraph(app.rootGraph);

// The part of the canvas on screen, or null while a subgraph is open.
function viewNow() {
  const c = app.canvas;
  if (!c?.ds || (c.graph && c.graph !== app.rootGraph)) return null;
  const { scale, offset } = c.ds;
  return [-offset[0], -offset[1], c.canvas.clientWidth / scale, c.canvas.clientHeight / scale].map(Math.round);
}

// The box a node takes, title bar included. In Nodes 2.0 the element can be taller than the node says.
function boxOf(node) {
  const dom = LiteGraph.vueNodesMode && node.graph === app.rootGraph ? document.querySelector(`.lg-node[data-node-id="${node.id}"]`) : null;
  return [node.pos[0], node.pos[1] - TITLE, Math.max(node.size[0], dom?.offsetWidth || 0), Math.max(node.size[1] + TITLE, dom?.offsetHeight || 0)];
}

// Put the new nodes next to what they belong to, without covering anything: where the agent said, under `near`,
// beside the nodes they are connected to, or in the part of the canvas on screen. Nodes that were there never move.
function placeNew(graph, added, changes, find) {
  const fresh = new Set(added.map((a) => a.node)), done = [], old = graph._nodes.filter((n) => !fresh.has(n));
  // The ones with a place of their own go first, so the rest fit around them.
  const loose = ({ c, near, node }) => (c.pos ? 0 : near ? 1 : anchorOf(c.ref ?? node.id, changes, (x) => old.find((n) => n === find(x))) ? 2 : 3);
  for (const { node, c, near } of added.map((a) => [loose(a), a]).sort((a, b) => a[0] - b[0]).map((x) => x[1])) {
    const size = [node.size[0], node.size[1] + TITLE], gap = 30;
    const at = c.pos || near ? null : anchorOf(c.ref ?? node.id, changes, (x) => { const n = find(x); return n && n.graph === graph && (!fresh.has(n) || done.includes(n)) ? n : null; });
    const beside = near || at?.node, b = beside && boxOf(beside), view = viewNow();
    let want;
    if (c.pos) want = [c.pos[0], c.pos[1] - TITLE];
    else if (near || at?.steps === 0) want = [b[0], b[1] + b[3] + gap];
    else if (at) want = [at.steps > 0 ? b[0] + b[2] + 60 + (at.steps - 1) * (size[0] + 60) : b[0] + at.steps * (size[0] + 60), b[1]];
    else if (view) want = [view[0] + (view[2] - size[0]) / 2, view[1] + (view[3] - size[1]) / 2];
    else { const all = old.map(boxOf); want = all.length ? [Math.min(...all.map((r) => r[0])), Math.max(...all.map((r) => r[1] + r[3])) + gap] : [0, 0]; }
    const spot = freeSpot(want, size, [...old, ...done].map(boxOf), gap);
    node.pos = [Math.round(spot[0]), Math.round(spot[1] + TITLE)];
    done.push(node);
  }
}

// Make the changes an agent asked for on `graph`, in order: values, titles, modes, and adding, connecting and
// removing nodes. A node the agent adds can be named (`ref`) and used by later changes of the same request.
// Runs on a copy first (`live` is then the real graph: some nodes fill their lists there only), then on the canvas.
function applyChanges(graph, changes, live) {
  const applied = [], skipped = [], refs = new Map(), added = [];
  const find = (x) => (typeof x === "string" && refs.has(x) ? refs.get(x) : nodeByExecId(x, graph));
  const name = (n) => n?.title || n?.type;
  const setWidget = (node, widget, value, peer) => {
    const named = (n) => n?.widgets?.find((x) => x.name === widget), w = named(node), lists = [w, named(peer)].map((x) => x?.options?.values).filter(Array.isArray);
    if (!w) return { why: "widget not found" };
    let v = value;
    if (typeof w.value === "number") { v = Number(v); if (!Number.isFinite(v)) return { why: "not a number" }; }
    else if (typeof w.value === "boolean") v = v === true || v === "true";
    else v = String(v);
    if (lists.length && !lists.some((l) => l.includes(v))) return { why: "not one of the options", combo: true };
    w.value = v; w.callback?.(v);
    return {};
  };
  changes.forEach((c, index) => {
    const skip = (why, more) => skipped.push({ index, ...c, why, ...more });
    if (c.add) {
      const node = LiteGraph.createNode(c.add);
      if (!node) return skip("unknown node type");
      if (c.title) node.title = c.title;
      const near = c.near != null ? find(c.near) : null;
      if (c.near != null && !near) return skip("the node in near was not found");
      graph.add(node);
      added.push({ node, c, near: near?.graph === graph ? near : null });
      if (c.ref) refs.set(c.ref, node);
      for (const [widget, value] of Object.entries(c.widgets || {})) {
        const r = setWidget(node, widget, value);
        if (r.why) skipped.push({ index, add: c.add, widget, why: r.why, combo: r.combo });
      }
      applied.push({ add: c.add, ref: c.ref, id: node.id, title: name(node), set: Object.keys(c.widgets || {}) });
    } else if (c.connect) {
      const { from: f, output, to: t, input } = c.connect, from = find(f), to = find(t);
      if (!from || !to) return skip(`node not found: ${from ? t : f}`);
      if (from.graph !== to.graph) return skip("the nodes are not in the same graph");
      const oi = from.findOutputSlot?.(output) ?? -1, ii = to.findInputSlot?.(input) ?? -1;
      if (oi < 0) return skip("output not found");
      if (ii < 0) return skip("input not found");
      if (!from.connect(oi, to, ii)) return skip("the types do not match");
      applied.push({ connect: `${name(from)}.${output} to ${name(to)}.${input}` });
    } else if (c.disconnect) {
      const to = find(c.disconnect.to), ii = to?.findInputSlot?.(c.disconnect.input) ?? -1;
      if (!to || ii < 0) return skip(to ? "input not found" : `node not found: ${c.disconnect.to}`);
      to.disconnectInput(ii);
      applied.push({ disconnect: `${name(to)}.${c.disconnect.input}` });
    } else if (c.remove != null) {
      const node = find(c.remove);
      if (!node) return skip(`node not found: ${c.remove}`);
      node.graph.remove(node);
      applied.push({ remove: name(node) });
    } else {
      const node = find(c.node);
      if (!node) return skip(`node not found: ${c.node}`);
      if (c.mode) { node.mode = MODE[c.mode]; return applied.push({ node: c.node, title: name(node), mode: c.mode }); }
      if (c.title) { const was = name(node); node.title = c.title; return applied.push({ node: c.node, title: c.title, was }); }
      const r = setWidget(node, c.widget, c.value, live && nodeByExecId(c.node, live));
      if (r.why) return skip(r.why, { combo: r.combo });
      applied.push({ node: c.node, title: name(node), widget: c.widget });
    }
  });
  const kept = added.filter(({ node }) => node.graph === graph);   // a request may remove what it added
  placeNew(graph, kept, changes, find);
  for (const a of applied) if (a.add) a.pos = [...(kept.find(({ node }) => node.id === a.id)?.node.pos ?? [])];
  return { applied, skipped, ids: Object.fromEntries([...refs].map(([k, n]) => [k, n.id])) };
}

// The nodes of a copy have the ids of the real ones: some packs clean up by id, which would hit the real node.
function maskIds(copy) {
  for (const n of copy._nodes) {
    const bye = n.onRemoved;
    if (bye) n.onRemoved = function (...a) { const id = this.id; this.id = `copy:${id}`; try { return bye.apply(this, a); } finally { this.id = id; } };
  }
}

// Let the nodes of a copy stop their timers and drop their elements.
function release(copy) {
  try { copy.clear(); } catch (e) { console.warn("[NKD Branches] could not release the copy", e); }
}

// Try the whole request on a copy of the canvas that is never shown. Returns what would change, or the problems.
// A combo value the page does not know yet (a file just copied into input/) gets one refresh of the node
// definitions, what the R key does, before it counts as unknown.
async function rehearse(changes) {
  const run = () => {
    const copy = new app.rootGraph.constructor();
    try { return attempt(copy); } finally {
      release(copy);
    }
  };
  const attempt = (copy) => {
    copy.configure(app.rootGraph.serialize());
    maskIds(copy);
    const before = readGraph(copy), { skipped, applied } = applyChanges(copy, changes, app.rootGraph);
    if (skipped.length) return { skipped, diff: [] };
    // Of a new node, show the values the agent chose and not every default.
    const chose = new Map(applied.filter((a) => a.add).map((a) => [String(a.id), a.set]));
    return { skipped, diff: canvasDiff(before, readGraph(copy)).map((n) => (n.what === "added" ? { ...n, rows: n.rows.filter((r) => r.what !== "value" || chose.get(n.id)?.includes(r.key)) } : n)) };
  };
  let r = run();
  if (r.skipped.some((s) => s.combo)) { await app.refreshComboInNodes?.().catch(() => {}); r = run(); }
  return { diff: r.diff, problems: r.skipped.map(({ combo, ...s }) => s) };
}

const graphNow = async () => { try { return await app.graphToPrompt(); } catch { return { workflow: app.rootGraph.serialize(), output: {} }; } };

const MODE_NAME = { active: "Active", mute: "Muted", bypass: "Bypassed" };
const SECTION = [["added", "plus", "Added"], ["changed", "pencil", "Changed"], ["removed", "minus", "Removed"]];
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

// One value before and after. Long texts show only what changed, with a few words around it.
function beforeAfter(r) {
  const show = (v) => (r.what === "mode" ? MODE_NAME[v] : v === "" ? (r.what === "link" ? "not connected" : "empty") : v);
  if (r.from === null) return r.to === "" ? el("span", { class: "none" }, "empty") : el("span", {}, show(r.to));
  if (r.what === "value" && r.from && r.to && r.from.length + r.to.length > 60) {
    const parts = wordDiff(r.from, r.to), cut = (s, i) => (s.length <= 90 ? s : `${i ? s.slice(0, 40).replace(/\S*$/, "") : ""}…${i < parts.length - 1 ? s.slice(-40).replace(/^\S*/, "") : ""}`);
    return el("span", {}, parts.map((p, i) => (p.t === "=" ? cut(p.s, i) : el(p.t === "-" ? "del" : "ins", {}, p.s))));
  }
  return el("span", {}, el("del", { class: r.from === "" ? "none" : null }, show(r.from)), el("span", { class: "to", role: "img", "aria-label": "changes to" }, "→"), el("ins", { class: r.to === "" ? "none" : null }, show(r.to)));
}

// What canvasDiff found, as cards: nodes added, changed and removed, each with its values before and after.
function diffView(diff, nothing) {
  if (!diff.length) return [el("p", {}, nothing)];
  const card = (n) => el("li", {},
    el("div", { class: "n" }, el("b", {}, n.was || n.title), n.type !== n.title && !n.was ? el("small", {}, n.type) : null, n.twice && n.what !== "added" ? el("small", {}, `#${n.id}`) : null),
    n.rows.length ? el("dl", {}, n.rows.map((r) => [el("dt", { title: r.key }, r.key), el("dd", {}, beforeAfter(r))])) : null);
  const total = SECTION.map(([what]) => [what, diff.filter((n) => n.what === what).length]).filter(([, n]) => n);
  return [el("p", { class: "sum" }, `${total.map(([what, n], i) => (i ? `${n} ${what}` : `${plural(n, "node")} ${what}`)).join(", ")}.`),
    ...SECTION.map(([what, icon, title]) => {
      const list = diff.filter((n) => n.what === what);
      return list.length ? el("section", { class: what }, el("h4", {}, pi(icon), title), el("ul", {}, list.map(card))) : null;
    }).filter(Boolean)];
}

function confirmAgent(d, diff) {
  return new Promise((resolve) => {
    const dlg = dialog("An agent wants to change this workflow");
    dlg.el.classList.add("review");
    let choice = null;
    dlg.el.addEventListener("close", () => resolve(choice));
    if (d.reason) dlg.body.append(el("p", { class: "why" }, d.reason));
    dlg.body.append(...diffView(diff, "Every value it asks for is already set."));
    dlg.el.insertBefore(el("p", { class: "nkd-br-note" }, `“${fileOf(activeWorkflow())}” has unsaved edits. They are kept as a version first, so you can go back.`), dlg.foot);
    const pick = (v) => () => { choice = v; dlg.close(); };
    dlg.foot.append(el("button", { type: "button", class: "nkd-br-btn", onclick: () => dlg.close() }, "Decline"),
      el("button", { type: "button", class: "nkd-br-btn", onclick: pick("tab") }, "Apply in a new tab"),
      el("button", { type: "button", class: "nkd-br-btn primary", onclick: pick("here") }, "Apply here"));
  });
}

// A copy of the open canvas in a new tab, so the agent's change does not touch what you have not saved.
async function openCopy(tab) {
  const wf = app.extensionManager.workflow;
  if (!wf?.createTemporary) throw Error("This ComfyUI cannot open a new tab.");
  const data = app.rootGraph.serialize();
  muteSync = true;
  try { await app.loadGraphData(data, true, true, wf.createTemporary(`${fileOf(tab)} (agent).json`, data)); } finally { muteSync = false; }
  await syncActive();
}

// The tab a request is about, or the answer that says why it cannot be used.
function agentTab(d) {
  const tab = d.workflow ? findTab(d.workflow) : activeWorkflow();
  if (!tab) return { no: { status: "not_open", message: `“${d.workflow}” is not open in ComfyUI. Edit the file instead, or ask the user to open it.` } };
  if (tab !== activeWorkflow()) return { no: { status: "not_active", message: `“${d.workflow}” is open in a background tab. Ask the user to switch to it.` } };
  return { tab };
}

function readCanvas(d) {
  const { tab, no } = agentTab(d);
  if (no) return no;
  const nodes = nodesOnCanvas();
  return { status: "ok", workflow: `${fileOf(tab)}.json`, canvas: canvasMark(nodes), unsaved: !!tab.isModified, view: viewNow(), nodes };
}

const stale = (why) => ({ status: "stale", canvas: canvasMark(nodesOnCanvas()), message: `${why} Nothing was changed. Read the canvas again and prepare the request on what it has now.` });

async function handleAgent(d) {
  const { tab, no } = agentTab(d);
  if (no) return no;
  if (state.error) return { status: "error", message: `The history of this workflow could not be opened, so nothing was changed. ${state.error}` };
  const mark = canvasMark(nodesOnCanvas());
  if (d.canvas && d.canvas !== mark) return stale("The canvas has changed since you read it.");
  const { problems, diff } = await rehearse(d.changes);
  if (problems.length) return { status: "rejected", applied: [], skipped: problems, canvas: mark, message: `Nothing was changed: ${plural(problems.length, "problem")} found. Fix the request and send it whole again.` };
  let where = "here";
  if (tab.isModified) {
    where = await confirmAgent(d, diff);
    if (!where) return { status: "rejected", applied: [], skipped: [], canvas: mark, message: "The user declined the change." };
    if (tab !== activeWorkflow()) return stale("The user switched to another workflow.");
  }
  const moved = "The canvas changed while the request was waiting.";
  if (canvasMark(nodesOnCanvas()) !== mark) return stale(moved);
  if (where === "tab") await openCopy(tab);
  const live = activeWorkflow();
  const before = await graphNow();
  if (live !== activeWorkflow() || (where === "here" && canvasMark(nodesOnCanvas()) !== mark)) return stale(moved);
  let done, broke = null;
  try { done = applyChanges(app.rootGraph, d.changes); } catch (e) { broke = e; }
  if (broke || done.skipped.length) {   // it worked on the copy but not here: put the canvas back as it was
    muteSync = true;
    try { await app.loadGraphData(before.workflow, false, false, live); } finally { muteSync = false; }
    await syncActive();
    return { status: broke ? "error" : "rejected", applied: [], skipped: done?.skipped ?? [], canvas: canvasMark(nodesOnCanvas()), message: `The change failed halfway and was undone.${broke ? ` ${broke.message || broke}` : ""}` };
  }
  const { ids } = done, applied = done.applied.map(({ set, ...a }) => a);
  let tree = current;
  if (!tree) {
    tree = newTree((live.filename || "Untitled").replace(/\.json$/i, ""));
    trees.set(tree.id, tree); link(tree); current = tree; remember(tree, live, app.rootGraph.id);
  }
  const marked = (wf) => ({ ...wf, extra: { ...wf.extra, [MARK]: { tree: tree.id } } });
  let from = cursors.get(live) ?? tree.cursor ?? null;
  if (before.workflow.nodes?.length && !isRecorded(tree, before.workflow))   // what the canvas had, so the change can be undone
    from = addSnapshot(tree, { from, prompt: before.output, workflow: marked(before.workflow), name: "Before an agent change" }).id;
  app.rootGraph.setDirtyCanvas?.(true, true);
  track(live);
  const after = await graphNow();
  const v = addAgent(tree, { from, prompt: after.output, workflow: marked(after.workflow), reason: d.reason });
  cursors.set(live, v.id); tree.cursor = v.id; tree.pending = null;
  save(tree); render();
  toast("info", `An agent changed “${fileOf(tab)}”`, `${plural(applied.length, "change")}${d.reason ? `: ${d.reason}` : ""}. It is saved as ${v.no}.`);
  return { status: "applied", applied, skipped: [], ids, version: label(v), where, canvas: canvasMark(nodesOnCanvas()) };
}

async function onAgent(d) {
  let answer;
  try { answer = d.read ? readCanvas(d) : await handleAgent(d); } catch (e) { console.error("[NKD Branches]", e); answer = { status: "error", message: e.message || String(e) }; }
  await api.fetchApi(`/nkd-branches/agent/${d.id}/result`, { method: "POST", body: JSON.stringify(answer) });
}

/* ---------------- structure and outside changes ---------------- */

let shape = null, quick = null;      // node fingerprint of the canvas, and a cheap check that something moved

function resetShape() {
  const g = app.rootGraph;
  shape = g ? shapeOf(g.serialize()) : null;
  quick = g ? `${g._nodes?.length}/${g.last_node_id}` : null;
}

// Adding or deleting a node branches the tree right away; edits before the next run fold into that branch.
async function watchShape() {
  const g = app.rootGraph;
  if (!g || app.configuringGraph) return;
  const q = `${g._nodes?.length}/${g.last_node_id}`;
  if (q === quick) return;
  const next = shapeOf(g.serialize()), tree = current;
  if (next === shape) { quick = q; return; }
  if (!tree?.versions.length) { shape = next; quick = q; return; }
  let data;
  try { data = await app.graphToPrompt(); } catch { return; } // mid-edit and not convertible: look again next tick
  if (tree !== current || app.configuringGraph) return;
  shape = next; quick = q;
  const workflow = { ...data.workflow, extra: { ...data.workflow.extra, [MARK]: { tree: tree.id } } };
  if (!noteStructure(tree, { from: cursors.get(activeWorkflow()) ?? tree.cursor ?? null, mode: versioning(), prompt: data.output, workflow })) return;
  save(tree); render();
}

const PROPOSAL = / \((?:propuesta|proposal)[^)]*\)(?=\.json$)/i;
const seenFiles = new Map();         // workflow file → "modified:size" when last looked at
let watching = false;

// The API prompt of a saved workflow, made the way a run would: needed to compare it and search its text.
async function promptOfFile(data) {
  try {
    const g = new app.rootGraph.constructor();
    g.configure(structuredClone(data));
    return (await app.graphToPrompt(g)).output;
  } catch (e) { console.warn("[NKD Branches] could not build the prompt of an outside change", e); return {}; }
}

async function checkFile(tree, path, proposal) {
  const res = await api.getUserData(`workflows/${path}`);
  if (!res.ok) return;
  const data = await res.json(), key = workflowKey(data);
  const known = (tree.ext ||= {})[path];
  if (key === known) return;
  if (!proposal) {
    const tab = app.extensionManager.workflow?.openWorkflows?.find((w) => w.path === `workflows/${path}`);
    let saved = null; // what the canvas last saved or loaded from this file
    try { saved = tab?.originalContent ? workflowKey(JSON.parse(tab.originalContent)) : null; } catch { /* unreadable: treat as outside */ }
    if (known === undefined || saved === key) { tree.ext[path] = key; save(tree); return; } // first look, or ComfyUI saved it
  }
  tree.ext[path] = key;
  const workflow = { ...data, extra: { ...data.extra, [MARK]: { tree: tree.id } } };
  addExternal(tree, { from: tree.cursor ?? null, prompt: await promptOfFile(data), workflow, file: path, proposal });
  save(tree); if (tree === current) render();
  const open = app.extensionManager.workflow?.openWorkflows?.find((w) => w.path === `workflows/${path}`);
  toast("info", proposal ? "Proposal saved" : "Workflow changed outside the canvas",
    `“${path}” is now a version in “${tree.name}”.${open?.isModified ? " Your open canvas has unsaved edits and was not touched." : ""}`);
}

async function watchFiles() {
  if (watching || document.hidden) return;
  watching = true;
  try {
    const index = await readIndex(), owner = new Map();
    for (const [id, e] of Object.entries(index)) for (const p of e.paths || []) owner.set(p.replace(/^workflows\//, ""), id);
    if (!owner.size) return;
    for (const f of await api.listUserDataFullInfo("workflows")) {
      const path = f.path.replace(/\\/g, "/"), proposal = PROPOSAL.test(path);
      const id = owner.get(proposal ? path.replace(PROPOSAL, "") : path);
      const stamp = `${f.modified}:${f.size}`;
      if (!id || seenFiles.get(path) === stamp) continue;
      seenFiles.set(path, stamp);
      const tree = await loadTree(id);
      if (tree) await checkFile(tree, path, proposal);
    }
  } finally { watching = false; }
}

/* ---------------- registration ---------------- */

app.registerExtension({
  name: "NKD.Branches",
  settings: [
    { id: SET_MODE, category: ["NKD", "Branches", "Versioning"], name: "Versioning", type: "combo", options: ["Automatic", "Checkpoints"], defaultValue: "Automatic",
      tooltip: "Automatic: any change except the seed creates a new version. Checkpoints: runs collect in an open checkpoint until you save it." },
    { id: SET_SEED, category: ["NKD", "Branches", "Seed"], name: "Seed when continuing", type: "combo", options: ["Ask", "Keep seed", "New seed"], defaultValue: "Ask",
      tooltip: "What Open in new tab does with the seed of the result you open." },
  ],
  async setup() {
    console.log(`[NKD Branches] rev ${REV}`);
    document.head.append(el("style", { id: "nkd-branches-css" }, CSS));
    root = el("div", { class: "nkd-br" });
    pop = el("div", { class: "nkd-br-pop", hidden: true, role: "tooltip" });
    document.body.append(pop);
    new ResizeObserver(() => drawGraph()).observe(root);
    root.addEventListener("scroll", hidePop, true);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") root.querySelectorAll(".nkd-br-menu[open]").forEach((m) => { m.open = false; m.querySelector("summary").focus(); }); });
    document.addEventListener("click", (e) => { if (!e.target.closest?.(".nkd-br-menu")) root.querySelectorAll(".nkd-br-menu[open]").forEach((m) => (m.open = false)); });
    app.extensionManager.registerSidebarTab({
      id: "nkd-branches", icon: "nkd-br-tab-icon", title: "Branches", tooltip: "Branches: generation history", type: "custom",
      // The container may not be in the page yet when this runs: paint on the next tick.
      render: (container) => { container.style.height = "100%"; container.append(root); mountedAt = Date.now(); render(); },
    });

    const original = api.queuePrompt;
    api.queuePrompt = async function (number, data, ...rest) {
      const tab = activeWorkflow();
      const res = await original.call(this, number, data, ...rest);
      // Send first, record after: the history never delays or breaks a queue.
      if (res?.prompt_id && data?.output && data?.workflow) record(data, res.prompt_id, tab).catch(fail);
      return res;
    };
    for (const name of ["execution_start", "executed", "execution_success", "execution_error", "execution_interrupted"])
      api.addEventListener(name, (e) => onEvent(name, e));
    setInterval(() => { if (current && root?.isConnected) render(); }, 60000); // relative times
    api.addEventListener("nkd_branches.agent", (e) => void onAgent(e.detail).catch(fail));
    setInterval(() => watchShape().catch(fail), 1500);
    let told = "";                     // a failure that repeats is announced once
    const follow = () => syncActive().then(() => { told = ""; }, (e) => { if (told !== e.message) fail(e); told = e.message; });
    setInterval(() => { if (!muteSync && signature() !== seen) void follow(); }, 400);
    setInterval(() => watchFiles().catch((e) => console.warn("[NKD Branches]", e)), 5000);
    await follow();
    resetShape();
  },
  afterConfigureGraph() {
    resetShape();   // the panel follows on its own: the active tab is not the new one yet at this point
  },
});
