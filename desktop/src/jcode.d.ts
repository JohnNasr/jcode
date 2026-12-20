import type {
  ApiEvent,
  HistoryMessage,
  MediaAttachment,
  PermissionDecision,
  SessionInfo,
  TodoSnapshot,
} from "@1jehuang/jcode-sdk";

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };
export type DeskEvent = ApiEvent | { ev: "desk_disconnected" } | { ev: "desk_reconnected" };

declare global {
  interface Window {
    jcode: {
      listSessions(includeArchived?: boolean): Promise<Result<SessionInfo[]>>;
      createSession(workingDir: string): Promise<Result<SessionInfo>>;
      openSession(id: string): Promise<Result<HistoryMessage[]>>;
      closeSession(id: string): Promise<Result<void>>;
      history(id: string): Promise<Result<HistoryMessage[]>>;
      send(id: string, text: string, images?: MediaAttachment[]): Promise<Result<void>>;
      cancel(id: string): Promise<Result<void>>;
      permission(id: string, requestId: string, decision: PermissionDecision): Promise<Result<void>>;
      models(id: string): Promise<Result<{ models: string[]; current?: string }>>;
      setModel(id: string, model: string): Promise<Result<void>>;
      setEffort(id: string, effort: string): Promise<Result<void>>;
      rename(id: string, title?: string): Promise<Result<void>>;
      fork(id: string): Promise<Result<SessionInfo>>;
      archive(id: string): Promise<Result<void>>;
      restore(id: string): Promise<Result<void>>;
      /** Keep messages 1..n (user/assistant rows); 0 clears the session. */
      rewind(id: string, n: number): Promise<Result<void>>;
      todos(id: string): Promise<Result<TodoSnapshot>>;
      pickFolder(): Promise<string | null>;
      transcribe(pcm: Float32Array, language: string): Promise<Result<string>>;
      onEvent(listener: (frame: DeskEvent) => void): () => void;
    };
  }
}
