// Pure per-session view state: how server events turn into what the chat shows.
// No React and no window here, so it can be tested with plain node (state.test.ts).
import type { HistoryMessage } from "@1jehuang/jcode-sdk";
import type { DeskEvent } from "./jcode";

export type Tool = { name: string; input?: string; output?: string; error?: string; done: boolean };
export type Msg = {
  role: "user" | "assistant" | "tool" | "notice";
  text: string;
  callId?: string;
  tool?: Tool;
  /** 1-based position among user/assistant rows, as the server's rewind counts them. */
  turnIndex?: number;
  images?: number;
};
export type Permission = { requestId: string; tool: string; description: string };
export type Todo = { text: string; status: string };

export type View = {
  messages: Msg[];
  busy: boolean;
  permission: Permission | null;
  model?: string;
  effort?: string;
  todos: Todo[];
  files: string[];
};

export const emptyView = (): View => ({ messages: [], busy: false, permission: null, todos: [], files: [] });

// The server's history rows carry the tool call too, though the SDK type leaves it out.
type HistoryRow = HistoryMessage & { tool?: { name?: string; input?: unknown } };

export function fromHistory(rows: HistoryRow[]): Msg[] {
  let n = 0;
  return rows.map((h) => {
    if (h.role === "user" || h.role === "assistant") return { role: h.role, text: h.content, turnIndex: ++n };
    const name = h.tool?.name ?? "tool";
    const input = h.tool?.input === undefined ? undefined : JSON.stringify(h.tool.input, null, 2);
    return { role: "tool", text: name, tool: { name, input, output: h.content, done: true } };
  });
}

/** Files changed so far, read back from history (also covers sessions opened later). */
export function filesFromHistory(rows: HistoryRow[]): string[] {
  const all = rows.flatMap((h) => (h.tool?.name ? touchedFiles(h.tool.name, h.tool.input) : []));
  return [...new Set(all)];
}

const EDIT_TOOL = /edit|write|patch|create|replace|multiedit/i;

/** Paths a file-changing tool call touches, read from its input. */
export function touchedFiles(name: string, input: unknown): string[] {
  if (!EDIT_TOOL.test(name) || !input || typeof input !== "object") return [];
  const o = input as Record<string, unknown>;
  const out: string[] = [];
  for (const key of ["file_path", "path", "filePath", "file"]) {
    if (typeof o[key] === "string") out.push(o[key] as string);
  }
  // apply_patch style: "*** Update File: src/a.ts"
  for (const v of Object.values(o)) {
    if (typeof v !== "string") continue;
    for (const m of v.matchAll(/^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm)) out.push(m[1].trim());
  }
  return out;
}

export function toTodos(raw: Array<Record<string, unknown>>): Todo[] {
  return raw.map((t) => ({
    text: String(t.content ?? t.title ?? t.text ?? t.description ?? JSON.stringify(t)),
    status: String(t.status ?? "pending"),
  }));
}

const appendAssistant = (m: Msg[], text: string, replace: boolean): Msg[] => {
  const last = m[m.length - 1];
  if (last?.role === "assistant" && last.turnIndex === undefined) {
    return [...m.slice(0, -1), { ...last, text: replace ? text : last.text + text }];
  }
  return [...m, { role: "assistant", text }];
};

const patchTool = (m: Msg[], callId: string, fn: (t: Tool) => Tool): Msg[] =>
  m.map((x) => (x.callId === callId && x.tool ? { ...x, tool: fn(x.tool) } : x));

/** Apply one server event to a session's view. Returns the same object when nothing changed. */
export function applyEvent(v: View, frame: DeskEvent): View {
  switch (frame.ev) {
    case "text_delta":
      return { ...v, busy: true, messages: appendAssistant(v.messages, frame.text, false) };
    case "text_replace":
      return { ...v, messages: appendAssistant(v.messages, frame.text, true) };
    case "tool_start":
      return {
        ...v,
        busy: true,
        messages: [...v.messages, { role: "tool", text: frame.name, callId: frame.call_id, tool: { name: frame.name, done: false } }],
      };
    case "tool_call": {
      const input = typeof frame.input === "string" ? frame.input : JSON.stringify(frame.input, null, 2);
      const files = touchedFiles(frame.name, frame.input).filter((f) => !v.files.includes(f));
      return {
        ...v,
        files: files.length ? [...v.files, ...files] : v.files,
        messages: patchTool(v.messages, frame.call_id, (t) => ({ ...t, input })),
      };
    }
    case "tool_output_delta":
      return { ...v, messages: patchTool(v.messages, frame.call_id, (t) => ({ ...t, output: (t.output ?? "") + frame.delta })) };
    case "tool_done":
      return {
        ...v,
        messages: patchTool(v.messages, frame.call_id, (t) => ({ ...t, output: frame.output, error: frame.error, done: true })),
      };
    case "permission_request":
      return { ...v, permission: { requestId: frame.request_id, tool: frame.tool_name, description: frame.description } };
    case "turn_stopped":
      return { ...v, messages: [...v.messages, { role: "notice", text: `Stopped: ${frame.message || frame.reason}` }] };
    case "turn_done":
      return { ...v, busy: false, permission: null };
    case "model_info":
      return { ...v, model: frame.model ?? v.model, effort: frame.reasoning_effort ?? v.effort };
    case "todo_state":
      return { ...v, todos: toTodos(frame.state.todos ?? []) };
    default:
      return v;
  }
}
