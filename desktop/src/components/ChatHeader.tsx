import { useState } from "react";
import type { SessionInfo } from "@1jehuang/jcode-sdk";
import { sessionLabel } from "../labels";
import { Icon } from "./Icon";

const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

type Props = {
  session: SessionInfo;
  models: string[];
  model?: string;
  effort?: string;
  onModel(m: string): void;
  onEffort(e: string): void;
  onRename(title: string): void;
  onFork(): void;
  onArchive(): void;
};

export function ChatHeader(p: Props) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const efforts = p.effort && !EFFORTS.includes(p.effort) ? [p.effort, ...EFFORTS] : EFFORTS;
  const models = p.model && !p.models.includes(p.model) ? [p.model, ...p.models] : p.models;

  function commit() {
    if (renaming !== null) p.onRename(renaming.trim());
    setRenaming(null);
  }

  return (
    <header className="chat-header">
      <div className="chat-title">
        {renaming === null ? (
          <>
            <span className="eyebrow">Session</span>
            <h1 className="title" onDoubleClick={() => setRenaming(sessionLabel(p.session))}>
              {sessionLabel(p.session)}
            </h1>
            <span className="path mono" title={p.session.working_dir}>{p.session.working_dir}</span>
          </>
        ) : (
          <input
            className="rename-input"
            autoFocus
            value={renaming}
            aria-label="Session title"
            onChange={(e) => setRenaming(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") setRenaming(null);
            }}
          />
        )}
      </div>
      <div className="chat-controls">
        <label className="field">
          <span className="eyebrow">Model</span>
          <select value={p.model ?? ""} onChange={(e) => p.onModel(e.target.value)} disabled={!models.length}>
            {!p.model && <option value="">default</option>}
            {models.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="eyebrow">Effort</span>
          <select value={p.effort ?? ""} onChange={(e) => p.onEffort(e.target.value)}>
            {!p.effort && <option value="">default</option>}
            {efforts.map((e) => <option key={e} value={e}>{e}</option>)}
          </select>
        </label>
        <button className="btn btn-ghost" onClick={() => setRenaming(sessionLabel(p.session))}>Rename</button>
        <button className="btn btn-ghost" onClick={p.onFork} title="Copy this session into a new one">Fork</button>
        <button className="btn btn-ghost" onClick={p.onArchive}>Archive</button>
      </div>
    </header>
  );
}

type TabsProps = {
  tabs: SessionInfo[];
  activeId: string | null;
  busyIds: Set<string>;
  onSelect(id: string): void;
  onClose(id: string): void;
};

export function Tabs(p: TabsProps) {
  if (p.tabs.length === 0) return null;
  return (
    <nav className="tabs" role="tablist" aria-label="Open sessions">
      {p.tabs.map((s, i) => (
        <div key={s.session_id} className={s.session_id === p.activeId ? "tab active" : "tab"}>
          <button
            role="tab"
            aria-selected={s.session_id === p.activeId}
            onClick={() => p.onSelect(s.session_id)}
            title={`Ctrl+${i + 1}`}
          >
            <span className={`dot ${p.busyIds.has(s.session_id) ? "dot-busy" : ""}`} />
            {sessionLabel(s)}
          </button>
          <button className="tab-close" aria-label={`Close ${sessionLabel(s)}`} onClick={() => p.onClose(s.session_id)}>
            <Icon name="close" size={16} />
          </button>
        </div>
      ))}
    </nav>
  );
}
