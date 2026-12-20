// Sandboxed preload: exposes only these calls to the page (see src/jcode.d.ts).
const { contextBridge, ipcRenderer } = require("electron");

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld("jcode", {
  listSessions: call("jcode:listSessions"),
  createSession: call("jcode:createSession"),
  openSession: call("jcode:openSession"),
  closeSession: call("jcode:closeSession"),
  history: call("jcode:history"),
  send: call("jcode:send"),
  cancel: call("jcode:cancel"),
  permission: call("jcode:permission"),
  models: call("jcode:models"),
  setModel: call("jcode:setModel"),
  setEffort: call("jcode:setEffort"),
  rename: call("jcode:rename"),
  fork: call("jcode:fork"),
  archive: call("jcode:archive"),
  restore: call("jcode:restore"),
  rewind: call("jcode:rewind"),
  todos: call("jcode:todos"),
  pickFolder: call("desk:pickFolder"),
  transcribe: call("desk:transcribe"),
  onEvent(listener) {
    const wrapped = (_e, frame) => listener(frame);
    ipcRenderer.on("jcode:event", wrapped);
    return () => ipcRenderer.removeListener("jcode:event", wrapped);
  },
});
