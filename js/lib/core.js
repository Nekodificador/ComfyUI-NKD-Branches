// Pure tree logic for NKD Branches. No DOM, no ComfyUI imports: tested with `node --test tests/`.

export const SCHEMA = 2;
const SEED_KEYS = /^(seed|noise_seed)$/;

export const uid = () => crypto.randomUUID();

function cyrb53(text, seed = 0) {
  let a = 0xdeadbeef ^ seed, b = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
// Trees keep this instead of the text it stands for, which can be as long as the workflow itself.
const fingerprint = (text = "") => `${cyrb53(text)}.${cyrb53(text, 1)}.${text.length.toString(36)}`;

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
  return fingerprint(JSON.stringify(norm(prompt)));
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

// `model` 2: branches have names and `main` points at the version the workflow is currently "really" at.
export function newTree(name = "Untitled tree") {
  return { schema: SCHEMA, keys: 2, model: 2, namesV: 2, absorbV: 1, versioned: 1, major: 1, id: uid(), name, created: Date.now(), open: null, versions: [], branches: { 1: { id: 1, name: "main", state: "open" } }, mainBranch: 1, main: null, nextBranch: null };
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
  // The frontend can write the same links in another order. The strict key keeps it: trees store that key per file.
  const links = (l) => (loose && Array.isArray(l) ? l.map((x) => JSON.stringify(x)).sort() : l ?? null);
  return fingerprint(JSON.stringify([(workflow?.nodes || []).map(node), links(workflow?.links),
    (workflow?.definitions?.subgraphs || []).map((g) => [g.id, (g.nodes || []).map(node), links(g.links)])]));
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

// Trees saved before named branches numbered versions like 2.07 by a rule of their own; that numbering is
// only used to group old versions when such a tree is converted (see migrateBranches).
function legacyNumber(vs, parent) {
  let branch;
  if (parent?.branch && !vs.some((v) => v.parent === parent.id)) branch = parent.branch;
  else branch = vs.length ? Math.max(...vs.map((v) => v.branch || 0)) + 1 : 1;
  return { branch, n: Math.max(0, ...vs.filter((v) => v.branch === branch).map((v) => v.n)) + 1 };
}

function numberVersions(tree) {
  const all = tree.versions, todo = all.filter((v) => !v.branch).sort((a, b) => a.created - b.created);
  if (!todo.length) return tree;
  const done = all.filter((v) => v.branch);
  for (const v of todo) {
    Object.assign(v, legacyNumber(done, done.find((p) => p.id === v.parent)));
    if (/^(Version|Checkpoint) \d+$/.test(v.name)) v.name = "";
    done.push(v);
  }
  return tree;
}

/* ---- branches ---- */

export function ancestors(tree, id) {
  const out = new Set();
  for (let v = findVersion(tree, id); v && !out.has(v.id); v = findVersion(tree, v.parent)) out.add(v.id);
  return out;
}

// The versions that lead to main's head: the line the workflow "really" followed to get where it is.
export const lineage = (tree) => (tree.main ? ancestors(tree, tree.main) : new Set());

const uniqueName = (tree, base) => {
  const taken = new Set(Object.values(tree.branches).map((b) => b.name));
  let name = base, k = 2;
  while (taken.has(name)) name = `${base}-${k++}`;
  return name;
};

// A branch is named after what started it: the reason an agent gave, or the point it started from.
const slug = (text, n = 28) => String(text).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, n).replace(/[-.]+$/, "");
export const suggestBranchName = (tree, parent, reason) => uniqueName(tree, (reason && slug(reason)) || `from-${slug(parent?.no || "main")}`);

function addBranch(tree, name, extra = {}) {
  const id = Math.max(0, ...Object.keys(tree.branches).map(Number)) + 1;
  return (tree.branches[id] = { id, name: uniqueName(tree, name), state: "open", ...extra });
}

// Which branch a new version joins. Going on from main's head stays on main. Going on from the end of a branch
// stays on that branch. Going on from a point that already has a child, or after Start branch, opens another.
function branchFor(tree, parent, hint) {
  const next = tree.nextBranch && tree.branches[tree.nextBranch];
  if (next && next.base === (parent?.id ?? null)) { tree.nextBranch = null; return next.id; }
  if (!parent || tree.main === parent.id) return tree.mainBranch;
  // Work goes on on the line it is on; a point that already has another after it starts a branch.
  if (tree.versions.some((v) => v.parent === parent.id)) return addBranch(tree, suggestBranchName(tree, parent, hint?.reason)).id;
  return parent.branch;
}

// Branches that have points, newest activity first. `off` counts the points main does not carry.
export function branchList(tree) {
  const line = lineage(tree), by = new Map(), at = new Map(tree.versions.map((v, i) => [v.id, i]));
  for (const v of tree.versions) (by.get(v.branch) || by.set(v.branch, []).get(v.branch)).push(v);
  return [...by].map(([id, pts]) => {
    pts.sort((a, b) => b.created - a.created || at.get(b.id) - at.get(a.id));   // newest first; same millisecond: later one first
    const b = tree.branches[id], off = pts.filter((v) => !line.has(v.id)).length;
    return { id, name: b.name, state: b.state, isMain: id === tree.mainBranch, points: pts, off, first: pts.at(-1), active: id !== tree.mainBranch && b.state === "open" && off > 0 };
  }).sort((a, b) => b.points[0].created - a.points[0].created);
}

export function renameBranch(tree, id, name) {
  const b = tree.branches[id], clean = name.trim();
  if (!b || !clean || clean === b.name) return b;
  b.name = uniqueName(tree, clean);
  if (id !== tree.mainBranch) for (const v of tree.versions) if (v.branch === id) v.no = `${b.name} ${v.n}`;
  return b;
}

// Start branch: the next point made from `base` goes into a new branch with this name.
export function startBranch(tree, base, name) {
  tree.nextBranch = null; pruneBranches(tree);      // one started before and never used gives its name back
  const b = addBranch(tree, name?.trim() || suggestBranchName(tree, base), { base: base.id });
  tree.nextBranch = b.id;
  return b;
}

// Branches nobody ever added a point to are dropped, except main and the one that was just started.
export function pruneBranches(tree) {
  const used = new Set(tree.versions.map((v) => v.branch));
  for (const id of Object.keys(tree.branches)) if (!used.has(Number(id)) && Number(id) !== tree.mainBranch && Number(id) !== tree.nextBranch) delete tree.branches[id];
  if (tree.nextBranch && !tree.branches[tree.nextBranch]) tree.nextBranch = null;
}

// Points that lead to main's head but are named after a branch (it was promoted) are main's own versions now:
// they take main's next numbers, in order, and remember where they came from in `was`.
export function absorbIntoMain(tree) {
  const line = lineage(tree), at = new Map(tree.versions.map((v, i) => [v.id, i]));
  const todo = tree.versions.filter((v) => line.has(v.id) && v.branch !== tree.mainBranch).sort((a, b) => a.created - b.created || at.get(a.id) - at.get(b.id));
  let n = Math.max(0, ...tree.versions.filter((v) => v.branch === tree.mainBranch).map((v) => v.n));
  if (todo.length) tree.major = (tree.major ?? 1) + 1;                         // a promotion is a new major version
  todo.forEach((v, i) => { v.was ||= v.no; v.branch = tree.mainBranch; v.n = ++n; v.major = tree.major; v.minor = i + 1; v.no = `v${v.major}.${v.minor}`; });
  pruneBranches(tree);
  return todo;
}

// Make a branch main: main moves to the branch's newest point. What main had made since the branch started is
// kept as its own archived branch, so nothing is lost. The branch's points become main's next versions.
// Returns { tip, replaced, absorbed } (points moved aside, and the points that took main's numbers).
export function promote(tree, branchId) {
  const pts = tree.versions.filter((v) => v.branch === branchId);
  if (branchId === tree.mainBranch || !pts.length) throw Error("Pick a branch other than main.");
  const tip = pts.reduce((a, b) => (b.created >= a.created ? b : a)), line = ancestors(tree, tip.id);
  const lost = tree.versions.filter((v) => v.branch === tree.mainBranch && !line.has(v.id)).sort((a, b) => a.created - b.created);
  if (lost.length) {
    const nb = addBranch(tree, "main (replaced)", { state: "archived" });
    lost.forEach((v, i) => { v.branch = nb.id; v.n = i + 1; v.no = `${nb.name} ${v.n}`; delete v.major; delete v.minor; });
  }
  tree.main = tip.id;
  const absorbed = absorbIntoMain(tree);
  tree.updated = Date.now();
  return { tip, replaced: lost.length, absorbed };
}

/* ---- one tree per workflow ---- */

const ZERO_ID = "00000000-0000-0000-0000-000000000000";

// The workflows a tree holds, oldest first. A version knows its workflow by the id of the graph it was saved from.
export function workflowGroups(tree) {
  const by = new Map();
  for (const v of [...tree.versions].sort((a, b) => a.created - b.created)) {
    const id = v.workflow?.id && v.workflow.id !== ZERO_ID ? v.workflow.id : "";
    (by.get(id) || by.set(id, []).get(id)).push(v);
  }
  return [...by].map(([id, versions]) => ({ id, versions }));
}

// Back to the shape of a tree from before named branches, so migrateBranches can lay it out again.
function relabel(tree, names) {
  const head = tree.cursor && (findVersion(tree, tree.cursor) || findResult(tree, tree.cursor)?.version);
  if (!head) delete tree.cursor;
  for (const k of ["model", "branches", "mainBranch", "main", "nextBranch", "pending", "open", "versioned", "major"]) delete tree[k];
  for (const v of tree.versions) { delete v.major; delete v.minor; }
  tree.open = null;
  migrateBranches(tree, names);
  versionMain(tree);
}

// Split a tree that mixes several workflows: the oldest stays, each other one becomes a tree of its own, with
// its own history and its own main, as if it had been promoted. A tree that starts from a version of another
// remembers it (`forkedFrom`). `names[i]` is the name of the i-th group, and groups listed in `skip` stay where
// they are. Returns { kept, created }.
export function splitTree(tree, names = [], skip = new Set()) {
  const groups = workflowGroups(tree), moving = groups.map((g, i) => ({ g, i })).filter(({ i }) => i > 0 && !skip.has(i));
  if (!moving.length) throw Error("There is nothing to split off.");
  const old = new Map(Object.values(tree.branches).map((b) => [b.id, b.name === "main" ? "main (old)" : b.name]));
  const owner = new Map();                                   // version id -> tree it ends up in
  const created = moving.map(({ g, i }) => {
    const t = newTree(names[i] || `${tree.name} ${i + 1}`);
    t.created = g.versions[0].created; t.updated = g.versions.at(-1).created;
    t.links = { paths: [], ids: g.id ? [g.id] : [] };
    for (const v of g.versions) owner.set(v.id, t);
    t.versions = g.versions;
    return t;
  });
  const gone = new Set(created.flatMap((t) => t.versions.map((v) => v.id)));
  const resolve = (t, id) => findVersion(t, id) || findResult(t, id)?.version;
  const newest = (vs) => vs.reduce((a, b) => (b.created >= a.created ? b : a));
  const cursorIn = (t) => (tree.cursor && resolve(t, tree.cursor) ? tree.cursor : undefined);
  const cuts = new Map();                                    // new tree -> [parent versions it was cut from]
  const byId = new Map(tree.versions.map((v) => [v.id, v]));
  for (const t of created) {
    const ids = new Set(t.versions.map((v) => v.id)), from = [];
    for (const v of t.versions) if (v.parent && !ids.has(v.parent)) { from.push(byId.get(v.parent)); v.parent = null; }
    cuts.set(t, from);
    t.cursor = cursorIn(t) ?? newest(t.versions).id;
    for (const k of ["model", "branches", "mainBranch", "main", "nextBranch"]) delete t[k];
  }
  tree.versions = tree.versions.filter((v) => !gone.has(v.id));
  const left = new Set(tree.versions.map((v) => v.id));
  for (const v of tree.versions) if (v.parent && !left.has(v.parent)) v.parent = null;   // left behind by a workflow that moved
  if (names[0]?.trim()) tree.name = names[0].trim();
  if (!tree.cursor || !resolve(tree, tree.cursor)) tree.cursor = newest(groups[0].versions).id;
  if (tree.pending && !findVersion(tree, tree.pending)) tree.pending = null;
  const names0 = old;
  relabel(tree, names0);
  for (const t of created) relabel(t, names0);
  tree.moved = { ...(tree.moved || {}), ...Object.fromEntries(moving.map(({ g }, k) => [g.id, created[k].id]).filter(([id]) => id)) };
  for (const t of created) {
    const p = cuts.get(t).at(0);
    if (p) { const home = owner.get(p.id) || tree; t.forkedFrom = { tree: home.id, name: home.name, version: p.id, no: p.no }; }
  }
  tree.updated = Date.now();
  return { kept: tree, created };
}

// A new, independent tree (a new workflow) whose first version is a copy of `version`.
export function forkTree(tree, version, name) {
  const t = newTree(name), copy = (x) => JSON.parse(JSON.stringify(x));
  const root = { id: uid(), parent: null, created: Date.now(), favorite: false, name: "", branch: 1, n: 1, major: 1, minor: 1, no: "v1.1",
    key: version.key, shape: version.shape ?? shapeOf(version.workflow), prompt: copy(version.prompt), workflow: copy(version.workflow), results: [], changes: [] };
  t.versions.push(root);
  t.main = t.cursor = root.id;
  t.forkedFrom = { tree: tree.id, name: tree.name, version: version.id, no: version.no };
  return t;
}

// Trees from before named branches: main is the line that led to where the canvas is now, and every other
// version goes to a branch of its old group, archived so the panel stays short.
export function migrateBranches(tree, names) {
  if (tree.model === 2) return tree;
  const vs = tree.versions;
  tree.model = 2; tree.namesV = 2; tree.branches = { 1: { id: 1, name: "main", state: "open" } }; tree.mainBranch = 1; tree.nextBranch = null; tree.main = null;
  if (!vs.length) return tree;
  const cur = tree.cursor && (findVersion(tree, tree.cursor) || findResult(tree, tree.cursor)?.version);
  const head = cur || vs.reduce((a, b) => (b.created >= a.created ? b : a)), line = ancestors(tree, head.id);
  tree.main = head.id;
  const ids = new Map(), count = {};
  let olds = 0;
  for (const v of [...vs].sort((a, b) => a.created - b.created)) {
    if (line.has(v.id)) v.branch = 1;
    else {
      if (!ids.has(v.branch)) { const b = addBranch(tree, names?.get(v.branch) || `old-${++olds}`, { state: "archived" }); ids.set(v.branch, b.id); }
      v.branch = ids.get(v.branch);
    }
    v.n = count[v.branch] = (count[v.branch] || 0) + 1;
    v.no = `${tree.branches[v.branch].name} ${v.n}`;
  }
  return tree;
}

// What the panel calls a version: its number, then the name the user gave it.
export const label = (v) => (v.name ? `${v.no} ${v.name}` : v.no);

// What a change did, for the colour code: "add", "del" or "chg" (a value, a replaced node or an edited widget).
export const changeKind = (c) => (c.what === "added" ? "add" : c.what === "removed" ? "del" : "chg");
export const isLink = (s) => /^\["[\d:]+",\d+\]$/.test(s ?? "");               // a link in a prompt: ["12",0]
// What a point did in a few words, for the ones nobody named.
export function describe(v) {
  if (v.name) return v.name;
  if (!v.parent) return "First version";
  const c = v.changes, plain = (s) => { const t = String(s ?? "").replace(/^"|"$/g, ""); return t.length > 24 ? `${t.slice(0, 23)}…` : t; };
  if (!c.length) return "Same settings";
  const one = c.find((x) => x.what === "added") || c.find((x) => !x.key) || c.find((x) => !isLink(x.from) && !isLink(x.to)) || c[0];
  const text = !one.key ? `${{ added: "Added", removed: "Removed" }[one.what] || "Replaced"} ${one.title}`
    : one.what ? `${one.key} edited`
    : one.ins ? (one.ins.length ? `${one.key}: + ${plain(one.ins[0])}` : `${one.key}: \u2212 ${plain(one.del[0])}`)
    : isLink(one.to) ? `${one.key} connected` : isLink(one.from) ? `${one.key} disconnected`
    : `${one.key} ${plain(one.from)} → ${plain(one.to)}`;
  return c.length > 1 ? `${text}, +${c.length - 1} more` : text;
}

// How many nodes came and went, values changed, and inputs were connected or disconnected.
export function summarizeChanges(changes) {
  const out = { add: 0, del: 0, values: 0, links: 0 };
  for (const c of changes) {
    if (c.what === "added" || c.what === "replaced") out.add++;
    if (c.what === "removed" || c.what === "replaced") out.del++;
    if (c.key) out[isLink(c.from) || isLink(c.to) ? "links" : "values"]++;
  }
  return out;
}

function newVersion(tree, parent, parentResult, { prompt, workflow, name = "", now, extra, hint }) {
  const branch = branchFor(tree, parent, hint), b = tree.branches[branch];
  const n = 1 + Math.max(0, ...tree.versions.filter((v) => v.branch === branch).map((v) => v.n));
  b.state = "open";
  // main's versions are releases, v<major>.<minor>: the major goes up when a branch is promoted. A branch's are named after it.
  const onMain = branch === tree.mainBranch, major = tree.major ?? 1;
  const minor = onMain ? 1 + Math.max(0, ...tree.versions.filter((v) => v.branch === branch && v.major === major).map((v) => v.minor)) : undefined;
  const version = {
    id: uid(), parent: parent?.id || null, created: now, favorite: false, name, branch, n, ...(onMain ? { major, minor } : {}), no: onMain ? `v${major}.${minor}` : `${b.name} ${n}`,
    key: configKey(prompt), shape: shapeOf(workflow), prompt, workflow, results: [],
    changes: changesFrom(parent, parentResult, prompt, workflow), ...extra,
  };
  tree.versions.push(version);
  if (branch === tree.mainBranch) tree.main = version.id;
  tree.updated = now;
  return version;
}

// A node was added or deleted: save a point now, without waiting for a run. Further structural edits before the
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
      if (tree.main === pending.id) tree.main = pending.parent;
      tree.pending = null;
      pruneBranches(tree);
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

// What an agent changed on the open canvas, with the reason it gave, kept as a version so it can be compared and undone.
export function addAgent(tree, { from, prompt, workflow, reason, now = Date.now() }) {
  const base = origin(tree, from) || (tree.versions.length ? { version: tree.versions.at(-1), result: null } : null);
  const why = (reason || "").trim();
  return newVersion(tree, base?.version, base?.result, { prompt, workflow, now, name: `Agent${why ? `: ${why.length > 60 ? `${why.slice(0, 59)}…` : why}` : ""}`, extra: { agent: true, reason: why }, hint: { reason: why } });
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
    // Saved when a node changed: this run is its first result.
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
  if (gone.has(tree.main)) tree.main = last.id;
  tree.updated = Date.now();
  return last;
}

// Links of versions on the chain from `a` to `b`, in either order, or null when they are not on one line.
export function chainBetween(tree, a, b) {
  const up = (from, to) => { for (let v = findVersion(tree, from); v; v = findVersion(tree, v.parent)) if (v.id === to) return [to, from]; return null; };
  return up(b, a) || up(a, b);
}

// Main's versions of trees from before releases: v1.n up to the first promotion, and a new major for each run
// of points that came in by promotion. Points off main's line (dead ends) are v0.n. Already numbered points stay.
function versionMain(tree) {
  const line = lineage(tree), at = new Map(tree.versions.map((v, i) => [v.id, i]));
  const pts = tree.versions.filter((v) => v.branch === tree.mainBranch).sort((a, b) => a.created - b.created || at.get(a.id) - at.get(b.id));
  let major = 1, minor = 0, was = false;
  for (const v of pts) {
    if (v.major != null) { major = v.major; minor = v.minor; was = !!v.was; continue; }
    if (!line.has(v.id)) { v.major = 0; v.minor = v.n; v.no = `v0.${v.n}`; continue; }
    if (v.was && !was) { major++; minor = 0; }
    v.major = major; v.minor = ++minor; v.no = `v${major}.${minor}`; was = !!v.was;
  }
  tree.major = Math.max(1, ...pts.filter((v) => line.has(v.id)).map((v) => v.major));
  tree.versioned = 1;
}

// Trees migrated by an earlier version have branches called branch-12 after an old numbering. Call them old-1,
// old-2... by age, once.
function tidyNames(tree) {
  const first = (b) => Math.min(Infinity, ...tree.versions.filter((v) => v.branch === b.id).map((v) => v.created));
  const old = Object.values(tree.branches).filter((b) => /^branch-\d+$/.test(b.name)).sort((a, b) => first(a) - first(b));
  old.forEach((b, i) => {
    b.name = uniqueName(tree, `old-${i + 1}`);
    for (const v of tree.versions) if (v.branch === b.id) v.no = `${b.name} ${v.n}`;
  });
  tree.namesV = 2;
}

// How a tree is written to disk. Its points repeat almost everything (each one keeps the whole workflow), so every
// piece is written once, in `pool`, and the rest of the file refers to it by number: {"$nkd": 12}.
const PACKED = 3, REF = "$nkd", WORTH = 40;
const packs = new WeakMap();           // tree → what its last save wrote, so the next one only goes through what is new
export function packTree(tree) {
  if (!packs.has(tree)) packs.set(tree, { pool: [], at: new Map(), texts: new Map(), done: new WeakMap() });
  const { pool, at, texts, done } = packs.get(tree);
  const put = (json) => {
    if (json.length < WORTH) return json;
    let n = at.get(json);
    if (n === undefined) { n = pool.push(json) - 1; at.set(json, n); }
    return `{"${REF}":${n}}`;
  };
  const walk = (v) => {
    if (typeof v === "string") {
      let out = texts.get(v);
      if (out === undefined) texts.set(v, out = put(JSON.stringify(v)));
      return out;
    }
    if (!v || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return put(`[${v.map((x) => walk(x) ?? "null").join(",")}]`);
    if (REF in v) throw Error("in use");
    const out = [];
    for (const k of Object.keys(v)) {
      const fixed = (k === "workflow" || k === "prompt") && v[k] && typeof v[k] === "object";   // never edited once saved, only replaced
      const x = (fixed ? done.get(v[k]) : undefined) ?? walk(v[k]);
      if (fixed) done.set(v[k], x);
      if (x !== undefined) out.push(`${JSON.stringify(k)}:${x}`);
    }
    return put(`{${out.join(",")}}`);
  };
  let body;
  try { body = walk(tree); } catch (e) { if (e.message !== "in use") throw e; return JSON.stringify(tree); }
  return `{"schema":${PACKED},"tree":${body},"pool":[${pool.join(",\n")}]}`;
}

// A tree as it was saved, packed or not, ready to use. Every object is a copy of its own; only the texts are shared.
export function readTree(data) {
  if (data?.schema !== PACKED) return validateTree(data);
  const open = (v) => {
    if (!v || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(open);
    if (REF in v) return open(data.pool[v[REF]]);
    const out = {};
    for (const k of Object.keys(v)) out[k] = open(v[k]);
    return out;
  };
  return validateTree(open(data.tree));
}

export function validateTree(t) {
  if (t?.schema !== SCHEMA || typeof t.id !== "string" || typeof t.name !== "string" || !Array.isArray(t.versions)) throw Error("Not an NKD Branches tree.");
  const seen = new Set();
  for (const v of [...t.versions].sort((a, b) => a.created - b.created)) {
    if (typeof v.id !== "string" || seen.has(v.id) || (v.parent && !t.versions.some((x) => x.id === v.parent)) || (!v.prompt && !v.external) || !Array.isArray(v.workflow?.nodes) || !Array.isArray(v.results))
      throw Error("The tree contains an invalid version.");
    seen.add(v.id);
  }
  if (t.keys !== 2) {                  // keys used to be the whole text
    for (const v of t.versions) if (typeof v.key === "string") v.key = fingerprint(v.key);
    for (const path in t.ext || {}) t.ext[path] = fingerprint(t.ext[path]);
    t.keys = 2;
  }
  if (t.open && !seen.has(t.open)) t.open = null;
  if (t.pending && !seen.has(t.pending)) t.pending = null;
  if (t.model !== 2) { numberVersions(t); migrateBranches(t); }
  if (t.namesV !== 2) tidyNames(t);
  if (t.versioned !== 1) versionMain(t);
  if (t.absorbV !== 1) { absorbIntoMain(t); t.absorbV = 1; }
  pruneBranches(t);
  return t;
}

// Original Branches export (schema 1): flat runs grouped by groupId, each with workflow + prompt + data-URL previews.
// Returns the schema 2 tree plus { thumbs: [{ resultId, index, dataURL }] } to be written as files.
export function migrateV1(old) {
  if (old?.schema !== 1 || !Array.isArray(old.nodes)) throw Error("Not a Branches tree.");
  const tree = { ...newTree(old.name || "Imported tree"), created: old.created || Date.now() };
  for (const k of ["model", "branches", "mainBranch", "main", "nextBranch"]) delete tree[k]; // converted by validateTree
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

/* ---------------- what an agent reads and changes ---------------- */

const MODES = { 2: "mute", 4: "bypass" };
const linkIn = (graph, id) => (id == null ? null : graph.getLink?.(id) ?? graph.links?.get?.(id) ?? graph.links?.[id] ?? null);

// The nodes of a live graph as plain data. Nodes inside a subgraph follow theirs, with ids such as "5:12".
export function readGraph(graph, prefix = "") {
  return (graph._nodes || []).flatMap((n) => {
    const id = `${prefix}${n.id}`;
    const widgets = (n.widgets || []).filter((w) => w.name && w.type !== "button" && !w.name.startsWith("$$") && ["string", "number", "boolean"].includes(typeof w.value));
    const me = {
      id, type: n.type, title: n.title || n.type, mode: MODES[n.mode] || "active",
      pos: [Math.round(n.pos[0]), Math.round(n.pos[1])], size: [Math.round(n.size[0]), Math.round(n.size[1])],
      widgets: Object.fromEntries(widgets.map((w) => [w.name, w.value])),
      inputs: (n.inputs || []).map((i) => {
        const l = linkIn(graph, i.link), src = l && graph.getNodeById(l.origin_id);
        // No source node: the link comes from the input of the subgraph this node is in.
        return { name: i.name, type: String(i.type), from: l ? { node: src ? `${prefix}${src.id}` : "input", output: src ? src.outputs?.[l.origin_slot]?.name ?? "" : graph.inputs?.[l.origin_slot]?.name ?? "" } : null };
      }),
      outputs: (n.outputs || []).map((o) => ({ name: o.name, type: String(o.type) })),
    };
    return [me, ...(n.subgraph ? readGraph(n.subgraph, `${id}:`) : [])];
  });
}

// A short mark of what readGraph returned: it changes when nodes, titles, positions, modes, values or links change.
// Left out: sizes (Nodes 2.0 measures them on its own), seeds (they move on with each run) and the drawing order.
export function canvasMark(nodes) {
  const text = JSON.stringify([...nodes].sort((a, b) => (a.id < b.id ? -1 : 1)).map((n) => [n.id, n.type, n.title, n.mode, n.pos,
    Object.entries(n.widgets).filter(([k]) => !SEED_KEYS.test(k)), n.inputs.filter((i) => i.from).map((i) => [i.name, i.from.node, i.from.output])]));
  return cyrb53(text);
}

// What changed between two readings, one entry per node, in words a person can follow.
export function canvasDiff(before, after) {
  const A = new Map(before.map((n) => [n.id, n])), B = new Map(after.map((n) => [n.id, n])), out = [];
  const twice = new Set(), titles = new Set();
  for (const n of new Map([...A, ...B]).values()) (titles.has(n.title) ? twice : titles).add(n.title);
  const source = (from, nodes) => (!from ? "" : from.node === "input" ? `subgraph input ${from.output}` : nodes.get(from.node)?.title || from.node);
  for (const n of after) {
    const old = A.get(n.id)?.type === n.type ? A.get(n.id) : undefined, rows = [];   // an id taken by another type is another node
    if (old && old.title !== n.title) rows.push({ what: "title", key: "Title", from: old.title, to: n.title });
    if ((old?.mode ?? "active") !== n.mode) rows.push({ what: "mode", key: "Mode", from: old?.mode ?? "active", to: n.mode });
    for (const [key, to] of Object.entries(n.widgets)) {
      const from = old?.widgets[key];
      if (from !== to) rows.push({ what: "value", key, from: from === undefined ? null : String(from), to: String(to) });
    }
    const was = new Map((old?.inputs || []).map((i) => [i.name, i.from]));
    for (const key of new Set([...was.keys(), ...n.inputs.map((i) => i.name)])) {
      const x = was.get(key) || null, y = n.inputs.find((i) => i.name === key)?.from || null;
      if (x?.node === y?.node && x?.output === y?.output) continue;
      const output = x && x.node === y?.node;                             // same node, another of its outputs: say which
      const a = source(x, A) + (output ? ` (${x.output})` : ""), b = source(y, B) + (output ? ` (${y.output})` : "");
      rows.push({ what: "link", key, from: old ? a : null, to: b });
    }
    if (!old || rows.length) out.push({ what: old ? "changed" : "added", id: n.id, title: n.title, was: old?.title, type: n.type, twice: twice.has(n.title), rows });
  }
  for (const n of before) if (B.get(n.id)?.type !== n.type) out.push({ what: "removed", id: n.id, title: n.title, type: n.type, twice: twice.has(n.title), rows: [] });
  return out;
}

// The free position closest to `want` for a box of `size`. Boxes are [x, y, width, height], title bar included.
export function freeSpot(want, size, taken, gap = 30) {
  const [w, h] = size;
  const free = ([x, y]) => taken.every((r) => x + w + gap <= r[0] || r[0] + r[2] + gap <= x || y + h + gap <= r[1] || r[1] + r[3] + gap <= y);
  // Touching is fine for the position that was asked for; only real overlaps move it.
  if (taken.every((r) => x0(want, w, r) || y0(want, h, r))) return want;
  const spots = taken.flatMap((r) => [[want[0], r[1] + r[3] + gap], [want[0], r[1] - h - gap], [r[0] + r[2] + gap, want[1]], [r[0] - w - gap, want[1]]]).filter(free);
  const far = (p) => Math.hypot(p[0] - want[0], p[1] - want[1]);
  return spots.reduce((best, p) => (far(p) < far(best) ? p : best));   // never empty: below the lowest box is always free
}
const x0 = (p, w, r) => p[0] + w <= r[0] || r[0] + r[2] <= p[0];
const y0 = (p, h, r) => p[1] + h <= r[1] || r[1] + r[3] <= p[1];

// Which existing node a new one belongs next to: the closest through the connections asked for, and how many
// columns to its right (feeds from it) or left (feeds into it) it goes.
export function anchorOf(ref, changes, find) {
  const links = changes.filter((c) => c.connect).map((c) => c.connect), seen = new Set([String(ref)]), queue = [[ref, 0]];
  while (queue.length) {
    const [cur, steps] = queue.shift();
    for (const { from, to } of links) {
      const next = String(from) === String(cur) ? [to, steps - 1] : String(to) === String(cur) ? [from, steps + 1] : null;
      if (!next || seen.has(String(next[0]))) continue;
      seen.add(String(next[0]));
      const node = find(next[0]);
      if (node) return { node, steps: next[1] };
      queue.push(next);
    }
  }
  return null;
}

/* ---------------- the history panel ---------------- */

// The rows of the panel, top to bottom: the branch the canvas is on, then the ones it came from down to main. Any
// other branch is one row above the point it left from (time goes up), and the points a merge brought in are one row on main's
// line; both open in place (`open` holds their keys). Returns also what to draw: the straight `lines` and the
// `groups` that leave them, as row numbers, and `where`, the keys to open to see a version.
export function historyRows(tree, hereId, open = new Set(), shown = 20) {
  const at = new Map(tree.versions.map((v, i) => [v.id, i])), line = lineage(tree), main = tree.mainBranch;
  const here = findVersion(tree, hereId), next = tree.nextBranch && tree.branches[tree.nextBranch];
  const started = next && here && next.base === here.id ? next : null;                       // a branch with no points yet
  const keyOf = (v) => (v.branch === main && !line.has(v.id) ? "old" : v.branch);            // "old": main points off its line
  const points = new Map(), kids = new Map(), where = new Map(), rows = [], lines = [], groups = [];
  for (const v of [...tree.versions].sort((a, b) => b.created - a.created || at.get(b.id) - at.get(a.id))) (points.get(keyOf(v)) || points.set(keyOf(v), []).get(keyOf(v))).push(v);
  const nameOf = (k) => (k === "old" ? "main (set aside)" : tree.branches[k].name);
  // What a line is, not which: 0 main and what was merged into it, 1 the experiment the canvas is on, 2 a branch that was left.
  const tone = (k) => (k === main ? 0 : path.includes(k) ? 1 : 2);

  const path = [...new Set([...(here ? ancestors(tree, here.id) : [])].map((id) => keyOf(findVersion(tree, id))))];
  if (!path.includes(main) && points.has(main)) path.push(main);
  for (const [k, pts] of points) {
    if (path.includes(k)) continue;
    const from = pts.at(-1).parent;
    if (from) (kids.get(from) || kids.set(from, []).get(from)).push(k); else path.push(k);
  }

  // A run of points beside the line: a branch that was left, or what a merge brought in. There are only two lanes, so
  // what left one of these points goes above the run, not further to the side. Quiet: it is inside a closed run, so
  // only note where its points are. Returns how many branches it holds.
  const group = (row, pts, keys, quiet, parent) => {
    const bare = pts.length === 1, ks = bare ? keys : [...keys, row.key], isOpen = bare || open.has(row.key);   // one point takes the room of the row that would hide it
    let inside = 0;
    for (const v of pts) for (const k of kids.get(v.id) || []) inside += 1 + group(branch(k, v), points.get(k), ks, quiet || !isOpen);
    for (const v of pts) where.set(v.id, ks);
    if (quiet) return inside;
    const from = rows.length;
    if (!bare) rows.push({ t: "fold", lane: 1, count: pts.length, open: isOpen, inside, ...row });
    if (isOpen) for (const v of pts) rows.push({ t: "point", v, lane: 1, tone: row.tone, ...(bare && row.kind === "branch" ? { only: row } : null) });
    groups.push({ kind: row.kind, tone: row.tone, parent, from, to: rows.length - 1 });
    return inside;
  };
  const branch = (k, from) => ({ key: `b:${k}`, kind: "branch", branch: k, name: nameOf(k), tone: tone(k), state: tree.branches[k]?.state, from });
  const point = (v, k, keys, quiet, extra) => {
    where.set(v.id, keys);
    for (const b of kids.get(v.id) || []) group(branch(b), points.get(b), keys, quiet, v.id);
    return quiet ? -1 : rows.push({ t: "point", v, lane: 0, tone: tone(k), ...extra }) - 1;
  };
  // The branch a main point came in with, when it was merged: "test 3" is point 3 of test.
  const merged = (v) => { const m = /^(.+) \d+$/.exec(v.was || ""); return m && `${v.major}:${m[1]}`; };

  if (started) rows.push({ t: "head", key: started.id, name: started.name, tone: 1, count: 0, here: true, empty: true }, { t: "empty", tone: 1 }, { t: "from", v: here });
  path.forEach((k, n) => {
    const pts = points.get(k), isMain = k === main, tip = isMain ? null : ancestors(tree, pts[0].id);
    rows.push({ t: "head", key: k, name: nameOf(k), tone: tone(k), count: pts.length, isMain, here: !started && n === 0 && !!here,
      ahead: isMain ? 0 : pts.length, behind: isMain ? 0 : [...line].filter((id) => !tip.has(id)).length });
    const cut = isMain && pts.length > shown + 3 ? shown : pts.length, l = { tone: tone(k), from: -1, to: -1 };
    const add = (i) => { if (i < 0) return; if (l.from < 0) l.from = i; l.to = i; };
    let day = "";
    const run = (list, keys, quiet) => {
      for (let i = 0; i < list.length;) {
        const v = list[i], m = isMain && merged(v);
        let j = i + 1;
        while (m && j < list.length && merged(list[j]) === m) j++;
        const d = new Date(v.created).toDateString();
        if (isMain && d !== day && !quiet) { day = d; rows.push({ t: "day", at: v.created }); }
        const tip = point(v, k, keys, quiet, m && j === i + 1 ? { from: m.slice(m.indexOf(":") + 1) } : null);
        add(tip);
        if (j > i + 1) { const name = m.slice(m.indexOf(":") + 1); group({ key: `m:${list[j - 1].id}`, kind: "merged", name, tone: 0 }, list.slice(i + 1, j), keys, quiet, v.id); }
        i = j;
      }
    };
    run(pts.slice(0, cut), [], false);
    if (cut < pts.length) {
      const isOpen = open.has("older");
      add(rows.push({ t: "fold", key: "older", kind: "older", lane: 0, tone: tone(k), count: pts.length - cut, open: isOpen, inside: 0 }) - 1);
      run(pts.slice(cut), ["older"], !isOpen);
    }
    lines.push(l);
    const from = findVersion(tree, pts.at(-1).parent);
    if (from && n < path.length - 1) rows.push({ t: "from", v: from });
  });
  const rowOf = new Map(rows.map((r, i) => [r.t === "point" && r.v.id, i]));
  for (const g of groups) g.parent = rowOf.get(g.parent);              // from the version it leaves to its row
  return { rows, lines, groups, where };
}
