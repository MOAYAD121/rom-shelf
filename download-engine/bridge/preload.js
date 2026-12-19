"use strict";

const { contextBridge, ipcRenderer } = require("electron");

const listeners = {
  status: new Set(),
  progress: new Set(),
  complete: new Set(),
  error: new Set()
};

for (const channel of Object.keys(listeners)) {
  ipcRenderer.on(`download:${channel}`, (_event, payload) => {
    for (const callback of listeners[channel]) {
      try { callback(payload); } catch (_) { /* ignore UI callback errors */ }
    }
  });
}

contextBridge.exposeInMainWorld("DownloadBridge", {
  list: () => ipcRenderer.invoke("download:list"),
  create: (options) => ipcRenderer.invoke("download:create", options),
  files: (id) => ipcRenderer.invoke("download:files", id),
  preview: (options) => ipcRenderer.invoke("download:preview", options),
  pause: (id) => ipcRenderer.invoke("download:pause", id),
  resume: (id) => ipcRenderer.invoke("download:resume", id),
  cancel: (id, options) => ipcRenderer.invoke("download:cancel", id, options),
  schedule: (id, when) => ipcRenderer.invoke("download:schedule", id, when),
  selectFiles: (id, indices) => ipcRenderer.invoke("download:select-files", id, indices),
  recheck: (id) => ipcRenderer.invoke("download:recheck", id),
  settings: () => ipcRenderer.invoke("download:settings"),
  setSettings: (patch) => ipcRenderer.invoke("download:set-settings", patch),
  on: (channel, callback) => {
    if (listeners[channel] && typeof callback === "function") listeners[channel].add(callback);
    return () => { if (listeners[channel]) listeners[channel].delete(callback); };
  }
});
