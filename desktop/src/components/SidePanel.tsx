import type { Todo } from "../state";
import { Icon } from "./Icon";

export function SidePanel({ todos, files }: { todos: Todo[]; files: string[] }) {
  const done = todos.filter((t) => /done|complete/i.test(t.status)).length;
  return (
    <aside className="side-panel" aria-label="Session details">
      <section className="panel">
        <header className="panel-head">
          <h2>Todos</h2>
          {todos.length > 0 && <span className="mono muted">{done}/{todos.length}</span>}
        </header>
        {todos.length > 0 && (
          <div className="progress" aria-hidden="true">
            <span style={{ width: `${(done / todos.length) * 100}%` }} />
          </div>
        )}
        {todos.length === 0 ? (
          <p className="muted">The agent's plan shows up here.</p>
        ) : (
          <ul className="todo-list">
            {todos.map((t, i) => (
              <li key={i} className={`todo todo-${t.status.replace(/\W/g, "_")}`}>
                <span className="check" aria-hidden="true">
                  {/done|complete/i.test(t.status) ? <Icon name="check" size={14} /> : null}
                </span>
                <span>{t.text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="panel">
        <header className="panel-head">
          <h2>Files changed</h2>
          {files.length > 0 && <span className="mono muted">{files.length}</span>}
        </header>
        {files.length === 0 ? (
          <p className="muted">Files the agent edits are listed here.</p>
        ) : (
          <ul className="file-list mono">
            {files.map((f) => (
              <li key={f} title={f}>{f.split(/[\\/]/).slice(-2).join("/")}</li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}
