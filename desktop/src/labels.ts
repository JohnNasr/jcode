import type { SessionInfo } from "@1jehuang/jcode-sdk";

export const sessionLabel = (s: SessionInfo) =>
  s.title || s.working_dir?.split(/[\\/]/).pop() || s.session_id.slice(0, 16);
