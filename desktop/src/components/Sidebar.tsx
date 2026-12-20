import type { SessionInfo } from "@1jehuang/jcode-sdk";
import { sessionLabel } from "../labels";
import { Icon } from "./Icon";

type Props = {
  sessions: SessionInfo[];
  activeId: string | null;
  busyIds: Set<string>;
  showArchived: boolean;
  onToggleArchived(): void;
  onOpen(id: string): void;
  onNew(): void;
  onRestore(id: string): void;
};

export function Sidebar(p: Props) {
  const live = p.sessions.filter((s) => !s.archived);
  const archived = p.sessions.filter((s) => s.archived);
  return (
    <aside className="sidebar" aria-label="Sessions">
      <div className="sidebar-head">
        <span className="eyebrow">Sessions</span>
        <button className="btn btn-primary new-session" onClick={p.onNew} title="New session (Ctrl+N)">
          <Icon name="plus" />
          New
        </button>
      </div>
      <ul className="session-list">
        {live.map((s) => (
          <li key={s.session_id}>
            <button
              className={s.session_id === p.activeId ? "session active" : "session"}
              onClick={() => p.onOpen(s.session_id)}
              title={s.working_dir}
            >
              <span className={`dot ${p.busyIds.has(s.session_id) ? "dot-busy" : s.user_connected ? "dot-on" : ""}`} />
              <span className="session-name">{sessionLabel(s)}</span>
              <span className="session-status">{p.busyIds.has(s.session_id) ? "working" : s.status}</span>
            </button>
          </li>
        ))}
      </ul>
      <button className="archived-toggle" onClick={p.onToggleArchived} aria-expanded={p.showArchived}>
        <Icon name="chevron" size={16} />
        Archived
      </button>
      {p.showArchived && (
        <ul className="session-list archived">
          {archived.length === 0 && <li className="muted">None</li>}
          {archived.map((s) => (
            <li key={s.session_id} className="session archived-row">
              <span className="session-name">{sessionLabel(s)}</span>
              <button className="btn btn-ghost" onClick={() => p.onRestore(s.session_id)}>Restore</button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
