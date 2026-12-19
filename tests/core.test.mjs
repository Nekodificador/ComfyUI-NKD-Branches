// node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { packTree, readTree, configKey, seeds, phraseDiff, wordDiff, differences, newTree, placeRun, validateTree, migrateV1, findResult, summarizeChanges, label, noteStructure, addExternal, workflowKey, mergeVersions, chainBetween, lineage, branchList, startBranch, renameBranch, promote, forkTree, addSnapshot, isRecorded, workflowGroups, splitTree, addAgent, suggestBranchName, absorbIntoMain, readGraph, canvasMark, canvasDiff, freeSpot, anchorOf, historyRows, describe } from "../js/lib/core.js";

const prompt = (text, seed, cfg = 3.5) => ({
  3: { class_type: "KSampler", inputs: { seed, cfg, model: ["1", 0] }, _meta: { title: "KSampler" } },
  6: { class_type: "CLIPTextEncode", inputs: { text, clip: ["1", 1] }, _meta: { title: "Positive" } },
});
const wf = { nodes: [] };

test("configKey ignores seeds and _meta only", () => {
  assert.equal(configKey(prompt("a, b", 1)), configKey(prompt("a, b", 2)));
  assert.notEqual(configKey(prompt("a, b", 1)), configKey(prompt("a, c", 1)));
  assert.notEqual(configKey(prompt("a", 1, 3.5)), configKey(prompt("a", 1, 4)));
});

test("seeds lists numeric seed inputs", () => {
  assert.deepEqual(seeds(prompt("x", 42)), [{ id: "3", key: "seed", value: 42 }]);
});

test("phraseDiff and wordDiff", () => {
  assert.deepEqual(phraseDiff("portrait, soft light, 85mm", "portrait, rim light, 85mm"), { del: ["soft light"], ins: ["rim light"] });
  const d = wordDiff("a soft light", "a hard light");
  assert.deepEqual(d.filter((x) => x.t !== "=").map((x) => x.t + x.s), ["-soft", "+hard"]);
});

test("differences skips seeds and links, diffs text by phrase", () => {
  const ch = differences(prompt("a, b", 1), prompt("a, c", 9, 4));
  assert.deepEqual(ch.map((c) => c.key).sort(), ["cfg", "text"]);
  assert.deepEqual(ch.find((c) => c.key === "text").ins, ["c"]);
});

test("automatic mode: same settings group, changes branch", () => {
  const t = newTree();
  const a = placeRun(t, { from: null, mode: "automatic", prompt: prompt("a", 1), workflow: wf });
  const b = placeRun(t, { from: a.result.id, mode: "automatic", prompt: prompt("a", 2), workflow: wf });
  assert.equal(b.version, a.version);
  assert.equal(b.result.prompt, undefined);
  const c = placeRun(t, { from: b.result.id, mode: "automatic", prompt: prompt("a, rim", 3), workflow: wf });
  assert.notEqual(c.version, a.version);
  assert.equal(c.version.parent, a.version.id);
  // Going back to the first result and changing something else makes a sibling branch.
  const d = placeRun(t, { from: a.result.id, mode: "automatic", prompt: prompt("a, warm", 4), workflow: wf });
  assert.equal(d.version.parent, a.version.id);
  assert.equal(c.version.branch, a.version.branch);
  assert.notEqual(d.version.branch, a.version.branch); // a already had a child: going back and changing opens a branch
});

test("checkpoint mode collects runs until closed", () => {
  const t = newTree();
  const a = placeRun(t, { from: null, mode: "checkpoints", prompt: prompt("a", 1), workflow: wf });
  const b = placeRun(t, { from: a.result.id, mode: "checkpoints", prompt: prompt("a, b", 2), workflow: wf });
  assert.equal(b.version, a.version);
  assert.equal(t.open, a.version.id);
  assert.ok(b.result.prompt, "a run with different settings keeps its own prompt");
  t.open = null;
  const c = placeRun(t, { from: b.result.id, mode: "checkpoints", prompt: prompt("a, b", 3), workflow: wf });
  assert.equal(c.version.parent, a.version.id);
  assert.equal(findResult(t, c.result.id).version, c.version);
});

test("validateTree rejects broken trees", () => {
  const t = newTree();
  placeRun(t, { from: null, mode: "automatic", prompt: prompt("a", 1), workflow: wf });
  assert.equal(validateTree(t), t);
  t.versions[0].parent = "missing";
  assert.throws(() => validateTree(t));
});

test("migrateV1 groups runs and keeps previews", () => {
  const old = {
    schema: 1, name: "old", nodes: [
      { id: "r1", parent: null, name: "Version 1", workflow: wf, prompt: prompt("a", 1), images: [{ filename: "x.png", preview: "data:image/jpeg;base64,AAAA" }], status: "complete" },
      { id: "r2", parent: "r1", groupId: "r1", name: "Version 1", workflow: wf, prompt: prompt("a", 2), images: [], status: "complete" },
      { id: "r3", parent: "r2", name: "Version 2", workflow: wf, prompt: prompt("a, b", 3), images: [], status: "running" },
    ],
  };
  const { tree, thumbs } = migrateV1(old);
  assert.equal(tree.versions.length, 2);
  assert.equal(tree.versions[0].results.length, 2);
  assert.equal(tree.versions[1].parent, tree.versions[0].id);
  assert.equal(tree.versions[1].results[0].status, "unknown");
  assert.equal(thumbs.length, 1);
});

test("checkpoint mode: continuing from another result opens a new checkpoint under it", () => {
  const t = newTree();
  const a = placeRun(t, { from: null, mode: "checkpoints", prompt: prompt("a", 1), workflow: wf });
  t.open = null; // saved
  const b = placeRun(t, { from: a.result.id, mode: "checkpoints", prompt: prompt("b", 2), workflow: wf });
  assert.equal(t.open, b.version.id);
  const c = placeRun(t, { from: a.result.id, mode: "checkpoints", prompt: prompt("c", 3), workflow: wf });
  assert.notEqual(c.version, b.version);
  assert.equal(c.version.parent, a.version.id);
  assert.equal(t.open, c.version.id);
});

test("differences reports JSON widgets as edited, not as phrases", () => {
  const a = prompt("x", 1), b = prompt("x", 1);
  a[9] = { class_type: "Picker", inputs: { picks: '{"picks":[]}' } };
  b[9] = { class_type: "Picker", inputs: { picks: '{"picks":[{"x":0.7}]}' } };
  assert.deepEqual(differences(a, b).map((c) => c.what), ["edited"]);
});

const withNodes = (...types) => ({ nodes: types.map((type, i) => ({ id: i + 1, type, widgets_values: [] })) });

test("adding nodes branches once, before any run; the run joins that version", () => {
  const t = newTree();
  const a = placeRun(t, { from: null, mode: "automatic", prompt: prompt("a", 1), workflow: withNodes("KSampler") });
  const mk = (...types) => noteStructure(t, { from: a.result.id, mode: "automatic", prompt: prompt("a", 1), workflow: withNodes(...types) });
  const one = mk("KSampler", "VAEDecode");
  assert.ok(one.created);
  const two = mk("KSampler", "VAEDecode", "SaveImage"); // more nodes before generating: same change
  assert.equal(two.version, one.version);
  assert.equal(t.versions.length, 2);
  assert.deepEqual(two.version.changes.map((c) => c.what), ["added", "added"]);
  const run = placeRun(t, { from: a.result.id, mode: "automatic", prompt: prompt("a", 2), workflow: withNodes("KSampler", "VAEDecode", "SaveImage") });
  assert.equal(run.version, one.version);
  assert.equal(t.pending, null);
  assert.equal(t.versions.length, 2);
});

test("undoing the node change removes the pending branch; notes and reroutes do not count", () => {
  const t = newTree();
  const a = placeRun(t, { from: null, mode: "automatic", prompt: prompt("a", 1), workflow: withNodes("KSampler") });
  const args = (...types) => ({ from: a.result.id, mode: "automatic", prompt: prompt("a", 1), workflow: withNodes(...types) });
  assert.equal(noteStructure(t, args("KSampler", "Note", "Reroute")), null);
  noteStructure(t, args("KSampler", "VAEDecode"));
  assert.ok(noteStructure(t, args("KSampler")).removed);
  assert.equal(t.versions.length, 1);
});

test("a node change with the same prompt still branches on the next run", () => {
  const t = newTree();
  const a = placeRun(t, { from: null, mode: "automatic", prompt: prompt("a", 1), workflow: withNodes("KSampler") });
  const b = placeRun(t, { from: a.result.id, mode: "automatic", prompt: prompt("a", 2), workflow: withNodes("KSampler", "PreviewImage") });
  assert.notEqual(b.version, a.version);
});

test("checkpoint mode: a node change closes the open checkpoint", () => {
  const t = newTree();
  const a = placeRun(t, { from: null, mode: "checkpoints", prompt: prompt("a", 1), workflow: withNodes("KSampler") });
  const s = noteStructure(t, { from: a.result.id, mode: "checkpoints", prompt: prompt("a", 1), workflow: withNodes("KSampler", "VAEDecode") });
  assert.equal(t.open, s.version.id);
  const b = placeRun(t, { from: a.result.id, mode: "checkpoints", prompt: prompt("a", 2), workflow: withNodes("KSampler", "VAEDecode") });
  assert.equal(b.version, s.version);
  const c = placeRun(t, { from: b.result.id, mode: "checkpoints", prompt: prompt("a, x", 3), workflow: withNodes("KSampler", "VAEDecode") });
  assert.equal(c.version, s.version);
});

test("workflowKey ignores layout, sees values and wiring", () => {
  const w = (value, x) => ({ nodes: [{ id: 1, type: "A", pos: [x, 0], widgets_values: [value], inputs: [{ link: 3 }] }], links: [[3, 1, 0, 1, 0, "X"]] });
  assert.equal(workflowKey(w("a", 0)), workflowKey(w("a", 500)));
  assert.notEqual(workflowKey(w("a", 0)), workflowKey(w("b", 0)));
});

test("external versions hang off the latest version and resume from a run", () => {
  const t = newTree();
  const a = placeRun(t, { from: null, mode: "automatic", prompt: prompt("a", 1), workflow: withNodes("KSampler") });
  const e = addExternal(t, { from: a.result.id, prompt: prompt("a, rim", 1), workflow: withNodes("KSampler"), file: "workflows/x (propuesta).json", proposal: true });
  assert.equal(e.parent, a.version.id);
  assert.equal(e.name, "Proposal: x (propuesta)");
  assert.deepEqual(e.changes.map((c) => c.key), ["text"]);
  validateTree(t);
  const r = placeRun(t, { from: e.id, mode: "automatic", prompt: prompt("a, rim", 2), workflow: withNodes("KSampler") });
  assert.equal(r.version, e);
});

test("mergeVersions folds a chain into one checkpoint and keeps every result", () => {
  const t = newTree();
  const mk = (from, text) => placeRun(t, { from, mode: "automatic", prompt: prompt(text, 1), workflow: wf });
  const a = mk(null, "a"), b = mk(a.result.id, "b"), c = mk(b.result.id, "c"), d = mk(c.result.id, "d");
  const side = mk(b.result.id, "side"); // branch leaving the middle of the chain
  assert.deepEqual(chainBetween(t, c.version.id, a.version.id), [a.version.id, c.version.id]);
  assert.equal(chainBetween(t, d.version.id, side.version.id), null);
  const merged = mergeVersions(t, a.version.id, c.version.id);
  assert.equal(merged, c.version);
  assert.equal(merged.parent, null);
  assert.equal(merged.results.length, 3);
  assert.equal(merged.results.filter((r) => r.prompt).length, 2); // a and b keep their own settings
  assert.equal(t.versions.length, 3);
  assert.equal(side.version.parent, merged.id);
  assert.equal(d.version.parent, merged.id);
  validateTree(t);
  assert.throws(() => mergeVersions(t, d.version.id, side.version.id));
});

test("workflowKey treats empty widget values as missing and sees named values", () => {
  const bare = { nodes: [{ id: 1, type: "P", inputs: [{ link: 1 }] }] };
  const empty = { nodes: [{ id: 1, type: "P", widgets_values: [], widgets_values_named: {}, inputs: [{ link: 1 }] }] };
  assert.equal(workflowKey(bare), workflowKey(empty));
  const named = { nodes: [{ id: 1, type: "P", widgets_values_named: { text: "x" }, inputs: [{ link: 1 }] }] };
  assert.notEqual(workflowKey(bare), workflowKey(named));
});

test("historyRows: a test you leave is an exit above its point, and one you merge is a detour of main", () => {
  const t = newTree(), a = mk(t, null, "a"), b = mk(t, a.result.id, "b");
  const say = (here, ...open) => historyRows(t, here?.version.id, new Set(open)).rows.filter((r) => r.t !== "day").map((r) => r.t === "head" ? `[${r.name}${r.here ? "*" : ""}]` : r.t === "point" ? `${r.lane}:${r.v.no}` : r.t === "fold" ? `${r.lane}(${r.name} ${r.count})` : r.t === "from" ? `from ${r.v.no}` : r.t);
  startBranch(t, b.version, "test");
  assert.deepEqual(say(b), ["[test*]", "empty", "from v1.2", "[main]", "0:v1.2", "0:v1.1"]);                // seen as soon as it is started
  const x = mk(t, b.result.id, "x"), y = mk(t, x.result.id, "y"), z = mk(t, y.result.id, "z");
  assert.deepEqual(say(z), ["[test*]", "0:test 3", "0:test 2", "0:test 1", "from v1.2", "[main]", "0:v1.2", "0:v1.1"]);
  assert.deepEqual(say(b), ["[main*]", "1(test 3)", "0:v1.2", "0:v1.1"]);                                  // back on main
  assert.deepEqual(say(b, `b:${x.version.branch}`), ["[main*]", "1(test 3)", "1:test 3", "1:test 2", "1:test 1", "0:v1.2", "0:v1.1"]);
  const c = mk(t, b.result.id, "c"), head = historyRows(t, z.version.id).rows[0];
  assert.deepEqual([c.version.no, head.ahead, head.behind], ["v1.3", 3, 1]);
  promote(t, x.version.branch);
  assert.deepEqual(say(z), ["[main*]", "0:v2.3", "1(test 2)", "1:main (replaced) 1", "0:v1.2", "0:v1.1"]);
  const h = historyRows(t, z.version.id);
  assert.deepEqual(h.groups.map((g) => g.kind), ["merged", "branch"]);
  assert.deepEqual(h.where.get(x.version.id), [`m:${x.version.id}`]);                                        // what to open to see it
  const r = historyRows(t, z.version.id, new Set([`m:${x.version.id}`]));
  assert.deepEqual(r.groups[0].to - r.groups[0].from, 2);
  assert.deepEqual([r.rows[r.lines[0].from].v.no, r.rows[r.lines[0].to].v.no], ["v2.3", "v1.1"]);             // main never breaks
});

test("historyRows folds old points of main and shows every version exactly once when all is open", () => {
  const t = newTree(); let last = null; const all = [];
  for (let i = 0; i < 30; i++) all.push(last = mk(t, last?.result.id ?? null, `p${i}`));
  startBranch(t, all[2].version, "side"); const s1 = mk(t, all[2].result.id, "s1"); startBranch(t, s1.version, "deep"); mk(t, s1.result.id, "d1");
  const closed = historyRows(t, last.version.id);
  assert.equal(closed.rows.filter((r) => r.t === "point").length, 20);
  const open = new Set([...closed.where.values()].flat()), full = historyRows(t, last.version.id, open).rows.filter((r) => r.t === "point").map((r) => r.v.id);
  assert.equal(full.length, t.versions.length);
  assert.equal(new Set(full).size, t.versions.length);
  assert.equal(historyRows(newTree(), null).rows.length, 0);
});

test("historyRows shows a merged point that is alone, and ties each branch to its own point", () => {
  const t = newTree(), a = mk(t, null, "a"), side = (n) => { startBranch(t, a.version, n); return mk(t, a.result.id, n); };
  mk(t, a.result.id, "b"); side("one"); side("two");
  const s = side("test"), s2 = mk(t, s.result.id, "s2");
  promote(t, s.version.branch);
  const h = historyRows(t, s2.version.id), kinds = h.rows.filter((r) => r.t !== "day");
  assert.deepEqual(kinds.slice(1, 3).map((r) => [r.t, r.lane]), [["point", 0], ["point", 1]]);
  assert.equal(kinds.at(-1).v.id, a.version.id);                                                             // every exit is above the point it leaves
  for (const g of h.groups.filter((x) => x.kind === "branch")) assert.equal(h.rows[g.parent].v.id, a.version.id);
});

test("historyRows keeps to two lanes: a branch of a branch goes above it and says where it left", () => {
  const t = newTree(), a = mk(t, null, "a"), go = (from, n) => { startBranch(t, from.version, n); return mk(t, from.result.id, n); };
  const one = go(a, "one"), one2 = mk(t, one.result.id, "one2"), two = go(one, "two"); go(two, "three"); mk(t, a.result.id, "b");
  const show = (...open) => historyRows(t, a.version.id, new Set(open)).rows.filter((r) => r.lane === 1).map((r) => r.only?.from ? `${r.only.name} from ${r.only.from.no}` : r.t === "fold" ? `(${r.name} ${r.count}, ${r.inside} inside)` : r.v.no);
  assert.deepEqual(show(), ["(one 2, 2 inside)"]);
  assert.deepEqual(show(`b:${one.version.branch}`), ["three from two 1", "two from one 1", "(one 2, 2 inside)", "one 2", "one 1"]);
  assert.equal(Math.max(...historyRows(t, one2.version.id, new Set([...historyRows(t, a.version.id).where.values()].flat())).rows.map((r) => r.lane || 0)), 1);
});

test("starting a branch again takes the name back when the first one was never used", () => {
  const t = newTree(), a = mk(t, null, "a");
  startBranch(t, a.version, "test");
  assert.equal(startBranch(t, a.version, "test").name, "test");
});

test("describe says what an unnamed point did", () => {
  const p = (changes, more) => describe({ name: "", parent: "x", changes, ...more });
  assert.equal(p([{ key: "steps", from: "20", to: "30" }]), "steps 20 → 30");
  assert.equal(p([{ key: "cfg", from: "1", to: "2" }, { what: "added", title: "Upscale" }]), "Added Upscale, +1 more");
  assert.equal(p([{ key: "text", del: ["a cat"], ins: ["a dog"] }]), "text: + a dog");
  assert.equal(p([{ key: "image", from: "—", to: '["12",0]' }]), "image connected");
  assert.equal(p([], { parent: null }), "First version");
  assert.equal(p([], { name: "Hero" }), "Hero");
});

test("the same links in another order are the same canvas", () => {
  const w = (...links) => ({ nodes: [{ id: 1, type: "A" }], links }), x = [1, 1, 0, 2, 0, "X"], y = [2, 1, 0, 3, 0, "X"];
  assert.equal(workflowKey(w(x, y), true), workflowKey(w(y, x), true));
  assert.notEqual(workflowKey(w(x, y), true), workflowKey(w(x), true));
});

test("branch names keep the letters of accented words", () => {
  assert.equal(suggestBranchName(newTree(), null, "Vídeo extendido, año y acción"), "video-extendido-ano-y-accion");
});

test("summarizeChanges tells nodes, values and connections apart", () => {
  const ch = [{ what: "added" }, { what: "removed" }, { what: "replaced" }, { key: "cfg", from: "1", to: "2" }, { key: "text", del: [], ins: ["x"] },
    { key: "mask", what: "edited" }, { key: "image", from: "—", to: '["12",0]' }, { key: "clip", from: '["5:3",1]', to: "—" }, { key: "size", from: "[1,2]", to: "[3,4]" }];
  assert.deepEqual(summarizeChanges(ch), { add: 2, del: 2, values: 4, links: 2 });
});

test("workflowKey loose ignores seeds; isRecorded and addSnapshot keep unrun edits", () => {
  const w = (seed, text) => ({ nodes: [{ id: 1, type: "K", widgets_values: [seed, "randomize", text], widgets_values_named: { seed, control_after_generate: "randomize", text }, inputs: [] }] });
  assert.equal(workflowKey(w(1, "a"), true), workflowKey(w(2, "a"), true));
  assert.notEqual(workflowKey(w(1, "a")), workflowKey(w(2, "a")));
  assert.notEqual(workflowKey(w(1, "a"), true), workflowKey(w(1, "b"), true));
  const t = newTree();
  const a = placeRun(t, { from: null, mode: "automatic", prompt: prompt("a", 1), workflow: w(1, "a") });
  assert.ok(isRecorded(t, w(9, "a")));             // only the seed moved on
  assert.ok(!isRecorded(t, w(9, "typed, not run")));
  const snap = addSnapshot(t, { from: a.result.id, prompt: prompt("typed", 9), workflow: w(9, "typed, not run"), name: "Before restoring 1.01" });
  assert.equal(snap.parent, a.version.id);
  assert.equal(snap.no, "v1.2");
  assert.ok(isRecorded(t, w(3, "typed, not run")));
  validateTree(t);
});

const mk = (t, from, text, workflow = wf) => placeRun(t, { from, mode: "automatic", prompt: prompt(text, 1), workflow });

test("points join main; going on from a point that has a child opens a branch", () => {
  const t = newTree();
  const a = mk(t, null, "a"), b = mk(t, a.result.id, "b"), c = mk(t, b.result.id, "c");
  assert.deepEqual([a, b, c].map((x) => x.version.no), ["v1.1", "v1.2", "v1.3"]);
  assert.equal(t.main, c.version.id);
  const f = mk(t, a.result.id, "fork");                   // a already has a child
  assert.equal(f.version.no, "from-v1.1 1");              // named after where it started
  assert.equal(t.main, c.version.id);                      // main did not move
  assert.equal(mk(t, f.result.id, "fork 2").version.no, "from-v1.1 2");
  assert.equal(mk(t, c.result.id, "d").version.no, "v1.4");
});

test("changing nodes saves a point on the same branch, it does not branch", () => {
  const t = newTree();
  const base = withNodes("KSampler");
  const a = mk(t, null, "a", base);
  const s = noteStructure(t, { from: a.result.id, mode: "automatic", prompt: prompt("a", 1), workflow: withNodes("KSampler", "NewNode") });
  assert.equal(s.version.no, "v1.2");
  assert.equal(t.main, s.version.id);
  noteStructure(t, { from: a.result.id, mode: "automatic", prompt: prompt("a", 1), workflow: base }); // undone
  assert.equal(t.versions.length, 1);
  assert.equal(t.main, a.version.id);                      // main goes back with it
});

test("Start branch: the next point opens a named branch even from main's head", () => {
  const t = newTree();
  const a = mk(t, null, "a"), b = mk(t, a.result.id, "b");
  startBranch(t, b.version, "hero");
  const h1 = mk(t, b.result.id, "hero 1 text");
  assert.equal(h1.version.no, "hero 1");
  assert.equal(t.main, b.version.id);
  assert.equal(mk(t, h1.result.id, "hero 2 text").version.no, "hero 2");
  assert.equal(mk(t, b.result.id, "back on main").version.no, "v1.3");   // main's head keeps going on main
  renameBranch(t, h1.version.branch, "variant");
  assert.equal(h1.version.no, "variant 1");
  assert.deepEqual(branchList(t).filter((x) => x.active).map((x) => x.name), ["variant"]);
});

test("promote makes a branch main and keeps what main had since it forked", () => {
  const t = newTree();
  const a = mk(t, null, "a"), b = mk(t, a.result.id, "b"), c = mk(t, b.result.id, "c");
  startBranch(t, a.version, "hero");
  const h1 = mk(t, a.result.id, "h1"), h2 = mk(t, h1.result.id, "h2");
  const r = promote(t, h2.version.branch);
  assert.equal(t.main, h2.version.id);
  assert.equal(r.replaced, 2);
  assert.deepEqual([b, c].map((x) => x.version.no), ["main (replaced) 1", "main (replaced) 2"]);
  assert.equal(t.branches[b.version.branch].state, "archived");
  assert.ok(lineage(t).has(h1.version.id) && !lineage(t).has(c.version.id));
  assert.deepEqual([h1, h2].map((x) => x.version.no), ["v2.1", "v2.2"]);  // the promoted points are release 2
  assert.deepEqual([h1, h2].map((x) => x.version.was), ["hero 1", "hero 2"]); // and remember where they came from
  assert.equal(r.absorbed.length, 2);
  assert.equal(t.branches[h1.version.branch].name, "main");                    // the branch itself is gone
  assert.ok(!Object.values(t.branches).some((x) => x.name === "hero"));
  assert.equal(mk(t, h2.result.id, "next").version.no, "v2.3");           // work goes on on main, in the same release
  assert.throws(() => promote(t, t.mainBranch));
});

test("trees from before named branches: main is the line to where the canvas is", () => {
  const t = newTree();
  const v = (id, parent, created, name) => ({ id, parent, created, name, favorite: false, key: id, prompt: prompt(id, 1), workflow: wf, results: [], changes: [] });
  for (const k of ["model", "branches", "mainBranch", "main", "nextBranch", "namesV", "absorbV", "versioned", "major"]) delete t[k];
  t.versions.push(v("r", null, 1, "Version 1"), v("a", "r", 2, "Checkpoint 2"), v("b", "r", 3, "Hero shot"), v("c", "a", 4, "Version 4"));
  t.cursor = "c";
  validateTree(t);
  assert.equal(t.model, 2);
  assert.deepEqual(t.versions.map((x) => x.no), ["v1.1", "v1.2", "old-1 1", "v1.3"]);
  assert.deepEqual(t.versions.map((x) => x.name), ["", "", "Hero shot", ""]);
  assert.equal(t.main, "c");
  assert.equal(t.branches[t.versions[2].branch].state, "archived");
  assert.equal(validateTree(t), t);                                          // idempotent
});

test("forkTree starts an independent workflow from a version and remembers where it came from", () => {
  const t = newTree("Base Workflow");
  const a = mk(t, null, "a"), b = mk(t, a.result.id, "b");
  const f = forkTree(t, b.version, "Variant");
  assert.notEqual(f.id, t.id);
  assert.equal(f.versions.length, 1);
  assert.equal(f.versions[0].no, "v1.1");
  assert.equal(f.main, f.versions[0].id);
  assert.deepEqual(f.forkedFrom, { tree: t.id, name: "Base Workflow", version: b.version.id, no: "v1.2" });
  validateTree(f);
});

test("splitTree gives each workflow its own tree, renumbered, remembering where it started", () => {
  const t = newTree("Base Workflow");
  const w = (id, ...types) => ({ id, nodes: types.map((type, i) => ({ id: i + 1, type, widgets_values: [] })) });
  const a1 = mk(t, null, "a1", w("A", "K")), a2 = mk(t, a1.result.id, "a2", w("A", "K"));
  const b1 = mk(t, a2.result.id, "b1", w("B", "K", "X")), b2 = mk(t, b1.result.id, "b2", w("B", "K", "X"));
  const c1 = mk(t, b1.result.id, "c1", w("C", "K", "X", "Y"));       // another workflow that started from b1
  t.cursor = c1.result.id;
  assert.deepEqual(workflowGroups(t).map((g) => [g.id, g.versions.length]), [["A", 2], ["B", 2], ["C", 1]]);
  const { kept, created } = splitTree(t, ["Base Workflow", "Detail", "Variant"]);
  assert.equal(kept.versions.length, 2);
  assert.deepEqual(kept.versions.map((v) => v.no), ["v1.1", "v1.2"]);
  assert.equal(kept.main, a2.version.id);
  assert.equal(created.length, 2);
  const [portrait, sheet] = created;
  assert.deepEqual([portrait.name, sheet.name], ["Detail", "Variant"]);
  assert.deepEqual(portrait.versions.map((v) => v.no), ["v1.1", "v1.2"]);
  assert.equal(portrait.versions[0].parent, null);
  assert.deepEqual(portrait.forkedFrom, { tree: kept.id, name: "Base Workflow", version: a2.version.id, no: "v1.2" });
  assert.equal(sheet.forkedFrom.tree, portrait.id);                  // it started from a version that now lives in Portrait
  assert.equal(sheet.forkedFrom.no, "v1.1");
  assert.equal(sheet.cursor, c1.result.id);                          // the canvas keeps its place
  assert.deepEqual(kept.moved, { B: portrait.id, C: sheet.id });
  assert.deepEqual(portrait.links.ids, ["B"]);
  for (const x of [kept, ...created]) validateTree(x);
  assert.throws(() => splitTree(kept));                             // one workflow left: nothing to split
});

test("splitTree can leave some workflows in the original tree", () => {
  const t = newTree("Base");
  const w = (id) => ({ id, nodes: [] });
  const a = mk(t, null, "a", w("A")), b = mk(t, a.result.id, "b", w("B")), c = mk(t, b.result.id, "c", w("C"));
  t.cursor = c.result.id;
  const { kept, created } = splitTree(t, ["Base", "B tree", "C tree"], new Set([1]));   // B stays
  assert.deepEqual(created.map((x) => x.name), ["C tree"]);
  assert.equal(kept.versions.length, 2);
  assert.deepEqual(kept.moved, { C: created[0].id });
  assert.equal(created[0].forkedFrom.tree, kept.id);
  assert.equal(kept.versions.find((v) => v.id === kept.main).no, "v1.1");        // a left-behind version does not become head
  for (const x of [kept, ...created]) validateTree(x);                              // nothing points at a moved version
});

test("addAgent keeps an agent's change as a version with its reason and diff", () => {
  const t = newTree();
  const a = mk(t, null, "a, plain");
  const v = addAgent(t, { from: a.result.id, prompt: prompt("a, detail", 1), workflow: wf, reason: "Make the prompt more specific" });
  assert.equal(v.agent, true);
  assert.equal(v.name, "Agent: Make the prompt more specific");
  assert.equal(v.parent, a.version.id);
  assert.deepEqual(v.changes.map((c) => c.key), ["text"]);
  assert.equal(t.main, v.id);                                           // the canvas goes on from it, on main
  assert.equal(addAgent(t, { from: v.id, prompt: prompt("x", 1), workflow: wf, reason: "y".repeat(100) }).name.length, 7 + 60);
  validateTree(t);
});

test("branches are named after what started them", () => {
  const t = newTree();
  const a = mk(t, null, "a"), b = mk(t, a.result.id, "b");
  const f1 = mk(t, a.result.id, "fork one"), f2 = mk(t, a.result.id, "fork two");        // two forks from the same point
  assert.deepEqual([f1, f2].map((x) => x.version.no), ["from-v1.1 1", "from-v1.1-2 1"]);
  assert.equal(suggestBranchName(t, b.version), "from-v1.2");
  assert.equal(addAgent(t, { from: f1.result.id, prompt: prompt("agent 1", 1), workflow: wf, reason: "Stay" }).no, "from-v1.1 2");  // at the end of a branch: it goes on there
  const ag = addAgent(t, { from: a.result.id, prompt: prompt("agent", 1), workflow: wf, reason: "Add two reference images!" });
  assert.equal(ag.no, "add-two-reference-images 1");                                 // from an older point: its own line, named after the reason
  assert.equal(addAgent(t, { from: b.result.id, prompt: prompt("agent 2", 1), workflow: wf, reason: "Tidy" }).no, "v1.3");  // at main's head: main
});

test("branches an earlier version called branch-N become old-N by age, once", () => {
  const t = newTree();
  const a = mk(t, null, "a"), b = mk(t, a.result.id, "b"), f = mk(t, a.result.id, "x"), g = mk(t, a.result.id, "y");   // f and g fork from a
  t.branches[f.version.branch].name = "branch-12"; t.branches[g.version.branch].name = "branch-7";
  for (const v of t.versions) v.no = `${t.branches[v.branch].name} ${v.n}`;
  delete t.namesV;
  validateTree(t);
  assert.deepEqual([f.version.no, g.version.no], ["old-1 1", "old-2 1"]);              // oldest first, whatever the old number
  t.branches[f.version.branch].name = "my-name";                                        // renamed by the user afterwards
  validateTree(t);
  assert.equal(f.version.no, "old-1 1");                                                 // not touched again
  assert.equal(t.branches[f.version.branch].name, "my-name");
});

test("a tree promoted by an earlier version gets its promoted points renumbered as main once", () => {
  const t = newTree();
  const a = mk(t, null, "a"), b = mk(t, a.result.id, "b");
  startBranch(t, a.version, "hero");
  const h1 = mk(t, a.result.id, "h1"), h2 = mk(t, h1.result.id, "h2");
  t.main = h2.version.id;                                                        // what the old promote left: main moved, labels kept
  b.version.branch = t.mainBranch; delete t.absorbV;
  validateTree(t);
  assert.deepEqual([h1, h2].map((x) => x.version.no), ["v2.1", "v2.2"]);     // a promotion is a new release
  assert.equal(t.absorbV, 1);
  assert.equal(absorbIntoMain(t).length, 0);                                     // nothing left to do
});

test("main's versions are releases: a promotion is a new major, everything else a new minor", () => {
  const t = newTree();
  const a = mk(t, null, "a"), b = mk(t, a.result.id, "b"), c = mk(t, b.result.id, "c");
  assert.deepEqual([a, b, c].map((x) => x.version.no), ["v1.1", "v1.2", "v1.3"]);
  startBranch(t, c.version, "hero");
  const h1 = mk(t, c.result.id, "h1"), h2 = mk(t, h1.result.id, "h2");
  assert.deepEqual([h1, h2].map((x) => x.version.no), ["hero 1", "hero 2"]);       // a branch is numbered by its own name
  promote(t, h1.version.branch);
  assert.deepEqual([h1, h2].map((x) => x.version.no), ["v2.1", "v2.2"]);
  assert.equal(t.major, 2);
  const d = mk(t, h2.result.id, "d");
  assert.equal(d.version.no, "v2.3");
  startBranch(t, d.version, "again");
  const e = mk(t, d.result.id, "e"), f = mk(t, e.result.id, "f");
  promote(t, e.version.branch);
  assert.deepEqual([e, f].map((x) => x.version.no), ["v3.1", "v3.2"]);               // the next promotion is release 3
  validateTree(t);
});

test("trees numbered main N get releases: v1.n, and a new major for each run of promoted points", () => {
  const t = newTree();
  const a = mk(t, null, "a"), b = mk(t, a.result.id, "b"), c = mk(t, b.result.id, "c"), d = mk(t, c.result.id, "d");
  for (const x of [a, b, c, d]) { delete x.version.major; delete x.version.minor; x.version.no = `main ${x.version.n}`; }
  c.version.was = "hero 1"; d.version.was = "hero 2";                              // came in by promotion
  delete t.versioned; delete t.major;
  validateTree(t);
  assert.deepEqual([a, b, c, d].map((x) => x.version.no), ["v1.1", "v1.2", "v2.1", "v2.2"]);
  assert.equal(t.major, 2);
  assert.equal(mk(t, d.result.id, "e").version.no, "v2.3");
});

// A live graph as the frontend has it, reduced to what readGraph looks at.
const liveNode = (id, type, title, pos, widgets = {}, inputs = []) => ({ id, type, title, pos, size: [200, 100], mode: 0,
  widgets: Object.entries(widgets).map(([name, value]) => ({ name, value })), inputs: inputs.map(([name, link]) => ({ name, type: "X", link })), outputs: [{ name: "OUT", type: "X" }, { name: "MASK", type: "X" }] });
const liveGraph = (nodes, links = {}) => ({ _nodes: nodes, links, getNodeById(id) { return this._nodes.find((n) => n.id === id); } });
const sample = () => liveGraph([
  liveNode(1, "Loader", "Loader", [0, 0]),
  liveNode(2, "Text", "Prompt", [300, 0], { text: "a cat", seed: 1 }, [["clip", 7]]),
], { 7: { origin_id: 1, origin_slot: 0 } });

test("readGraph gives ids, values and links, and follows subgraphs", () => {
  const g = sample();
  g._nodes[0].subgraph = { ...liveGraph([liveNode(5, "Inner", "", [0, 0], {}, [["x", 1]])], { 1: { origin_id: -10, origin_slot: 0 } }), inputs: [{ name: "model" }] };
  const nodes = readGraph(g);
  assert.deepEqual(nodes.map((n) => n.id), ["1", "1:5", "2"]);
  assert.equal(nodes[1].title, "Inner");
  assert.deepEqual(nodes[1].inputs[0].from, { node: "input", output: "model" });
  assert.deepEqual(nodes[2].widgets, { text: "a cat", seed: 1 });
  assert.deepEqual(nodes[2].inputs[0].from, { node: "1", output: "OUT" });
});

test("canvasMark changes with what a person does to the canvas, and only then", () => {
  const mark = (edit) => { const g = sample(); edit?.(g); return canvasMark(readGraph(g)); }, base = mark();
  assert.equal(mark((g) => g._nodes.reverse()), base);                              // brought to the front
  assert.equal(mark((g) => { g._nodes[0].size = [400, 400]; }), base);
  assert.equal(mark((g) => { g._nodes[1].widgets[1].value = 99; }), base);         // the seed moved on
  for (const edit of [(g) => { g._nodes[0].pos = [5, 0]; }, (g) => { g._nodes[0].title = "x"; }, (g) => { g._nodes[0].mode = 4; }, (g) => { g._nodes[1].widgets[0].value = "a dog"; },
    (g) => { g._nodes[1].inputs[0].link = null; }, (g) => { g.links[7].origin_slot = 1; }, (g) => g._nodes.pop()]) assert.notEqual(mark(edit), base);
});

test("canvasDiff says what changed by node, with the values and names before and after", () => {
  const before = readGraph(sample()), g = sample();
  g._nodes[1].title = "Positive"; g._nodes[1].widgets[0].value = "a dog"; g._nodes[1].mode = 4; g.links[7] = { origin_id: 3, origin_slot: 0 };
  g._nodes.push(liveNode(3, "Loader", "New loader", [0, 0], { name: "b" })); g._nodes.shift();
  const d = canvasDiff(before, readGraph(g));
  assert.deepEqual(d.map((n) => [n.what, n.title, n.was]), [["changed", "Positive", "Prompt"], ["added", "New loader", undefined], ["removed", "Loader", undefined]]);
  assert.deepEqual(d[0].rows.map((r) => [r.key, r.from, r.to]), [["Title", "Prompt", "Positive"], ["Mode", "active", "bypass"], ["text", "a cat", "a dog"], ["clip", "Loader", "New loader"]]);
  assert.deepEqual(d[1].rows.map((r) => [r.key, r.from, r.to]), [["name", null, "b"]]);
  assert.deepEqual(canvasDiff(before, before), []);
  g._nodes = sample()._nodes; g.links[7] = { origin_id: 1, origin_slot: 1 };         // another output of the same node
  assert.deepEqual(canvasDiff(before, readGraph(g))[0].rows.map((r) => [r.from, r.to]), [["Loader (OUT)", "Loader (MASK)"]]);
});

test("freeSpot keeps a free position and moves a covered one to the nearest gap", () => {
  const boxes = [[0, 0, 200, 100], [0, 130, 200, 100], [230, 0, 200, 100]];
  const hits = (p, [w, h]) => boxes.some((r) => p[0] < r[0] + r[2] && r[0] < p[0] + w && p[1] < r[1] + r[3] && r[1] < p[1] + h);
  assert.deepEqual(freeSpot([1000, 1000], [50, 50], boxes), [1000, 1000]);
  assert.deepEqual(freeSpot([200, 100], [50, 25], boxes), [200, 100]);              // touching is not covering
  assert.deepEqual(freeSpot([0, 0], [200, 100], []), [0, 0]);
  for (const want of [[0, 0], [10, 140], [100, 50], [240, 10]]) assert.equal(hits(freeSpot(want, [200, 100], boxes), [200, 100]), false);
  assert.deepEqual(freeSpot([0, 135], [200, 100], boxes), [0, 260]);
});

test("anchorOf finds the closest existing node through the connections of the request", () => {
  const link = (from, to) => ({ connect: { from, output: "o", to, input: "i" } });
  const find = (x) => (typeof x === "number" ? { id: x } : null);
  assert.deepEqual(anchorOf("a", [link(4, "a")], find), { node: { id: 4 }, steps: 1 });
  assert.deepEqual(anchorOf("a", [link("a", "b"), link("b", 3)], find), { node: { id: 3 }, steps: -2 });   // two columns to its left
  assert.equal(anchorOf("a", [link("a", "b"), link("b", "a")], find), null);
});

test("a packed tree reads back the same, keeps repeated data once and can be saved again after a run", () => {
  const t = newTree("p"), big = "x".repeat(5000);
  const p = (text) => ({ 1: { class_type: "Big", inputs: { data: big, text } } });
  const w = (text) => ({ nodes: [{ id: 1, type: "Big", widgets_values: [big, text, null, undefined], widgets_values_named: { data: big, text } }], links: [] });
  let from = null;
  for (const x of ["a", "b", "c"]) from = placeRun(t, { from, mode: "automatic", prompt: p(x), workflow: w(x), promptId: x }).result.id;
  const same = () => assert.deepEqual(readTree(JSON.parse(packTree(t))), JSON.parse(JSON.stringify(t)));
  same();
  assert.equal(packTree(t).split(big).length - 1, 1);
  placeRun(t, { from, mode: "automatic", prompt: p("d"), workflow: w("d"), promptId: "d" });
  same();
  const back = readTree(JSON.parse(packTree(t)));
  back.versions[0].workflow.nodes[0].widgets_values[1] = "edited";             // no object is shared between points
  assert.equal(back.versions[1].workflow.nodes[0].widgets_values[1], "b");
  assert.equal(placeRun(back, { from: back.versions.at(-1).results[0].id, mode: "automatic", prompt: p("d"), workflow: w("d"), promptId: "e" }).version.id, t.versions.at(-1).id);
});

test("data that looks like a reference is saved unpacked", () => {
  const t = newTree("r");
  placeRun(t, { from: null, mode: "automatic", prompt: { 1: { class_type: "A", inputs: { v: { $nkd: 0 } } } }, workflow: { nodes: [{ id: 1, type: "A" }], links: [] }, promptId: "1" });
  assert.deepEqual(readTree(JSON.parse(packTree(t))), JSON.parse(JSON.stringify(t)));
});

test("a tree with the old long keys still matches the same configuration", () => {
  const t = newTree("old"), w = { nodes: [{ id: 1, type: "A" }], links: [] }, p = { 1: { class_type: "A", inputs: { v: 1 } } };
  const { version, result } = placeRun(t, { from: null, mode: "automatic", prompt: p, workflow: w, promptId: "1" });
  delete t.keys; version.key = '{"1":{"class_type":"A","inputs":{"v":1}}}';     // as 0.17 wrote it
  validateTree(t);
  assert.equal(version.key, configKey(p));
  assert.equal(placeRun(t, { from: result.id, mode: "automatic", prompt: p, workflow: w, promptId: "2" }).version, version);
});
