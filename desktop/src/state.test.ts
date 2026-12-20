// Run: npm test (node --test, type stripping; no build needed)
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyEvent, emptyView, filesFromHistory, fromHistory, touchedFiles, type View } from "./state.ts";

const S = "session_x";
const run = (frames: object[], v: View = emptyView()): View =>
  frames.reduce<View>((acc, f) => applyEvent(acc, { session_id: S, ...f } as never), v);

test("streamed text joins into one assistant message, turn_done clears busy", () => {
  const v = run([{ ev: "text_delta", text: "Hel" }, { ev: "text_delta", text: "lo" }]);
  assert.equal(v.busy, true);
  assert.deepEqual(v.messages.map((m) => m.text), ["Hello"]);
  assert.equal(run([{ ev: "turn_done" }], v).busy, false);
});

test("tool card collects input, output and records edited files once", () => {
  const v = run([
    { ev: "tool_start", call_id: "c1", name: "edit" },
    { ev: "tool_call", call_id: "c1", name: "edit", input: { file_path: "src/a.ts" } },
    { ev: "tool_call", call_id: "c1", name: "edit", input: { file_path: "src/a.ts" } },
    { ev: "tool_done", call_id: "c1", name: "edit", output: "+ok" },
  ]);
  const tool = v.messages[0].tool!;
  assert.equal(tool.done, true);
  assert.equal(tool.output, "+ok");
  assert.match(tool.input!, /src\/a\.ts/);
  assert.deepEqual(v.files, ["src/a.ts"]);
});

test("text after a history message starts a new live message", () => {
  const base = { ...emptyView(), messages: fromHistory([{ role: "assistant", content: "old" }]) };
  const v = run([{ ev: "text_delta", text: "new" }], base);
  assert.deepEqual(v.messages.map((m) => m.text), ["old", "new"]);
});

test("history numbers only user/assistant rows (matches server rewind)", () => {
  const m = fromHistory([
    { role: "user", content: "a" },
    { role: "tool", content: "t" },
    { role: "assistant", content: "b" },
    { role: "user", content: "c" },
  ]);
  assert.deepEqual(m.map((x) => x.turnIndex), [1, undefined, 2, 3]);
});

test("touchedFiles ignores read tools and parses apply_patch headers", () => {
  assert.deepEqual(touchedFiles("read", { file_path: "x" }), []);
  assert.deepEqual(touchedFiles("apply_patch", { patch: "*** Update File: a/b.rs\n@@" }), ["a/b.rs"]);
});

test("unknown events leave the view untouched", () => {
  const v = emptyView();
  assert.equal(applyEvent(v, { ev: "pong" } as never), v);
});

test("history tool rows keep the tool name and list changed files", () => {
  const rows = [
    { role: "user", content: "make it" },
    { role: "tool", content: "Created hello.txt", tool: { name: "write", input: { file_path: "hello.txt", content: "hi" } } },
    { role: "tool", content: "a.ts", tool: { name: "read", input: { file_path: "a.ts" } } },
    { role: "assistant", content: "done" },
  ];
  const msgs = fromHistory(rows);
  assert.equal(msgs[1].tool?.name, "write");
  assert.equal(msgs[3].turnIndex, 2);
  assert.deepEqual(filesFromHistory(rows), ["hello.txt"]);
});
