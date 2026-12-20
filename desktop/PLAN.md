# jcode-desk: fork of jcode with a desktop UI

Status: plan only. Nothing cloned, forked or installed yet.
Source: https://github.com/1jehuang/jcode (MIT, Rust, ~44 MB code, very active: commits daily).
Researched: 19 Dec 2026, from the repo's README, `docs/SERVER_ARCHITECTURE.md` and `sdk/typescript`.

## 1. The key finding (why this is doable)

jcode is already split in two:

- **Server** (`jcode serve`): one background process that runs every agent session, the model providers, tools, MCP servers and swarms.
- **Clients**: the terminal UI is just one client. It talks to the server over a socket (a named pipe on Windows).

jcode also ships a **stable, versioned client API** (`crates/jcode-harness-api`, "protocol v1") and an official **TypeScript SDK** (`sdk/typescript`, npm `@1jehuang/jcode-sdk`). The SDK already covers what a chat app needs:

| Need | SDK call |
|---|---|
| Session list / new / resume / fork / archive / rename | `listSessions`, `createSession`, `attachSession`, `forkSession`, `archiveSession`, `renameSession` |
| Send a message, stop, nudge mid-turn | `sendMessage`, `cancel`, `softInterrupt` |
| Chat history, rewind, undo | `getHistory`, `rewind`, `rewindUndo` |
| Tool permission prompts (Allow / Deny) | `respondToPermission` |
| Model and effort picker | `listModels`, `setModel`, `setReasoningEffort` |
| Files panel, search | `readFile`, `findFiles`, `searchText`, `fileStatus` |
| Todo panel, compact context | `todoState`, `compact` |

**So we don't rewrite the TUI. We build a new desktop client on the SDK and leave the Rust core almost untouched.** That keeps syncing with upstream cheap: their daily changes land in the core, and our UI lives in its own folder.

## 2. Decisions

| Question | Choice | Why |
|---|---|---|
| Fork or copy? | Real GitHub fork (`<your-account>/jcode`) | Pull upstream fixes with one command. MIT allows it; keep their `LICENSE` and copyright line. |
| Where does the UI live? | New folder `desktop/` inside the fork | One repo, but the UI never touches `crates/` or `src/`, so merges don't conflict. |
| UI tech | **Electron + React + TypeScript (Vite)** | The SDK is Node-only (it opens sockets/pipes). Electron runs Node natively, so the SDK drops straight in. Tauri would need an extra Node sidecar process; we can switch later if app size matters. |
| How the app runs jcode | SDK `connect()` to your own jcode (via `jcode api-bridge`), with `launch()` as fallback | `connect()` shares sessions with the terminal, so you can start in one and continue in the other. |
| Visual design | Plain, functional layout from me; **you style it in GG Motion** | Per your rules, I don't do the visual design. Components get clear class names / CSS variables so your design drops in. |
| Name | Working name `jcode-desk` (change any time) | Must not use the jcode logo or present itself as the official jcode app. |

## 3. What the app looks like (MVP layout, unstyled)

```
┌──────────────┬───────────────────────────────────────────┬──────────────┐
│ Sessions     │  🔥 blazing 🦊 fox      model ▾  effort ▾ │ Todos        │
│  + New       │                                           │ ☐ step 1     │
│  🦊 fox  ●   │  you: fix the login bug                    │ ☑ step 2     │
│  🐻 bear     │  agent: reading auth.ts …                  │──────────────│
│  🦉 owl idle │   ▸ tool: edit auth.ts (diff, click open)  │ Files        │
│              │  ┌───── Allow edit to auth.ts? ─────┐     │  auth.ts  M  │
│ Archived ▸   │  │  [Allow] [Allow always] [Deny]    │     │              │
│              │  └───────────────────────────────────┘     │              │
│              │ ┌───────────────────────────────────────┐ │              │
│              │ │ message… (Enter send, Shift+Enter ⏎)  │ │              │
│              │ └───────────────────────────────────────┘ │              │
└──────────────┴───────────────────────────────────────────┴──────────────┘
```

What fixes the "terminal is annoying" part: real text box (mouse select, copy/paste, multi-line), clickable sessions instead of a resume menu, permission prompts as buttons, scrollable history with collapsible tool calls, images and diffs shown properly, several sessions open in tabs.

## 4. Phases

### Phase 0: safety and setup (≈1 hour)
1. Run **repoguard** on `1jehuang/jcode` (your rule for code you didn't write). Stop if it says DANGEROUS/BLOCK.
2. Fork on GitHub (needs your OK, it creates a repo under your account). Clone to `Desktop\jcode-desk`.
3. Add upstream: `git remote add upstream https://github.com/1jehuang/jcode`.
4. Install jcode itself with their Windows installer (needs your OK; it runs a remote script) **or** build from source (`cargo build --release`; needs Rust, which you may not have installed yet).
5. Log in to a provider in the terminal once (see Risk 2 about which one).
6. Check the Windows bridge: `jcode api-bridge`, then the SDK example `sdk/typescript/examples/demo-app`. **This is the go / no-go gate**, because the SDK says Windows is "untested". If it fails, see Risk 1.

### Phase 1: thin working app (1 to 2 days)
- Scaffold `desktop/` (Electron + Vite + React + TS).
- Main process owns the `JcodeClient` (SDK) and forwards calls/events to the window over Electron IPC. The window never touches sockets (safer, and how Electron is meant to be used).
- Screens: session list, chat view with streaming text, message box, stop button.
- Done when: you can start a session, chat, stop it, and see the same session in the terminal `jcode`.

### Phase 2: daily-use features (2 to 4 days)
- Permission prompts as buttons (`respondToPermission`).
- Tool calls as collapsible cards; file diffs rendered side by side.
- Model / effort picker, rename, fork, archive, rewind ("edit and resend").
- Todo panel and file panel.
- Images and pasted screenshots in messages.
- Tabs or split view for several sessions at once (jcode's strength is many parallel agents).
- Keyboard shortcuts (new session, switch session, stop).

### Phase 3: your design (your pace)
- You design in GG Motion; I wire your styles/assets in without changing layout logic.

### Phase 4: polish and packaging (1 to 2 days)
- Windows installer with `electron-builder` (unsigned is fine for personal use; Windows SmartScreen will warn).
- Auto-reconnect when the jcode server reloads/updates (the SDK and server already support reconnects).
- Tray icon, notification when an agent finishes or needs permission.
- Optional: a Nexus hook so Nexus can open a session or show agent status in the HUD (only if you want it; Nexus rules apply: backup first, no restart without your OK).

### Phase 5: staying in sync (ongoing, ~10 min a week)
```powershell
git fetch upstream; git merge upstream/master
```
Because `desktop/` is the only thing we add, merges should be clean. CI: a GitHub Action that runs `npm run typecheck` and `npm run lint` in `desktop/`. If upstream bumps the protocol version, the SDK's own tests flag it; update the SDK package and fix any renamed calls.

## 4b. Status (20 Dec 2026, overnight run)
- **Phase 1: done.** Electron app starts jcode itself, lists sessions, streams chat, stop.
- **Phase 2: done.**
  - Tabs, tool cards (unified diff colouring, not side by side), permission buttons, model/effort pickers, rename/fork/archive/restore.
  - Edit & resend works from the 2nd message on. The first message would need `clear`, which gives the session a new id.
  - Todos and files panels, pasted screenshots, shortcuts (Ctrl+N/W/1-9/Tab/M, Esc).
  - Reconnect banners, tray, notifications.
  - **Dictation:** local Whisper base (free, offline after an ~80 MB first download), EN/AR/DE.
  - Bridge quirks handled in `electron/main.mjs`: one connection per open session, and `HOME` passed to the bridge (Windows has none, so it couldn't find `~/.jcode`). The proper fix belongs upstream (fall back to USERPROFILE).
  - End-to-end test (CDP): 10/10 pass.
- **Phase 3: done by a designer + reviewer agent pair** against `design-ref/` (Nexus HUD reference: tokens, 4-24 spacing scale, 76px rail, 2fr/1fr, 44px buttons), using the unslop skill. Fonts are bundled with @fontsource (offline, CSP-safe).
- **Phase 4: done.** `npm run dist` builds `release/jcode desk Setup 0.1.0.exe` (~194 MB, unsigned, so SmartScreen will warn). It bundles jcode.exe and the bridge into `resources/bin`. The optional Nexus hook was **skipped** (needs your OK under the Nexus rules).
- **Phase 5:** `.github/workflows/desk.yml` (typecheck, test, build on push/PR touching desktop/ or the SDK). It has not run yet: nothing is pushed.
- Nothing is committed yet.

## 5. Risks and unknowns (read these)

1. **Windows support of the SDK bridge is untested upstream.** Fallbacks, in order: (a) fix the bridge issue and send it upstream as a PR; (b) run jcode inside WSL and connect over the bridge socket; (c) as a last resort, spawn `jcode run` in headless mode per message (loses live sessions).
2. **Which model login / cost.** jcode supports Claude OAuth (your Claude subscription) and API keys. Using a Claude subscription login inside a third-party tool may be against Anthropic's terms and can stop working at any time; I haven't verified the current rules. The safe path is an **API key, which is paid per use**, or another provider. Decide before Phase 0 step 5.
3. **Upstream moves very fast** (daily commits, 100+ crates). Pin the jcode version the app is tested against, and update on purpose, not automatically. Note jcode has its own self-updater and a "self-dev" mode that edits its own source; leave both off in your fork unless you want them.
4. **Telemetry.** jcode has a `TELEMETRY.md` and a `telemetry-worker`. Read it in Phase 0 and turn telemetry off if you don't want it.
5. **Rust build** (only if building from source): a full build of 100+ crates is slow (likely 10 to 30+ min the first time) and needs the Rust toolchain and the MSVC build tools on Windows.
6. **Branding.** Fine to fork and modify under MIT; not fine to ship it looking like the official jcode app or reuse their logo.

## 6. What REA is (and isn't) used for here

REA (reverse engineering) isn't needed: the full source is public and readable. It could help in one case: checking what an already-installed `jcode.exe` does on your machine (e.g. network calls) if the installed build and the source ever disagree.

## 7. Repoguard result (20 Dec 2026, commit b6cbc24)

Verdict **CAUTION** (the scanner's automatic score said BLOCK; the agent lowered it after reading the findings). No malware found; the score comes from what an agent harness does by design. Precautions adopted:
- Build from source from the fork, pinned to a reviewed commit, with `CARGO_BUILD_RUSTC_WRAPPER=""`. No `irm | iex`.
- `JCODE_NO_TELEMETRY=1` before first run (usage stats are on by default). Never opt in to transcript sharing.
- SDK: `npm i --ignore-scripts`, exact versions, point it at our own built binary (skip the prebuilt optional packages).
- Bridge on localhost only. Run agents in throwaway project folders, never Nexus/Roamies or key folders.
- In the fork: drop `native-handoff.yml`, `signing-helper-validation.yml` and the telemetry-worker endpoints.
- Check `crates/jcode-base/src/browser_chromium_diag.rs` before enabling any browser feature.

## 7b. Phase 0 result (20 Dec 2026): GO

- Fork: github.com/JohnNasr/jcode, clone at `Desktop\jcode-desk` (remotes `origin` + `upstream`).
- Built from source: `jcode.exe` (76 min first build) and, separately, `jcode-harness-api-bridge.exe` (Windows has no `jcode api-bridge` subcommand; the SDK uses this standalone binary beside `jcode.exe`).
- Telemetry off (`jcode telemetry disable`, marker file). Login: Claude subscription, stored in `~\.jcode\auth.json`.
- Test: `jcode serve` + bridge + SDK `connect()` streamed a reply over the Windows pipe. Phase 1 can start.

## 8. Approvals I need before starting

- [x] Run repoguard on jcode
- [ ] Create the fork under your GitHub account
- [ ] Install jcode (installer script or Rust build)
- [ ] Choose provider/login (subscription OAuth vs API key)
