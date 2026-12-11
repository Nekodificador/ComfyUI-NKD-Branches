// 😺NKD Branches: branchable generation history per workflow.
// Rewrite of Branches v0.1.1 (MIT, Branches contributors); see LICENSE-Branches-MIT.
import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { addExternal, addSnapshot, isRecorded, chainBetween, changeKind, differences, findResult, findVersion, label, lanes, activeBranches, mergeVersions, migrateV1, newTree, noteStructure, origin, placeRun, promptOf, shapeOf, summarizeChanges, uid, validateTree, wordDiff, workflowKey, workflowOf } from "./lib/core.js";

const REV = "0.8.0";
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
let state = { loading: false, error: "" };  // loading or failing to open the linked tree
let root = null;                    // panel root element (kept across sidebar re-mounts)
let compareA = null;
let mergeFrom = null;               // version id chosen as the start of a merge
let filter = "";
let pop = null;
let mountedAt = 0;                     // hover card shown beside the sidebar
const expanded = new Set(), picked = new Map();
const folds = new Map();            // tree id → { open: branches unfolded in the panel, cur: version the canvas continues from }

const setting = (id) => app.extensionManager.setting.get(id);
const activeWorkflow = () => app.extensionManager.workflow?.activeWorkflow;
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

async function loadTree(id) {
  if (trees.has(id)) return trees.get(id);
  if (!/^[\da-f-]{36}$/i.test(id)) return null;
  const res = await api.getUserData(`${DIR}/${id}.json`);
  if (!res.ok) return null;
  const tree = validateTree(await res.json());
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
  }).catch((e) => fail(Error(`Could not save the tree: ${e.message}. Use Export to keep a copy.`)));
  return flushing;
}
async function readIndex() {
  const res = await api.getUserData(`${DIR}/index.json`);
  return res.ok ? await res.json() : {};
}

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
  activeWorkflow()?.changeTracker?.checkState();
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

async function syncActive() {
  const graph = app.rootGraph, tab = activeWorkflow(), mark = markerOf(graph);
  state = { loading: !!mark?.tree && !trees.has(mark.tree), error: "" };
  if (state.loading) render();
  let tree = null;
  try { tree = mark?.tree ? await loadTree(mark.tree) : null; } catch (e) { state = { loading: false, error: e.message || String(e) }; current = null; render(); throw e; }
  state.loading = false;
  if (!tree) {
    tree = await findLinked(tab, graph?.id);
    // Marker in memory only: opening a workflow must not mark it as modified.
    if (tree && graph) (graph.extra ||= {})[MARK] = { tree: tree.id };
  }
  if (tree) remember(tree, tab, graph?.id);
  current = tree;
  render();
}

/* ---------------- capture ---------------- */

async function record(data, promptId, workflowTab) {
  const mark = data.workflow?.extra?.[MARK];
  let tree = mark?.tree ? await loadTree(mark.tree) : null;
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
function nodeByExecId(execId) {
  let graph = app.rootGraph, node = null;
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
  activeWorkflow()?.changeTracker?.checkState();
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
  activeWorkflow()?.changeTracker?.checkState();
  save(tree); render();
  toast(changed ? "success" : "info", `Values of ${label(version)} applied`,
    `${changed ? `${changed} value${changed === 1 ? "" : "s"} changed` : "The canvas already had these values"}${missing ? `, ${missing} node${missing === 1 ? " is" : "s are"} not on this canvas` : ""}. Ctrl+Z undoes it.`);
}

// Replace the open canvas with a version, nodes included. Edits that were never run are kept as a version first,
// (loading a graph clears the canvas undo history, so that copy is the way back).
async function restoreHere(tree, version, result) {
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
  tree.cursor = cursor; tree.pending = null;
  if (result && { "New seed": 1 }[setting(SET_SEED)]) restoreSeeds(result.seeds, false);
  tab.changeTracker?.checkState();
  save(tree); render();
  toast("success", `Restored ${label(version)}`, kept ? `Your edits that were never run are kept as ${kept}.` : "The canvas you had is already saved in the tree.");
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
    if (done) return; done = true;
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

// "+1 −1 ~3": how many nodes or values were added, removed and changed, readable without opening the version.
function deltas(v, nodesOnly = false) {
  if (!v.parent || !v.changes.length) return null;
  const s = summarizeChanges(v.changes), parts = [["add", "added"], ["del", "removed"], ["chg", "changed"]].filter(([k]) => s[k] && (!nodesOnly || k !== "chg"));
  if (!parts.length) return null;
  const text = parts.map(([k, w]) => `${s[k]} ${w}`).join(", ");
  return el("span", { class: "nkd-br-deltas", title: text, "aria-label": text }, parts.map(([k]) => el("span", { class: k }, `${GLYPH[k]}${s[k]}`)));
}

function changeList(v) {
  if (!v.parent) return el("ul", { class: "nkd-br-chg" }, el("li", {}, el("span", { class: "k" }, "Root"), el("span", {}, "first generation of this tree")));
  if (!v.changes.length) return null;
  return el("ul", { class: "nkd-br-chg" }, v.changes.slice(0, 6).map((c) => el("li", { class: changeKind(c) },
    el("span", { class: "g", "aria-hidden": "true" }, GLYPH[changeKind(c)]),
    el("span", { class: "k" }, `${c.title}${c.key ? ": " + c.key : ""}`),
    el("span", { class: "v" }, c.what ? c.what : c.del ? [c.del.map((x) => [el("del", {}, x), " "]), c.ins.map((x) => [el("ins", {}, "+ " + x), " "])] : `${c.from} → ${c.to}`))),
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

// The whole tree at once: one column per branch, one row per version (newest on top), forks drawn as curves.
function openMap(tree) {
  const d = dialog(`Map of ${tree.name}`, true);
  d.el.classList.add("map");
  const vs = [...tree.versions].sort((a, b) => b.created - a.created);
  const first = new Map();
  for (const v of tree.versions) first.set(v.branch, Math.min(first.get(v.branch) ?? Infinity, v.created));
  const order = [...first].sort((a, b) => a[1] - b[1]).map(([b]) => b);
  const CW = order.length > 30 ? 20 : 26, RH = 22, GUTTER = 64, TOP = 16;
  const col = new Map(order.map((b, i) => [b, i])), row = new Map(vs.map((v, i) => [v.id, i]));
  const X = (v) => GUTTER + col.get(v.branch) * CW + CW / 2, Y = (v) => TOP + row.get(v.id) * RH + RH / 2;
  const NSV = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NSV, "svg");
  svg.setAttribute("width", GUTTER + order.length * CW + 16); svg.setAttribute("height", TOP + vs.length * RH + 16);
  svg.setAttribute("role", "group"); svg.setAttribute("aria-label", "Versions of the tree");
  const add = (tag, attrs, text) => { const n = document.createElementNS(NSV, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text != null) n.textContent = text; svg.append(n); return n; };
  const lane = (v) => `var(--nkd-br-lane-${col.get(v.branch) % 5})`;
  // Day boundaries give the rows a sense of time.
  let day = "";
  vs.forEach((v, i) => {
    const t = new Date(v.created).toLocaleDateString(undefined, { day: "numeric", month: "short" });
    if (t === day) return;
    day = t;
    const y = TOP + i * RH;
    add("line", { x1: 0, x2: svg.getAttribute("width"), y1: y, y2: y, class: "day" });
    add("text", { x: 4, y: y + 14, class: "daylabel" }, t);
  });
  for (const v of vs) {
    const p = v.parent && findVersion(tree, v.parent);
    if (!p) continue;
    const d0 = p.branch === v.branch ? `M${X(p)} ${Y(p)} L${X(v)} ${Y(v)}` : `M${X(p)} ${Y(p)} C${X(v)} ${Y(p)} ${X(v)} ${Y(p)} ${X(v)} ${Y(v)}`;
    add("path", { d: d0, fill: "none", stroke: lane(v), "stroke-width": 1.6 });
  }
  const cursor = cursors.get(activeWorkflow()) ?? tree.cursor;
  // The popover is a top-layer sibling of the page, so it has to live inside the modal to be seen.
  d.el.append(pop);
  d.el.addEventListener("close", () => { hidePop(); document.body.append(pop); });
  const here = tree.versions.find((v) => v.id === cursor || v.results.some((r) => r.id === cursor));
  for (const v of vs) {
    const isRoot = !v.parent, start = !isRoot && findVersion(tree, v.parent)?.branch !== v.branch;
    if (v === here) add("circle", { cx: X(v), cy: Y(v), r: 9, fill: "none", stroke: "var(--primary)", "stroke-width": 2 });
    add("circle", { cx: X(v), cy: Y(v), r: isRoot || start ? 6 : 4.5, fill: v.results.length ? lane(v) : "var(--background)", stroke: lane(v), "stroke-width": 1.6, "stroke-dasharray": tree.open === v.id ? "3 2" : "none" });
    const hit = add("circle", { cx: X(v), cy: Y(v), r: 10, fill: "transparent", class: "hit", tabindex: 0, role: "button", "aria-label": `${label(v)}, ${ago(v.created)}` });
    const go = () => { d.close(); reveal(tree, v); };
    hit.addEventListener("mouseenter", () => showPop(v, hit)); hit.addEventListener("focus", () => showPop(v, hit));
    hit.addEventListener("mouseleave", hidePop); hit.addEventListener("blur", hidePop);
    hit.addEventListener("click", go);
    hit.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
  }
  for (const b of order) { // branch number above its newest point
    const tip = vs.find((v) => v.branch === b);
    add("text", { x: X(tip), y: Y(tip) - 9, class: "branchlabel", "text-anchor": "middle" }, b);
  }
  d.body.append(svg);
  d.foot.append(el("span", { class: "m" }, "Filled dot: has results. Hollow: not run yet. Ring: where the canvas is."));
  d.body.addEventListener("scroll", hidePop);
}

// Bring a version's card into view in the panel.
function reveal(tree, v) {
  expanded.add(v.id);
  foldsOf(tree).open.add(v.branch);
  filter = "";
  render();
  setTimeout(() => root?.querySelector(`[data-id="${v.id}"]`)?.scrollIntoView({ block: "center" }), 120);
}

const mark = (icon, text, tone = "") => el("span", { class: `nkd-br-mark ${tone}`, title: text, role: "img", "aria-label": text }, pi(icon));

function foldsOf(tree, cursorId) {
  let st = folds.get(tree.id);
  if (!st) folds.set(tree.id, st = { open: new Set(), cur: null });
  const cur = cursorId && tree.versions.find((v) => v.id === cursorId || v.results.some((r) => r.id === cursorId));
  if (cur && cur.id !== st.cur) { st.cur = cur.id; st.open.add(cur.branch); }
  return st;
}

// One row for a run of versions of an older branch. The chips are what started the branch.
function branchRow(tree, branch, run, isOpen) {
  const first = tree.versions.filter((v) => v.branch === branch).reduce((a, b) => (b.created < a.created ? b : a)), from = findVersion(tree, first.parent);
  return el("button", { type: "button", class: "nkd-br-branch", "aria-expanded": String(isOpen), "data-ids": run.map((v) => v.id).join(","),
    title: `Branch ${branch}${from ? `, started from ${from.no}` : ""}`,
    onclick: () => { isOpen ? foldsOf(tree).open.delete(branch) : foldsOf(tree).open.add(branch); hidePop(); render(); } },
    pi(isOpen ? "chevron-down" : "chevron-right"), el("span", { class: "b" }, el("span", { class: "w" }, "Branch "), branch), deltas(first, true),
    el("span", { class: "m" }, `${run.length} ${run.length === 1 ? "point" : "points"}`));
}

function card(tree, v, cursorId) {
  const r = v.results.find((x) => x.id === picked.get(v.id)) || v.results.at(-1);
  const isCur = v.id === cursorId || v.results.some((x) => x.id === cursorId), isOpen = tree.open === v.id, isExp = expanded.has(v.id);
  const name = el("span", { class: "nkd-br-name", title: "Double-click to name" }, el("b", { class: "nkd-br-no" }, v.no), v.name ? ` ${v.name}` : "");
  name.addEventListener("dblclick", (e) => { e.stopPropagation(); rename(tree, v, name); });
  const failed = v.results.some((x) => x.status === "error"), busy = v.results.some((x) => x.status === "running" || x.status === "queued");
  const head = el("div", { class: "nkd-br-head" }, name, deltas(v),
    v.results.length > 1 ? el("span", { class: "nkd-br-count", title: `${v.results.length} results` }, `×${v.results.length}`) : null,
    busy ? el("span", { class: "nkd-br-state spin", title: "Generating" }, pi("loader-circle")) : failed ? el("span", { class: "nkd-br-state err", title: "A run failed" }, pi("triangle-alert")) : null,
    v.external ? mark(v.proposal ? "copy" : "pencil", v.proposal ? `Proposal: ${v.file}` : `Changed outside the canvas: ${v.file}`) : null,
    isOpen ? mark("bookmark", "Open checkpoint: new runs join it", "warn") : isCur ? el("span", { class: "nkd-br-now", title: "Where the canvas is", role: "img", "aria-label": "Where the canvas is" }) : null,
    el("button", { type: "button", class: "nkd-br-icon star", "aria-label": `Restore ${label(v)} on this canvas`, title: "Replace this canvas with this version",
      onclick: (e) => { e.stopPropagation(); restoreHere(tree, v, r).catch(fail); } }, pi("history")),
    el("button", { type: "button", class: `nkd-br-icon star${v.favorite ? " on" : ""}`, "aria-pressed": String(v.favorite), "aria-label": v.favorite ? "Remove from favorites" : "Add to favorites",
      onclick: (e) => { e.stopPropagation(); v.favorite = !v.favorite; save(tree); render(); } }, pi("star", v.favorite)));
  head.addEventListener("mouseenter", () => { if (!isExp) showPop(v, c); });
  head.addEventListener("mouseleave", hidePop);
  const c = el("article", { class: `nkd-br-card${isCur ? " cur" : ""}${isOpen ? " open" : ""}${isExp ? " exp" : ""}`, "data-id": v.id, tabindex: 0 }, head);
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
  return p && p.branch !== v.branch ? el("div", { class: "m" }, `Starts branch ${v.branch}, from ${p.no}`) : null;
}

function showPop(v, anchor) {
  if (!pop) return;
  const r = v.results.find((x) => x.id === picked.get(v.id)) || v.results.at(-1), img = bestImage(r);
  pop.replaceChildren(...[
    img ? el("img", { src: img.thumb ? thumbURL(img.thumb) : viewURL(img), alt: "" }) : null,
    el("div", { class: "t" }, label(v)),
    deltas(v),
    startsBranch(v),
    el("div", { class: "m" }, `${ago(v.created)}, ${v.results.length} result${v.results.length === 1 ? "" : "s"}${r ? `, ${STATUS[r.status] || r.status}` : ""}`),
    r?.seeds.length ? el("div", { class: "m mono" }, r.seeds.map((s) => `${s.key} ${s.value}`).join(", ")) : null,
    changeList(v),
    el("div", { class: "m hint" }, anchor.closest?.("dialog") ? "Click to find it in the panel" : "Click to see all results and actions")].filter(Boolean));
  pop.hidden = false;
  const side = root.getBoundingClientRect(), a = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  // In the map the card sits beside the point; in the panel it sits beside the sidebar.
  const beside = anchor.closest?.("dialog") ? (a.right + 12 + w > innerWidth - 8 ? a.left - w - 12 : a.right + 12) : side.left < innerWidth / 2 ? side.right + 8 : side.left - w - 8;
  pop.style.left = `${beside}px`;
  pop.style.top = `${Math.max(8, Math.min(a.top, innerHeight - h - 8))}px`;
}
function hidePop() { if (pop) pop.hidden = true; }

function applyFilter() {
  if (!root || !current) return;
  // A search shows matches from every branch, with no rows; without one, old branches stay folded.
  for (const b of root.querySelectorAll(".nkd-br-branch")) b.hidden = !!filter;
  for (const run of root.querySelectorAll(".nkd-br-run")) run.hidden = !filter && run.dataset.open !== "true";
  for (const c of root.querySelectorAll(".nkd-br-card")) {
    const v = findVersion(current, c.dataset.id);
    c.hidden = !!filter && !`${label(v)} ${JSON.stringify(Object.keys(v.prompt || {}).length ? v.prompt : v.workflow.nodes.map((n) => n.widgets_values))}`.toLowerCase().includes(filter);
  }
  drawGraph();
}

// The newest branches get a lane each; everything older shares the first lane. The map shows them all apart.
function drawGraph() {
  const hist = root?.querySelector(".nkd-br-history"), svg = hist?.querySelector("svg");
  if (!svg || !current) return;
  const { lane, count } = lanes(current.versions);
  const w = Math.max(26, count * 14 + 14), NS = svg.namespaceURI;
  hist.style.paddingLeft = w + "px";
  svg.setAttribute("width", w); svg.setAttribute("height", hist.scrollHeight); svg.replaceChildren();
  const cards = new Map([...hist.querySelectorAll(".nkd-br-card")].filter((c) => !c.hidden && !c.closest(".nkd-br-run[hidden]")).map((c) => [c.dataset.id, c]));
  // A version inside a folded row is drawn on that row, so the line through the history never breaks.
  const rows = new Map();
  for (const r of hist.querySelectorAll(".nkd-br-branch")) if (!r.hidden) for (const id of r.dataset.ids.split(",")) rows.set(id, r);
  const x = (v) => 10 + lane.get(v.id) * 14;
  const y = (v) => { const c = cards.get(v.id), r = rows.get(v.id); return c ? c.offsetTop + 15 : r ? r.offsetTop + r.offsetHeight / 2 : null; };
  const color = (v) => `var(--nkd-br-lane-${lane.get(v.id) % 5})`;
  const add = (tag, a) => { const n = document.createElementNS(NS, tag); for (const k in a) n.setAttribute(k, a[k]); svg.append(n); };
  for (const v of current.versions) {
    const p = v.parent && findVersion(current, v.parent);
    if (!p || (!cards.has(v.id) && !cards.has(p.id) && rows.get(v.id) === rows.get(p.id))) continue;
    const x0 = x(p), y0 = y(p), x1 = x(v), y1 = y(v);
    if (y0 == null || y1 == null) continue;
    const dir = y1 < y0 ? -1 : 1, bend = y0 + dir * Math.min(30, Math.abs(y1 - y0));
    add("path", { d: `M${x0} ${y0} C${x1} ${y0 + dir * 18},${x1} ${y0 + dir * 18},${x1} ${bend} L${x1} ${y1}`, fill: "none", stroke: color(v), "stroke-width": 1.6, "stroke-dasharray": current.open === v.id ? "3 3" : "none" });
  }
  for (const r of hist.querySelectorAll('.nkd-br-branch[aria-expanded="false"]')) {
    const v = findVersion(current, r.dataset.ids.split(",")[0]);
    if (!v || r.hidden) continue;
    add("circle", { cx: x(v), cy: r.offsetTop + r.offsetHeight / 2, r: 2.5, fill: color(v) });
  }
  for (const v of current.versions) {
    const c = cards.get(v.id);
    if (!c) continue;
    const p = v.parent && findVersion(current, v.parent), start = p && p.branch !== v.branch;
    add("circle", { cx: x(v), cy: y(v), r: c.classList.contains("cur") ? 5.5 : start ? 4.5 : 3.5, fill: current.open === v.id ? "var(--background)" : color(v), stroke: color(v), "stroke-width": 1.6 });
    const hit = document.createElementNS(NS, "circle");
    for (const [k, val] of Object.entries({ cx: x(v), cy: y(v), r: 9, fill: "transparent", class: "hit" })) hit.setAttribute(k, val);
    hit.addEventListener("mouseenter", () => { if (!expanded.has(v.id)) showPop(v, c); });
    hit.addEventListener("mouseleave", hidePop);
    hit.addEventListener("click", () => c.click());
    svg.append(hit);
  }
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
    el("div", { class: "nkd-br-seg", role: "radiogroup", "aria-label": "Versioning" },
      el("button", { type: "button", role: "radio", "aria-checked": String(mode === "automatic"), class: mode === "automatic" ? "on" : "", onclick: setMode("automatic"),
        title: "Any change except the seed creates a new version. Same settings with a new seed add a result." }, "Automatic"),
      el("button", { type: "button", role: "radio", "aria-checked": String(mode === "checkpoints"), class: mode === "checkpoints" ? "on" : "", onclick: setMode("checkpoints"),
        title: "Runs collect in the open checkpoint. Save it when you reach something worth keeping." }, "Checkpoints")),
    el("label", { class: "nkd-br-search" }, pi("search"), el("input", { type: "search", value: filter, placeholder: "Search versions and prompts", "aria-label": "Search versions and prompts",
      oninput: (e) => { filter = e.target.value.trim().toLowerCase(); applyFilter(); } })));

  const list = el("div", { class: "nkd-br-list" });
  if (state.loading) list.append(el("div", { class: "nkd-br-empty", role: "status" }, el("p", {}, "Loading history")));
  else if (state.error) list.append(el("div", { class: "nkd-br-empty", role: "alert" }, pi("triangle-alert"), el("p", {}, "This history could not be opened."), el("p", { class: "small" }, state.error)));
  else if (!tree || !tree.versions.length) {
    list.append(el("div", { class: "nkd-br-empty" }, pi("git-branch"), el("p", {}, "Run this workflow to start its tree."),
      el("p", { class: "small" }, "Each run is kept with its settings, seed and preview. Pick a result and press Restore here to go back to it.")));
  } else {
    const cursorId = cursors.get(activeWorkflow()) ?? tree.cursor;
    const hist = el("div", { class: "nkd-br-history" }, document.createElementNS("http://www.w3.org/2000/svg", "svg"));
    // The two active branches show every point; older branches fold into one row each.
    const sorted = [...tree.versions].sort((a, b) => b.created - a.created), active = activeBranches(tree.versions), st = foldsOf(tree, cursorId);
    for (let i = 0; i < sorted.length;) {
      const v = sorted[i];
      if (active.has(v.branch)) { hist.append(card(tree, v, cursorId)); i++; continue; }
      let j = i;
      while (j < sorted.length && sorted[j].branch === v.branch) j++;
      const run = sorted.slice(i, j), isOpen = st.open.has(v.branch);
      i = j;
      hist.append(branchRow(tree, v.branch, run, isOpen), el("div", { class: "nkd-br-run", "data-open": String(isOpen), hidden: !isOpen }, run.map((x) => card(tree, x, cursorId))));
    }
    list.append(hist);
  }
  const total = tree ? tree.versions.reduce((n, v) => n + v.results.length, 0) : 0;
  const foot = el("div", { class: "nkd-br-foot" }, tree ? `${tree.versions.length} versions, ${total} results` : "No tree linked to this workflow");

  const scroll = root.querySelector(".nkd-br-list")?.scrollTop || 0;
  root.replaceChildren(head, list, foot);
  list.scrollTop = scroll;
  if (keep) { const i = root.querySelector(keep.sel); i?.focus(); i?.setSelectionRange?.(keep.a, keep.b); }
  applyFilter();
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
.nkd-br-history,.nkd-br-dialog.map{--nkd-br-lane-0:var(--muted-foreground);--nkd-br-lane-1:var(--primary);--nkd-br-lane-2:color-mix(in oklab,var(--primary) 50%,var(--foreground));--nkd-br-lane-3:color-mix(in oklab,var(--primary) 50%,var(--muted-foreground));--nkd-br-lane-4:color-mix(in oklab,var(--primary) 25%,var(--muted-foreground))}
.nkd-br-history{position:relative;padding:8px 8px 16px 0}
.nkd-br-history>svg{position:absolute;left:0;top:0;pointer-events:none;overflow:visible}
.nkd-br-history>svg .hit{pointer-events:all;cursor:pointer}
.nkd-br-dialog.map[open]{display:flex;flex-direction:column;width:min(1200px,96vw);height:88vh;max-height:88vh}
.nkd-br-dialog.map .nkd-br-dbody{flex:1;min-height:0;max-height:none;padding:0;overflow:auto}
.nkd-br-dialog.map svg{display:block;flex:none}
.nkd-br-dialog.map .day{stroke:var(--border);stroke-width:1}
.nkd-br-dialog.map .daylabel,.nkd-br-dialog.map .branchlabel{fill:var(--muted-foreground);font-size:var(--text-xs)}
.nkd-br-dialog.map .branchlabel{fill:var(--foreground)}
.nkd-br-dialog.map .hit{cursor:pointer;outline:none}
.nkd-br-dialog.map .hit:focus-visible{stroke:var(--ring);stroke-width:2}
.nkd-br-dialog.map .nkd-br-dfoot{justify-content:flex-start;align-items:center;flex-wrap:wrap}
.nkd-br-dfoot>.m{color:var(--muted-foreground);font-size:var(--text-xs)}
.nkd-br-empty{display:flex;flex-direction:column;align-items:center;gap:8px;padding:40px 24px;text-align:center;color:var(--muted-foreground)}
.nkd-br-empty p{margin:0}
.nkd-br-empty .nkd-br-svg{width:28px;height:28px}
.nkd-br-empty .small{font-size:var(--text-xs);line-height:var(--text-xs--line-height)}
.nkd-br-card{position:relative;margin-bottom:2px;padding:4px 8px;border:1px solid transparent;border-radius:var(--radius-lg);cursor:pointer}
.nkd-br-card:hover{background:color-mix(in oklab,var(--accent) 40%,transparent)}
.nkd-br-card.cur{background:color-mix(in oklab,var(--accent) 60%,transparent)}
.nkd-br-card.open{border:1px dashed var(--warning)}
.nkd-br-card[hidden]{display:none}
.nkd-br-card:focus-visible,.nkd-br button:focus-visible,.nkd-br summary:focus-visible{outline:2px solid var(--ring);outline-offset:1px}
.nkd-br-head{display:flex;align-items:center;gap:6px;min-width:0}
.nkd-br-name{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-weight:var(--font-weight-medium)}
.nkd-br-rename{width:100%;padding:1px 4px;border:1px solid var(--ring);border-radius:var(--radius-sm);background:var(--input);color:var(--foreground);font:inherit}
.nkd-br-no{font-weight:var(--font-weight-medium);font-variant-numeric:tabular-nums}
.nkd-br-branch{display:flex;align-items:center;gap:8px;width:100%;margin:2px 0;padding:6px 8px;border:0;border-radius:var(--radius-md);background:none;color:var(--foreground);font:inherit;text-align:left;cursor:pointer}
.nkd-br-branch:hover{background:color-mix(in oklab,var(--accent) 40%,transparent)}
.nkd-br-branch[hidden],.nkd-br-run[hidden]{display:none}
.nkd-br-branch .b{flex:none;font-weight:var(--font-weight-medium);white-space:nowrap}
.nkd-br-branch .b .w{color:var(--muted-foreground);font-weight:normal}
.nkd-br-branch .m{margin-left:auto;color:var(--muted-foreground);font-size:var(--text-xs);white-space:nowrap}
.nkd-br-deltas{display:inline-flex;gap:6px;font-size:var(--text-xs);font-variant-numeric:tabular-nums;white-space:nowrap}
.nkd-br-deltas span,.nkd-br-chg .g{color:var(--muted-foreground)}
.nkd-br-chg .g{flex:none;width:1ch;text-align:center}
.nkd-br-pop .nkd-br-deltas{margin:2px 0}
.nkd-br-count{font-size:var(--text-xs);color:var(--muted-foreground);font-variant-numeric:tabular-nums}
.nkd-br-state{display:grid;place-items:center;color:var(--muted-foreground)}
.nkd-br-state.err{color:var(--destructive)}
.nkd-br-state.spin .nkd-br-svg{animation:nkd-br-spin 1s linear infinite}
@keyframes nkd-br-spin{to{transform:rotate(360deg)}}
.nkd-br-icon.star:not(.on){opacity:0}
.nkd-br-card:hover .nkd-br-icon.star,.nkd-br-icon.star:focus-visible{opacity:1}
.nkd-br-head .nkd-br-icon{width:24px;height:24px}
.nkd-br-pop{position:fixed;z-index:1100;width:260px;padding:12px;border-radius:var(--radius-lg);background:var(--popover);color:var(--foreground);box-shadow:var(--shadow-lg);pointer-events:none;font-size:var(--text-xs);line-height:var(--text-xs--line-height)}
.nkd-br-pop[hidden]{display:none}
.nkd-br-pop img{display:block;width:100%;max-height:260px;object-fit:contain;margin-bottom:8px;border-radius:var(--radius-md);outline:1px solid var(--border);outline-offset:-1px}
.nkd-br-pop .t{font-weight:var(--font-weight-medium);font-size:var(--text-sm)}
.nkd-br-pop .m{color:var(--muted-foreground)}
.nkd-br-pop .mono{font-family:ui-monospace,Consolas,monospace}
.nkd-br-pop .hint{margin-top:6px}
.nkd-br-pop .nkd-br-chg{margin-top:6px}
.nkd-br-now{flex:none;width:8px;height:8px;border-radius:50%;background:var(--primary)}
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
    setInterval(() => watchShape().catch(fail), 1500);
    setInterval(() => watchFiles().catch((e) => console.warn("[NKD Branches]", e)), 5000);
    await syncActive();
    resetShape();
  },
  afterConfigureGraph() {
    resetShape();
    if (root) void syncActive().catch(fail);
  },
});
