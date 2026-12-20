// Electron main process: owns the jcode SDK client and relays it to the window over IPC.
// The window never touches sockets; it only sees the small API in preload.cjs.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, session, shell, Tray } from "electron";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JcodeClient, legacySocketPath, transportEndpoint } from "@1jehuang/jcode-sdk";
import { transcribe } from "./dictation.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const EXE = process.platform === "win32" ? ".exe" : "";
// Packaged builds ship jcode in resources/bin; dev runs use the fork's own cargo build.
const BIN_DIR = app.isPackaged
  ? path.join(process.resourcesPath, "bin")
  : path.resolve(here, "../../target/release");
const JCODE_BIN = process.env.JCODE_BIN ?? path.join(BIN_DIR, "jcode" + EXE);
const BRIDGE_BIN = path.join(path.dirname(JCODE_BIN), "jcode-harness-api-bridge" + EXE);
const DEV_URL = process.env.JCODE_DESK_DEV_URL;
const ICON = path.join(here, "../build/icon.png");

let win = null;
let tray = null;
let client = null; // unattached connection for list/restore
let connecting = null;
let quitting = false;
let reconnecting = null;
// The bridge serves one session per connection, so each open session gets its own.
const conns = new Map(); // session id -> client

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = (frame) => win?.webContents.send("jcode:event", frame);

function canDial(endpoint) {
  return new Promise((resolve) => {
    const sock = net.createConnection(endpoint);
    const done = (ok) => { sock.destroy(); resolve(ok); };
    sock.once("connect", () => done(true));
    sock.once("error", () => done(false));
    setTimeout(() => done(false), 1000);
  });
}

function startDetached(bin, args) {
  if (!existsSync(bin)) {
    throw new Error(`Not found: ${bin}. Build jcode first (cargo build --release) or set JCODE_BIN.`);
  }
  // Detached: the server is shared with terminal jcode and must outlive this window.
  spawn(bin, args, {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    // shortcut: the bridge finds ~/.jcode through HOME only, which Windows lacks; fix upstream to fall back to USERPROFILE.
    env: { ...process.env, HOME: process.env.HOME ?? os.homedir(), JCODE_NO_TELEMETRY: "1" },
  }).unref();
}

const tryConnect = () => JcodeClient.connect({ clientName: "jcode-desk/0.1" });

async function startAndConnect() {
  try { return await tryConnect(); } catch { /* bridge not up yet */ }

  const legacy = transportEndpoint(legacySocketPath());
  if (!(await canDial(legacy))) {
    startDetached(JCODE_BIN, ["serve"]);
    for (let i = 0; i < 30 && !(await canDial(legacy)); i++) await sleep(500);
  }
  startDetached(BRIDGE_BIN, []);
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    try { return await tryConnect(); } catch { /* keep waiting */ }
  }
  throw new Error("Could not reach jcode: the server or bridge did not start within ~25 s.");
}

async function getClient() {
  if (client) return client;
  connecting ??= startAndConnect()
    .then((c) => {
      client = c;
      c.on("event", onFrame);
      c.once("close", () => { if (client === c) client = null; onClose(); });
      return c;
    })
    .finally(() => { connecting = null; });
  return connecting;
}

/** A connection of its own for one session; the first call attaches it. */
const pending = new Map();
async function sessionClient(sid) {
  if (conns.has(sid)) return conns.get(sid);
  if (!pending.has(sid)) {
    pending.set(sid, (async () => {
      await getClient(); // makes sure the server and bridge are up
      const c = await tryConnect();
      try {
        await c.attachSession(sid);
      } catch (e) {
        c.close();
        throw e;
      }
      adopt(sid, c);
      return c;
    })().finally(() => pending.delete(sid)));
  }
  return pending.get(sid);
}

function adopt(sid, c) {
  conns.set(sid, c);
  c.on("event", onFrame);
  c.once("close", () => {
    if (conns.get(sid) !== c) return; // closed on purpose
    conns.delete(sid);
    onClose(sid);
  });
}

function dropSession(sid) {
  const c = conns.get(sid);
  conns.delete(sid);
  c?.close();
}

// The server restarts on jcode updates; reconnect quietly and re-attach open sessions.
function onClose(sid) {
  if (quitting) return;
  if (sid) lost.add(sid);
  reconnecting ??= (async () => {
    send({ ev: "desk_disconnected" });
    for (let delay = 500; !quitting; delay = Math.min(delay * 2, 10_000)) {
      await sleep(delay);
      try {
        await getClient();
        for (const s of [...conns.keys(), ...lost]) {
          if (!conns.has(s)) await sessionClient(s).catch(() => {});
        }
        lost.clear();
        send({ ev: "desk_reconnected" });
        return;
      } catch { /* server still down: back off and retry */ }
    }
  })().finally(() => { reconnecting = null; });
}
const lost = new Set();

function onFrame(frame) {
  send(frame);
  if (win?.isVisible() && win.isFocused()) return;
  if (frame.ev === "turn_done") notify("Agent finished", `Session ${short(frame.session_id)} is done.`);
  if (frame.ev === "permission_request") {
    notify("Permission needed", `${frame.tool_name}: ${frame.description}`.slice(0, 200));
  }
}

const short = (sid) => String(sid ?? "").replace(/^session_/, "").split("_")[0];

function notify(title, body) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: ICON });
  n.on("click", showWindow);
  n.show();
}

// Every renderer call goes through here; errors come back as plain messages.
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, value: await fn(await getClient(), ...args) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
}

// Same, for calls about one session: they run on that session's own connection.
function handleSession(channel, fn) {
  ipcMain.handle(channel, async (_e, sid, ...args) => {
    try {
      return { ok: true, value: await fn(await sessionClient(id(sid)), sid, ...args) };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
}

const id = (v) => {
  if (typeof v !== "string" || !v) throw new Error("bad session id");
  return v;
};

handle("jcode:listSessions", (c, includeArchived) =>
  c.listSessions({ limit: 200, includeArchived: includeArchived === true }));
// A new session is made on a fresh connection, which then stays as that session's own.
handle("jcode:createSession", async (_c, workingDir) => {
  const c = await tryConnect();
  try {
    const info = await c.createSession(String(workingDir));
    adopt(info.session_id, c);
    return info;
  } catch (e) {
    c.close();
    throw e;
  }
});
handleSession("jcode:openSession", (c, sid) => c.getHistory(sid));
ipcMain.handle("jcode:closeSession", async (_e, sid) => {
  dropSession(sid);
  return { ok: true, value: undefined };
});
handleSession("jcode:history", (c, sid) => c.getHistory(sid));
handleSession("jcode:send", (c, sid, text, images) => {
  const media = Array.isArray(images)
    ? images.filter((m) => Array.isArray(m) && /^image\//.test(m[0]) && typeof m[1] === "string")
    : [];
  return c.sendMessage(sid, String(text), media);
});
handleSession("jcode:cancel", (c, sid) => c.cancel(sid));
handleSession("jcode:permission", (c, sid, requestId, decision) => {
  if (!["allow", "allow_always", "deny"].includes(decision)) throw new Error("bad decision");
  return c.respondToPermission(sid, String(requestId), decision);
});
handleSession("jcode:models", (c, sid) => c.listModels(sid));
handleSession("jcode:setModel", (c, sid, model) => c.setModel(sid, String(model)));
handleSession("jcode:setEffort", (c, sid, effort) => c.setReasoningEffort(sid, String(effort)));
handleSession("jcode:rename", (c, sid, title) => c.renameSession(sid, title ? String(title) : undefined));
handleSession("jcode:fork", async (c, sid) => {
  const info = await c.forkSession(sid);
  // Fork may move this connection to the copy; start the source fresh next time it is used.
  dropSession(sid);
  return info;
});
handleSession("jcode:archive", async (c, sid) => {
  await c.archiveSession(sid);
  dropSession(sid);
});
handle("jcode:restore", (c, sid) => c.restoreSession(id(sid)));
// Rewind keeps messages 1..n (user/assistant rows only). No clear(): it changes the session id.
handleSession("jcode:rewind", (c, sid, n) => {
  if (!Number.isInteger(n) || n < 1) throw new Error("bad rewind count");
  return c.rewind(sid, n);
});
handleSession("jcode:todos", (c, sid) => c.todoState(sid));

ipcMain.handle("desk:pickFolder", async () => {
  const res = await dialog.showOpenDialog(win, { properties: ["openDirectory"] });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle("desk:transcribe", async (_e, pcm, language) => {
  try {
    const lang = ["en", "ar", "de"].includes(language) ? language : "en";
    const text = await transcribe(pcm, path.join(app.getPath("userData"), "models"), lang);
    return { ok: true, value: text };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
});

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip("jcode desk");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Open jcode desk", click: showWindow },
    { type: "separator" },
    { label: "Quit", click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on("click", showWindow);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 720,
    minHeight: 480,
    title: "jcode desk",
    icon: ICON,
    backgroundColor: "#0A0B0D",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(here, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // Links open in the real browser; the app window never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());

  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(path.join(here, "../dist/index.html"));
  // Closing the window hides it to the tray so agents keep running and can notify you.
  win.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on("closed", () => { win = null; });
}

// One app instance: a second launch just brings the window back.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);
  app.whenReady().then(() => {
    app.setAppUserModelId("dev.jcode.desk"); // needed for Windows notifications
    // Microphone for dictation only; every other permission request is refused.
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === "media"));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === "media");
    createWindow();
    createTray();
  });
  app.on("before-quit", () => { quitting = true; });
  app.on("window-all-closed", () => { /* stay in the tray */ });
  app.on("will-quit", () => {
    client?.close();
    for (const c of conns.values()) c.close();
  });
}
