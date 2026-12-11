// Pure tree logic for NKD Branches. No DOM, no ComfyUI imports: tested with `node --test tests/`.

export const SCHEMA = 2;
const SEED_KEYS = /^(seed|noise_seed)$/;

export const uid = () => crypto.randomUUID();

// Same configuration = same submitted prompt once numeric seeds are blanked out.
export function configKey(prompt) {
  const norm = (v) => {
    if (Array.isArray(v)) return v.map(norm);
    if (!v || typeof v !== "object") return v;
    const out = {};
    for (const k of Object.keys(v).sort()) {
      if (k === "_meta") continue;
      out[k] = SEED_KEYS.test(k) && typeof v[k] === "number" ? "<seed>" : norm(v[k]);
    }
    return out;
  };
  return JSON.stringify(norm(prompt));
}

export function seeds(prompt) {
  const out = [];
  for (const [id, node] of Object.entries(prompt || {}))
    for (const [key, value] of Object.entries(node.inputs || {}))
      if (SEED_KEYS.test(key) && typeof value === "number") out.push({ id, key, value });
  return out;
}

// Prompts are written as comma-separated phrases, so that is the unit the card summary shows.
export function phraseDiff(a, b) {
  const split = (s) => s.split(",").map((x) => x.trim()).filter(Boolean);
  const A = split(a), B = split(b);
  return { del: A.filter((x) => !B.includes(x)), ins: B.filter((x) => !A.includes(x)) };
}

// Word-level LCS for the compare view: [{t:"="|"-"|"+", s}].
export function wordDiff(a, b) {
  const A = a.split(/(\s+)/), B = b.split(/(\s+)/), n = A.length, m = B.length;
  const out = [];
  const push = (t, s) => { const last = out.at(-1); if (last?.t === t) last.s += s; else if (s) out.push({ t, s }); };
  // ponytail: O(n·m) table; above ~4M cells fall back to one changed middle block.
  if (n * m > 4e6) {
    let s = 0, e = 0;
    while (s < n && s < m && A[s] === B[s]) s++;
    while (e < n - s && e < m - s && A[n - 1 - e] === B[m - 1 - e]) e++;
    push("=", A.slice(0, s).join("")); push("-", A.slice(s, n - e).join("")); push("+", B.slice(s, m - e).join("")); push("=", A.slice(n - e).join(""));
    return out;
  }
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { push("=", A[i]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) push("-", A[i++]);
    else push("+", B[j++]);
  }
  while (i < n) push("-", A[i++]);
  while (j < m) push("+", B[j++]);
  return out;
}

const short = (v) => { const s = JSON.stringify(v) ?? "—"; return s.length > 120 ? s.slice(0, 120) + "…" : s; };

// Input-level changes between two submitted prompts. Seeds are left out: they are shown per result.
export function differences(before = {}, after = {}) {
  const out = [];
  for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const a = before[id], b = after[id];
    const title = b?._meta?.title || a?._meta?.title || b?.class_type || a?.class_type || id;
    if (!a || !b || a.class_type !== b.class_type) { out.push({ id, title, what: !a ? "added" : !b ? "removed" : "replaced" }); continue; }
    for (const key of new Set([...Object.keys(a.inputs || {}), ...Object.keys(b.inputs || {})])) {
      const x = a.inputs?.[key], y = b.inputs?.[key];
      if (SEED_KEYS.test(key) || JSON.stringify(x) === JSON.stringify(y)) continue;
      if (Array.isArray(x) && Array.isArray(y)) continue; // a rewired link, not a value the user typed
      // Widgets that store JSON (mask picks, curves, boxes) are not prose: just say they changed.
      if (typeof x === "string" && typeof y === "string" && /^\s*[[{]/.test(x + y)) out.push({ id, title, key, what: "edited" });
      else if (typeof x === "string" && typeof y === "string") out.push({ id, title, key, ...phraseDiff(x, y) });
      else out.push({ id, title, key, from: short(x), to: short(y) });
    }
  }
  return out;
}

export function newTree(name = "Untitled tree") {
  return { schema: SCHEMA, id: uid(), name, created: Date.now(), open: null, versions: [] };
}

export const findVersion = (tree, id) => tree.versions.find((v) => v.id === id);
export function findResult(tree, id) {
  for (const v of tree.versions) { const r = v.results.find((x) => x.id === id); if (r) return { version: v, result: r }; }
  return null;
}
export const promptOf = (v, r) => r?.prompt || v.prompt;
export const workflowOf = (v, r) => r?.workflow || v.workflow;

// `from` is a result id, or a version id when that version has no results yet (structure/external versions).
export function origin(tree, from) {
  if (!from) return null;
  const hit = findResult(tree, from);
  if (hit) return hit;
  const version = findVersion(tree, from);
  return version ? { version, result: null } : null;
}

// Nodes that do not change what a workflow does: adding or deleting them is not a structural change.
const CHROME = /^(Note|MarkdownNote|Reroute)$|Hint/;
const nodeList = (workflow) => [
  ...(workflow?.nodes || []).map((n) => ({ key: String(n.id), type: n.type, title: n.title || n.type })),
  ...(workflow?.definitions?.subgraphs || []).flatMap((g) => (g.nodes || []).map((n) => ({ key: `${g.id}/${n.id}`, type: n.type, title: n.title || n.type }))),
].filter((n) => !CHROME.test(n.type));

// Which nodes exist, ignoring their settings: the fingerprint that decides "a node was added or deleted".
export const shapeOf = (workflow) => nodeList(workflow).map((n) => `${n.key}:${n.type}`).sort().join("|");
const shapeKey = (v) => v.shape ?? shapeOf(v.workflow);

// Fingerprint of everything the user sets in a saved workflow (no positions, sizes or UI state).
// `loose` ignores seeds and their "control after generate", so a canvas that only moved on to the next seed
// still matches the version it came from.
export function workflowKey(workflow, loose = false) {
  // The frontend takes widget values from widgets_values_named when a file has it, so both count; empty equals missing.
  const some = (v) => (v && Object.keys(v).length ? v : null);
  const named = (n) => {
    const m = some(n.widgets_values_named);
    return m && loose ? Object.fromEntries(Object.entries(m).filter(([k]) => !SEED_KEYS.test(k) && !/control_after_generate$/.test(k))) : m;
  };
  const values = (n) => (loose && some(n.widgets_values_named) ? null : some(n.widgets_values));
  const node = (n) => [n.id, n.type, n.mode ?? 0, values(n), named(n), (n.inputs || []).map((i) => i.link ?? null)];
  return JSON.stringify([(workflow?.nodes || []).map(node), workflow?.links ?? null,
    (workflow?.definitions?.subgraphs || []).map((g) => [g.id, (g.nodes || []).map(node), g.links ?? null])]);
}

function nodeChanges(before, after) {
  const A = new Map(nodeList(before).map((n) => [n.key, n])), B = new Map(nodeList(after).map((n) => [n.key, n]));
  return [
    ...[...B].filter(([k]) => !A.has(k)).map(([k, n]) => ({ id: k, title: n.title, what: "added" })),
    ...[...A].filter(([k]) => !B.has(k)).map(([k, n]) => ({ id: k, title: n.title, what: "removed" })),
  ];
}

// Input-level changes plus nodes that exist only in the workflow (not wired to any output, so not in the prompt).
function changesFrom(parent, parentResult, prompt, workflow) {
  if (!parent) return [];
  const out = differences(promptOf(parent, parentResult), prompt);
  const seen = new Set(out.map((c) => String(c.id)));
  return [...out, ...nodeChanges(workflowOf(parent, parentResult), workflow).filter((c) => !seen.has(c.id))];
}

// Versions are numbered like branch.point ("2.07"). A version continues its parent's branch when only values
// changed and it is the parent's first child. Changing the nodes (`reshape`) or forking from a point that
// already has a child starts a new branch. The number never changes once given.
export function numberFor(tree, parent, reshape = false) {
  const vs = tree.versions;
  let branch;
  if (!reshape && parent?.branch && !vs.some((v) => v.parent === parent.id)) branch = parent.branch;
  else branch = vs.length ? Math.max(...vs.map((v) => v.branch || 0)) + 1 : 1;
  const n = Math.max(0, ...vs.filter((v) => v.branch === branch).map((v) => v.n)) + 1;
  return { branch, n, no: `${branch}.${String(n).padStart(2, "0")}` };
}

// Trees saved before numbering: give every version its number in creation order, and drop the old
// "Version 160" style names (a name the user typed stays).
export function numberVersions(tree) {
  const all = tree.versions, todo = all.filter((v) => !v.no).sort((a, b) => a.created - b.created);
  if (!todo.length) return tree;
  tree.versions = all.filter((v) => v.no);
  for (const v of todo) {
    const parent = tree.versions.find((p) => p.id === v.parent);
    Object.assign(v, numberFor(tree, parent, !!parent && shapeKey(parent) !== shapeKey(v)));
    if (/^(Version|Checkpoint) \d+$/.test(v.name)) v.name = "";
    tree.versions.push(v);
  }
  tree.versions = all;
  return tree;
}

// What the panel calls a version: its number, then the name the user gave it.
export const label = (v) => (v.name ? `${v.no} ${v.name}` : v.no);

// What a change did, for the colour code: "add", "del" or "chg" (a value, a replaced node or an edited widget).
export const changeKind = (c) => (c.what === "added" ? "add" : c.what === "removed" ? "del" : "chg");
export function summarizeChanges(changes) {
  const out = { add: 0, del: 0, chg: 0 };
  for (const c of changes) out[changeKind(c)]++;
  return out;
}

function newVersion(tree, parent, parentResult, { prompt, workflow, name = "", now, extra }) {
  const version = {
    id: uid(), parent: parent?.id || null, created: now, favorite: false, name, ...numberFor(tree, parent, !!parent && shapeKey(parent) !== shapeOf(workflow)),
    key: configKey(prompt), shape: shapeOf(workflow), prompt, workflow, results: [],
    changes: changesFrom(parent, parentResult, prompt, workflow), ...extra,
  };
  tree.versions.push(version);
  tree.updated = now;
  return version;
}

// A node was added or deleted: branch now, without waiting for a run. Further structural edits before the
// next run fold into that same version, so adding five nodes is one change. Undoing them removes it again.
export function noteStructure(tree, { from, prompt, workflow, mode, now = Date.now() }) {
  const base = origin(tree, from) || (tree.versions.length ? { version: tree.versions.at(-1), result: null } : null);
  if (!base) return null;
  const pending = findVersion(tree, tree.pending);
  if (pending && !pending.results.length) {
    const parent = findVersion(tree, pending.parent);
    if (parent && shapeKey(parent) === shapeOf(workflow)) { // back to where it branched from
      tree.versions.splice(tree.versions.indexOf(pending), 1);
      if (tree.open === pending.id) tree.open = null;
      tree.pending = null;
      return { removed: pending };
    }
    Object.assign(pending, { key: configKey(prompt), shape: shapeOf(workflow), prompt, workflow, changes: changesFrom(parent, null, prompt, workflow) });
    return { version: pending };
  }
  if (shapeKey(base.version) === shapeOf(workflow)) return null;
  const version = newVersion(tree, base.version, base.result, { prompt, workflow, now, extra: {} });
  tree.pending = version.id;
  if (mode === "checkpoints") tree.open = version.id;
  return { version, created: true };
}

// Is this canvas state already kept in the tree, as a version or as a run of one?
export function isRecorded(tree, workflow) {
  const key = workflowKey(workflow, true);
  return tree.versions.some((v) => workflowKey(v.workflow, true) === key || v.results.some((r) => r.workflow && workflowKey(r.workflow, true) === key));
}

// Keep edits that were never run, so restoring another version cannot lose them.
export function addSnapshot(tree, { from, prompt, workflow, name, now = Date.now() }) {
  const base = origin(tree, from) || (tree.versions.length ? { version: tree.versions.at(-1), result: null } : null);
  return newVersion(tree, base?.version, base?.result, { prompt, workflow, now, name, extra: {} });
}

// A workflow file changed on disk (an agent, another editor, a proposal copy): keep it as a version.
export function addExternal(tree, { from, prompt, workflow, file, proposal, now = Date.now() }) {
  const base = origin(tree, from) || (tree.versions.length ? { version: tree.versions.at(-1), result: null } : null);
  const version = newVersion(tree, base?.version, base?.result, { prompt, workflow, now,
    name: `${proposal ? "Proposal" : "External change"}: ${file.replace(/^.*\//, "").replace(/\.json$/i, "")}`,
    extra: { external: true, file, proposal: !!proposal } });
  return version;
}

// Decide where a run goes and add it. `from` is the result the canvas was continued from (or null).
// Automatic: same configuration and nodes as `from`'s version → new result there; otherwise a child version.
// Checkpoints: every run goes into the open checkpoint, created as a child of `from` when none is open.
export function placeRun(tree, { from, mode, prompt, workflow, promptId, now = Date.now() }) {
  const key = configKey(prompt), shape = shapeOf(workflow);
  const start = origin(tree, from);
  const parent = start?.version || null;
  let version = null;
  const pending = findVersion(tree, tree.pending);
  tree.pending = null;
  if (pending && !pending.results.length) {
    // Branched when a node changed: this run is its first result.
    version = pending;
    const base = findVersion(tree, pending.parent);
    Object.assign(version, { key, shape, prompt, workflow, changes: changesFrom(base, null, prompt, workflow) });
    if (mode === "checkpoints") tree.open = version.id;
  } else if (mode === "checkpoints") {
    // Runs from the canvas of the open checkpoint (or a fresh canvas) join it. Continuing from any
    // other result opens a new checkpoint under that result; the previous one stays as it is.
    const open = findVersion(tree, tree.open);
    version = open && (!parent || parent === open) ? open : null;
  } else version = parent && parent.key === key && shapeKey(parent) === shape ? parent : null;
  if (!version) {
    version = newVersion(tree, parent, start?.result, { prompt, workflow, now, extra: {} });
    if (mode === "checkpoints") tree.open = version.id;
  }
  const result = { id: uid(), created: now, promptId, status: "queued", seeds: seeds(prompt), images: [] };
  // Only a checkpoint can hold runs with different settings; those keep their own copy.
  if (key !== version.key) { result.prompt = prompt; result.workflow = workflow; }
  version.results.push(result);
  tree.updated = now;
  return { version, result };
}

// Fold a chain of versions (from an ancestor down to a descendant) into one checkpoint. Every result is
// kept; results whose settings differ from the last version keep their own copy. Branches that left the
// chain now leave from the merged version.
export function mergeVersions(tree, ancestorId, descendantId) {
  const chain = [];
  for (let v = findVersion(tree, descendantId); v; v = v.parent && v.id !== ancestorId ? findVersion(tree, v.parent) : null) {
    chain.unshift(v);
    if (v.id === ancestorId) break;
  }
  if (chain.length < 2 || chain[0].id !== ancestorId) throw Error("Those versions are not on one line.");
  const last = chain.at(-1), first = chain[0], gone = new Set(chain.slice(0, -1).map((v) => v.id));
  const results = chain.flatMap((v) => v.results.map((r) => (v === last || r.prompt ? r : { ...r, prompt: v.prompt, workflow: v.workflow }))).sort((a, b) => a.created - b.created);
  for (const r of results) if (r.prompt && configKey(r.prompt) === last.key) { delete r.prompt; delete r.workflow; }
  const base = findVersion(tree, first.parent);
  Object.assign(last, {
    parent: first.parent, created: first.created, results, favorite: chain.some((v) => v.favorite),
    name: `Merged ${first.no} to ${last.no}`, external: undefined, file: undefined, proposal: undefined,
    changes: changesFrom(base, null, last.prompt, last.workflow),
  });
  tree.versions = tree.versions.filter((v) => !gone.has(v.id));
  for (const v of tree.versions) if (gone.has(v.parent)) v.parent = last.id;
  if (gone.has(tree.open)) tree.open = last.id;
  if (gone.has(tree.pending)) tree.pending = last.id;
  if (gone.has(tree.cursor)) tree.cursor = last.id;
  tree.updated = Date.now();
  return last;
}

// Links of versions on the chain from `a` to `b`, in either order, or null when they are not on one line.
export function chainBetween(tree, a, b) {
  const up = (from, to) => { for (let v = findVersion(tree, from); v; v = findVersion(tree, v.parent)) if (v.id === to) return [to, from]; return null; };
  return up(b, a) || up(a, b);
}

// Lanes for the panel's drawing: the `keep` newest branches get a lane each and every older branch shares one,
// so a long history stays a single column. Lanes nobody uses are dropped.
// The branches still being worked on: the `keep` with the newest activity.
export function activeBranches(versions, keep = 2) {
  const last = new Map();
  for (const v of versions) last.set(v.branch, Math.max(last.get(v.branch) ?? 0, v.created));
  return new Set([...last].sort((a, b) => b[1] - a[1]).slice(0, keep).map(([b]) => b));
}

export function lanes(versions, keep = 2) {
  const first = new Map();
  for (const v of versions) first.set(v.branch, Math.min(first.get(v.branch) ?? Infinity, v.created));
  const active = [...activeBranches(versions, keep)].sort((a, b) => first.get(a) - first.get(b));
  const raw = new Map(versions.map((v) => [v.id, active.includes(v.branch) ? 1 + active.indexOf(v.branch) : 0]));
  const used = [...new Set(raw.values())].sort((a, b) => a - b);
  return { lane: new Map([...raw].map(([id, l]) => [id, used.indexOf(l)])), count: used.length };
}

export function validateTree(t) {
  if (t?.schema !== SCHEMA || typeof t.id !== "string" || typeof t.name !== "string" || !Array.isArray(t.versions)) throw Error("Not an NKD Branches tree.");
  const seen = new Set();
  for (const v of [...t.versions].sort((a, b) => a.created - b.created)) {
    if (typeof v.id !== "string" || seen.has(v.id) || (v.parent && !t.versions.some((x) => x.id === v.parent)) || (!v.prompt && !v.external) || !Array.isArray(v.workflow?.nodes) || !Array.isArray(v.results))
      throw Error("The tree contains an invalid version.");
    seen.add(v.id);
  }
  if (t.open && !seen.has(t.open)) t.open = null;
  if (t.pending && !seen.has(t.pending)) t.pending = null;
  return numberVersions(t);
}

// Original Branches export (schema 1): flat runs grouped by groupId, each with workflow + prompt + data-URL previews.
// Returns the schema 2 tree plus { thumbs: [{ resultId, index, dataURL }] } to be written as files.
export function migrateV1(old) {
  if (old?.schema !== 1 || !Array.isArray(old.nodes)) throw Error("Not a Branches tree.");
  const tree = { ...newTree(old.name || "Imported tree"), created: old.created || Date.now() };
  const byRun = new Map(), byGroup = new Map(), thumbs = [];
  for (const run of old.nodes) {
    const groupId = run.groupId || run.id;
    let version = byGroup.get(groupId);
    if (!version) {
      const parentVersion = run.parent ? byRun.get(run.parent)?.version : null;
      version = {
        id: uid(), parent: parentVersion?.id || null, created: run.created || Date.now(), favorite: !!run.favorite,
        name: run.name || `Version ${tree.versions.length + 1}`, key: configKey(run.prompt), prompt: run.prompt, workflow: run.workflow, results: [],
        changes: parentVersion ? differences(parentVersion.prompt, run.prompt) : [],
      };
      byGroup.set(groupId, version); tree.versions.push(version);
    }
    const status = run.status === "queued" || run.status === "running" ? "unknown" : run.status || "unknown";
    const result = { id: uid(), created: run.created || Date.now(), promptId: run.promptId, status, seeds: seeds(run.prompt), images: [] };
    if (configKey(run.prompt) !== version.key) { result.prompt = run.prompt; result.workflow = run.workflow; }
    (run.images || []).forEach((img, index) => {
      result.images.push({ filename: img.filename, subfolder: img.subfolder || "", type: img.type || "output" });
      if (typeof img.preview === "string" && /^data:image\/(jpeg|png|webp);base64,/.test(img.preview)) thumbs.push({ resultId: result.id, index, dataURL: img.preview });
    });
    version.results.push(result);
    byRun.set(run.id, { version, result });
  }
  return { tree: validateTree(tree), thumbs };
}
