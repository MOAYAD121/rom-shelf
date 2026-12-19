"use strict";

const { ipcMain, BrowserWindow } = require("electron");
const { createDownloadManager } = require("../src");

let manager = null;

/** Call once from the Electron main process, after the BrowserWindow exists. */
function registerDownloadEngine(options = {}) {
  if (manager) return manager;
  manager = createDownloadManager(options);

  const forward = (channel, payload) => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) window.webContents.send(channel, payload);
    }
  };
  manager.on("status", (status) => forward("download:status", status));
  manager.on("progress", (status) => forward("download:progress", status));
  manager.on("complete", (status) => forward("download:complete", status));
  manager.on("error", (payload) => forward("download:error", payload));

  ipcMain.handle("download:list", () => manager.list());
  ipcMain.handle("download:create", (_event, options) => manager.create(options).getStatus());
  ipcMain.handle("download:files", (_event, id) => {
    const task = manager.get(id);
    return task ? task.getFiles() : [];
  });
  ipcMain.handle("download:preview", async (_event, options) => {
    const task = manager.create({ ...options, preview: true });
    const files = await task.preview();
    await manager.cancel(task.id, { deleteFile: false });
    return files;
  });
  ipcMain.handle("download:pause", (_event, id) => manager.pause(id));
  ipcMain.handle("download:resume", (_event, id) => manager.resume(id));
  ipcMain.handle("download:cancel", (_event, id, options) => manager.cancel(id, options));
  ipcMain.handle("download:schedule", (_event, id, when) => manager.schedule(id, when));
  ipcMain.handle("download:select-files", (_event, id, indices) => {
    const task = manager.get(id);
    if (task && typeof task.selectFiles === "function") task.selectFiles(indices);
    return Boolean(task);
  });
  ipcMain.handle("download:recheck", async (_event, id) => {
    const task = manager.get(id);
    if (task && typeof task.forceRecheck === "function") await task.forceRecheck();
    return Boolean(task);
  });
  ipcMain.handle("download:settings", () => ({
    ...manager.defaults,
    maxConcurrent: manager.maxConcurrent,
    downloadDir: manager.downloadDir
  }));
  ipcMain.handle("download:set-settings", (_event, patch) => {
    Object.assign(manager.defaults, patch || {});
    if (patch && patch.maxConcurrent) manager.maxConcurrent = Math.max(1, Number(patch.maxConcurrent));
    if (patch && patch.downloadDir) manager.downloadDir = patch.downloadDir;
    if (patch && patch.proxy) manager._setupProxy();
    return true;
  });

  return manager;
}

function shutdownDownloadEngine() {
  if (manager) manager.close();
  manager = null;
}

module.exports = { registerDownloadEngine, shutdownDownloadEngine, getManager: () => manager };
