import { useEffect, useRef, useState } from "react";
import type { MediaAttachment, PermissionDecision, SessionInfo } from "@1jehuang/jcode-sdk";
import type { DeskEvent } from "./jcode";
import { applyEvent, emptyView, filesFromHistory, fromHistory, toTodos, type Msg, type View } from "./state";
import { Sidebar } from "./components/Sidebar";
import { ChatHeader, Tabs } from "./components/ChatHeader";
import { MessageList } from "./components/MessageList";
import { Composer } from "./components/Composer";
import { SidePanel } from "./components/SidePanel";

export function App() {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [tabs, setTabs] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [views, setViews] = useState<Record<string, View>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [models, setModels] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [micToggle, setMicToggle] = useState(0);
  const showArchivedRef = useRef(showArchived);
  const viewsRef = useRef(views);
  showArchivedRef.current = showArchived;
  viewsRef.current = views;

  const patch = (id: string, fn: (v: View) => View) =>
    setViews((all) => (all[id] ? { ...all, [id]: fn(all[id]) } : all));

  async function refreshSessions() {
    const res = await window.jcode.listSessions(showArchivedRef.current);
    if (res.ok) setSessions(res.value);
    else setError(res.error);
  }

  // Reload history so rows carry the server's numbering (needed for Edit & resend).
  async function resync(id: string) {
    const res = await window.jcode.history(id);
    if (res.ok) patch(id, (v) => ({ ...v, messages: fromHistory(res.value), files: filesFromHistory(res.value) }));
  }

  useEffect(() => {
    void refreshSessions();
    // Sessions started in terminal jcode show up when you come back to the window.
    const onFocus = () => void refreshSessions();
    window.addEventListener("focus", onFocus);
    const off = window.jcode.onEvent(onEvent);
    return () => {
      off();
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  useEffect(() => void refreshSessions(), [showArchived]);

  function onEvent(frame: DeskEvent) {
    if (frame.ev === "desk_disconnected") {
      setViews((all) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, { ...v, busy: false }])));
      setNotice("Lost connection to jcode. Reconnecting…");
      return;
    }
    if (frame.ev === "desk_reconnected") {
      setNotice(null);
      void refreshSessions();
      return;
    }
    if (frame.ev === "error") {
      setError(frame.message);
      return;
    }
    if (!("session_id" in frame) || typeof frame.session_id !== "string") return;
    const id = frame.session_id;
    patch(id, (v) => applyEvent(v, frame));
    if (frame.ev === "turn_done") {
      void refreshSessions();
      void resync(id);
    }
  }

  async function openSession(id: string) {
    setError(null);
    setTabs((t) => (t.includes(id) ? t : [...t, id]));
    setActiveId(id);
    if (viewsRef.current[id]) return; // already open in a tab
    setViews((all) => ({ ...all, [id]: emptyView() }));
    const res = await window.jcode.openSession(id);
    if (!res.ok) {
      setViews(({ [id]: _failed, ...keep }) => keep); // so opening it again retries
      return setError(res.error);
    }
    patch(id, (v) => ({ ...v, messages: fromHistory(res.value), files: filesFromHistory(res.value) }));
    const [m, todos] = await Promise.all([window.jcode.models(id), window.jcode.todos(id)]);
    if (m.ok) {
      setModels((all) => ({ ...all, [id]: m.value.models }));
      if (m.value.current) patch(id, (v) => ({ ...v, model: v.model ?? m.value.current }));
    }
    if (todos.ok) patch(id, (v) => ({ ...v, todos: toTodos(todos.value.todos ?? []) }));
  }

  async function closeTab(id: string) {
    const rest = tabs.filter((t) => t !== id);
    setTabs(rest);
    setViews(({ [id]: _gone, ...keep }) => keep);
    if (activeId === id) setActiveId(rest[rest.length - 1] ?? null);
    await window.jcode.closeSession(id);
  }

  async function newSession() {
    const dir = await window.jcode.pickFolder();
    if (!dir) return;
    const res = await window.jcode.createSession(dir);
    if (!res.ok) return setError(res.error);
    await refreshSessions();
    await openSession(res.value.session_id);
  }

  async function send(text: string, images: MediaAttachment[]) {
    if (!activeId) return;
    const id = activeId;
    setDrafts((d) => ({ ...d, [id]: "" }));
    setError(null);
    patch(id, (v) => ({
      ...v,
      busy: true,
      messages: [...v.messages, { role: "user", text, images: images.length || undefined }],
    }));
    const res = await window.jcode.send(id, text, images);
    if (!res.ok) {
      patch(id, (v) => ({ ...v, busy: false }));
      setError(res.error);
    }
  }

  async function run<T>(p: Promise<{ ok: true; value: T } | { ok: false; error: string }>) {
    const res = await p;
    if (!res.ok) setError(res.error);
    return res.ok ? { value: res.value } : null; // wrapped, so a void success is still truthy
  }

  async function editAndResend(m: Msg) {
    // Only from the 2nd message: rewinding to 0 means clear, which gives the session a new id.
    if (!activeId || m.turnIndex === undefined || m.turnIndex < 2) return;
    const id = activeId;
    // Keep everything before this message, then put its text back in the box.
    if (!(await run(window.jcode.rewind(id, m.turnIndex - 1)))) return;
    await resync(id);
    setDrafts((d) => ({ ...d, [id]: m.text }));
  }

  async function fork() {
    if (!activeId) return;
    const forked = await run(window.jcode.fork(activeId));
    if (!forked) return;
    await refreshSessions();
    await openSession(forked.value.session_id);
  }

  async function archive() {
    if (!activeId) return;
    const id = activeId;
    if (!(await run(window.jcode.archive(id)))) return;
    await closeTab(id);
    await refreshSessions();
  }

  // Keyboard: Ctrl+N new, Ctrl+W close tab, Ctrl+1..9 / Ctrl+Tab switch, Esc stop, Ctrl+M dictate.
  useEffect(() => {
    function onKey(e: globalThis.KeyboardEvent) {
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === "n") {
        e.preventDefault();
        void newSession();
      } else if (ctrl && e.key.toLowerCase() === "w" && activeId) {
        e.preventDefault();
        void closeTab(activeId);
      } else if (ctrl && /^[1-9]$/.test(e.key) && tabs[Number(e.key) - 1]) {
        e.preventDefault();
        setActiveId(tabs[Number(e.key) - 1]);
      } else if (ctrl && e.key === "Tab" && tabs.length > 1) {
        e.preventDefault();
        const i = tabs.indexOf(activeId ?? "");
        setActiveId(tabs[(i + (e.shiftKey ? tabs.length - 1 : 1)) % tabs.length]);
      } else if (ctrl && e.key.toLowerCase() === "m") {
        e.preventDefault();
        setMicToggle((n) => n + 1);
      } else if (e.key === "Escape" && activeId && views[activeId]?.busy) {
        void run(window.jcode.cancel(activeId));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const byId = new Map(sessions.map((s) => [s.session_id, s]));
  const tabSessions = tabs.map((id) => byId.get(id) ?? ({ session_id: id, status: "" } as SessionInfo));
  const active = activeId ? byId.get(activeId) : undefined;
  const view = activeId ? views[activeId] : undefined;
  const busyIds = new Set(Object.entries(views).filter(([, v]) => v.busy).map(([k]) => k));

  return (
    <div className="app">
      <header className="rail">
        <div className="rail-mark" title="jcode desk"><span /></div>
        <div className="rail-spacer" />
        {/* Assistant state: idle, thinking (agent busy); listening comes from the mic via CSS :has() */}
        <span
          className={`state-ring${view?.busy ? " is-thinking" : ""}`}
          role="img"
          aria-label={view?.busy ? "Agent is working" : "Agent idle"}
        />
      </header>
      <Sidebar
        sessions={sessions}
        activeId={activeId}
        busyIds={busyIds}
        showArchived={showArchived}
        onToggleArchived={() => setShowArchived((s) => !s)}
        onOpen={(id) => void openSession(id)}
        onNew={() => void newSession()}
        onRestore={async (id) => {
          await run(window.jcode.restore(id));
          await refreshSessions();
        }}
      />

      <div className="workspace">
        <Tabs
          tabs={tabSessions}
          activeId={activeId}
          busyIds={busyIds}
          onSelect={setActiveId}
          onClose={(id) => void closeTab(id)}
        />
        {active && view ? (
          <ChatHeader
            session={active}
            models={models[active.session_id] ?? []}
            model={view.model}
            effort={view.effort}
            onModel={async (m) => {
              if (await run(window.jcode.setModel(active.session_id, m))) {
                patch(active.session_id, (v) => ({ ...v, model: m }));
              }
            }}
            onEffort={async (e) => {
              if (await run(window.jcode.setEffort(active.session_id, e))) {
                patch(active.session_id, (v) => ({ ...v, effort: e }));
              }
            }}
            onRename={async (title) => {
              await run(window.jcode.rename(active.session_id, title || undefined));
              await refreshSessions();
            }}
            onFork={() => void fork()}
            onArchive={() => void archive()}
          />
        ) : (
          <header className="chat-header empty-header">
            <span className="eyebrow">No session open</span>
            <h1 className="title">jcode desk</h1>
            <span className="muted">Pick a session on the left or press Ctrl+N.</span>
          </header>
        )}

        {notice && <div className="banner banner-warn" role="status">{notice}</div>}
        {error && (
          <div className="banner banner-error" role="alert">
            <span>{error}</span>
            <button className="btn btn-ghost" onClick={() => setError(null)}>Dismiss</button>
          </div>
        )}

        <div className="body">
        <main className="chat" aria-label="Conversation">
        <MessageList
          messages={view?.messages ?? []}
          permission={view?.permission ?? null}
          busy={view?.busy ?? false}
          onAnswer={async (d: PermissionDecision) => {
            if (!activeId || !view?.permission) return;
            const res = await window.jcode.permission(activeId, view.permission.requestId, d);
            if (res.ok) patch(activeId, (v) => ({ ...v, permission: null }));
            else setError(res.error);
          }}
          onEdit={(m) => void editAndResend(m)}
        />

        <Composer
          enabled={!!activeId}
          busy={view?.busy ?? false}
          draft={activeId ? drafts[activeId] ?? "" : ""}
          setDraft={(fn) => activeId && setDrafts((d) => ({ ...d, [activeId]: fn(d[activeId] ?? "") }))}
          onSend={(t, imgs) => void send(t, imgs)}
          onStop={() => activeId && void run(window.jcode.cancel(activeId))}
          onError={setError}
          micToggle={micToggle}
        />
        </main>

        <SidePanel todos={view?.todos ?? []} files={view?.files ?? []} />
        </div>
      </div>
    </div>
  );
}
