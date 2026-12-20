import { useEffect, useRef } from "react";
import type { PermissionDecision } from "@1jehuang/jcode-sdk";
import type { Msg, Permission, Tool } from "../state";

type Props = {
  messages: Msg[];
  permission: Permission | null;
  busy: boolean;
  onAnswer(d: PermissionDecision): void;
  onEdit(m: Msg): void;
};

export function MessageList(p: Props) {
  const endRef = useRef<HTMLDivElement>(null);
  // Braces matter: newer Chromium returns a Promise from scrollIntoView, and React
  // would try to call a returned value as the effect's cleanup.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [p.messages, p.permission]);

  return (
    <div className="messages" aria-live="polite">
      {p.messages.length === 0 && <div className="empty muted">No messages yet. Say what you want built.</div>}
      {p.messages.map((m, i) =>
        m.tool ? (
          <ToolCard key={i} tool={m.tool} />
        ) : (
          <div key={i} className={`msg msg-${m.role}`}>
            {m.role !== "notice" && <span className="eyebrow">{m.role === "user" ? "You" : "Agent"}</span>}
            <div className="msg-text">{m.text}</div>
            {m.images ? <span className="tag">{m.images} image{m.images > 1 ? "s" : ""}</span> : null}
            {m.role === "user" && m.turnIndex !== undefined && m.turnIndex > 1 && !p.busy && (
              <button className="btn btn-ghost edit-btn" onClick={() => p.onEdit(m)} title="Rewind to here and edit">
                Edit &amp; resend
              </button>
            )}
          </div>
        ),
      )}
      {p.permission && (
        <div className="permission" role="alertdialog" aria-label="Permission request">
          <div className="permission-text">
            <strong>{p.permission.tool}</strong> {p.permission.description}
          </div>
          <div className="permission-actions">
            <button className="btn btn-primary" onClick={() => p.onAnswer("allow")}>Allow</button>
            <button className="btn btn-secondary" onClick={() => p.onAnswer("allow_always")}>Allow always</button>
            <button className="btn btn-danger" onClick={() => p.onAnswer("deny")}>Deny</button>
          </div>
        </div>
      )}
      {p.busy && !p.permission && <div className="thinking" aria-label="Agent is working"><span /><span /><span /></div>}
      <div ref={endRef} />
    </div>
  );
}

function ToolCard({ tool }: { tool: Tool }) {
  const state = !tool.done ? "running" : tool.error ? "error" : "done";
  return (
    <details className={`tool tool-${state}`}>
      <summary>
        <span className="tool-name mono">{tool.name}</span>
        <span className={`tag tag-${state}`}>{state === "running" ? "running" : state === "error" ? "failed" : "done"}</span>
      </summary>
      {tool.input && (
        <section>
          <span className="eyebrow">Input</span>
          <pre className="mono">{tool.input}</pre>
        </section>
      )}
      {(tool.output || tool.error) && (
        <section>
          <span className="eyebrow">{tool.error ? "Error" : "Output"}</span>
          <Output text={tool.error ?? tool.output ?? ""} />
        </section>
      )}
    </details>
  );
}

// shortcut: unified diffs get +/- colouring, not a side-by-side view; add one if diffs get hard to read.
function Output({ text }: { text: string }) {
  const lines = text.split("\n");
  const isDiff = lines.some((l) => l.startsWith("@@")) || lines.filter((l) => /^[+-][^+-]/.test(l)).length > 2;
  if (!isDiff) return <pre className="mono">{text}</pre>;
  return (
    <pre className="mono diff">
      {lines.map((l, i) => (
        <span key={i} className={l.startsWith("+") ? "diff-add" : l.startsWith("-") ? "diff-del" : l.startsWith("@@") ? "diff-hunk" : undefined}>
          {l + "\n"}
        </span>
      ))}
    </pre>
  );
}
